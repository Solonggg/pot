/**
 * 校准叠加后的词库（搜索建议与结果卡词条共用的单一事实源）
 *
 * 引用稳定契约：按 overrides 数组「引用」缓存结果——上次传入引用相同则返回同一 StatRow[] 引用。
 * mods.ts 的 statIndexCache 是 WeakMap<StatRow[]>，只有词库引用稳定才能跨渲染命中缓存，
 * 否则每次渲染都重建 stat 索引（8054 行）拖慢结果卡。overrides 为空时 applyOverrides 原样
 * 返回 modifier.stats，引用天然稳定。
 * author: wangjie
 */
import { useAppStore } from '../store'
import { modifier } from '../modifier'
import type { StatRow } from './match'
import { applyOverrides, buildOverrideMap } from './overrides'
import type { ModifierOverride } from '@shared/modifier'

/** 上次输入的 overrides 引用与其对应结果（模块级单缓存） */
let cacheKey: ModifierOverride[] | null = null
let cacheVal: StatRow[] = modifier.stats

/** 把用户校准叠加到内置词库；同一 overrides 引用返回同一结果引用（供 WeakMap 索引缓存命中） */
export function effectiveStatsOf(overrides: ModifierOverride[]): StatRow[] {
  if (overrides === cacheKey) return cacheVal
  cacheKey = overrides
  cacheVal = applyOverrides(modifier.stats, buildOverrideMap(overrides))
  return cacheVal
}

/** hook：订阅 store.overrides，返回叠加后的词库（引用稳定） */
export function useEffectiveStats(): StatRow[] {
  const overrides = useAppStore((s) => s.overrides)
  return effectiveStatsOf(overrides)
}
