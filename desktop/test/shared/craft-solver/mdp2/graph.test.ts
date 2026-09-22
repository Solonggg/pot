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

/**
 * 模板键复用开/关两种建图逐条对拍：同一状态（按 packed 配对）的每个动作，
 * 比较动作编码、成本与整份模板（后继 packed → 概率）。返回各 kind 的对拍动作数。
 */
function compareKeyReuse(c: Case, requireVerify = true): Map<string, number> {
  const input = { state: c.state, targets: c.targets, pools: c.pools }
  const costOf = (a: Parameters<typeof mdpCostItems>[0]): number =>
    mdpCostItems(a, c.targets, c.pools, c.state.baseCode).reduce((s, it) => s + it.count * 1.7, 0)
  const on = buildGraph(input, { costOf, homogenisingOk: true, keyReuse: true })
  const off = buildGraph(input, { costOf, homogenisingOk: true, keyReuse: false })
  if (requireVerify) expect(on.stats.keyVerifies).toBeGreaterThan(0)
  expect(off.stats.keyVerifies).toBe(0)
  expect(on.stateCount).toBe(off.stateCount)

  // 两种建图的状态发现序不同（缓存命中时按差向量序展开后继），按 packed 配对
  const offIdOf = new Map<number, number>()
  for (let id = 0; id < off.stateCount; id++) offIdOf.set(off.packed[id], id)
  const outNextA = new Int32Array(512)
  const outProbA = new Float64Array(512)
  const outNextB = new Int32Array(512)
  const outProbB = new Float64Array(512)
  const byKind = new Map<string, number>()
  for (let ia = 0; ia < on.stateCount; ia++) {
    const ib = offIdOf.get(on.packed[ia])
    expect(ib).toBeDefined()
    const na = on.actStart[ia + 1] - on.actStart[ia]
    expect(na).toBe(off.actStart[ib! + 1] - off.actStart[ib!])
    for (let j = 0; j < na; j++) {
      const aa = decodeAction(on, on.actStart[ia] + j)
      const ab = decodeAction(off, off.actStart[ib!] + j)
      expect(aa.label).toBe(ab.label)
      expect(aa.kind).toBe(ab.kind)
      expect(aa.targetId).toBe(ab.targetId)
      expect(on.actCodeAt(on.actStart[ia] + j)).toBe(off.actCodeAt(off.actStart[ib!] + j))
      const ca = on.actCostAt(on.actStart[ia] + j)
      const cb = off.actCostAt(off.actStart[ib!] + j)
      expect(Math.abs(ca - cb)).toBeLessThanOrEqual(1e-11 * Math.max(1e-12, Math.abs(cb)))
      const cntA = readTransitions(on, ia, j, outNextA, outProbA)
      const cntB = readTransitions(off, ib!, j, outNextB, outProbB)
      expect(cntA).toBe(cntB)
      const mb = new Map<number, number>()
      for (let k = 0; k < cntB; k++) mb.set(off.packed[outNextB[k]], outProbB[k])
      for (let k = 0; k < cntA; k++) {
        const pb = mb.get(on.packed[outNextA[k]])
        expect(pb).toBeDefined()
        const pa = outProbA[k]
        if (pa !== pb) expect(Math.abs(pa - pb!) / Math.max(Math.abs(pa), Math.abs(pb!))).toBeLessThanOrEqual(1e-11)
      }
      byKind.set(aa.kind, (byKind.get(aa.kind) ?? 0) + 1)
    }
  }
  return byKind
}

/**
 * 精髓/完美精髓/阿斯垂德/镶嵌这四类动作在 Warstaff 真实池的 T1 目标下枚举不到
 * （普通精髓只保出现不保 T 阶、完美精髓的词不在普通池、镶嵌要符文池），
 * 用一个小合成池把它们补上，保证每个 kind 都过一遍键复用对拍。
 */
const macroCase = (): Case => ({
  state: {
    baseCode: 'Ring', itemLevel: 82, rarity: 'normal', corrupted: false,
    prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
  },
  pools: {
    normal: [
      { statId: 'a', family: 'A', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
      { statId: 'fill', family: 'FILL', gen: 'prefix', tier: 1, ilvl: 80, weight: 900 },
      { statId: 'sf', family: 'SF', gen: 'suffix', tier: 1, ilvl: 80, weight: 500 },
    ],
    desecrated: [],
    essence: [
      { statId: 'a', family: null, gen: 'prefix', essenceName: 'Essence of A', isPerfect: false, removes: false },
      { statId: 'pe', family: null, gen: 'suffix', essenceName: 'Perfect Essence of PE', isPerfect: true, removes: true },
      { statId: 'pe2', family: null, gen: 'suffix', essenceName: 'Perfect Essence of PE2', isPerfect: true, removes: true },
    ],
    socket: [{ statId: 'rune1', name: 'Rune X' }],
  },
  targets: [
    { targetId: 't-ess', statId: 'a', family: 'A', gen: 'prefix', label: 'a', tier: { mode: 'any' }, source: 'any', required: true },
    { targetId: 't-pe', statId: 'pe', family: 'PE', gen: 'suffix', label: 'pe', tier: { mode: 'any' }, source: 'essence', required: true },
    { targetId: 't-pe2', statId: 'pe2', family: 'PE2', gen: 'suffix', label: 'pe2', tier: { mode: 'any' }, source: 'essence', required: true },
    { targetId: 't-sk', statId: 'rune1', family: 'R', gen: 'suffix', label: 'rune', tier: { mode: 'any' }, source: 'socket', required: true },
  ],
})

describe('mdp2 模板键复用护栏', () => {
  /** MdpActionKind 全集 */
  const ALL_KINDS = [
    'transmute', 'alchemy', 'augment', 'regal', 'exalt', 'chaos', 'annul',
    'essence', 'perfect-essence', 'desecrate', 'socket', 'fracture', 'serle', 'astrid',
  ]

  it('开/关键复用的全部 (状态,动作) 模板逐条一致，且每个 kind 至少覆盖一次', () => {
    const cover = new Map<string, number>()
    const merge = (m: Map<string, number>): void => {
      for (const [k, v] of m) cover.set(k, (cover.get(k) ?? 0) + v)
    }
    merge(compareKeyReuse(makeCase('Warstaff', [
      { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
    ])))
    merge(compareKeyReuse(makeCase('Warstaff', [
      { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', name: 'Merciless' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
    ])))
    merge(compareKeyReuse(macroCase(), false))
    for (const kind of ALL_KINDS) expect(`${kind}:${(cover.get(kind) ?? 0) > 0}`).toBe(`${kind}:true`)
  }, 300000)
})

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
