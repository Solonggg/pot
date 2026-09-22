/**
 * 做装求解内核 T1 —— 状态表与打包字段编解码。
 *
 * 状态一律用 mdp/state.ts 的 packState 整数表示：自建开放寻址哈希表把 packed 映射到稠密 id，
 * 只保留 packed 值（Float64Array），不保留 AbstractState 对象；建图时按需在当前状态上临时构造。
 * 差向量 = 后继字段减源字段，按混合进制编成一个整数；它对应的 packed 偏移是常量，
 * 所以后继 packed = 源 packed + 偏移，不必重新打包。
 * author: wangjie
 */
import type { AbstractState, TargetHit } from '../mdp/state'

/** packState 混合进制的字段下标（顺序与 packState 的乘加顺序一致，高位在前） */
export const F_RARITY = 0
export const F_CORRUPTED = 1
export const F_CRAFTED = 2
export const F_ASTRID = 3
export const F_SERLE = 4
export const F_DESECRATED = 5
export const F_FRACTURE = 6
export const F_HIT0 = 7

const RARITY_NAME: AbstractState['rarity'][] = ['normal', 'magic', 'rare']
const HIT_NAME: TargetHit[] = ['miss', 'hit', 'hit-fractured']

/** 字段进制表：固定 7 位 + 目标位（每目标 3）+ 四个填充计数（每个 8） */
export interface StateLayout {
  targetCount: number
  /** 字段总数 = 11 + 目标数 */
  fieldCount: number
  /** 四个填充计数的起始字段下标 */
  fillBase: number
  radix: Int32Array
  /** 各字段在 packed 里的位权 */
  place: Float64Array
  /** 差向量各字段进制（= 2·(radix-1)+1） */
  diffRadix: Int32Array
  /** 差向量各字段偏移（= radix-1，把负差搬到非负） */
  diffBias: Int32Array
  /** 差向量进制乘积（必须 < 2^53） */
  diffSpan: number
}

export function makeLayout(targetCount: number): StateLayout {
  const T = targetCount
  const NF = 11 + T
  const radix = new Int32Array(NF)
  const diffRadix = new Int32Array(NF)
  const diffBias = new Int32Array(NF)
  const head = [3, 2, 4, 2, 2, 2, 2]
  for (let i = 0; i < 7; i++) {
    radix[i] = head[i]
    diffRadix[i] = head[i] * 2 - 1
    diffBias[i] = head[i] - 1
  }
  for (let i = 0; i < T; i++) { radix[F_HIT0 + i] = 3; diffRadix[F_HIT0 + i] = 5; diffBias[F_HIT0 + i] = 2 }
  for (let i = 0; i < 4; i++) { const k = F_HIT0 + T + i; radix[k] = 8; diffRadix[k] = 15; diffBias[k] = 7 }
  const place = new Float64Array(NF)
  let p = 1
  for (let i = NF - 1; i >= 0; i--) { place[i] = p; p *= radix[i] }
  let span = 1
  for (let i = 0; i < NF; i++) span *= diffRadix[i]
  if (span > Number.MAX_SAFE_INTEGER) throw new Error(`mdp2: 目标数 ${T} 的差向量进制乘积 ${span} 超过 2^53`)
  return { targetCount: T, fieldCount: NF, fillBase: F_HIT0 + T, radix, place, diffRadix, diffBias, diffSpan: span }
}

/** packed → 各字段值（写入 out，长度须为 fieldCount） */
export function decodeState(layout: StateLayout, packed: number, out: Int32Array): void {
  let acc = packed
  for (let i = layout.fieldCount - 1; i >= 0; i--) {
    const r = layout.radix[i]
    const d = acc % r
    out[i] = d
    acc = (acc - d) / r
  }
}

/** 各字段值 → packed（与 packState 等价） */
export function encodeState(layout: StateLayout, fields: Int32Array): number {
  let acc = 0
  for (let i = 0; i < layout.fieldCount; i++) acc = acc * layout.radix[i] + fields[i]
  return acc
}

/** 各字段值 → 临时 AbstractState，供 enumerateActions / transition 使用 */
export function fieldsToAbstract(layout: StateLayout, fields: Int32Array): AbstractState {
  const T = layout.targetCount
  const hits: TargetHit[] = new Array(T)
  for (let i = 0; i < T; i++) hits[i] = HIT_NAME[fields[F_HIT0 + i]]
  const fb = layout.fillBase
  return {
    rarity: RARITY_NAME[fields[F_RARITY]],
    corrupted: fields[F_CORRUPTED] === 1,
    craftedCount: fields[F_CRAFTED],
    astridUsed: fields[F_ASTRID] === 1,
    serleUsed: fields[F_SERLE] === 1,
    desecratedUsed: fields[F_DESECRATED] === 1,
    fractureUsed: fields[F_FRACTURE] === 1,
    targetHits: hits,
    prefixFillLow: fields[fb],
    prefixFillHigh: fields[fb + 1],
    suffixFillLow: fields[fb + 2],
    suffixFillHigh: fields[fb + 3],
  }
}

/** (源字段, 后继字段) → 差向量编码 */
export function encodeDiff(layout: StateLayout, src: Int32Array, dst: Int32Array): number {
  let acc = 0
  for (let i = 0; i < layout.fieldCount; i++) acc = acc * layout.diffRadix[i] + (dst[i] - src[i] + layout.diffBias[i])
  return acc
}

/** 差向量编码 → 各字段差（写入 out） */
export function decodeDiff(layout: StateLayout, code: number, out: Int32Array): void {
  let acc = code
  for (let i = layout.fieldCount - 1; i >= 0; i--) {
    const r = layout.diffRadix[i]
    const d = acc % r
    out[i] = d - layout.diffBias[i]
    acc = (acc - d) / r
  }
}

/** 差向量编码 → packed 偏移（后继 packed = 源 packed + 偏移） */
export function diffDelta(layout: StateLayout, code: number): number {
  let acc = code
  let delta = 0
  for (let i = layout.fieldCount - 1; i >= 0; i--) {
    const r = layout.diffRadix[i]
    const d = acc % r
    delta += (d - layout.diffBias[i]) * layout.place[i]
    acc = (acc - d) / r
  }
  return delta
}

const hashKey = (key: number): number => {
  const lo = key % 4294967296
  let h = Math.imul(lo | 0, 0x9e3779b1) ^ Math.imul(((key - lo) / 4294967296) | 0, 0x85ebca77)
  h ^= h >>> 15
  h = Math.imul(h, 0x2545f491)
  h ^= h >>> 13
  return h
}

/**
 * 整数键（≤2^53，可为负）→ 稠密 id 的开放寻址哈希表：
 * slots 为 Int32 槽位（-1 空），keys 为 id → 键值；容量 2 的幂，负载超 0.5 即翻倍重散列。
 */
export class PackedTable {
  private slots: Int32Array
  private mask: number
  keys: Float64Array
  size = 0

  constructor(initialSlots = 1024) {
    let cap = 16
    while (cap < initialSlots) cap *= 2
    this.slots = new Int32Array(cap).fill(-1)
    this.mask = cap - 1
    this.keys = new Float64Array(cap >> 1)
  }

  /** 查找已有 id；不存在返回 -1 */
  find(key: number): number {
    let i = hashKey(key) & this.mask
    for (;;) {
      const id = this.slots[i]
      if (id < 0) return -1
      if (this.keys[id] === key) return id
      i = (i + 1) & this.mask
    }
  }

  /** 查找或插入，返回稠密 id */
  intern(key: number): number {
    let i = hashKey(key) & this.mask
    for (;;) {
      const id = this.slots[i]
      if (id < 0) break
      if (this.keys[id] === key) return id
      i = (i + 1) & this.mask
    }
    const id = this.size++
    if (id >= this.keys.length) {
      const nk = new Float64Array(this.keys.length * 2)
      nk.set(this.keys)
      this.keys = nk
    }
    this.keys[id] = key
    this.slots[i] = id
    if (this.size * 2 > this.slots.length) this.rehash()
    return id
  }

  private rehash(): void {
    const cap = this.slots.length * 2
    const slots = new Int32Array(cap).fill(-1)
    const mask = cap - 1
    for (let id = 0; id < this.size; id++) {
      let i = hashKey(this.keys[id]) & mask
      while (slots[i] >= 0) i = (i + 1) & mask
      slots[i] = id
    }
    this.slots = slots
    this.mask = mask
  }

  /** 槽位表 + 键表的字节数 */
  byteLength(): number {
    return this.slots.byteLength + this.keys.byteLength
  }
}
