/**
 * mdp2 模板化建图单测：状态表、差向量编解码往返、小规模全图对拍旧 solveMdp 建图。
 * author: wangjie
 */
import { describe, expect, it, beforeAll } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { packState } from '@shared/craft-solver/mdp/state'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import { buildGraph, decodeAction, readTransitions } from '@shared/craft-solver/mdp2/graph'
import {
  decodeDiff, decodeState, diffDelta, encodeDiff, encodeState, makeLayout, PackedTable,
} from '@shared/craft-solver/mdp2/states'
import type { CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from '@shared/craft-solver'
import { getCraftJson } from '../../../helpers/game-data'

type Row = [string, string, number, number, number, string, string | null]
type EssRow = [string, string, string, string | null, number, number]
interface CraftClassData {
  prefix: Row[]
  suffix: Row[]
  desecrated: { prefix: Row[]; suffix: Row[] }
  essence: EssRow[]
}

describe('mdp2 状态表', () => {
  it('插入/查找一致，扩容后仍能找回全部键（含负键与超 2^32 的键）', () => {
    const t = new PackedTable(16)
    const keys: number[] = []
    let x = 123456789
    for (let i = 0; i < 5000; i++) {
      x = (x * 1103515245 + 12345) % 2147483647
      const k = (i % 3 === 0 ? -1 : 1) * (x * (i % 5 === 0 ? 7919 : 1))
      keys.push(k)
      const id = t.intern(k)
      expect(t.keys[id]).toBe(k)
    }
    const ids = new Map<number, number>()
    for (const k of keys) {
      const id = t.find(k)
      expect(id).toBeGreaterThanOrEqual(0)
      const prev = ids.get(k)
      if (prev == null) ids.set(k, id)
      else expect(id).toBe(prev)
    }
    expect(t.size).toBe(ids.size)
    expect(t.find(2 ** 52 + 1)).toBe(-1)
  })
})

describe('mdp2 状态/差向量编解码', () => {
  it('packState 与 decodeState/encodeState 往返一致', () => {
    const L = makeLayout(6)
    const fields = new Int32Array(L.fieldCount)
    const back = new Int32Array(L.fieldCount)
    let seed = 7
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483647; return seed % n }
    for (let it = 0; it < 2000; it++) {
      for (let i = 0; i < L.fieldCount; i++) fields[i] = rnd(L.radix[i])
      const packed = encodeState(L, fields)
      decodeState(L, packed, back)
      expect(Array.from(back)).toEqual(Array.from(fields))
    }
  })

  it('差向量编解码往返一致，且 diffDelta = 后继 packed − 源 packed', () => {
    const L = makeLayout(6)
    const src = new Int32Array(L.fieldCount)
    const dst = new Int32Array(L.fieldCount)
    const back = new Int32Array(L.fieldCount)
    let seed = 99
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483647; return seed % n }
    for (let it = 0; it < 2000; it++) {
      for (let i = 0; i < L.fieldCount; i++) { src[i] = rnd(L.radix[i]); dst[i] = rnd(L.radix[i]) }
      const code = encodeDiff(L, src, dst)
      expect(code).toBeLessThan(L.diffSpan)
      decodeDiff(L, code, back)
      for (let i = 0; i < L.fieldCount; i++) expect(back[i]).toBe(dst[i] - src[i])
      expect(diffDelta(L, code)).toBe(encodeState(L, dst) - encodeState(L, src))
    }
  })
})

// —— 小规模全图对拍：真实 Warstaff 词缀池 + 2/3 个 T1 目标 ——
let classes: Record<string, CraftClassData> = {}
beforeAll(async () => {
  classes = ((await getCraftJson()) as unknown as { classes: Record<string, CraftClassData> }).classes
})

const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
  rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))

interface Case {
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  state: CraftItemState
}

const makeCase = (baseCode: string, specs: { gen: 'prefix' | 'suffix'; family: string; name: string }[]): Case => {
  const cls = classes[baseCode]
  if (!cls) throw new Error('missing craft class: ' + baseCode)
  const pools: CraftRoutePools = {
    normal: [...toMods(cls.prefix, 'prefix'), ...toMods(cls.suffix, 'suffix')],
    desecrated: [...toMods(cls.desecrated.prefix, 'prefix'), ...toMods(cls.desecrated.suffix, 'suffix')],
    essence: cls.essence.map((e): SolEssence => ({
      statId: e[3], family: null, gen: e[0] === 'p' ? 'prefix' : 'suffix',
      essenceName: e[1], isPerfect: e[4] === 1, removes: e[5] === 1,
    })),
    socket: [],
  }
  const targets = specs.map((sp) => {
    const row = cls[sp.gen].find((r) => r[0] === sp.family && r[1] === sp.name && r[2] === 1)
    if (!row) throw new Error('missing T1 row: ' + baseCode + ' ' + sp.gen + ' ' + sp.name)
    return {
      targetId: sp.gen + '|' + row[1] + '|' + row[0], statId: row[6] ?? row[0], family: row[0], gen: sp.gen,
      label: row[1] + ': ' + row[5], tier: { mode: 'exact', tier: 1 }, source: 'any', required: true,
    } as TargetAffixSpec
  })
  const state: CraftItemState = {
    baseCode, itemLevel: 82, rarity: 'normal', corrupted: false,
    prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
  }
  return { targets, pools, state }
}

/** 与旧 solveMdp 建图逐状态逐动作对拍（后继集合、概率、成本、动作字段与文案） */
function compareWithOld(c: Case, keyReuse: boolean): void {
  const input = { state: c.state, targets: c.targets, pools: c.pools }
  const costOf = (a: Parameters<typeof mdpCostItems>[0]): number =>
    mdpCostItems(a, c.targets, c.pools, c.state.baseCode).reduce((s, it) => s + it.count * 1.7, 0)
  const sol = solveMdp(input, { costOf, homogenisingOk: true, maxIter: 0 })
  const g = buildGraph(input, { costOf, homogenisingOk: true, keyReuse })

  const oldIdOf = new Map<number, number>()
  for (let id = 0; id < sol.nodes.length; id++) oldIdOf.set(packState(sol.nodes[id].state), id)
  const newPacked = new Set<number>()
  for (let id = 0; id < g.stateCount; id++) newPacked.add(g.packed[id])
  expect(g.stateCount).toBe(sol.nodes.length)
  expect([...oldIdOf.keys()].filter((p) => !newPacked.has(p))).toHaveLength(0)

  const outNext = new Int32Array(512)
  const outProb = new Float64Array(512)
  let comparedActions = 0
  for (let nid = 0; nid < g.stateCount; nid++) {
    const oid = oldIdOf.get(g.packed[nid])!
    const node = sol.nodes[oid]
    const na = g.actStart[nid + 1] - g.actStart[nid]
    expect(na).toBe(node.actions.length)
    for (let j = 0; j < na; j++) {
      comparedActions++
      const ai = g.actStart[nid] + j
      const n = readTransitions(g, nid, j, outNext, outProb)
      const t0 = node.transStart[j]
      const t1 = node.transStart[j + 1]
      expect(n).toBe(t1 - t0)
      const om = new Map<number, number>()
      for (let k = t0; k < t1; k++) om.set(packState(sol.nodes[node.nexts[k]].state), node.probs[k])
      for (let k = 0; k < n; k++) {
        const op = om.get(g.packed[outNext[k]])
        expect(op).toBeDefined()
        const a = op!
        const b = outProb[k]
        if (a !== b) expect(Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b))).toBeLessThanOrEqual(1e-11)
      }
      const oc = node.actions[j].cost
      const nc = g.actCostAt(ai)
      expect(Math.abs(oc - nc) / Math.max(1e-12, Math.abs(oc))).toBeLessThanOrEqual(1e-6)
      const oact = node.actions[j].action
      const nact = decodeAction(g, ai)
      expect(nact.kind).toBe(oact.kind)
      expect(nact.gen).toBe(oact.gen)
      expect(nact.targetId).toBe(oact.targetId)
      expect(nact.minFloor ?? 0).toBe(oact.minFloor ?? 0)
      expect(!!nact.greater).toBe(!!oact.greater)
      expect(!!nact.homogenising).toBe(!!oact.homogenising)
      expect(nact.removal).toBe(oact.removal)
      expect(nact.annulCount ?? 0).toBe(oact.annulCount ?? 0)
      expect(!!nact.lock).toBe(!!oact.lock)
      expect(!!nact.echoes).toBe(!!oact.echoes)
      expect(nact.label).toBe(oact.label)
    }
  }
  expect(comparedActions).toBeGreaterThan(100)
}

describe('mdp2 建图对拍旧实现（小规模真实用例）', () => {
  it('Warstaff 2 目标：状态集合/动作数/转移分布/成本一致（模板键复用开）', () => {
    compareWithOld(makeCase('Warstaff', [
      { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
    ]), true)
  })

  it('Warstaff 2 目标：关掉模板键复用同样一致', () => {
    compareWithOld(makeCase('Warstaff', [
      { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
    ]), false)
  })

  it('Warstaff 3 目标：状态集合/动作数/转移分布/成本一致', () => {
    compareWithOld(makeCase('Warstaff', [
      { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', name: 'Merciless' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
    ]), true)
  })
})
