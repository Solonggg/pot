/**
 * 目标合法性分析：判断一组目标词缀在该基底上是否「物理可做」（与游戏一致：合法组合必可做，
 * 只是方式与概率不同）。非法时给出明确原因，合法时保证求解器能找到方法。
 * author: wangjie
 */
import type { CraftRoutePools, TargetAffixSpec } from './types'
import { modMatchesTarget, splitFamilies, tierMatches } from './state'

export interface CraftFeasibility {
  legal: boolean
  reasons: string[]
}

export function craftFeasibility(
  targets: TargetAffixSpec[],
  pools: CraftRoutePools,
  itemLevel: number,
  sideCap = 3
): CraftFeasibility {
  const reasons: string[] = []
  if (!targets.length) return { legal: false, reasons: ['未选择目标词缀'] }

  const pre = targets.filter((t) => t.gen === 'prefix')
  const suf = targets.filter((t) => t.gen === 'suffix')
  if (pre.length > sideCap) reasons.push(`前缀目标超过 ${sideCap} 条（该基底最多 ${sideCap} 前缀）`)
  if (suf.length > sideCap) reasons.push(`后缀目标超过 ${sideCap} 条（该基底最多 ${sideCap} 后缀）`)

  const seenGlobal = new Set<string>()
  for (const t of targets) {
    const fams = splitFamilies(t.family)
    if (fams.some((f) => seenGlobal.has(f))) {
      reasons.push(`${t.label}：同 family（含复合词缀子族）冲突，一件物品同 family 只能带一条`)
    }
    for (const f of fams) seenGlobal.add(f)
  }

  for (const t of targets) {
    if (t.source === 'essence') {
      if (!pools.essence.some((e) => e.statId === t.statId && e.gen === t.gen)) reasons.push(`${t.label}：精髓池中没有可保证此词缀的精髓`)
      continue
    }
    if (t.source === 'socket') {
      if (!pools.socket.some((s) => s.statId === t.statId)) reasons.push(`${t.label}：没有对应的符文/魂核可镶嵌`)
      continue
    }
    const candidates = [
      ...(t.source === 'desecrated' ? [] : pools.normal),
      ...(t.source === 'desecrated' || t.source === 'any' ? pools.desecrated : [])
    ].filter((m) => modMatchesTarget(m, t) && m.gen === t.gen)
    if (!candidates.length) { reasons.push(`${t.label}：该基底的词缀池里没有这条词缀`); continue }
    const tierOk = candidates.some((m) => tierMatches(m.tier, t.tier) && m.ilvl <= itemLevel)
    if (!tierOk) reasons.push(`${t.label}：目标 T 阶在物品等级 ${itemLevel} 下不可得，需要更高物等的基底`)
  }

  return { legal: reasons.length === 0, reasons }
}
