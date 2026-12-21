/**
 * 歪货副产物变现雷达（Collateral Win Detector）：
 * 当玩家在洗 A 装备时意外滚出其他热门 BD 争抢的核心高阶词缀组合，
 * 即时跨全库 42 套当季热门 BD 扫描并返回高价值匹配，防止误把高价歪货继续洗掉。
 *
 * author: wangjie
 */
import type { BuildsCatalog } from '../../builds/types'
import type { CraftItemState, TargetAffixSpec } from '../types'

export interface CollateralMatch {
  buildId: string
  buildTitle: string
  stageKey: 'endgame_budget' | 'endgame_bis'
  sharePct: number
  hitCount: number
  totalTargets: number
  matchedLabels: string[]
  /** 建议挂价档位标签（基于命中数与阶段） */
  tierTag: 'bis' | 'budget'
}

/**
 * 扫描当前装备状态是否命中其他热门 BD 的高价值核心词缀组合。
 * 规则：
 *   - 仅扫描同基底（baseCode 相同）的当季 BD 的 endgame_bis / endgame_budget 槽；
 *   - 单槽至少命中 3 条核心目标（或目标总数为 3 时全中），且命中词缀与玩家当前目标不完全重合；
 *   - 允许 T 阶放宽 1 档（如 BD 要求 T1，实滚 T2 也算有效高价值半成品）。
 */
export function detectCollateralWins(
  item: CraftItemState | null,
  builds: BuildsCatalog | null | undefined,
  currentTargets: readonly TargetAffixSpec[],
  lang: 'cn' | 'tw' | 'en' = 'cn'
): CollateralMatch[] {
  if (!item || !builds?.entries?.length) return []
  const itemMods = [...item.prefix, ...item.suffix]
  if (itemMods.length < 3) return []

  const curTargetKeys = new Set(currentTargets.map((t) => `${t.gen}|${t.family}`))
  const matches: CollateralMatch[] = []
  const seenBuild = new Set<string>()

  for (const entry of builds.entries) {
    if (entry.track !== 'season') continue
    const sharePct = entry.ninjaStats?.sharePct ?? 0
    const title = lang === 'en' ? entry.title.en : lang === 'tw' ? entry.title.tw : entry.title.cn

    for (const stageKey of ['endgame_bis', 'endgame_budget'] as const) {
      const stage = entry.stages.find((s) => s.stageKey === stageKey)
      if (!stage) continue
      for (const slot of stage.slots) {
        if (slot.itemKind !== 'rare_craft' || slot.baseCode !== item.baseCode || slot.craftTargets.length < 3) continue
        const matchedLabels: string[] = []
        let differentFromCurrent = 0
        for (const ct of slot.craftTargets) {
          const hit = itemMods.find(
            (m) =>
              m.gen === ct.gen &&
              (m.statId === ct.modKey || m.statId === ct.statId || m.family === ct.family) &&
              (m.tier ?? 99) <= ct.tier + 1
          )
          if (hit) {
            matchedLabels.push(lang === 'en' ? ct.labelEn : lang === 'tw' ? ct.labelTw : ct.labelCn)
            if (!curTargetKeys.has(`${ct.gen}|${ct.family}`)) differentFromCurrent++
          }
        }
        const minRequired = Math.min(3, slot.craftTargets.length)
        if (matchedLabels.length >= minRequired && differentFromCurrent >= 1) {
          const dedupKey = `${entry.id}:${slot.slot}`
          if (seenBuild.has(dedupKey)) continue
          seenBuild.add(dedupKey)
          matches.push({
            buildId: entry.id,
            buildTitle: title,
            stageKey,
            sharePct,
            hitCount: matchedLabels.length,
            totalTargets: slot.craftTargets.length,
            matchedLabels,
            tierTag: stageKey === 'endgame_bis' ? 'bis' : 'budget'
          })
        }
      }
    }
  }

  return matches
    .sort((a, b) => b.hitCount - a.hitCount || b.sharePct - a.sharePct)
    .slice(0, 3)
}
