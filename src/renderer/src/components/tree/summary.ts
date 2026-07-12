/**
 * 已选节点词缀汇总（按文本聚合去重）：收集已分配节点的三语 stats 行，
 * 逐行 trim + 拆多行，identical 文本合并计数。供两视图右栏「已选词缀」区。
 * author: wangjie
 */
import type { TreePayload } from '@shared/trees'
import type { DisplayLang } from '../../lexicon/match'
import { triStats } from './frames'

export interface StatLine {
  text: string
  count: number
}

/** 聚合已分配节点词缀（保持首见顺序；count>1 时视图后缀 ×N）。 */
export function aggregateStats(
  payload: TreePayload,
  allocated: Iterable<string>,
  lang: DisplayLang
): StatLine[] {
  const counts = new Map<string, number>()
  const order: string[] = []
  for (const id of allocated) {
    const n = payload.nodes[id]
    if (!n) continue
    for (const raw of triStats(n.stats, lang)) {
      for (const seg of raw.split('\n')) {
        const t = seg.trim()
        if (!t) continue
        if (!counts.has(t)) {
          counts.set(t, 0)
          order.push(t)
        }
        counts.set(t, (counts.get(t) as number) + 1)
      }
    }
  }
  return order.map((text) => ({ text, count: counts.get(text) as number }))
}
