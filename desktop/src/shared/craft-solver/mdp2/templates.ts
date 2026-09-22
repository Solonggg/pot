/**
 * 做装求解内核 T1 —— 转移模板表（hash-cons 去重）。
 *
 * 一个模板 = 按差向量 id 升序排列的 [(差向量 id, 概率)] 列表。多个 (状态, 动作) 的分布形状相同时
 * 共用同一个模板 id。分支存在分页 TypedArray 里（tplDiff / tplProb），单个模板的分支不跨页，
 * 所以 tplStart[t] 起的 tplCount[t] 个分支一定在同一页内。
 * author: wangjie
 */

const PAGE_BITS = 16
const PAGE_SIZE = 1 << PAGE_BITS
const PAGE_MASK = PAGE_SIZE - 1

const f64 = new Float64Array(1)
const f64bits = new Uint32Array(f64.buffer)

export class TemplateStore {
  private diffPages: Int32Array[] = []
  private probPages: Float64Array[] = []
  /** 下一个可写分支的全局下标 */
  private cursor = 0
  private startArr = new Int32Array(1024)
  private countArr = new Int32Array(1024)
  private hashArr = new Int32Array(1024)
  private slots: Int32Array
  private mask: number
  private sealed = false
  size = 0
  branchTotal = 0

  constructor() {
    this.slots = new Int32Array(1 << 14).fill(-1)
    this.mask = this.slots.length - 1
  }

  start(t: number): number { return this.startArr[t] }
  count(t: number): number { return this.countArr[t] }
  diffAt(b: number): number { return this.diffPages[b >>> PAGE_BITS][b & PAGE_MASK] }
  probAt(b: number): number { return this.probPages[b >>> PAGE_BITS][b & PAGE_MASK] }

  /** 查找或写入一个模板，返回模板 id。diff 必须已按升序排好 */
  intern(diff: Int32Array, prob: Float64Array, n: number): number {
    if (this.sealed) throw new Error('mdp2: 模板表已封存，不能再写入')
    let h = Math.imul(n, 2654435761)
    for (let k = 0; k < n; k++) {
      h = Math.imul(h ^ diff[k], 2654435761)
      f64[0] = prob[k]
      h = Math.imul(h ^ f64bits[0], 2654435761)
      h = Math.imul(h ^ f64bits[1], 2654435761)
    }
    let i = h & this.mask
    for (;;) {
      const t = this.slots[i]
      if (t < 0) break
      if (this.hashArr[t] === h && this.countArr[t] === n && this.equals(t, diff, prob, n)) return t
      i = (i + 1) & this.mask
    }
    const t = this.size++
    if (t >= this.startArr.length) {
      const cap = this.startArr.length * 2
      const ns = new Int32Array(cap); ns.set(this.startArr); this.startArr = ns
      const nc = new Int32Array(cap); nc.set(this.countArr); this.countArr = nc
      const nh = new Int32Array(cap); nh.set(this.hashArr); this.hashArr = nh
    }
    // 分支不跨页：本页剩余装不下就跳到下一页（页尾留白可忽略）
    if ((this.cursor & PAGE_MASK) + n > PAGE_SIZE) this.cursor = (this.cursor & ~PAGE_MASK) + PAGE_SIZE
    while ((this.cursor >>> PAGE_BITS) >= this.diffPages.length) {
      this.diffPages.push(new Int32Array(PAGE_SIZE))
      this.probPages.push(new Float64Array(PAGE_SIZE))
    }
    const page = this.cursor >>> PAGE_BITS
    const off = this.cursor & PAGE_MASK
    const dp = this.diffPages[page]
    const pp = this.probPages[page]
    for (let k = 0; k < n; k++) { dp[off + k] = diff[k]; pp[off + k] = prob[k] }
    this.startArr[t] = this.cursor
    this.countArr[t] = n
    this.hashArr[t] = h
    this.cursor += n
    this.branchTotal += n
    this.slots[i] = t
    if (this.size * 2 > this.slots.length) this.rehash()
    return t
  }

  private equals(t: number, diff: Int32Array, prob: Float64Array, n: number): boolean {
    const b0 = this.startArr[t]
    const page = this.diffPages[b0 >>> PAGE_BITS]
    const pp = this.probPages[b0 >>> PAGE_BITS]
    const off = b0 & PAGE_MASK
    for (let k = 0; k < n; k++) {
      if (page[off + k] !== diff[k] || pp[off + k] !== prob[k]) return false
    }
    return true
  }

  private rehash(): void {
    const cap = this.slots.length * 2
    const slots = new Int32Array(cap).fill(-1)
    const mask = cap - 1
    for (let t = 0; t < this.size; t++) {
      let i = this.hashArr[t] & mask
      while (slots[i] >= 0) i = (i + 1) & mask
      slots[i] = t
    }
    this.slots = slots
    this.mask = mask
  }

  /** 建图结束后封存：去重用的哈希槽与模板哈希值不再需要，释放掉；封存后 intern 直接抛错 */
  seal(): void {
    this.sealed = true
    this.slots = new Int32Array(0)
    this.mask = 0
    this.hashArr = new Int32Array(0)
  }

  /** 各段字节数（pagesBytes 含页尾留白，usedBytes 只算已写分支） */
  bytes(): { pages: number; index: number; hashTable: number; used: number } {
    const pages = this.diffPages.length * PAGE_SIZE * 12
    const index = this.startArr.byteLength + this.countArr.byteLength + this.hashArr.byteLength
    return { pages, index, hashTable: this.slots.byteLength, used: this.branchTotal * 12 }
  }
}
