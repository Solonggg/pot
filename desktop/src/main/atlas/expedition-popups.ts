/**
 * 方案 2：探险符文二级悬浮弹窗增强补丁（改写 `keywordpopups.datc64`）。
 *
 * PoE2 1.0 实机 Bundles2 核验结构（rowLen = 72）：
 *   - `@0`  `Id`          UTF-16 字符串指针（33 枚 `<Cap>Rune` + `Expedition2PowerRune`）
 *   - `@8`  `Term`        UTF-16 字符串指针（术语显示名）
 *   - `@16` `Description` UTF-16 富文本（原版全部用统一暗蓝 `<rgb(135,134,253)>`，力量符文甚至只写了「已強化」）
 *
 * 强化效果：
 *   - 保留原版行首 `<<ExpedRune*>>` 图标标记；
 *   - 标题按 4 档着色（亮金/绯红/蓝青/暗灰）并带 `★/✕/◆/○` 前缀；
 *   - 效果条款按致命红 / 警告橙 / 收益金 / 肉度青 / 杂项灰逐行标色，全部改为零黑话大白话；
 *   - 最底行追加 324 条实机配方的「大奖原料用途速查」（一眼识别魔镜/发丝/10D/10槽核心与最水稀有）。
 *
 * 内置金丝雀校验：行宽不足或匹配到的符文行少于 30 条时抛错（由 plan.ts 记 warning 跳过，不破坏其他补丁）。
 * author: wangjie
 */
import {
  EXPEDITION_RUNES,
  type ExpeditionPopupTone,
  type ExpeditionRuneDef,
  type ExpeditionRuneTier
} from '@shared/expedition-marks'
import { parseDat, readCellString, rewriteCells, type CellEdit, type StringColumn } from '../l10n/datc64'
import { EXPEDITION_RGB } from './expedition-csd'

export const KEYWORDPOPUPS_ID_COL: StringColumn = { name: 'Id', offset: 0 }
export const KEYWORDPOPUPS_DESC_COL: StringColumn = { name: 'Description', offset: 16, localized: true }

const LEADING_ICON_RE = /^(<<[^>]+>>)/

const TIER_TITLE_RGB: Record<ExpeditionRuneTier, string> = {
  gold: EXPEDITION_RGB.runeGold,
  danger: EXPEDITION_RGB.runeDanger,
  tank: EXPEDITION_RGB.runeTank,
  muted: EXPEDITION_RGB.runeMuted
}

const TIER_PREFIX: Record<ExpeditionRuneTier, string> = {
  gold: '★ ',
  danger: '✕ ',
  tank: '◆ ',
  muted: '○ '
}

const TONE_RGB: Record<ExpeditionPopupTone, string> = {
  gold: EXPEDITION_RGB.runeGold,
  danger: EXPEDITION_RGB.runeDanger,
  warn: EXPEDITION_RGB.warn,
  tank: EXPEDITION_RGB.runeTank,
  muted: '169,177,189'
}

/** 客户端语言对应的 keywordpopups.datc64 路径。 */
export function keywordPopupsPath(clientLang: string): string {
  const lang = clientLang.trim().toLowerCase()
  return !lang || lang === 'english'
    ? 'data/balance/keywordpopups.datc64'
    : `data/balance/${lang}/keywordpopups.datc64`
}

function resolveLangKey(clientLang: string): 'en' | 'tw' | 'cn' {
  const lang = clientLang.trim().toLowerCase()
  if (!lang || lang === 'english') return 'en'
  if (lang === 'simplified chinese') return 'cn'
  return 'tw'
}

function scopeLabel(scope: ExpeditionRuneDef['scope'], lang: 'en' | 'tw' | 'cn'): string {
  if (scope === 'power') {
    return lang === 'en' ? 'Remnant & Runes gain:' : lang === 'cn' ? '遗物与符文获得：' : '遺物與符文獲得：'
  }
  if (scope === 'remnant') {
    return lang === 'en' ? 'Remnant channels:' : lang === 'cn' ? '场地技能：' : '場地技能：'
  }
  return lang === 'en' ? 'Monsters gain:' : lang === 'cn' ? '怪物获得：' : '怪物獲得：'
}

function runeFullTitle(rune: ExpeditionRuneDef, lang: 'en' | 'tw' | 'cn'): string {
  if (lang === 'en') return `${rune.name.en} Rune`
  return `${rune.name[lang]}符文`
}

/** 生成单枚符文的富文本弹窗内容（保留原版行首 `<<ExpedRune*>>` 图标与 fontin 斜体副标题）。 */
export function buildRunePopupDescription(
  rune: ExpeditionRuneDef,
  lang: 'en' | 'tw' | 'cn',
  origDesc = ''
): string {
  const icon = LEADING_ICON_RE.exec(origDesc)?.[1] ?? ''
  const titleRgb = TIER_TITLE_RGB[rune.tier]
  const prefix = TIER_PREFIX[rune.tier]
  const title = runeFullTitle(rune, lang)
  const scope = scopeLabel(rune.scope, lang)

  const lines: string[] = [
    `${icon}<rgb(${titleRgb})>{${prefix}${title}}`,
    `<font:'fontin'>{<italic>{<rgb(142,116,88)>{${scope}}}}`
  ]

  for (const item of rune.popupLines) {
    lines.push(`<rgb(${TONE_RGB[item.tone]})>{${item.text[lang]}}`)
  }

  const recipeRgb = rune.jackpot ? EXPEDITION_RGB.runeGold : '150,157,168'
  lines.push(`<rgb(${recipeRgb})>{${rune.recipeNote[lang]}}`)
  return lines.join('\r\n')
}

/**
 * 改写 keywordpopups.datc64 中的全部 33 枚探险符文弹窗（含 Expedition2PowerRune 术语说明）。
 */
export function injectExpeditionRunePopups(buf: Buffer, clientLang: string): Buffer | null {
  const table = parseDat(buf)
  if (table.rowLen < 24) {
    throw new Error(`探险符文弹窗增强：keywordpopups.datc64 行宽 ${table.rowLen} 异常`)
  }

  const lang = resolveLangKey(clientLang)
  const byPopupId = new Map<string, ExpeditionRuneDef>(
    EXPEDITION_RUNES.map((r) => [r.keywordPopupId, r])
  )
  const powerRune = EXPEDITION_RUNES.find((r) => r.id === 'power')!

  const edits: CellEdit[] = []
  let matched = 0

  for (let row = 0; row < table.rowCount; row++) {
    const id = readCellString(table, row, KEYWORDPOPUPS_ID_COL)
    const rune = byPopupId.get(id)
    if (rune) {
      matched++
      const prev = readCellString(table, row, KEYWORDPOPUPS_DESC_COL)
      const next = buildRunePopupDescription(rune, lang, prev)
      if (prev !== next) {
        edits.push({ row, col: KEYWORDPOPUPS_DESC_COL, newValue: next })
      }
      continue
    }
    if (id === 'Expedition2PowerRune') {
      const prev = readCellString(table, row, KEYWORDPOPUPS_DESC_COL)
      const next =
        `<rgb(${EXPEDITION_RGB.runeGold})>{★ ${powerRune.inlineEffect[lang]}}\r\n` +
        `<rgb(${EXPEDITION_RGB.runeGold})>{${powerRune.recipeNote[lang]}}`
      if (prev !== next) {
        edits.push({ row, col: KEYWORDPOPUPS_DESC_COL, newValue: next })
      }
    }
  }

  if (matched < 30) {
    throw new Error(
      `探险符文弹窗增强：keywordpopups.datc64 仅匹配到 ${matched}/33 枚符文，表结构可能已变更`
    )
  }
  return edits.length ? rewriteCells(table, edits) : null
}
