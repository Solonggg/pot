import type { CraftPathCandidate, CraftStep, Method, SolverInput } from './index'
import { propagateAll } from './matrix-propagators'
import { buildInitialState, missingTargets, stateSignature, targetProximity } from './matrix-state'
import type { CraftEdge, MatrixInput, MatrixSearchOptions, SearchNode } from './matrix-types'

function sumCurrency(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...a }
  for (const k in b) out[k] = (out[k] ?? 0) + b[k]
  return out
}

function currencyCount(currency: Record<string, number>): number {
  return Object.values(currency).reduce((sum, n) => sum + n, 0)
}

function pathScore(successRate: number, currency: Record<string, number>, warnings: string[], steps: number): number {
  return (1 - successRate) * 1000 + currencyCount(currency) + warnings.length * 50 + steps * 2
}

function edgeToStep(edge: CraftEdge, order: number): CraftStep {
  return {
    order,
    method: edge.method,
    targetLabel: edge.targetLabel,
    action: edge.action,
    noteKey: edge.noteKey,
    gen: edge.gen,
    weight: edge.weight,
    quantity: edge.currency[edge.action] ?? 1,
    deterministic: edge.deterministic
  }
}

function appendFinalSteps(steps: CraftStep[], currency: Record<string, number>, itemTags?: string[]): void {
  const push = (method: Method, action: string, noteKey: string, quantity: number, cost = quantity): void => {
    steps.push({ order: steps.length + 1, method, targetLabel: '-', action, noteKey, quantity, deterministic: true })
    if (cost > 0) currency[action] = (currency[action] ?? 0) + cost
  }
  const tags = itemTags ?? []
  if (tags.includes('jewellery')) push('final', 'Catalyst', 'craftsim.note.finalCatalyst', 1, 0)
  if (tags.includes('weapon')) push('final', "Blacksmith's Whetstone", 'craftsim.note.finalQuality', 4)
  if (tags.includes('armour')) push('final', "Armourer's Scrap", 'craftsim.note.finalQuality', 4)
  push('final', 'Divine Orb', 'craftsim.note.finalDivine', 1)
}

function toCandidate(node: SearchNode, input: MatrixInput, rank: number): CraftPathCandidate {
  const steps = node.edges.map(edgeToStep)
  const currency = { ...node.currency }
  appendFinalSteps(steps, currency, input.itemTags)
  const successRate = Math.max(0, Math.min(1, node.successRate))
  return {
    rank,
    title: rank === 1 ? '推荐路径' : `候选路径 ${rank}`,
    steps,
    mustSucceed: successRate >= 0.999999 && node.warnings.length === 0,
    successRate,
    currency,
    score: pathScore(successRate, currency, node.warnings, steps.length),
    warnings: node.warnings,
    slotOverflow: false
  }
}

function blockedCandidate(input: MatrixInput): CraftPathCandidate {
  const labels = input.targets.map((t) => t.label).join('、')
  return {
    rank: 1,
    title: '不可达路径',
    steps: [],
    mustSucceed: false,
    successRate: 0,
    currency: {},
    score: 1_000_000,
    warnings: [`目标不可达：${labels || '未选择目标'}。当前词缀池、精髓、亵渎和镶嵌来源都无法完成目标。`],
    slotOverflow: false
  }
}

function compareCandidate(a: Omit<CraftPathCandidate, 'rank'>, b: Omit<CraftPathCandidate, 'rank'>): number {
  if (a.mustSucceed !== b.mustSucceed) return a.mustSucceed ? -1 : 1
  if (Math.abs(a.successRate - b.successRate) > 0.000001) return b.successRate - a.successRate
  return a.score - b.score
}

function signatureForPath(node: SearchNode): string {
  return node.edges.map((e) => `${e.method}:${e.action}:${e.targetLabel}`).join('|')
}

export function solveMatrixPaths(input: SolverInput, options: MatrixSearchOptions = {}): CraftPathCandidate[] {
  const matrixInput = input as MatrixInput
  if (!matrixInput.targets.length) return []

  const topN = options.topN ?? 3
  const maxDepth = options.maxDepth ?? 8
  const beamWidth = options.beamWidth ?? 80
  const start = buildInitialState(matrixInput)
  const startNode: SearchNode = { state: start, edges: [], successRate: 1, currency: {}, warnings: [] }
  let frontier: SearchNode[] = [startNode]
  const completed: SearchNode[] = []
  const bestByState = new Map<string, number>([[stateSignature(start), 0]])

  for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
    const nextFrontier: SearchNode[] = []
    for (const node of frontier) {
      if (missingTargets(node.state, matrixInput).length === 0) {
        completed.push(node)
        continue
      }
      const before = targetProximity(node.state, matrixInput)
      for (const edge of propagateAll(node.state, matrixInput)) {
        if (edge.chance <= 0) continue
        const after = targetProximity(edge.next, matrixInput)
        if (after > before && edge.method !== 'rng') continue
        const newNode: SearchNode = {
          state: edge.next,
          edges: [...node.edges, edge],
          successRate: node.successRate * edge.chance,
          currency: sumCurrency(node.currency, edge.currency),
          warnings: [...node.warnings, ...edge.warnings]
        }
        const sig = stateSignature(newNode.state)
        const score = pathScore(newNode.successRate, newNode.currency, newNode.warnings, newNode.edges.length)
        const prev = bestByState.get(sig)
        if (prev != null && prev <= score) continue
        bestByState.set(sig, score)
        if (missingTargets(newNode.state, matrixInput).length === 0) completed.push(newNode)
        else nextFrontier.push(newNode)
      }
    }
    frontier = nextFrontier
      .sort((a, b) =>
        targetProximity(a.state, matrixInput) - targetProximity(b.state, matrixInput) ||
        pathScore(a.successRate, a.currency, a.warnings, a.edges.length) - pathScore(b.successRate, b.currency, b.warnings, b.edges.length)
      )
      .slice(0, beamWidth)
  }

  if (!completed.length) return [blockedCandidate(matrixInput)]

  const unique = new Map<string, Omit<CraftPathCandidate, 'rank'>>()
  completed
    .map((n, i) => toCandidate(n, matrixInput, i + 1))
    .forEach((candidate) => {
      const key = signatureForPath({ state: start, edges: candidate.steps.map((s) => ({
        action: s.action,
        method: s.method,
        targetLabel: s.targetLabel,
        chance: 1,
        currency: {},
        next: start,
        deterministic: s.deterministic,
        noteKey: s.noteKey,
        warnings: [],
        reasons: []
      })), successRate: 1, currency: {}, warnings: [] })
      const { rank: _rank, ...withoutRank } = candidate
      const prev = unique.get(key)
      if (!prev || compareCandidate(withoutRank, prev) < 0) unique.set(key, withoutRank)
    })

  return [...unique.values()]
    .sort(compareCandidate)
    .slice(0, topN)
    .map((c, i) => ({ ...c, rank: i + 1, title: i === 0 ? '推荐路径' : c.title }))
}
