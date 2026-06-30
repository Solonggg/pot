import type {
  CraftItemState,
  CraftRoute,
  CraftRouteInput,
  CraftRouteOptions,
  CraftRouteResult,
  CraftRouteStep
} from './types'
import { analyzeTargets, stateSignature } from './state'
import { propagateCraftActions } from './propagators'
import { expectedVisits, type MarkovStep } from './markov'

interface SearchNode {
  state: CraftItemState
  steps: CraftRouteStep[]
  successRate: number
  warnings: string[]
}

function currencyUse(steps: CraftRouteStep[]): Record<string, number> {
  // 用吸收马尔可夫链算每步期望执行次数(design §6.4 / §11.4 #1)：崇高类加词步(带 gen)失败配剥离会随机
  // 误删同侧已成型的更早加词目标 → 退回重做。无 gen 的步退化为 1/chance，与旧 Σ1/p 完全一致。
  const chain: MarkovStep[] = steps.map((step, i) => {
    const p = Math.max(step.chance, 0.000001)
    if (!step.gen) return { successProb: p }
    let prior = 0
    let last = -1
    for (let j = 0; j < i; j++) if (steps[j].gen === step.gen) { prior++; last = j }
    return prior > 0 ? { successProb: p, degradeTo: last, degradeProb: prior / (prior + 1) } : { successProb: p }
  })
  const visits = expectedVisits(chain)
  const out: Record<string, number> = {}
  steps.forEach((step, i) => {
    for (const currency of step.currencies) out[currency] = (out[currency] ?? 0) + visits[i]
  })
  return out
}

function nodeScore(node: SearchNode): number {
  return (1 - node.successRate) * 1000 + node.steps.length * 10 + node.warnings.length * 50
}

function routePreference(route: Omit<CraftRoute, 'rank'>): number {
  const actions = route.steps.map((step) => step.action)
  if (actions.includes('Fracturing Orb') && actions.includes('Chaos Orb')) return -1000
  if (actions.includes('Orb of Annulment') || actions.includes('Chaos Orb')) return -850
  if (actions.includes('Abyssal Bone')) return -700
  if (actions.includes('Fracturing Orb')) return -500
  return 0
}

export function solveCraftRoutes(input: CraftRouteInput, options: CraftRouteOptions = {}): CraftRouteResult {
  const topN = options.topN ?? 3
  const maxDepth = options.maxDepth ?? 8
  const beamWidth = options.beamWidth ?? 80
  const routes: Omit<CraftRoute, 'rank'>[] = []
  const blockedReasons = new Set<string>()

  const initialAnalysis = analyzeTargets(input.state, input.targets)
  for (const blocked of initialAnalysis.blocked) blockedReasons.add(blocked.reason)
  if (!initialAnalysis.canExpand) return { routes: [], blockedReasons: [...blockedReasons] }

  let frontier: SearchNode[] = [{ state: input.state, steps: [], successRate: 1, warnings: [] }]
  const bestSeen = new Map<string, number>()

  for (let depth = 0; depth <= maxDepth; depth++) {
    const nextFrontier: SearchNode[] = []

    for (const node of frontier) {
      const analysis = analyzeTargets(node.state, input.targets)
      for (const blocked of analysis.blocked) blockedReasons.add(blocked.reason)

      if (analysis.missing.length === 0) {
        routes.push({
          steps: node.steps,
          successRate: node.successRate,
          currency: currencyUse(node.steps),
          warnings: node.warnings
        })
        continue
      }

      if (!analysis.canExpand || depth === maxDepth) continue

      for (const edge of propagateCraftActions(node.state, input)) {
        const next: SearchNode = {
          state: edge.next,
          steps: [...node.steps, edge.step],
          successRate: node.successRate * edge.step.chance,
          warnings: [...node.warnings, ...edge.step.warnings]
        }
        const signature = stateSignature(next.state)
        const previousBest = bestSeen.get(signature)
        if (previousBest != null && previousBest > next.successRate) continue
        bestSeen.set(signature, next.successRate)
        nextFrontier.push(next)
      }
    }

    frontier = nextFrontier
      .sort((a, b) => nodeScore(a) - nodeScore(b))
      .slice(0, beamWidth)
    if (!frontier.length) break
  }

  return {
    routes: routes
      .sort((a, b) => routePreference(a) - routePreference(b) || b.successRate - a.successRate || a.steps.length - b.steps.length)
      .slice(0, topN)
      .map((route, index) => ({ ...route, rank: index + 1 })),
    blockedReasons: [...blockedReasons]
  }
}
