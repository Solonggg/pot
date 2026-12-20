/**
 * 探险符形密典「未發現」超亮高亮补丁（改写 clientstrings.datc64）。
 *
 * 目标键（PoE2 1.0 Bundles2 实机核验）：
 *   - `RemnantRecipeUndiscovered`（原版 `未發現` / `Undiscovered`）→ 亮金 `★ 未發現 · 開圖鑑`
 *   - `ExpeditionUndiscoveredRecipeHoverGeneric`（原版 `你尚未發現此配方`）→ 亮金提示
 *
 * 零读内存、零浮层：游戏引擎渲染未解锁配方条目时直接读取本键，全自动高亮所有尚未收集的符形配方。
 * author: wangjie
 */
import { parseDat, readCellString, rewriteCells, type CellEdit, type StringColumn } from '../l10n/datc64'

export const CLIENTSTRINGS_ID_COL: StringColumn = { name: 'Id', offset: 0 }
export const CLIENTSTRINGS_TEXT_COL: StringColumn = { name: 'Text', offset: 8, localized: true }

export const UNDISCOVERED_RECIPE_KEY = 'RemnantRecipeUndiscovered'
export const UNDISCOVERED_HOVER_KEY = 'ExpeditionUndiscoveredRecipeHoverGeneric'

/** 未发现配方亮金色（高对比金黄，与石碑暗棕羊皮纸背景形成强反差）。 */
export const UNDISCOVERED_GOLD_RGB = '255,216,77'

/** 客户端语言对应的 clientstrings.datc64 路径。 */
export function clientStringsPath(clientLang: string): string {
  const lang = clientLang.trim().toLowerCase()
  return !lang || lang === 'english'
    ? 'data/balance/clientstrings.datc64'
    : `data/balance/${lang}/clientstrings.datc64`
}

function localizedReplacements(clientLang: string): Record<string, string> {
  const lang = clientLang.trim().toLowerCase()
  if (!lang || lang === 'english') {
    return {
      [UNDISCOVERED_RECIPE_KEY]: `<rgb(${UNDISCOVERED_GOLD_RGB})>{★ Undiscovered · New}`,
      [UNDISCOVERED_HOVER_KEY]: `<rgb(${UNDISCOVERED_GOLD_RGB})>{★ Undiscovered Recipe} — Inscribe and complete this Remnant to unlock it in your Tome.`
    }
  }
  if (lang === 'simplified chinese') {
    return {
      [UNDISCOVERED_RECIPE_KEY]: `<rgb(${UNDISCOVERED_GOLD_RGB})>{★ 未发现 · 开图鉴}`,
      [UNDISCOVERED_HOVER_KEY]: `<rgb(${UNDISCOVERED_GOLD_RGB})>{★ 尚未收集此配方} — 铭刻并完成本次石碑即可永久解锁图鉴`
    }
  }
  return {
    [UNDISCOVERED_RECIPE_KEY]: `<rgb(${UNDISCOVERED_GOLD_RGB})>{★ 未發現 · 開圖鑑}`,
    [UNDISCOVERED_HOVER_KEY]: `<rgb(${UNDISCOVERED_GOLD_RGB})>{★ 尚未收集此配方} — 銘刻並完成本次石碑即可永久解鎖圖鑑`
  }
}

/**
 * 改写 clientstrings.datc64 中的符形密典「未發現」文本。
 * 内置金丝雀校验：行宽不足或找不到 `RemnantRecipeUndiscovered` 时抛错（由调用方记 warning 跳过，不破坏其他补丁）。
 */
export function injectUndiscoveredRecipeHighlight(buf: Buffer, clientLang: string): Buffer | null {
  const table = parseDat(buf)
  if (table.rowLen < 16) {
    throw new Error(`符形未發現高亮：clientstrings.datc64 行宽 ${table.rowLen} 异常`)
  }
  const targets = localizedReplacements(clientLang)
  const edits: CellEdit[] = []
  let foundCore = false

  for (let row = 0; row < table.rowCount; row++) {
    const id = readCellString(table, row, CLIENTSTRINGS_ID_COL)
    const replacement = targets[id]
    if (!replacement) continue
    if (id === UNDISCOVERED_RECIPE_KEY) foundCore = true
    const prev = readCellString(table, row, CLIENTSTRINGS_TEXT_COL)
    if (prev !== replacement) {
      edits.push({ row, col: CLIENTSTRINGS_TEXT_COL, newValue: replacement })
    }
  }

  if (!foundCore) {
    throw new Error('符形未發現高亮：clientstrings.datc64 中未找到 RemnantRecipeUndiscovered，版本可能已变更')
  }
  return edits.length ? rewriteCells(table, edits) : null
}
