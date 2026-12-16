/**
 * 通货交换页签图标：在 CurrencyExchangeCategories 的 Name 前加 `<<itemvisual:外观Id>>`，
 * 让游戏在页签文字前内嵌物品图标（游戏原生占位符，clientstrings「鑑定 1x<<itemvisual:…>>」同款）。
 *
 * 表结构（0.5.5 实测）：rowLen 16，Id@0、Name@8；各语言表与英文基准表同行同列。
 * 按英文表的分类 Id 定位行，不写死行号；Id 不存在则跳过。已带前缀的行不重复添加。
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
 * 每个页签取该分类里最有代表性的物品；2026-09-26 游戏内确认页签能渲染占位符。
 */
export const CX_TAB_ICONS: Readonly<Record<string, string>> = {
  Currency: 'CurrencyAddModToRare', // 通貨：崇高石
  Essences: 'CurrencyEssenceLife', // 精髓：肉體精髓
  Delirium: 'CurrencyAfflictionSplinter', // 譫妄異域：幻像斷片
  Breach: 'CurrencyBreachShard__', // 裂痕聯盟：裂痕斷片
  Abyss: 'AbyssalBenchTicketWeapon', // 深淵：保存良好的顎骨
  Incursion: 'CurrencyIncursionDoubleCorrupt', // 阿茲里的神廟：策匠石
  Fragments: 'PinnacleKey1', // 碎片：遠古危機碎片
  Runes: 'RuneFire', // 符文：沙漠符文
  Ritual: 'CurrencyOmenOnAlchemyMaximumPrefixes', // 祭祀：左旋煉金之兆
  SoulCore: 'SoulCoreChaos', // 靈魂核心：特卡蒂靈魂核心
  Idol: 'TalismanBear', // 魔偶：巨熊魔偶
  UncutGems: 'UncutSkillGem', // 未切割的寶石
  Expedition: 'ExpeditionSaga', // 死境探險：探險日誌
  Gems: 'SupportGemAtaluiBloodletting', // 寶石
  Conquerors: 'ConquerorsBloodmoon' // 征服者：賽拉斯之印
}

const COL_ID: StringColumn = { name: 'Id', offset: 0 }
const COL_NAME: StringColumn = { name: 'Name', offset: 8, localized: true }

/** 图标占位符。 */
export function iconToken(visualId: string): string {
  return `<<itemvisual:${visualId}>>`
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
  schema?: DatSchemaFile | null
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
    const token = iconToken(visual)
    if (name.startsWith(token)) continue
    edits.push({ row, col: colName, newValue: token + name })
  }
  return edits.length ? rewriteCells(loc, edits) : null
}
