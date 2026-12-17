/**
 * 汉化 PatchPlan 生成：物价注入（通货 + 暗金名后追加市场价格）→ PatchPlan。
 *
 * 流程（纯变换与 IO 分离，便于测试）：
 *   1. 提取（sidecar，外部完成）：英文 + 繁中 baseitemtypes / words。
 *   2. 变换：按英文名命中价格后缀，追加到繁中显示名（通货走 baseitemtypes.Name、暗金走 words.Text）。
 *   3. 写临时文件，汇总 replacements（index 内路径 → 临时文件）。
 *
 * 简中化、用户校准、T¹/T² 词缀标记已于 2026-09-27 下线（需求：doc/requirements/20260926-atlas-game-marks.md）。
 * 物价注入关闭或无价可注时返回空 replacements 的 plan（调用方据此不写回）。
 *
 * author: wangjie
 */
import type { PricesCache } from '@shared/prices'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import type { PatchPlan, Replacement } from '../gamefiles/types'
import type { CellEdit, DatTable, StringColumn } from './datc64'
import { parseDat, readColumn, rewriteCells } from './datc64'
import { assertDatTableCanary, schemaColOffset } from './dat-schema'
import { buildPriceSuffixMap, buildUniquePriceSuffixMap } from './price-inject'

/** 汉化域开关。 */
export interface L10nToggles {
  /** 物价注入（通货 + 暗金，凡有实时物价的物品名后追加价格）。 */
  priceInject: boolean
  /**
   * 以下为「补丁工具」页 qol 补丁选项，随 l10n 域一起提交（详见 shared/gamefiles.ts L10nOptions）。
   * generatePlan 只消费 priceInject；qol 变换由 main/qol 独立生成后并入同一 bundle。
   */
  minimapReveal?: boolean
  atlasReveal?: boolean
  viewDistance?: import('@shared/gamefiles').ViewDistance
  cxTabIcons?: boolean
  campaignRewards?: boolean
  minimapIconsBoost?: boolean
  fontReplace?: import('@shared/gamefiles').FontReplaceConfig
}

/** index 内固定路径（小写正斜杠）。 */
export const L10N_PATHS = {
  baseEn: 'data/balance/baseitemtypes.datc64',
  baseTw: 'data/balance/traditional chinese/baseitemtypes.datc64',
  /** 暗金显示名所在表（Text 列，2026-07-18 真实数据探针校准：rowLen 64，offset 48）。 */
  wordsEn: 'data/balance/words.datc64',
  wordsTw: 'data/balance/traditional chinese/words.datc64'
} as const

/** 按客户端语言解析名称表路径；英文客户端直接修改基准表。 */
export function l10nTablePaths(clientLang = 'traditional chinese'): {
  baseEn: string
  baseLoc: string
  wordsEn: string
  wordsLoc: string
} {
  const lang = clientLang.trim().toLowerCase()
  const loc = (name: string): string =>
    !lang || lang === 'english' ? `data/balance/${name}.datc64` : `data/balance/${lang}/${name}.datc64`
  return {
    baseEn: L10N_PATHS.baseEn,
    baseLoc: loc('baseitemtypes'),
    wordsEn: L10N_PATHS.wordsEn,
    wordsLoc: loc('words')
  }
}

/** 名称表的显示名列定义（优先读取 dat-schema.json，缺省退回实测偏移）。 */
export const nameColBase: StringColumn = { name: 'Name', offset: 32, localized: true }
export const nameColWords: StringColumn = { name: 'Text', offset: 48, localized: true }

function resolveBaseNameCol(schema?: DatSchemaFile | null): StringColumn {
  return { name: 'Name', offset: schemaColOffset('BaseItemTypes', 'Name', 32, schema), localized: true }
}

function resolveWordsTextCol(schema?: DatSchemaFile | null): StringColumn {
  return { name: 'Text', offset: schemaColOffset('Words', 'Text', 48, schema), localized: true }
}

/**
 * 计算名称表（BaseItemTypes / Words）繁中侧的替换单元格集合：英文名命中价格后缀 → 追加到繁中显示名。
 * @param enNames 英文名列全量（与繁中表同行同序）。
 * @param priceMap 英文名 → 价格后缀；通货用 buildPriceSuffixMap、暗金用 buildUniquePriceSuffixMap。
 */
export function buildNameEdits(
  twTable: DatTable,
  enNames: string[],
  nameCol: StringColumn,
  priceMap: ReadonlyMap<string, string>
): CellEdit[] {
  const twNames = readColumn(twTable, nameCol)
  const edits: CellEdit[] = []
  for (let row = 0; row < twTable.rowCount; row++) {
    const orig = twNames[row]
    if (!orig) continue
    const suffix = priceMap.get(enNames[row])
    if (suffix) edits.push({ row, col: nameCol, newValue: `${orig} ${suffix}` })
  }
  return edits
}

/** IO 抽象：提取到磁盘 + 读文件 + 写临时文件（注入以便测试与解耦 sidecar/electron）。 */
export interface PlanIO {
  /** 把 index 内多路径提取到临时目录，返回 { path → 磁盘绝对路径 }。 */
  extract(paths: string[]): Promise<Record<string, string>>
  /** 读磁盘文件为 Buffer。 */
  readFile(file: string): Buffer
  /** 写 Buffer 到临时文件，返回其绝对路径。 */
  writeTemp(name: string, data: Buffer): string
  /** 价格缓存（可空）。 */
  priceCache: PricesCache | null
  /** 客户端语言（缺省为 traditional chinese）。 */
  clientLang?: string
  /** 可选运行时 dat-schema（提供时在改写前执行金丝雀校验）。 */
  datSchema?: DatSchemaFile | null
}

/** 完整生成 PatchPlan。无实际改动的文件不进 replacements。 */
export async function generatePlan(toggles: L10nToggles, io: PlanIO): Promise<PatchPlan> {
  const replacements: Replacement[] = []
  if (!toggles.priceInject || !io.priceCache) return { replacements }

  const paths = l10nTablePaths(io.clientLang)
  const extractPaths = [...new Set([paths.baseLoc, paths.wordsLoc, paths.baseEn, paths.wordsEn])]
  const extracted = await io.extract(extractPaths)
  const schema = io.datSchema
  const nameTables: {
    tableName: 'BaseItemTypes' | 'Words'
    locPath: string
    enPath: string
    col: StringColumn
    tempName: string
    suffixMap: (cache: PricesCache) => Map<string, string>
  }[] = [
    {
      tableName: 'BaseItemTypes',
      locPath: paths.baseLoc,
      enPath: paths.baseEn,
      col: resolveBaseNameCol(schema),
      tempName: 'baseitemtypes.loc.datc64',
      suffixMap: buildPriceSuffixMap
    },
    {
      tableName: 'Words',
      locPath: paths.wordsLoc,
      enPath: paths.wordsEn,
      col: resolveWordsTextCol(schema),
      tempName: 'words.loc.datc64',
      suffixMap: buildUniquePriceSuffixMap
    }
  ]
  for (const t of nameTables) {
    const loc = parseDat(io.readFile(extracted[t.locPath]))
    const en = t.locPath === t.enPath ? loc : parseDat(io.readFile(extracted[t.enPath]))
    if (schema) {
      assertDatTableCanary(t.tableName, en, schema)
      if (loc !== en) assertDatTableCanary(t.tableName, loc, schema)
    }
    const enNames = readColumn(en, t.col)
    const edits = buildNameEdits(loc, enNames, t.col, t.suffixMap(io.priceCache))
    if (edits.length > 0) {
      const file = io.writeTemp(t.tempName, rewriteCells(loc, edits))
      replacements.push({ path: t.locPath, srcFile: file })
    }
  }
  return { replacements }
}
