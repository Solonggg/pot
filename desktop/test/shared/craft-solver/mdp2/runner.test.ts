/**
 * mdp2 分块让出调度器单测：同步版与分块版逐位一致、signal 在下一个让出点抛 AbortError、
 * 时间片按 workMs 切分（算够就歇）。用合成小用例，不进重型基准。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { AbortError, runSliced, runSync, type Task } from '@shared/craft-solver/mdp2/runner'
import { solve, solveTask } from '@shared/craft-solver/mdp2/solve'
import { solveCandidates, solveCandidatesSliced } from '@shared/craft-solver/mdp2/candidates'
import type { MdpAction } from '@shared/craft-solver/mdp/actions'
import type { CraftItemState, CraftRouteInput, CraftRoutePools, SolMod, TargetAffixSpec } from '@shared/craft-solver'

const state = (o: Partial<CraftItemState> = {}): CraftItemState => ({
  baseCode: 'Ring', itemLevel: 82, rarity: 'rare', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false, ...o,
})
const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const targets: TargetAffixSpec[] = [
  { targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', label: 'x', tier: { mode: 'minimum', tier: 2 }, source: 'normal', required: true },
]
const pools: CraftRoutePools = {
  normal: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'f', family: 'F', weight: 399 })],
  desecrated: [], essence: [], socket: [],
}
const input: CraftRouteInput = { state: state(), targets, pools }
const basic = (a: MdpAction): boolean =>
  (a.kind === 'exalt' && !a.greater && !a.lock && !a.minFloor && !a.homogenising) ||
  (a.kind === 'chaos' && !a.removal && !a.lock && !a.minFloor)
const costOf = (a: MdpAction): number => (basic(a) ? 1 : 1e9)

/** 每个让出点空转 burnMs 毫秒，共 steps 个点，返回走过的点数 */
function* burn(steps: number, burnMs: number): Task<number> {
  let done = 0
  for (let i = 0; i < steps; i++) {
    const until = performance.now() + burnMs
    while (performance.now() < until) { /* 占住线程 */ }
    done++
    yield { phase: 'burn', done, total: steps, candidate: 0 }
  }
  return done
}

describe('mdp2 分块让出调度器', () => {
  it('分块版与同步版的 V、策略、轮数逐位一致', async () => {
    const a = solve(input, { costOf })
    const b = await runSliced(solveTask(input, { costOf }), { workMs: 5, restMs: 1 })
    expect(b.rounds).toBe(a.rounds)
    expect(b.converged).toBe(a.converged)
    expect(b.graph.stateCount).toBe(a.graph.stateCount)
    expect(Array.from(b.value)).toEqual(Array.from(a.value))
    expect(Array.from(b.policy)).toEqual(Array.from(a.policy))
  })

  it('候选打法：solveCandidatesSliced 与 solveCandidates 结果逐位一致', async () => {
    const opts = { homogenisingOk: true, max: 2, runs: 200, seed: 3 }
    const a = solveCandidates(input, opts)
    const b = await solveCandidatesSliced(input, { ...opts, workMs: 5, restMs: 1 })
    expect(b.candidates.length).toBe(a.candidates.length)
    b.candidates.forEach((c, i) => {
      expect(c.expectedCost).toBe(a.candidates[i].expectedCost)
      expect(c.moments.head).toEqual(a.candidates[i].moments.head)
      expect(c.explain.stages.map((s) => s.uses)).toEqual(a.candidates[i].explain.stages.map((s) => s.uses))
      expect(c.explain.stages.map((s) => s.targetLossRates)).toEqual(a.candidates[i].explain.stages.map((s) => s.targetLossRates))
    })
  })

  it('算满 workMs 就歇 restMs：墙钟按节拍放大，返回值不变', async () => {
    let ticks = 0
    const t0 = performance.now()
    // 每个让出点烧 1ms，共 40 个点：workMs=5 下约 8 片，每片歇 10ms
    const got = await runSliced(burn(40, 1), { workMs: 5, restMs: 10, onProgress: () => { ticks++ } })
    const wall = performance.now() - t0
    expect(got).toBe(40)
    expect(ticks).toBe(40)
    expect(wall).toBeGreaterThan(40 + 5 * 10)
  })

  it('signal 触发后在下一个让出点抛 AbortError，任务停在那里', async () => {
    const ctrl = new AbortController()
    let ticks = 0
    const p = runSliced(burn(1000, 1), {
      workMs: 1, restMs: 0, signal: ctrl.signal,
      onProgress: () => { ticks++; if (ticks === 3) ctrl.abort() },
    })
    await expect(p).rejects.toBeInstanceOf(AbortError)
    // 第 3 个让出点触发取消，第 4 个让出点抛出，之后不再有进度回调
    expect(ticks).toBe(3)
  })

  it('runSync 排空生成器并返回 return 值', () => {
    function* t(): Task<number> {
      let s = 0
      for (let i = 0; i < 5; i++) { s += i; yield { phase: 'x', done: i, total: 5, candidate: 0 } }
      return s
    }
    expect(runSync(t())).toBe(10)
  })
})
