/**
 * 汉化 PatchPlan 生成：三开关（简中化 / T1 金色 / 物价注入）→ PatchPlan。
 *
 * 流程（纯变换部分与 IO 分离，便于测试）：
 *   1. 提取（sidecar，外部完成）：英文 + 繁中 mods/baseitemtypes.datc64、繁中 csd。
 *   2. 变换：
 *      - 简中化：mods TW Name 列、baseitemtypes TW Name 列、csd 繁中段 → tw2s。
 *      - T1 金色：从英文 mods + stats 推导 T1 stat 区间 → 注入繁中 CSD 数值条件金色规则。
 *      - 物价注入：物品英文名→价格后缀；通货命中 baseitemtypes.Name、
 *        暗金命中 words.Text（暗金显示名表），各自追加后缀。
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
import { buildTierGoldOverrideText, injectTierGoldText, prepareTierCsd } from './csd-tier-mark'
import { Converter } from './convert'
import { deriveTierStatRanges, type TierStatRange } from './tier-mark'
import {
  buildTierRouteItem,
  buildTierRoutes,
  parseItTemplate,
  qualityAwareCandidates,
  routeAdvancedBaseCsdPath,
  routeAdvancedCsd,
  routeCsdPath,
  TIER_ROUTE_PATHS,
  type ItTemplateInfo
} from './tier-routing'
import { buildPriceSuffixMap, buildUniquePriceSuffixMap } from './price-inject'

/** 汉化开关。 */
export interface L10nToggles {
  /** 简中化（繁→简全文本）。 */
  simplified: boolean
  /** 标记 T1 词缀（行首青色 ●）。 */
  tierGold: boolean
  /** 标记 T2 词缀（行首青色 ●●）。可选：缺省视为关（兼容旧持久化与既有调用点）。 */
  tierGold2?: boolean
  /** 物价注入（通货 + 暗金，凡有实时物价的物品名后追加价格）。 */
  priceInject: boolean
}

/** index 内固定路径（小写正斜杠）。 */
export const L10N_PATHS = {
  modsEn: 'data/balance/mods.datc64',
  modsTw: 'data/balance/traditional chinese/mods.datc64',
  statsEn: 'data/balance/stats.datc64',
  itemClassesEn: 'data/balance/itemclasses.datc64',
  armourTypesEn: 'data/balance/armourtypes.datc64',
  tagsEn: 'data/balance/tags.datc64',
  baseEn: 'data/balance/baseitemtypes.datc64',
  baseTw: 'data/balance/traditional chinese/baseitemtypes.datc64',
  /** 暗金显示名所在表（Text 列，2026-07-18 真实数据探针校准：rowLen 64，offset 48）。 */
  wordsEn: 'data/balance/words.datc64',
  wordsTw: 'data/balance/traditional chinese/words.datc64'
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
 * 计算名称表（BaseItemTypes / Words）繁中侧的替换单元格集合。
 * 物价注入：英文名命中价格后缀 → 追加到（简中化后或繁中原）显示名。
 * @param enNames 英文名列全量（用于按英文名匹配价格）；priceInject 关或无价可注时传空数组。
 * @param priceMap 英文名 → 价格后缀；通货用 buildPriceSuffixMap、暗金用 buildUniquePriceSuffixMap。
 */
export function buildNameEdits(
  twTable: DatTable,
  enNames: string[],
  nameCol: StringColumn,
  toggles: L10nToggles,
  conv: Converter | null,
  priceMap: ReadonlyMap<string, string>
): CellEdit[] {
  const twNames = readColumn(twTable, nameCol)
  const edits: CellEdit[] = []
  for (let row = 0; row < twTable.rowCount; row++) {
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
  /** 生产环境按 BaseItemTypes.InheritsFrom 生成装备分类路由。 */
  routeTiersByBase?: boolean
  /** metadata/items 下全部官方 .it 路径（小写）；路由推导解析继承链的 tag 与组件。 */
  itPaths?: string[]
}

/**
 * 完整生成 PatchPlan。任一开关无实际改动的文件不进 replacements。
 */
export async function generatePlan(toggles: L10nToggles, io: PlanIO): Promise<PatchPlan> {
  const replacements: Replacement[] = []
  const planAdditions: Replacement[] = []
  // T1/T2 标记共用推导与注入管线，任一开即需 mods/stats/csd。
  const markTiers = toggles.tierGold || !!toggles.tierGold2
  if (!toggles.simplified && !markTiers && !toggles.priceInject) {
    return { replacements }
  }

  const conv = new Converter(io.opencc, io.terms)
  const routeTiersByBase = markTiers && !!io.routeTiersByBase

  // 需要提取的表：繁中 mods 恒需；英文 mods 仅 T1/T2 标记；
  // base/words 繁中在简中化或物价时需要；英文侧仅 priceInject（按英文名匹配）。
  const needEnMods = markTiers
  const needBase = toggles.simplified || toggles.priceInject
  const needEnBase = toggles.priceInject

  const paths: string[] = [L10N_PATHS.modsTw]
  if (needEnMods) paths.push(L10N_PATHS.modsEn)
  if (needBase) paths.push(L10N_PATHS.baseTw, L10N_PATHS.wordsTw)
  if (needEnBase) paths.push(L10N_PATHS.baseEn, L10N_PATHS.wordsEn)
  if (markTiers) {
    paths.push(
      L10N_PATHS.statsEn,
      L10N_PATHS.baseEn,
      L10N_PATHS.itemClassesEn,
      L10N_PATHS.armourTypesEn
    )
    if (routeTiersByBase) paths.push(L10N_PATHS.baseTw, L10N_PATHS.tagsEn, ...(io.itPaths ?? []))
  }
  if (toggles.simplified || markTiers) paths.push(...io.csdPaths)

  const extracted = await io.extract([...new Set(paths)])

  const nameColMods: StringColumn = { name: 'Name', offset: 98 }
  const nameColBase: StringColumn = { name: 'Name', offset: 32, localized: true }
  const nameColWords: StringColumn = { name: 'Text', offset: 48, localized: true }

  // ---- Mods ----
  const twMods = parseDat(io.readFile(extracted[L10N_PATHS.modsTw]))
  const enMods = needEnMods ? parseDat(io.readFile(extracted[L10N_PATHS.modsEn])) : null
  let tierRanges: TierStatRange[] = []
  let statIdByRow = new Map<number, string>()
  if (markTiers && enMods) {
    const stats = parseDat(io.readFile(extracted[L10N_PATHS.statsEn]))
    const statIds = readColumn(stats, { name: 'Id', offset: 0 })
    statIdByRow = new Map(statIds.map((id, row) => [row, id]))
    // 无 .it 路径仅供旧合成测试降级；生产始终走下方分类路由。
    if (!routeTiersByBase) tierRanges = deriveTierStatRanges(enMods, nameColMods, statIdByRow)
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

  // ---- BaseItemTypes（通货价）与 Words（暗金价）----
  if (needBase) {
    const nameTables: {
      twPath: string
      enPath: string
      col: StringColumn
      tempName: string
      suffixMap: (cache: PricesCache) => Map<string, string>
    }[] = [
      {
        twPath: L10N_PATHS.baseTw,
        enPath: L10N_PATHS.baseEn,
        col: nameColBase,
        tempName: 'baseitemtypes.tw.datc64',
        suffixMap: buildPriceSuffixMap
      },
      {
        twPath: L10N_PATHS.wordsTw,
        enPath: L10N_PATHS.wordsEn,
        col: nameColWords,
        tempName: 'words.tw.datc64',
        suffixMap: buildUniquePriceSuffixMap
      }
    ]
    for (const t of nameTables) {
      const tw = parseDat(io.readFile(extracted[t.twPath]))
      const enNames = needEnBase
        ? readColumn(parseDat(io.readFile(extracted[t.enPath])), t.col)
        : []
      const priceMap =
        toggles.priceInject && io.priceCache ? t.suffixMap(io.priceCache) : new Map<string, string>()
      const edits = buildNameEdits(
        tw,
        enNames,
        t.col,
        toggles,
        toggles.simplified ? conv : null,
        priceMap
      )
      if (edits.length > 0) {
        const out = rewriteCells(tw, edits)
        const file = io.writeTemp(t.tempName, out)
        replacements.push({ path: t.twPath, srcFile: file })
      }
    }
  }

  const enabledTiers = new Set<number>()
  if (toggles.tierGold) enabledTiers.add(1)
  if (toggles.tierGold2) enabledTiers.add(2)

  // ---- 分类 T1/T2：当前客户端表 → 具体基底词缀池 → 新 CSD + .it 路由 ----
  if (routeTiersByBase && enMods) {
    // 继承链模板：基底 tag 集与「链上是否已有 Mods 组件」都来自 .it，缺一不可
    //（tag 只用 dat 列会漏 armour/ring/default 等；链无 Mods 硬塞会启动崩溃）。
    const itTemplates = new Map<string, ItTemplateInfo>()
    for (const itPath of io.itPaths ?? []) {
      const src = extracted[itPath]
      if (!src) continue
      itTemplates.set(
        itPath.replace(/\.it$/, ''),
        parseItTemplate(decodeCsd(io.readFile(src)).text)
      )
    }
    const routes = buildTierRoutes({
      baseItems: parseDat(io.readFile(extracted[L10N_PATHS.baseEn])),
      itemClasses: parseDat(io.readFile(extracted[L10N_PATHS.itemClassesEn])),
      armourTypes: parseDat(io.readFile(extracted[L10N_PATHS.armourTypesEn])),
      mods: enMods,
      statIdByRow,
      tags: parseDat(io.readFile(extracted[L10N_PATHS.tagsEn])),
      itTemplates
    })
    if (routes.length === 0) throw new Error('当前客户端未生成任何 T1/T2 装备路由')
    const baseOrig = io.readFile(extracted[TIER_ROUTE_PATHS.baseCsd])
    const advancedOrig = io.readFile(extracted[TIER_ROUTE_PATHS.advancedCsd])
    const baseDecoded = decodeCsd(baseOrig)
    const advancedDecoded = decodeCsd(advancedOrig)
    // 基础 CSD 预解析一次，全部路由复用（每路由两份覆盖，旧全文扫描 ≈ 60s → 秒级）。
    const basePrepared = prepareTierCsd(baseDecoded.text)
    const transform = toggles.simplified ? buildCsdTransform(conv) : null

    for (const route of routes) {
      const normalPath = routeCsdPath(route.id, false)
      const advancedBasePath = routeAdvancedBaseCsdPath(route.id)
      const advancedPath = routeCsdPath(route.id, true)

      const normalInjected = buildTierGoldOverrideText(
        basePrepared,
        qualityAwareCandidates(route.classId, route.candidates),
        io.markGold,
        enabledTiers
      )
      const advancedBaseInjected = buildTierGoldOverrideText(
        basePrepared,
        route.candidates,
        io.markGold,
        enabledTiers
      )
      let normalOut = encodeCsd(normalInjected.text, baseDecoded.hadBom)
      let advancedBaseOut = encodeCsd(advancedBaseInjected.text, baseDecoded.hadBom)
      let advancedOut = encodeCsd(
        routeAdvancedCsd(advancedDecoded.text, advancedBasePath),
        advancedDecoded.hadBom
      )
      if (transform) {
        normalOut = convertCsdBuffer(normalOut, transform)
        advancedBaseOut = convertCsdBuffer(advancedBaseOut, transform)
        advancedOut = convertCsdBuffer(advancedOut, transform)
      }
      const generatedFiles = [
        {
          path: route.itemPath,
          data: buildTierRouteItem(route.parentPath, normalPath, advancedPath)
        },
        { path: normalPath, data: normalOut },
        { path: advancedBasePath, data: advancedBaseOut },
        { path: advancedPath, data: advancedOut }
      ]
      for (const addition of generatedFiles) {
        planAdditions.push({
          path: addition.path,
          srcFile: io.writeTemp(addition.path.replace(/[^a-z0-9]+/gi, '_'), addition.data)
        })
      }
    }

    // 具体基底没有各自的 .it；把 InheritsFrom 指向上面新增的分类模板。
    // 英文主表与繁中本地化表都改，避免语言表覆盖非本地化列。
    const routeByBaseId = new Map<string, string>()
    for (const route of routes) {
      for (const baseId of route.baseIds) routeByBaseId.set(baseId, route.itemReference)
    }
    const rewriteInheritance = (path: string, tempName: string): void => {
      const existingIndex = replacements.findIndex((replacement) => replacement.path === path)
      const sourceFile = existingIndex >= 0 ? replacements[existingIndex].srcFile : extracted[path]
      const table = parseDat(io.readFile(sourceFile))
      const ids = readColumn(table, { name: 'Id', offset: 0 })
      const inheritsCol: StringColumn = { name: 'InheritsFrom', offset: 40 }
      const edits: CellEdit[] = []
      for (let row = 0; row < ids.length; row++) {
        const itemReference = routeByBaseId.get(ids[row])
        if (itemReference) edits.push({ row, col: inheritsCol, newValue: itemReference })
      }
      if (edits.length !== routeByBaseId.size) {
        throw new Error(`${path} 的装备基底行与英文主表不一致`)
      }
      const srcFile = io.writeTemp(tempName, rewriteCells(table, edits))
      if (existingIndex >= 0) replacements[existingIndex] = { path, srcFile }
      else replacements.push({ path, srcFile })
    }
    rewriteInheritance(L10N_PATHS.baseEn, 'baseitemtypes.tier.en.datc64')
    rewriteInheritance(L10N_PATHS.baseTw, 'baseitemtypes.tier.tw.datc64')
  }

  // ---- 原 CSD（简中化；无路由的旧合成测试才做全局 T1/T2 注入）----
  if (toggles.simplified || markTiers) {
    const transform = toggles.simplified ? buildCsdTransform(conv) : null
    for (const p of io.csdPaths) {
      const src = extracted[p]
      if (!src) continue
      const orig = io.readFile(src)
      let out = orig
      if (markTiers && !routeTiersByBase) {
        const decoded = decodeCsd(out)
        const injected = injectTierGoldText(decoded.text, tierRanges, io.markGold, enabledTiers)
        out = encodeCsd(injected.text, decoded.hadBom)
      }
      if (transform) out = convertCsdBuffer(out, transform)
      if (out.equals(orig)) continue // 无繁中段可转 → 跳过
      const safe = p.replace(/[^a-z0-9]+/gi, '_')
      const file = io.writeTemp(`${safe}`, out)
      replacements.push({ path: p, srcFile: file })
    }
  }

  return { replacements, additions: planAdditions }
}
