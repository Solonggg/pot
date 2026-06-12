/**
 * 用户校准应用与状态分类（纯函数，供视图与单测共用）
 * author: wangjie
 */
import { overrideKey, type LexiconOverride } from '@shared/lexicon'
import type { StatRow } from './match'

export type RowState = 'missing' | 'calibrated' | 'conflict' | 'covered'

export function buildOverrideMap(overrides: LexiconOverride[]): Map<string, LexiconOverride> {
  return new Map(overrides.map((o) => [overrideKey(o.statId, o.textEn), o]))
}

/** 把用户校准叠加到词库行（搜索建议与显示共用此结果） */
export function applyOverrides(rows: StatRow[], map: Map<string, LexiconOverride>): StatRow[] {
  if (map.size === 0) return rows
  return rows.map((r) => {
    const o = map.get(overrideKey(r[0], r[2]))
    if (!o) return r
    return [r[0], r[1], r[2], o.tw ?? r[3], o.cn ?? r[4]] as StatRow
  })
}

/**
 * 行状态分类：
 * conflict   — 有校准，且内置繁中相对校准基线发生了变化（词库升级引入）
 * calibrated — 有校准
 * missing    — 无校准且内置繁中缺失
 * covered    — 内置繁中已有
 */
export function classifyRow(row: StatRow, map: Map<string, LexiconOverride>): RowState {
  const o = map.get(overrideKey(row[0], row[2]))
  if (o) {
    if (row[3] !== null && row[3] !== o.baseTw) return 'conflict'
    return 'calibrated'
  }
  return row[3] === null ? 'missing' : 'covered'
}
