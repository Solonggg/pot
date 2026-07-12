/**
 * 汉化 PatchPlan 生成：三开关（简中化 / T1 金色 / 物价注入）→ PatchPlan。
 *
 * 流程（纯变换部分与 IO 分离，便于测试）：
 *   1. 提取（sidecar，外部完成）：英文 + 繁中 mods/baseitemtypes.datc64、繁中 csd。
 *   2. 变换：
 *      - 简中化：mods TW Name 列、baseitemtypes TW Name 列、csd 繁中段 → tw2s。
 *      - T1 金色：从英文 mods + stats 推导 T1 stat 区间 → 注入繁中 CSD 数值条件金色规则。
 *      - 物价注入：通货英文名→价格后缀，对 baseitemtypes 命中行的 Name 追加后缀。
 *   3. 写临时文件（改写后的 datc64 / csd）。
 *   4. 汇总 replacements（index 内路径 → 临时文件），组成 PatchPlan。
 *
 * 三开关任意组合可用：金色 / 物价可独立于简中化。
 * 若三开关全关或均无实际改动，返回空 replacements 的 plan（调用方据此不写回）。
 *
 * 本文件聚焦“对已加载的表做变换 → 产出替换后的 buffer”这一纯逻辑（buildTableEdits / applyPlan）。
 * 完整落盘编排（extract→写临时→组 plan）为 generatePlan，接受注入的 IO 以便测试。
 *
 * author: wangjie
 */
import type { PricesCache } from '@shared/prices'
import type { PatchPlan, Replacement } from '../gamefiles/types'
import type { CellEdit, DatTable, StringColumn } from './datc64'
import { parseDat, readColumn, rewriteCells } from './datc64'
import { convertCsdBuffer, decodeCsd, encodeCsd, type TextTransform } from './csd'
import { injectTierGoldText } from './csd-tier-gold'
import { Converter } from './convert'
import { deriveT1StatRanges, type T1StatRange } from './tier-gold'
import { buildPriceSuffixMap } from './price-inject'

/** 三开关。 */
export interface L10nToggles {
  /** 简中化（繁→简全文本）。 */
  simplified: boolean
  /** T1 词缀金色。 */
  tierGold: boolean
  /** 物价注入。 */
  priceInject: boolean
}

/** index 内固定路径（小写正斜杠）。 */
export const L10N_PATHS = {
  modsEn: 'data/balance/mods.datc64',
  modsTw: 'data/balance/traditional chinese/mods.datc64',
  statsEn: 'data/balance/stats.datc64',
  baseEn: 'data/balance/baseitemtypes.datc64',
  baseTw: 'data/balance/traditional chinese/baseitemtypes.datc64'
} as const

/**
 * 计算 Mods 繁中表的替换单元格集合。
 * @param twMods 繁中 Mods 表。
 * @param nameCol Name 列定义。
 * @param conv 转换器；simplified 关时传 null（不转换）。
 */
export function buildModsEdits(
  twMods: DatTable,
  nameCol: StringColumn,
  toggles: L10nToggles,
  conv: Converter | null
): CellEdit[] {
  const twNames = readColumn(twMods, nameCol)
  const edits: CellEdit[] = []
  for (let row = 0; row < twMods.rowCount; row++) {
    const orig = twNames[row]
    if (!orig) continue
    let val = toggles.simplified && conv ? conv.convert(orig) : orig
    if (val !== orig) edits.push({ row, col: nameCol, newValue: val })
  }
  return edits
}

/**
 * 计算 BaseItemTypes 繁中表的替换单元格集合。
 * 物价注入：英文名命中价格后缀 → 追加到（简中化后或繁中原）显示名。
 * @param enNames 英文 Name 列全量（用于按英文名匹配价格）。
 */
export function buildBaseEdits(
  twBase: DatTable,
  enNames: string[],
  nameCol: StringColumn,
  toggles: L10nToggles,
  conv: Converter | null,
  priceCache: PricesCache | null
): CellEdit[] {
  const twNames = readColumn(twBase, nameCol)
  const priceMap =
    toggles.priceInject && priceCache ? buildPriceSuffixMap(priceCache) : new Map<string, string>()
  const edits: CellEdit[] = []
  for (let row = 0; row < twBase.rowCount; row++) {
    const orig = twNames[row]
    if (!orig) continue
    let val = toggles.simplified && conv ? conv.convert(orig) : orig
    if (toggles.priceInject) {
      const suffix = priceMap.get(enNames[row])
      if (suffix) val = `${val} ${suffix}`
    }
    if (val !== orig) edits.push({ row, col: nameCol, newValue: val })
  }
  return edits
}

/** csd 转换：仅在简中化开启时对繁中段做 tw2s。 */
export function buildCsdTransform(conv: Converter): TextTransform {
  return (tw) => conv.convert(tw)
}

/** IO 抽象：提取到磁盘 + 读文件 + 写临时文件（注入以便测试与解耦 sidecar/electron）。 */
export interface PlanIO {
  /** 把 index 内多路径提取到临时目录，返回 { path → 磁盘绝对路径 }。 */
  extract(paths: string[]): Promise<Record<string, string>>
  /** 读磁盘文件为 Buffer。 */
  readFile(file: string): Buffer
  /** 写 Buffer 到临时文件，返回其绝对路径。 */
  writeTemp(name: string, data: Buffer): string
  /** 当前 index hash（缓存命名空间）。 */
  indexHash: string
  /** userData 目录（缓存）。 */
  userDataDir: string
  /** 价格缓存（可空）。 */
  priceCache: PricesCache | null
  /** opencc tw2s 转换函数 + 术语表（构造 Converter）。 */
  opencc: (s: string) => string
  terms: { en: string; tw: string; cn: string }[]
  /** 金色是否用 rgb 语法（P1 结论）。 */
  markGold: boolean
  /** csd 待处理路径清单（简中化时全量繁中 csd）。 */
  csdPaths: string[]
}

/**
 * 完整生成 PatchPlan。任一开关无实际改动的文件不进 replacements。
 */
export async function generatePlan(toggles: L10nToggles, io: PlanIO): Promise<PatchPlan> {
  const replacements: Replacement[] = []
  if (!toggles.simplified && !toggles.tierGold && !toggles.priceInject) {
    return { replacements }
  }

  const conv = new Converter(io.opencc, io.terms)

  // 需要提取的表：繁中 mods/base 恒需；英文 mods 仅 tierGold；英文 base 仅 priceInject（按英文名匹配）。
  const needEnMods = toggles.tierGold
  const needBase = toggles.simplified || toggles.priceInject
  const needEnBase = toggles.priceInject

  const paths: string[] = [L10N_PATHS.modsTw]
  if (needEnMods) paths.push(L10N_PATHS.modsEn)
  if (needBase) paths.push(L10N_PATHS.baseTw)
  if (needEnBase) paths.push(L10N_PATHS.baseEn)
  if (toggles.tierGold) paths.push(L10N_PATHS.statsEn)
  if (toggles.simplified || toggles.tierGold) paths.push(...io.csdPaths)

  const extracted = await io.extract(paths)

  const nameColMods: StringColumn = { name: 'Name', offset: 98 }
  const nameColBase: StringColumn = { name: 'Name', offset: 32, localized: true }

  // ---- Mods ----
  const twMods = parseDat(io.readFile(extracted[L10N_PATHS.modsTw]))
  const enMods = needEnMods ? parseDat(io.readFile(extracted[L10N_PATHS.modsEn])) : null
  let t1Ranges: T1StatRange[] = []
  if (toggles.tierGold && enMods) {
    const stats = parseDat(io.readFile(extracted[L10N_PATHS.statsEn]))
    const statIds = readColumn(stats, { name: 'Id', offset: 0 })
    t1Ranges = deriveT1StatRanges(enMods, nameColMods, new Map(statIds.map((id, row) => [row, id])))
  }
  const modsEdits = buildModsEdits(
    twMods,
    nameColMods,
    toggles,
    toggles.simplified ? conv : null
  )
  if (modsEdits.length > 0) {
    const out = rewriteCells(twMods, modsEdits)
    const file = io.writeTemp('mods.tw.datc64', out)
    replacements.push({ path: L10N_PATHS.modsTw, srcFile: file })
  }

  // ---- BaseItemTypes ----
  if (needBase) {
    const twBase = parseDat(io.readFile(extracted[L10N_PATHS.baseTw]))
    const enNames = needEnBase
      ? readColumn(parseDat(io.readFile(extracted[L10N_PATHS.baseEn])), nameColBase)
      : []
    const baseEdits = buildBaseEdits(
      twBase,
      enNames,
      nameColBase,
      toggles,
      toggles.simplified ? conv : null,
      needEnBase ? io.priceCache : null
    )
    if (baseEdits.length > 0) {
      const out = rewriteCells(twBase, baseEdits)
      const file = io.writeTemp('baseitemtypes.tw.datc64', out)
      replacements.push({ path: L10N_PATHS.baseTw, srcFile: file })
    }
  }

  // ---- csd（T1 数值条件金标 + 可选简中化）----
  if (toggles.simplified || toggles.tierGold) {
    const transform = toggles.simplified ? buildCsdTransform(conv) : null
    for (const p of io.csdPaths) {
      const src = extracted[p]
      if (!src) continue
      const orig = io.readFile(src)
      let out = orig
      if (toggles.tierGold) {
        const decoded = decodeCsd(out)
        const injected = injectTierGoldText(decoded.text, t1Ranges, io.markGold)
        out = encodeCsd(injected.text, decoded.hadBom)
      }
      if (transform) out = convertCsdBuffer(out, transform)
      if (out.equals(orig)) continue // 无繁中段可转 → 跳过
      const safe = p.replace(/[^a-z0-9]+/gi, '_')
      const file = io.writeTemp(`${safe}`, out)
      replacements.push({ path: p, srcFile: file })
    }
  }

  return { replacements }
}
