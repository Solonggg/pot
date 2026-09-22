/**
 * 做装求解内核 T1 —— 模板化建图。
 *
 * 语义与 mdp/solve.ts 的 BFS 建图完全一致（同样的 enumerateActions / transition，同样的
 * rawCache/chaosAddCache 每状态重建、prob>1e-12 过滤、支配剪除、缺价剔除），只换数据布局：
 * - 状态：packState 整数 → 开放寻址表 → 稠密 id，不保留 AbstractState；
 * - 转移：转成 [(差向量 id, 概率)] 列表后 hash-cons 成模板，(状态, 动作) 只存模板 id；
 * - 动作：维度打包进 Int32 actCode，输出阶段再解码成 MdpAction，不保留动作对象。
 *
 * 模板键复用（keyReuse）：每个 kind 的 transitions 只读状态的一部分字段，
 * 「动作编码 + 这些字段」相同则分布必然相同，命中即跳过 transition() 与成本计算。
 * 建图写成生成器：每 64 个状态、收尾每 65536 条目让出一次，同步版 buildGraph 是它的 runSync 包装。
 * author: wangjie
 */
import { isGoal, packState, toAbstract } from '../mdp/state'
import { enumerateActions, type MdpAction, type MdpActionKind } from '../mdp/actions'
import { mdpCostItems } from '../mdp/cost'
import { transition } from '../mdp/step'
import { lowThreshold, type MdpContext } from '../mdp/transition'
import { bonesForBase } from '../catalog'
import type { CraftRouteInput, TargetAffixSpec } from '../types'
import {
  decodeState, encodeDiff, F_RARITY, F_SERLE, F_HIT0,
  fieldsToAbstract, makeLayout, PackedTable, type StateLayout,
} from './states'
import { TemplateStore } from './templates'
import { progress, runSync, type Task } from './runner'

/** 建图每处理这么多状态让出一次（6T1 实测 ≈3.2ms） */
const BUILD_CHUNK = 64
/** 建图收尾（编码字典、定长化）每这么多条目让出一次 */
const SEAL_CHUNK = 65536

const PAGE_BITS = 16
const PAGE_SIZE = 1 << PAGE_BITS
const PAGE_MASK = PAGE_SIZE - 1

class PagedI32 {
  pages: Int32Array[] = []
  len = 0
  push(v: number): void {
    if ((this.len >>> PAGE_BITS) >= this.pages.length) this.pages.push(new Int32Array(PAGE_SIZE))
    this.pages[this.len >>> PAGE_BITS][this.len & PAGE_MASK] = v
    this.len++
  }
  get(i: number): number { return this.pages[i >>> PAGE_BITS][i & PAGE_MASK] }
  set(i: number, v: number): void { this.pages[i >>> PAGE_BITS][i & PAGE_MASK] = v }
  byteLength(): number { return this.pages.length * PAGE_SIZE * 4 }
  release(): void { this.pages = [] }
}

class PagedF32 {
  pages: Float32Array[] = []
  len = 0
  push(v: number): void {
    if ((this.len >>> PAGE_BITS) >= this.pages.length) this.pages.push(new Float32Array(PAGE_SIZE))
    this.pages[this.len >>> PAGE_BITS][this.len & PAGE_MASK] = v
    this.len++
  }
  get(i: number): number { return this.pages[i >>> PAGE_BITS][i & PAGE_MASK] }
  set(i: number, v: number): void { this.pages[i >>> PAGE_BITS][i & PAGE_MASK] = v }
  byteLength(): number { return this.pages.length * PAGE_SIZE * 4 }
  release(): void { this.pages = [] }
}

/** 32 位整数的置位个数 */
function popcount(x: number): number {
  let v = x - ((x >>> 1) & 0x55555555)
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
  v = (v + (v >>> 4)) & 0x0f0f0f0f
  return Math.imul(v, 0x01010101) >>> 24
}

/** 每块位图的字数（512 个动作一块） */
const RANK_WORDS = 16

/**
 * 预知轮数的稀疏存储：位图标记哪些动作是 lock 变体，值按 lock 动作顺序紧凑存 Float32，
 * 每 512 个动作一个前缀计数，取值时数块内位图得到紧凑下标。非 lock 动作恒为 0。
 */
class LockTries {
  private bits: Uint32Array
  private prefix: Int32Array
  private vals: Float32Array
  count = 0

  constructor(src: PagedF32, n: number) {
    const words = (n + 31) >>> 5
    this.bits = new Uint32Array(words)
    this.prefix = new Int32Array(((words + RANK_WORDS - 1) / RANK_WORDS | 0) + 1)
    let c = 0
    for (let i = 0; i < n; i++) {
      if (src.get(i) !== 0) { this.bits[i >>> 5] |= 1 << (i & 31); c++ }
    }
    this.count = c
    this.vals = new Float32Array(c)
    let w = 0
    for (let i = 0; i < n; i++) {
      const v = src.get(i)
      if (v !== 0) this.vals[w++] = v
    }
    let acc = 0
    for (let b = 0; b * RANK_WORDS < words; b++) {
      this.prefix[b] = acc
      for (let t = b * RANK_WORDS; t < Math.min(words, (b + 1) * RANK_WORDS); t++) acc += popcount(this.bits[t])
    }
    this.prefix[this.prefix.length - 1] = acc
  }

  at(i: number): number {
    const w = i >>> 5
    const bit = 1 << (i & 31)
    if ((this.bits[w] & bit) === 0) return 0
    const b = (w / RANK_WORDS) | 0
    let r = this.prefix[b]
    for (let t = b * RANK_WORDS; t < w; t++) r += popcount(this.bits[t])
    r += popcount(this.bits[w] & (bit - 1))
    return this.vals[r]
  }

  byteLength(): number { return this.bits.byteLength + this.prefix.byteLength + this.vals.byteLength }
}

/** 动作编码的 kind 序号（与 MdpActionKind 联合序一致） */
const KINDS: MdpActionKind[] = [
  'transmute', 'alchemy', 'augment', 'regal', 'exalt', 'chaos', 'annul',
  'essence', 'perfect-essence', 'desecrate', 'socket', 'fracture', 'serle', 'astrid',
]
const KIND_N: Record<string, number> = {}
KINDS.forEach((k, i) => { KIND_N[k] = i })

const GEN_N: Record<string, number> = { prefix: 1, suffix: 2 }
const GEN_OF = [undefined, 'prefix', 'suffix'] as const
const REMOVAL_N: Record<string, number> = { prefix: 1, suffix: 2, whittle: 3 }
const REMOVAL_OF = [undefined, 'prefix', 'suffix', 'whittle'] as const

const FLOOR_RADIX = 128

/**
 * 每个 kind 的 transitions 读到的状态字段（模板键用）：
 * 0=无 / 1=命中位 / 2=稀有度+命中位 / 3=命中位+填充四计数 / 4=Serle+命中位+填充 / 5=稀有度+Serle+命中位+填充。
 * 依据：transitions 里只出现 slotUsage(命中位+填充)、sideCap(Serle)、poolAgg(命中位)、
 * deleteDistribution/whittleDelete(命中位+填充)、removeOneFill(填充)、asRare/asMagic(稀有度)；
 * 其余字段（腐化/工艺数/Astrid/亵渎槽/分裂槽）只被 enumerate 门控，不进分布。
 */
const MASK_OF_KIND: Record<MdpActionKind, number> = {
  transmute: 5, alchemy: 5, regal: 5,
  augment: 4, exalt: 4, chaos: 4,
  annul: 3, 'perfect-essence': 3, fracture: 3,
  essence: 2,
  desecrate: 1, socket: 1,
  serle: 0, astrid: 0,
}
const MASK_COUNT = 6

/** 掩码 id → 参与键的字段下标 */
function maskFields(layout: StateLayout): Int32Array[] {
  const T = layout.targetCount
  const hits: number[] = []
  for (let i = 0; i < T; i++) hits.push(F_HIT0 + i)
  const fills = [layout.fillBase, layout.fillBase + 1, layout.fillBase + 2, layout.fillBase + 3]
  return [
    Int32Array.from([]),
    Int32Array.from(hits),
    Int32Array.from([F_RARITY, ...hits]),
    Int32Array.from([...hits, ...fills]),
    Int32Array.from([F_SERLE, ...hits, ...fills]),
    Int32Array.from([F_RARITY, F_SERLE, ...hits, ...fills]),
  ]
}

/**
 * 模板键缓存：键 =(动作编码, 掩码后的 packed)，值 =(模板 id / -1 表示该动作应跳过, 成本, lockTries)。
 * 容量固定（建图期临时结构，必须有内存上界）：装满后不再收新键，已有键继续命中。
 */
class KeyCache {
  private slots: Int32Array
  private mask: number
  private keyA: Int32Array
  private keyB: Float64Array
  tpl: Int32Array
  cost: Float64Array
  lock: Float32Array
  readonly capacity: number
  private released = false
  size = 0
  hits = 0
  misses = 0

  constructor(capacity: number) {
    let cap = 1024
    while (cap < capacity) cap *= 2
    this.capacity = cap
    this.slots = new Int32Array(cap * 2).fill(-1)
    this.mask = this.slots.length - 1
    this.keyA = new Int32Array(cap)
    this.keyB = new Float64Array(cap)
    this.tpl = new Int32Array(cap)
    this.cost = new Float64Array(cap)
    this.lock = new Float32Array(cap)
  }

  private hash(a: number, b: number): number {
    const lo = b % 4294967296
    let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(lo | 0, 0x85ebca77) ^ Math.imul(((b - lo) / 4294967296) | 0, 0xc2b2ae35)
    h ^= h >>> 15
    h = Math.imul(h, 0x2545f491)
    h ^= h >>> 13
    return h
  }

  /** 命中返回条目下标，未命中返回 -1 */
  lookup(a: number, b: number): number {
    if (this.released) throw new Error('mdp2: 模板键缓存已释放，不能再查表')
    let i = this.hash(a, b) & this.mask
    for (;;) {
      const e = this.slots[i]
      if (e < 0) { this.misses++; return -1 }
      if (this.keyA[e] === a && this.keyB[e] === b) { this.hits++; return e }
      i = (i + 1) & this.mask
    }
  }

  put(a: number, b: number, tpl: number, cost: number, lock: number): void {
    if (this.released) throw new Error('mdp2: 模板键缓存已释放，不能再写入')
    if (this.size >= this.capacity) return
    let i = this.hash(a, b) & this.mask
    while (this.slots[i] >= 0) i = (i + 1) & this.mask
    const e = this.size++
    this.keyA[e] = a
    this.keyB[e] = b
    this.tpl[e] = tpl
    this.cost[e] = cost
    this.lock[e] = lock
    this.slots[i] = e
  }

  byteLength(): number {
    return this.slots.byteLength + this.keyA.byteLength + this.keyB.byteLength + this.tpl.byteLength + this.cost.byteLength + this.lock.byteLength
  }

  /** 建图结束后释放（只在建图期有用）；释放后 lookup/put 直接抛错 */
  release(): void {
    this.released = true
    this.slots = new Int32Array(0)
    this.keyA = new Int32Array(0)
    this.keyB = new Float64Array(0)
    this.tpl = new Int32Array(0)
    this.cost = new Float64Array(0)
    this.lock = new Float32Array(0)
  }
}

export interface BuildOptions {
  costOf?: (a: MdpAction) => number
  homogenisingOk?: boolean
  disabled?: string[]
  /** 模板键复用（默认开启；关掉即逐 (状态,动作) 调 transition） */
  keyReuse?: boolean
  /**
   * 模板键缓存条目上限（建图期临时结构，建图结束即释放）。
   * 默认 2^19 条 ≈ 18MB 临时内存：6 目标 Warstaff 实测键数超过这个容量，装满后新键静默丢弃，
   * 这些 (状态,动作) 改走 transition() 重算，只让建图变慢，结果不受影响。
   */
  keyCacheSize?: number
  stateCap?: number
}

/**
 * 键复用护栏的抽样节奏：可复核命中（缓存里有模板的那些）每 64 次抽 1 次重算对拍，
 * 另外每个 kind 的前 16 次可复核命中全部复核。
 * 这是运行期抽样告警，完整保证来自单测里键复用开/关的全量对拍。
 */
const VERIFY_EVERY = 64
const VERIFY_FIRST = 16

export interface GraphStats {
  buildMs: number
  states: number
  actions: number
  branches: number
  templates: number
  templateBranches: number
  diffVectors: number
  transitionCalls: number
  keyHits: number
  /** 可复核的键命中数（缓存里有模板的那些） */
  keyVerifiableHits: number
  /** 键复用抽样复核次数 */
  keyVerifies: number
  keyCacheEntries: number
  keyCacheCapacity: number
  /** 支配剪除掉的动作成员总数（存进溢出表，候选打法禁用代表动作时回退用） */
  dominatedMembers: number
  bytes: Record<string, number>
}

/**
 * 被支配动作成员的溢出表：owner 按动作下标升序，同一 owner 的成员相邻。
 * 成本不存，由调用方拿 (编码, 预知轮数) 用同一个 costOf 重算。
 */
export interface DominatedTable {
  count: number
  /** 代表动作在图里的下标 */
  owner: Int32Array
  /** 被支配成员的动作编码 */
  codeAt(k: number): number
  /** 被支配成员的预知期望轮数（非预知动作为 0） */
  triesAt(k: number): number
}

export interface MdpGraph {
  layout: StateLayout
  targets: TargetAffixSpec[]
  startId: number
  stateCount: number
  /** 已处理（有动作区间）的状态数；截断时小于 stateCount */
  processed: number
  truncated: boolean
  /** 状态 id → packed */
  packed: Float64Array
  states: PackedTable
  /** 状态 → 动作区间，长度 stateCount+1 */
  actStart: Int32Array
  actionCount: number
  templates: TemplateStore
  /** 差向量 id → packed 偏移 */
  diffDeltaOf: Float64Array
  /** 差向量 id → 差向量编码 */
  diffCodeOf: Float64Array
  diffCount: number
  actTplAt(i: number): number
  actCostAt(i: number): number
  actCodeAt(i: number): number
  actLockTriesAt(i: number): number
  dominated: DominatedTable
  /** 把某个动作条目换成同分布的被支配成员（候选打法禁用代表动作时用） */
  substitute(actionIdx: number, code: number, cost: number, tries: number): void
  /** 撤销全部替换，恢复建图时的代表动作 */
  restoreSubstitutions(): void
  stats: GraphStats
}

/** 动作的操作次数（与 mdp/solve.ts unitCostOf 同规则）：普通 1，预知变体 = 期望预知轮数 */
export const unitCostOf = (a: MdpAction): number => (a.lock ? Math.max(1, a.lockTries ?? 1) : 1)

/** MdpAction → Int32 编码（kind/gen/minFloor/greater/homogenising/removal/annulCount/lock/echoes/目标序号） */
export function encodeAction(a: MdpAction, targetIdx: Map<string, number>, targetCount: number): number {
  const floor = a.minFloor ?? 0
  if (floor < 0 || floor >= FLOOR_RADIX) throw new Error(`mdp2: minFloor ${floor} 超出编码范围`)
  let c = KIND_N[a.kind]
  c = c * 3 + (a.gen ? GEN_N[a.gen] : 0)
  c = c * FLOOR_RADIX + floor
  c = c * 2 + (a.greater ? 1 : 0)
  c = c * 2 + (a.homogenising ? 1 : 0)
  c = c * 4 + (a.removal ? REMOVAL_N[a.removal] : 0)
  c = c * 2 + (a.annulCount === 2 ? 1 : 0)
  c = c * 2 + (a.lock ? 1 : 0)
  c = c * 2 + (a.echoes ? 1 : 0)
  c = c * (targetCount + 1) + (a.targetId != null ? (targetIdx.get(a.targetId) ?? -1) + 1 : 0)
  return c
}

/** 动作编码 → MdpAction（label 按各 behavior 的原规则重建；lockTries 由调用方按需回填） */
export function decodeActionCode(code: number, targets: TargetAffixSpec[]): MdpAction {
  const T = targets.length
  let c = code
  const ti = c % (T + 1); c = (c - ti) / (T + 1)
  const echoes = c % 2 === 1; c = (c - (c % 2)) / 2
  const lock = c % 2 === 1; c = (c - (c % 2)) / 2
  const annul2 = c % 2 === 1; c = (c - (c % 2)) / 2
  const rem = c % 4; c = (c - rem) / 4
  const homo = c % 2 === 1; c = (c - (c % 2)) / 2
  const greater = c % 2 === 1; c = (c - (c % 2)) / 2
  const floor = c % FLOOR_RADIX; c = (c - floor) / FLOOR_RADIX
  const gen = c % 3; c = (c - gen) / 3
  const kind = KINDS[c]
  const removal = REMOVAL_OF[rem]
  const genName = GEN_OF[gen]
  const a: MdpAction = { kind, label: '' }
  if (genName) a.gen = genName
  if (ti > 0) a.targetId = targets[ti - 1].targetId
  if (floor) a.minFloor = floor
  if (greater) a.greater = true
  if (homo) a.homogenising = true
  if (removal) a.removal = removal
  if (annul2) a.annulCount = 2
  if (lock) a.lock = true
  if (echoes) a.echoes = true
  a.label = labelOf(kind, { floor, greater, homo, removal, lock, echoes, gen: genName, annul2 })
  return a
}

interface LabelParts {
  floor: number
  greater: boolean
  homo: boolean
  removal: 'prefix' | 'suffix' | 'whittle' | undefined
  lock: boolean
  echoes: boolean
  gen: 'prefix' | 'suffix' | undefined
  annul2: boolean
}

function labelOf(kind: MdpActionKind, p: LabelParts): string {
  switch (kind) {
    case 'transmute': return '蜕变石'
    case 'augment': return '增幅石'
    case 'regal': return '富豪石'
    case 'alchemy': return '点金石'
    case 'essence': return '精髓'
    case 'perfect-essence': return '完美精髓'
    case 'socket': return '符文/魂核'
    case 'serle': return '瑟雷的凯旋(+1后缀)'
    case 'astrid': return '阿斯垂德的创造(工艺+1)'
    case 'fracture': return '分裂石' + (p.lock ? '·预知' : '')
    case 'exalt': return '崇高石' + (p.floor ? '·高阶' : '') + (p.greater ? '·盛大' : '') + (p.homo ? '·同化' : '') + (p.lock ? '·预知' : '')
    case 'chaos': return '混沌石' + (p.removal === 'whittle' ? '·削切' : p.removal ? '·抹除' : '') + (p.floor ? '·高阶' : '') + (p.lock ? '·预知' : '')
    case 'annul': return '湮灭石' + (p.gen ? '·废止' : '') + (p.annul2 ? '·大幅' : '')
    case 'desecrate': return '遗骨亵渎' + (p.floor ? '·古老' : '') + (p.echoes ? '·回响' : '')
  }
}

/** 建图（语义等价 mdp/solve.ts 的 BFS 阶段），同步版 */
export function buildGraph(input: CraftRouteInput, opts: BuildOptions = {}): MdpGraph {
  return runSync(buildGraphTask(input, opts))
}

/** 建图任务：每处理 BUILD_CHUNK 个状态让出一次 */
export function* buildGraphTask(input: CraftRouteInput, opts: BuildOptions = {}): Task<MdpGraph> {
  const tStart = Date.now()
  const targets = input.targets
  const T = targets.length
  const layout = makeLayout(T)
  const NF = layout.fieldCount
  const costOf = opts.costOf ?? unitCostOf
  const keyReuse = opts.keyReuse !== false
  const stateCap = opts.stateCap ?? 200000
  const lowThr = typeof process !== 'undefined' && process.env?.MDP_NO_TIER ? 0 : lowThreshold(targets, input.pools)
  const boneFloors = bonesForBase(input.state.baseCode).map((v) => v.floor)
  const ctx: MdpContext = {
    targets, pools: input.pools, itemLevel: input.state.itemLevel,
    homogenisingOk: opts.homogenisingOk, lowThr, aggCache: new Map(),
  }
  const disabledSet = new Set(opts.disabled ?? [])
  const targetIdx = new Map<string, number>()
  targets.forEach((t, i) => targetIdx.set(t.targetId, i))

  const states = new PackedTable(1 << 12)
  const diffs = new PackedTable(1 << 10) // 键 = packed 偏移
  let diffCodeOf = new Float64Array(1024)
  const templates = new TemplateStore()
  const cache = new KeyCache(keyReuse ? (opts.keyCacheSize ?? 1 << 19) : 1024)
  const masks = maskFields(layout)
  const maskedPacked = new Float64Array(MASK_COUNT)

  const actTpl = new PagedI32()
  const actCost = new PagedF32()
  const actCode = new PagedI32()
  const actLock = new PagedF32()
  let actStartArr = new Int32Array(1 << 12)
  let nProcessed = 0

  // 被支配成员的溢出表：多数桶只有代表一个成员，这里只收被剪掉的那些，按状态收尾时按代表下标升序落盘
  const domOwnerP = new PagedI32()
  const domCodeP = new PagedI32()
  const domTriesP = new PagedF32()
  let domHead = new Int32Array(64)
  let domNext = new Int32Array(256)
  let domCodeScr = new Int32Array(256)
  let domTriesScr = new Float32Array(256)
  let domLen = 0
  /** 把一个被支配成员挂到代表条目 e 的链上 */
  const pushDominated = (e: number, code: number, tries: number): void => {
    if (domLen >= domNext.length) {
      const cap = domNext.length * 2
      const nn = new Int32Array(cap); nn.set(domNext); domNext = nn
      const nc = new Int32Array(cap); nc.set(domCodeScr); domCodeScr = nc
      const nt = new Float32Array(cap); nt.set(domTriesScr); domTriesScr = nt
    }
    domNext[domLen] = domHead[e]
    domCodeScr[domLen] = code
    domTriesScr[domLen] = tries
    domHead[e] = domLen++
  }

  const fields = new Int32Array(NF)
  const dstFields = new Int32Array(NF)
  let scrDi = new Int32Array(64)
  let scrP = new Float64Array(64)
  let vfDi = new Int32Array(64)
  let vfP = new Float64Array(64)
  let keyVerifies = 0
  let keyVerifiableHits = 0
  const kindHits = new Int32Array(KINDS.length)

  /**
   * 键复用护栏：重算一次 transition，与缓存条目逐项比对（差向量 id 序列、概率相对差 ≤1e-11、
   * 成本与预知轮数）。对不上说明该 kind 的模板键少读了影响分布的状态字段，立即抛错。
   */
  const verifyHit = (s: ReturnType<typeof fieldsToAbstract>, action: MdpAction, ce: number, tid: number, packed: number): void => {
    keyVerifies++
    const bad = (why: string): never => {
      throw new Error(`mdp2: 模板键复用复核失败（${why}）kind=${action.kind} label=${action.label} 状态packed=${packed} 掩码=${MASK_OF_KIND[action.kind]}`)
    }
    const raw = transition(s, action, ctx)
    let m = 0
    for (let k = 0; k < raw.length; k++) {
      const p = raw[k].prob
      if (!(p > 1e-12)) continue
      const di = diffs.find(packState(raw[k].next) - packed)
      if (di < 0) bad('出现模板里没有的后继')
      if (m + 1 > vfDi.length) {
        const nd = new Int32Array(vfDi.length * 2); nd.set(vfDi); vfDi = nd
        const np = new Float64Array(vfP.length * 2); np.set(vfP); vfP = np
      }
      let j = m
      while (j > 0 && vfDi[j - 1] > di) { vfDi[j] = vfDi[j - 1]; vfP[j] = vfP[j - 1]; j-- }
      vfDi[j] = di
      vfP[j] = p
      m++
    }
    const n = templates.count(tid)
    if (n !== m) bad(`分支数 模板=${n} 重算=${m}`)
    const b0 = templates.start(tid)
    for (let k = 0; k < n; k++) {
      if (templates.diffAt(b0 + k) !== vfDi[k]) bad(`第 ${k} 条差向量 模板=${templates.diffAt(b0 + k)} 重算=${vfDi[k]}`)
      const a = templates.probAt(b0 + k)
      const b = vfP[k]
      if (a !== b && Math.abs(a - b) > 1e-11 * Math.max(Math.abs(a), Math.abs(b))) bad(`第 ${k} 条概率 模板=${a} 重算=${b}`)
    }
    const c0 = cache.cost[ce]
    const c1 = costOf(action)
    if (c0 !== c1 && Math.abs(c0 - c1) > 1e-11 * Math.max(Math.abs(c0), Math.abs(c1))) bad(`成本 缓存=${c0} 重算=${c1}`)
    const k0 = cache.lock[ce]
    const k1 = Math.fround(action.lockTries ?? 0)
    if (k0 !== k1) bad(`预知轮数 缓存=${k0} 重算=${k1}`)
  }

  const start = toAbstract(input.state, targets, lowThr)
  const startId = states.intern(packState(start))
  let qHead = 0
  let truncated = false
  let transitionCalls = 0
  let branches = 0

  let sinceYield = 0
  while (qHead < states.size) {
    if (states.size > stateCap) { truncated = true; break }
    if (sinceYield >= BUILD_CHUNK) { sinceYield = 0; yield progress('build', nProcessed, 0) }
    sinceYield++
    const id = qHead++
    const packed = states.keys[id]
    if (nProcessed + 2 > actStartArr.length) {
      const na = new Int32Array(actStartArr.length * 2)
      na.set(actStartArr)
      actStartArr = na
    }
    actStartArr[nProcessed] = actTpl.len
    nProcessed++
    decodeState(layout, packed, fields)
    const s = fieldsToAbstract(layout, fields)
    if (isGoal(s)) continue
    ctx.rawCache = new Map()
    ctx.chaosAddCache = new Map()
    for (let m = 0; m < MASK_COUNT; m++) {
      const mf = masks[m]
      let acc = 0
      for (let k = 0; k < mf.length; k++) acc += fields[mf[k]] * layout.place[mf[k]]
      maskedPacked[m] = acc
    }
    // 支配剪除（无损，与旧建图同规则）：同状态下分布完全相同的动作变体只保留成本最低者，
    // 被剪掉的成员记进溢出表，候选打法禁用代表动作时回退到同分布的次便宜成员
    const buckets = new Map<number, number[]>()
    const entryTpl: number[] = []
    const entryCost: number[] = []
    const entryAct: number[] = []
    domLen = 0
    for (const action of enumerateActions(s, targets, input.pools, ctx.homogenisingOk, boneFloors)) {
      const code = encodeAction(action, targetIdx, T)
      const mk = MASK_OF_KIND[action.kind]
      const ce = keyReuse ? cache.lookup(code, maskedPacked[mk]) : -1
      let tid = -1
      let cost = 0
      let tries = 0
      let n = 0
      if (ce >= 0) {
        tid = cache.tpl[ce]
        if (tid < 0) continue // 该动作在这类状态下无转移 / 被禁用 / 缺价
        cost = cache.cost[ce]
        tries = cache.lock[ce]
        n = templates.count(tid)
        if (n > scrDi.length) { scrDi = new Int32Array(n * 2); scrP = new Float64Array(n * 2) }
        const b0 = templates.start(tid)
        for (let k = 0; k < n; k++) {
          const di = templates.diffAt(b0 + k)
          scrDi[k] = di
          scrP[k] = templates.probAt(b0 + k)
          states.intern(packed + diffs.keys[di])
        }
        // 只对可复核命中计数：每 64 次抽 1 次，外加每个 kind 的前 16 次全查
        keyVerifiableHits++
        const kn = KIND_N[action.kind]
        kindHits[kn]++
        if (kindHits[kn] <= VERIFY_FIRST || keyVerifiableHits % VERIFY_EVERY === 0) verifyHit(s, action, ce, tid, packed)
      } else {
        transitionCalls++
        const raw = transition(s, action, ctx)
        let keep = 0
        for (let k = 0; k < raw.length; k++) if (raw[k].prob > 1e-12) keep++
        if (keep === 0) { if (keyReuse) cache.put(code, maskedPacked[mk], -1, 0, 0); continue }
        // 禁用剔除在支配去重之前（lockTries 已由 transition 回填，成本清单拿到准确期望轮数）
        if (disabledSet.size && mdpCostItems(action, targets, input.pools, input.state.baseCode).some((it) => disabledSet.has(it.currency))) {
          if (keyReuse) cache.put(code, maskedPacked[mk], -1, 0, 0)
          continue
        }
        cost = costOf(action)
        if (!Number.isFinite(cost)) { if (keyReuse) cache.put(code, maskedPacked[mk], -1, 0, 0); continue }
        tries = action.lockTries ?? 0
        if (keep > scrDi.length) { scrDi = new Int32Array(keep * 2); scrP = new Float64Array(keep * 2) }
        for (let k = 0; k < raw.length; k++) {
          const p = raw[k].prob
          if (!(p > 1e-12)) continue
          const pn = packState(raw[k].next)
          const delta = pn - packed
          let di = diffs.find(delta)
          if (di < 0) {
            di = diffs.intern(delta)
            if (di >= diffCodeOf.length) {
              const nd = new Float64Array(diffCodeOf.length * 2)
              nd.set(diffCodeOf)
              diffCodeOf = nd
            }
            decodeState(layout, pn, dstFields)
            diffCodeOf[di] = encodeDiff(layout, fields, dstFields)
          }
          states.intern(pn)
          let j = n
          while (j > 0 && scrDi[j - 1] > di) { scrDi[j] = scrDi[j - 1]; scrP[j] = scrP[j - 1]; j-- }
          scrDi[j] = di
          scrP[j] = p
          n++
        }
        tid = templates.intern(scrDi, scrP, n)
        if (keyReuse) cache.put(code, maskedPacked[mk], tid, cost, tries)
      }
      let h = Math.imul(n, 2654435761)
      for (let k = 0; k < n; k++) h = Math.imul(h ^ scrDi[k], 2654435761)
      let dup = -1
      const bucket = buckets.get(h)
      if (bucket) {
        outer: for (let bi = 0; bi < bucket.length; bi++) {
          const cand = bucket[bi]
          const ct = entryTpl[cand]
          if (templates.count(ct) !== n) continue
          const b0 = templates.start(ct)
          for (let k = 0; k < n; k++) {
            if (templates.diffAt(b0 + k) !== scrDi[k]) continue outer
            const a = templates.probAt(b0 + k)
            const b = scrP[k]
            if (a !== b && Math.abs(a - b) > 1e-11 * Math.max(Math.abs(a), Math.abs(b))) continue outer
          }
          dup = cand
          break
        }
      }
      if (dup >= 0) {
        const ai = entryAct[dup]
        if (cost < entryCost[dup]) {
          pushDominated(dup, actCode.get(ai), actLock.get(ai))
          entryCost[dup] = cost
          entryTpl[dup] = tid
          actTpl.set(ai, tid)
          actCost.set(ai, cost)
          actCode.set(ai, code)
          actLock.set(ai, tries)
        } else {
          pushDominated(dup, code, tries)
        }
        continue
      }
      let b = buckets.get(h)
      if (!b) { b = []; buckets.set(h, b) }
      const e = entryTpl.length
      if (e >= domHead.length) { const nh = new Int32Array(domHead.length * 2); nh.set(domHead); domHead = nh }
      domHead[e] = -1
      b.push(e)
      entryAct.push(actTpl.len)
      entryTpl.push(tid)
      entryCost.push(cost)
      actTpl.push(tid)
      actCost.push(cost)
      actCode.push(code)
      actLock.push(tries)
      branches += n
    }
    // 按代表下标升序落盘（entryAct 随条目序递增），溢出表全局有序，候选掩码可一次顺扫
    for (let e = 0; e < entryAct.length; e++) {
      for (let k = domHead[e]; k >= 0; k = domNext[k]) {
        domOwnerP.push(entryAct[e])
        domCodeP.push(domCodeScr[k])
        domTriesP.push(domTriesScr[k])
      }
    }
  }

  const stateCount = states.size
  const actionCount = actTpl.len
  const actStart = new Int32Array(stateCount + 1)
  for (let i = 0; i <= stateCount; i++) actStart[i] = i < nProcessed ? actStartArr[i] : actionCount
  const packed = states.keys.subarray(0, stateCount)
  const diffCount = diffs.size

  // 建图期的临时结构立刻释放，给下面的定长化腾内存
  const keyCachePeak = keyReuse ? cache.byteLength() : 0
  cache.release()
  ctx.rawCache = undefined
  ctx.chaosAddCache = undefined
  ctx.aggCache = undefined

  // 动作编码去重成字典：不同编码数 ≤65535 时只存 Uint16 字典下标。
  // 被支配成员的编码也要进字典，候选打法回退时要把它写进动作条目
  const codeDict = new PackedTable(1 << 12)
  for (let i = 0; i < actionCount; i++) {
    if (i > 0 && (i % SEAL_CHUNK) === 0) yield progress('seal', i, actionCount)
    codeDict.intern(actCode.get(i))
  }
  for (let i = 0; i < domOwnerP.len; i++) {
    if (i > 0 && (i % SEAL_CHUNK) === 0) yield progress('seal', i, domOwnerP.len)
    codeDict.intern(domCodeP.get(i))
  }
  const codeDictSize = codeDict.size
  const codeWide = codeDictSize > 65535
  const codeOf = codeWide ? new Int32Array(0) : Int32Array.from(codeDict.keys.subarray(0, codeDictSize))
  const codeArr: Int32Array | Uint16Array = codeWide ? new Int32Array(actionCount) : new Uint16Array(actionCount)
  for (let i = 0; i < actionCount; i++) {
    if (i > 0 && (i % SEAL_CHUNK) === 0) yield progress('seal', i, actionCount)
    codeArr[i] = codeWide ? actCode.get(i) : codeDict.find(actCode.get(i))
  }
  actCode.release()

  // 模板 id 同理：模板数 ≤65535 时用 Uint16
  const tplWide = templates.size > 65535
  const tplArr: Int32Array | Uint16Array = tplWide ? new Int32Array(actionCount) : new Uint16Array(actionCount)
  for (let i = 0; i < actionCount; i++) {
    if (i > 0 && (i % SEAL_CHUNK) === 0) yield progress('seal', i, actionCount)
    tplArr[i] = actTpl.get(i)
  }
  actTpl.release()

  const costArr = new Float32Array(actionCount)
  for (let i = 0; i < actionCount; i++) {
    if (i > 0 && (i % SEAL_CHUNK) === 0) yield progress('seal', i, actionCount)
    costArr[i] = actCost.get(i)
  }
  actCost.release()

  const lockTries = new LockTries(actLock, actionCount)
  actLock.release()
  templates.seal()

  // 溢出表定长化：编码同样走字典下标，预知轮数走稀疏存储（多数成员不是预知变体）
  const domCount = domOwnerP.len
  const domOwner = new Int32Array(domCount)
  const domCodeArr: Int32Array | Uint16Array = codeWide ? new Int32Array(domCount) : new Uint16Array(domCount)
  for (let i = 0; i < domCount; i++) {
    if (i > 0 && (i % SEAL_CHUNK) === 0) yield progress('seal', i, domCount)
    domOwner[i] = domOwnerP.get(i)
    domCodeArr[i] = codeWide ? domCodeP.get(i) : codeDict.find(domCodeP.get(i))
  }
  const domTries = new LockTries(domTriesP, domCount)
  const dominated: DominatedTable = {
    count: domCount,
    owner: domOwner,
    codeAt: (k: number) => (codeWide ? domCodeArr[k] : codeOf[domCodeArr[k]]),
    triesAt: (k: number) => domTries.at(k),
  }
  domOwnerP.release()
  domCodeP.release()
  domTriesP.release()
  domHead = new Int32Array(0)
  domNext = new Int32Array(0)
  domCodeScr = new Int32Array(0)
  domTriesScr = new Float32Array(0)

  // 动作条目的替换记录（候选打法禁用代表动作时回退到同分布成员），restoreSubstitutions 用它还原。
  // 按动作下标升序追加（maskOf 就是顺扫的），取预知轮数时二分查找；缓冲跨候选复用，只涨不缩
  let substAt = new Int32Array(0)
  let substCodeArr = new Int32Array(0)
  let substCostArr = new Float32Array(0)
  let substTries = new Float32Array(0)
  let substLen = 0
  const substLockAt = (i: number): number => {
    let lo = 0
    let hi = substLen - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const v = substAt[mid]
      if (v === i) return substTries[mid]
      if (v < i) lo = mid + 1
      else hi = mid - 1
    }
    return lockTries.at(i)
  }

  const tplBytes = templates.bytes()
  const bytes: Record<string, number> = {
    stateTable: states.byteLength(),
    actStart: actStart.byteLength,
    actTpl: tplArr.byteLength,
    actCost: costArr.byteLength,
    actCode: codeArr.byteLength + codeOf.byteLength,
    actLockTries: lockTries.byteLength(),
    tplPages: tplBytes.pages,
    tplIndex: tplBytes.index,
    tplHashTable: tplBytes.hashTable,
    diffDict: diffs.byteLength() + diffCodeOf.byteLength,
    dominated: domOwner.byteLength + domCodeArr.byteLength + domTries.byteLength(),
    // 建图期峰值，返回前已释放，不计入 total
    keyCachePeak,
  }
  bytes.graphCore = bytes.actStart + bytes.actTpl + bytes.actCost + bytes.actCode + bytes.actLockTries + bytes.tplPages + bytes.tplIndex + bytes.diffDict + bytes.stateTable + bytes.dominated
  bytes.total = bytes.graphCore + bytes.tplHashTable

  const stats: GraphStats = {
    buildMs: Date.now() - tStart,
    states: stateCount,
    actions: actionCount,
    branches,
    templates: templates.size,
    templateBranches: templates.branchTotal,
    diffVectors: diffCount,
    transitionCalls,
    keyHits: cache.hits,
    keyVerifiableHits,
    keyVerifies,
    dominatedMembers: domCount,
    keyCacheEntries: keyReuse ? cache.size : 0,
    keyCacheCapacity: keyReuse ? cache.capacity : 0,
    bytes,
  }
  if (typeof process !== 'undefined' && process.env?.MDP_DEBUG) {
    console.log(`[mdp2] build states=${stateCount} actions=${actionCount} branches=${branches} templates=${templates.size} tplBranches=${templates.branchTotal} diffs=${diffCount} transitionCalls=${transitionCalls} keyHits=${cache.hits} keyVerifiable=${keyVerifiableHits} keyVerifies=${keyVerifies} dominated=${domCount}(${bytes.dominated}B) codes=${codeDictSize}${codeWide ? '(Int32)' : '(Uint16)'} lockActions=${lockTries.count} buildMs=${stats.buildMs}`)
  }

  const diffDeltaOf = diffs.keys.subarray(0, diffCount)
  return {
    layout, targets, startId, stateCount, processed: nProcessed, truncated,
    packed, states, actStart, actionCount, templates,
    diffDeltaOf, diffCodeOf: diffCodeOf.subarray(0, diffCount), diffCount,
    actTplAt: (i: number) => tplArr[i],
    actCostAt: (i: number) => costArr[i],
    actCodeAt: (i: number) => (codeWide ? codeArr[i] : codeOf[codeArr[i]]),
    actLockTriesAt: (i: number) => (substLen ? substLockAt(i) : lockTries.at(i)),
    dominated,
    substitute: (i: number, code: number, cost: number, tries: number): void => {
      let slot = code
      if (!codeWide) {
        slot = codeDict.find(code)
        if (slot < 0) throw new Error(`mdp2: 替换动作的编码 ${code} 不在编码字典里`)
      }
      if (substLen && substAt[substLen - 1] >= i) throw new Error(`mdp2: 动作替换必须按下标升序，收到 ${i}`)
      if (substLen >= substAt.length) {
        const cap = substAt.length ? substAt.length * 2 : 1024
        const na = new Int32Array(cap); na.set(substAt); substAt = na
        const nc = new Int32Array(cap); nc.set(substCodeArr); substCodeArr = nc
        const no = new Float32Array(cap); no.set(substCostArr); substCostArr = no
        const nt = new Float32Array(cap); nt.set(substTries); substTries = nt
      }
      substAt[substLen] = i
      substCodeArr[substLen] = codeArr[i]
      substCostArr[substLen] = costArr[i]
      substTries[substLen] = tries
      substLen++
      codeArr[i] = slot
      costArr[i] = cost
    },
    restoreSubstitutions: (): void => {
      for (let k = substLen - 1; k >= 0; k--) {
        const i = substAt[k]
        codeArr[i] = substCodeArr[k]
        costArr[i] = substCostArr[k]
      }
      substLen = 0
    },
    stats,
  }
}

/** 后继 packed = 源 packed + 差向量偏移；再查状态表得 id */
export function nextStateId(g: MdpGraph, stateId: number, diffId: number): number {
  return g.states.find(g.packed[stateId] + g.diffDeltaOf[diffId])
}

/** 逐条遍历某 (状态, 动作) 的转移 */
export function forEachTransition(g: MdpGraph, stateId: number, actionIdx: number, cb: (nextId: number, prob: number) => void): void {
  const a = g.actStart[stateId] + actionIdx
  const t = g.actTplAt(a)
  const b0 = g.templates.start(t)
  const n = g.templates.count(t)
  const p0 = g.packed[stateId]
  for (let k = 0; k < n; k++) {
    cb(g.states.find(p0 + g.diffDeltaOf[g.templates.diffAt(b0 + k)]), g.templates.probAt(b0 + k))
  }
}

/** 批量取某 (状态, 动作) 的转移，写入调用方缓冲，返回分支数 */
export function readTransitions(g: MdpGraph, stateId: number, actionIdx: number, outNext: Int32Array, outProb: Float64Array): number {
  const a = g.actStart[stateId] + actionIdx
  const t = g.actTplAt(a)
  const b0 = g.templates.start(t)
  const n = g.templates.count(t)
  const p0 = g.packed[stateId]
  for (let k = 0; k < n; k++) {
    outNext[k] = g.states.find(p0 + g.diffDeltaOf[g.templates.diffAt(b0 + k)])
    outProb[k] = g.templates.probAt(b0 + k)
  }
  return n
}

/** 动作下标 → MdpAction（含 lockTries，供输出阶段的成本文案） */
export function decodeAction(g: MdpGraph, actionIdx: number): MdpAction {
  const a = decodeActionCode(g.actCodeAt(actionIdx), g.targets)
  if (a.lock) a.lockTries = g.actLockTriesAt(actionIdx)
  return a
}
