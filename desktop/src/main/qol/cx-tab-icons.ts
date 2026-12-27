/**
 * 通货交换页签图标：在 CurrencyExchangeCategories 的 Name 前加 `<<itemvisual:外观Id>>`，
 * 让游戏在页签文字前内嵌物品图标（游戏原生占位符，clientstrings「鑑定 1x<<itemvisual:…>>」同款）。
 *
 * 表结构（1.0 实测）：rowLen 16，Id@0、Name@8，各语言表与英文基准表同行同列。
 * 按英文表的分类 Id 定位行，Id 不存在则跳过。已带前缀的行不重复添加。
 * 调研：doc/research/game/currency-exchange-tab-icons.md
 *
 * author: wangjie
 */
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import { parseDat, readCellString, rewriteCells, type CellEdit, type StringColumn } from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'

/** 英文基准表路径（分类 Id 与英文客户端文本都在这里）。 */
export const CX_CATEGORIES_EN = 'data/balance/currencyexchangecategories.datc64'

/** 客户端语言对应的分类表路径；英文客户端即基准表。 */
export function cxCategoriesPath(clientLang: string): string {
  const lang = clientLang.trim().toLowerCase()
  return !lang || lang === 'english' ? CX_CATEGORIES_EN : `data/balance/${lang}/currencyexchangecategories.datc64`
}

/**
 * 一级分类 Id → 物品外观 Id（ItemVisualIdentity.Id，须逐字一致含末尾下划线）。
 * 默认参考 poe.ninja 征服者经济侧栏，深渊、碎片、宝石按指定物品的 BaseItemTypes 关联外观。
 * 同一玩法取对应子类图标，维里西姆归入探险。神庙没有对应侧栏项，保留策匠石。
 */
export const CX_TAB_ICONS: Readonly<Record<string, string>> = {
  Currency: 'CurrencyModValues',
  Essences: 'CurrencyGreaterEssenceAttribute',
  Delirium: 'CurrencyDistilledParanoia',
  Breach: 'CurrencyJewelleryQualityMana',
  Abyss: 'OmenOnAnnulRemoveAbyssMod_', // 光明预兆
  Incursion: 'CurrencyIncursionDoubleCorrupt',
  Fragments: 'PinnacleKey2', // 褪色危机碎片
  Runes: 'RuneLightning_',
  Ritual: 'CurrencyOmenOnVaalRemoveDoNothingOutcome_',
  SoulCore: 'SoulCoreMaxMana',
  Idol: 'TalismanSpecial7',
  UncutGems: 'UncutSupportGem',
  Expedition: 'CurrencyRefreshBarter',
  Gems: 'SupportGemRakiataLineage', // 莱基亚塔的流动
  Conquerors: 'ConquerorsReforgeWeaponLow'
}

const COL_ID: StringColumn = { name: 'Id', offset: 0 }
const COL_NAME: StringColumn = { name: 'Name', offset: 8, localized: true }

/** 图标占位符。 */
export function iconToken(visualId: string): string {
  return `<<itemvisual:${visualId}>>`
}

/** 只认游戏保存的输入模式，自动检测开关、上次键鼠模式和 Pot 做装快捷键均不代表当前布局。 */
export function usesGamepad(config: string): boolean {
  return /^\s*user_input_mode\s*=\s*gamepad\s*$/im.test(config)
}

/** 手柄的分类栏另有数量后缀。分别约束行内图和正文，数量仍由游戏追加。 */
function tabName(name: string, visual: string, gamepad: boolean): string {
  // 仅解开 Pot 写入的完整格式，避免误删原文中独立的字号或颜色标记。
  const sized = /^<size:24>\{<<itemvisual:[^<>]+>>\}<size:35>\{(.*)\}$/s.exec(name)
  const label = (sized?.[1] ?? name).replace(/^(?:<<itemvisual:[^<>]+>>)+/, '')
  const icon = iconToken(visual)
  return gamepad ? `<size:24>{${icon}}<size:35>{${label}}` : icon + label
}

/**
 * 给分类名加图标前缀。
 * @param enBuf 英文基准表（取分类 Id）。
 * @param locBuf 客户端语言表；英文客户端传同一份 enBuf。
 * @returns 改写后的客户端语言表字节；无任何改动时返回 null。
 */
export function injectCxTabIcons(
  enBuf: Buffer,
  locBuf: Buffer,
  icons: Readonly<Record<string, string>> = CX_TAB_ICONS,
  schema?: DatSchemaFile | null,
  gamepad = false
): Buffer | null {
  const colId: StringColumn = { name: 'Id', offset: schemaColOffset('CurrencyExchangeCategories', 'Id', COL_ID.offset, schema) }
  const colName: StringColumn = {
    name: 'Name',
    offset: schemaColOffset('CurrencyExchangeCategories', 'Name', COL_NAME.offset, schema),
    localized: true
  }
  const en = parseDat(enBuf)
  const loc = parseDat(locBuf)
  if (schema) {
    assertDatTableCanary('CurrencyExchangeCategories', en, schema)
    if (locBuf !== enBuf) assertDatTableCanary('CurrencyExchangeCategories', loc, schema)
  }
  if (en.rowCount !== loc.rowCount) {
    throw new Error(`通货交换页签图标：语言表行数 ${loc.rowCount} 与基准表 ${en.rowCount} 不一致，可能版本未适配`)
  }
  const edits: CellEdit[] = []
  for (let row = 0; row < en.rowCount; row++) {
    const visual = icons[readCellString(en, row, colId)]
    if (!visual) continue
    const name = readCellString(loc, row, colName)
    const newValue = tabName(name, visual, gamepad)
    if (newValue !== name) edits.push({ row, col: colName, newValue })
  }
  return edits.length ? rewriteCells(loc, edits) : null
}
