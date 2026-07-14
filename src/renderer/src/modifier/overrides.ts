/**
 * 用户校准应用与状态分类（纯函数，供视图与单测共用）
 *
 * 校准打通（词缀打通设计 §3）：overrideKey 已按去前缀 (hash, textEn) 匹配——
 * 对 explicit 变体的校准同步作用于 fractured/crafted 等全部前缀变体。
 * 既有 override 文件可能残留同一词缀的多条前缀变体记录（旧版按完整 statId 去重），
 * buildOverrideMap 对同键冲突取 updatedAt 最新，实现零迁移收敛。
 * author: wangjie
 */
import { overrideKey, type ModifierOverride } from '@shared/modifier'
import type { StatRow } from './match'

export type RowState = 'missing' | 'calibrated' | 'conflict' | 'covered'

export function buildOverrideMap(overrides: ModifierOverride[]): Map<string, ModifierOverride> {
  const map = new Map<string, ModifierOverride>()
  for (const o of overrides) {
    const key = overrideKey(o.statId, o.textEn)
    const prev = map.get(key)
    // 同 (hash, textEn) 多条（历史文件跨前缀重复校准）：取 updatedAt 最新
    if (!prev || o.updatedAt > prev.updatedAt) map.set(key, o)
  }
  return map
}

/** 把用户校准叠加到词库行（搜索建议与显示共用此结果） */
export function applyOverrides(rows: StatRow[], map: Map<string, ModifierOverride>): StatRow[] {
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
export function classifyRow(row: StatRow, map: Map<string, ModifierOverride>): RowState {
  const o = map.get(overrideKey(row[0], row[2]))
  if (o) {
    if (row[3] !== null && row[3] !== o.baseTw) return 'conflict'
    return 'calibrated'
  }
  return row[3] === null ? 'missing' : 'covered'
}
