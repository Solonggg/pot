/**
 * 旧 MDP：固定策略下特大块（SCC）的精确评估——三种解法实测。
 *  方法1 ILU(0) + BiCGSTAB（崩溃/停滞时补 GMRES(30)）；方法2 聚合/解聚；方法3 SOR 对照。
 *  参考解 = measure2 的稀疏 LU（每块算一次，缓存在内存里）。
 * 复用 measure2.ts 的输入组装、求解与抽块代码；全程只求解一次。
 * 运行：bench-out/run.sh measure3 bench-out/measure3.cjs
 * 环境变量：M3_BLOCKS=0,1,2 选块（默认全部）；M3_ONLY=m1,m2,m3 选方法；M3_FRESH=1 丢弃旧 json。
 * author: wangjie
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from './desktop/src/shared/gamedb/load'
import { solveMdp, type MdpSolution } from './desktop/src/shared/craft-solver/mdp/solve'
import { mdpCostItems } from './desktop/src/shared/craft-solver/mdp/cost'
import type { CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from './desktop/src/shared/craft-solver'

const ROOT = __dirname.endsWith('bench-out') ? resolve(__dirname, '..') : __dirname
const OUT = resolve(ROOT, 'bench-out')
mkdirSync(OUT, { recursive: true })

const START = performance.now()
const DEADLINE_MS = 250_000 // run.sh 看门狗 300s，留余量
const elapsed = (): number => performance.now() - START
const leftMs = (): number => DEADLINE_MS - elapsed()

const MB = (n: number): string => (n / 1024 / 1024).toFixed(1)
const memStr = (): string => { const m = process.memoryUsage(); return `heapUsed=${MB(m.heapUsed)} rss=${MB(m.rss)}` }
const say = (s: string): void => { console.log(s) }

const JSON_PATH = resolve(OUT, 'measure3.json')
const TXT_PATH = resolve(OUT, 'measure3.txt')

type MethodRec = Record<string, unknown>
interface BlockRec {
  index: number
  n: number
  nnzOffDiag: number
  improperRows: number
  groupsByHits: number
  groupsByHitsFill: number
  ref?: MethodRec
  aggEscape?: MethodRec
  methods: Record<string, MethodRec>
  runAt?: string
}
const out: { meta?: MethodRec; blocks: Record<string, BlockRec> } = { blocks: {} }
if (process.env.M3_FRESH !== '1' && existsSync(JSON_PATH)) {
  try { Object.assign(out, JSON.parse(readFileSync(JSON_PATH, 'utf8')) as typeof out) } catch { /* 旧文件坏了就重开 */ }
  if (!out.blocks) out.blocks = {}
}
const flush = (): void => {
  writeFileSync(JSON_PATH, JSON.stringify(out, (_k, v) => (v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : typeof v === 'number' && Number.isNaN(v) ? 'NaN' : v), 2))
  writeFileSync(TXT_PATH, renderTxt())
}

const ex = (v: unknown): string => (typeof v === 'number' ? (Number.isFinite(v) ? v.toExponential(2) : String(v)) : String(v ?? '-'))
const pad = (s: string, w: number): string => (s.length >= w ? s : s + ' '.repeat(w - s.length))
const padL = (s: string, w: number): string => (s.length >= w ? s : ' '.repeat(w - s.length) + s)

function renderTxt(): string {
  const L: string[] = []
  L.push('measure3：固定策略下 10 个特大块的精确评估——ILU(0)+BiCGSTAB / 聚合解聚 / SOR 实测')
  if (out.meta) L.push(`[meta] ${JSON.stringify(out.meta)}`)
  L.push('')
  L.push('判定口径：单块耗时 ≤50ms 且 maxRelErr ≤1e-9（误差对比稀疏 LU 参考解，逐元素相对误差）。')
  L.push('itersToErr1e9 / msToErr1e9 = 在迭代过程中首次把误差压到 1e-9 所需的迭代数与耗时（与停机条件无关，直接回答验收线）。')
  L.push('')
  const keys = Object.keys(out.blocks).map(Number).sort((a, b) => a - b)
  for (const k of keys) {
    const b = out.blocks[String(k)]
    L.push(`── block#${b.index} n=${b.n} 非对角非零=${b.nnzOffDiag} 组数(命中向量)=${b.groupsByHits} 组数(命中×前缀填充)=${b.groupsByHitsFill}`)
    const m1 = b.methods['m1 ILU0+BiCGSTAB 折叠']
    if (m1 && m1.endToEndMs != null) L.push(`   方法1 端到端 = ${m1.endToEndMs}ms（从策略图建块行 ${m1.buildMs}ms + 建 CSR ${m1.csrMs}ms + ILU0/BiCGSTAB 求解 ${m1.ms}ms）`)
    if (b.ref) L.push(`   参考解 稀疏LU: ${JSON.stringify(b.ref)}`)
    if (b.aggEscape) L.push(`   聚合逃逸率(按命中向量分组，1−组内平均行和): ${JSON.stringify(b.aggEscape)}`)
    L.push(`   ${pad('方法', 34)}${padL('迭代/轮', 9)}${padL('ms', 10)}${padL('maxRelErr', 12)}${padL('relRes', 11)}${padL('到1e-9轮', 10)}${padL('到1e-9ms', 10)}  状态`)
    for (const [name, m] of Object.entries(b.methods)) {
      L.push(`   ${pad(name, 34)}${padL(String(m.iters ?? '-'), 9)}${padL(typeof m.ms === 'number' ? (m.ms as number).toFixed(1) : '-', 10)}${padL(ex(m.maxRelErr), 12)}${padL(ex(m.relRes), 11)}${padL(String(m.itersToErr1e9 ?? '-'), 10)}${padL(typeof m.msToErr1e9 === 'number' ? (m.msToErr1e9 as number).toFixed(1) : '-', 10)}  ${String(m.status ?? '')}${m.note ? ' | ' + String(m.note) : ''}`)
    }
    L.push('')
  }
  return L.join('\n') + '\n'
}

// —— 与 bench.ts / measure2.ts 相同的价格表 ——
const REAL_PRICES: Record<string, number> = {
  'Orb of Transmutation': 0.01, 'Orb of Augmentation': 0.05, 'Regal Orb': 0.3, 'Orb of Alchemy': 0.2,
  'Exalted Orb': 1, 'Greater Exalted Orb': 15, 'Perfect Exalted Orb': 300,
  'Chaos Orb': 0.5, 'Greater Chaos Orb': 8, 'Perfect Chaos Orb': 120,
  'Orb of Annulment': 3, 'Fracturing Orb': 25, "Hinekora's Lock": 1500,
  "Serle's Triumph": 40, "Astrid's Creativity": 40,
  'Omen of Sinistral Exaltation': 20, 'Omen of Dextral Exaltation': 20, 'Omen of Greater Exaltation': 120,
  'Omen of Homogenising Exaltation': 200, 'Omen of Sinistral Erasure': 10, 'Omen of Dextral Erasure': 10,
  'Omen of Whittling': 60, 'Omen of Sinistral Annulment': 15, 'Omen of Dextral Annulment': 15,
  'Omen of Greater Annulment': 80, 'Omen of Sinistral Coronation': 12, 'Omen of Dextral Coronation': 12,
  'Omen of Homogenising Coronation': 150, 'Omen of Sinistral Alchemy': 8, 'Omen of Dextral Alchemy': 8,
  'Omen of Sinistral Necromancy': 30, 'Omen of Dextral Necromancy': 30, 'Omen of Abyssal Echoes': 90,
  'Omen of Sinistral Crystallisation': 25, 'Omen of Dextral Crystallisation': 25,
  'Omen of the Sovereign': 200, 'Omen of the Liege': 500, 'Omen of the Blackblooded': 300,
}
const realPriceFor = (name: string): number => {
  if (name in REAL_PRICES) return REAL_PRICES[name]
  if (name.includes('Essence')) return 2
  if (/(Jawbone|Rib|Collarbone|Cranium|Vertebrae|Finger)/.test(name)) return 0.5
  return 1
}
type Row = [string, string, number, number, number, string, string | null]

// ═══════════════════ 通用数值件 ═══════════════════

const maxAbs = (v: Float64Array): number => { let m = 0; for (let i = 0; i < v.length; i++) { const a = Math.abs(v[i]); if (a > m) m = a } return m }
/** 与 measure2 口径一致：逐元素相对误差取最大 */
const relErrVs = (x: Float64Array, ref: Float64Array): number => {
  let m = 0
  for (let i = 0; i < x.length; i++) { const e = Math.abs(x[i] - ref[i]) / Math.max(1, Math.abs(ref[i])); if (e > m) m = e }
  return m
}

interface Csr { n: number; ptr: Int32Array; idx: Int32Array; val: Float64Array }

const matvec = (A: Csr, x: Float64Array, y: Float64Array): void => {
  const { n, ptr, idx, val } = A
  for (let i = 0; i < n; i++) { let s = 0; for (let t = ptr[i]; t < ptr[i + 1]; t++) s += val[t] * x[idx[t]]; y[i] = s }
}

/** ILU(0)：按 A 的非零结构做不完全 LU（要求每行列号升序且对角显式存在）。A 是 M-矩阵，分解必存在。 */
function ilu0(A: Csr): { lu: Float64Array; diagPtr: Int32Array; ok: boolean; reason?: string } {
  const { n, ptr, idx, val } = A
  const lu = val.slice()
  const diagPtr = new Int32Array(n).fill(-1)
  const pos = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    for (let t = ptr[i]; t < ptr[i + 1]; t++) pos[idx[t]] = t
    for (let t = ptr[i]; t < ptr[i + 1]; t++) {
      const k = idx[t]
      if (k >= i) break
      const dk = diagPtr[k]
      const mult = lu[t] / lu[dk]
      lu[t] = mult
      if (mult === 0) continue
      for (let s = dk + 1; s < ptr[k + 1]; s++) { const p = pos[idx[s]]; if (p >= 0) lu[p] -= mult * lu[s] }
    }
    const dp = pos[i]
    if (dp < 0) return { lu, diagPtr, ok: false, reason: `第 ${i} 行缺对角` }
    if (!Number.isFinite(lu[dp]) || lu[dp] === 0) return { lu, diagPtr, ok: false, reason: `第 ${i} 行主元为 ${lu[dp]}` }
    diagPtr[i] = dp
    for (let t = ptr[i]; t < ptr[i + 1]; t++) pos[idx[t]] = -1
  }
  return { lu, diagPtr, ok: true }
}

/** 预条件求解 M z = v（L 单位下三角，U 上三角，均存在 lu 里） */
function iluApply(A: Csr, lu: Float64Array, diagPtr: Int32Array, v: Float64Array, z: Float64Array): void {
  const { n, ptr, idx } = A
  for (let i = 0; i < n; i++) { let s = v[i]; for (let t = ptr[i]; t < diagPtr[i]; t++) s -= lu[t] * z[idx[t]]; z[i] = s }
  for (let i = n - 1; i >= 0; i--) { let s = z[i]; for (let t = diagPtr[i] + 1; t < ptr[i + 1]; t++) s -= lu[t] * z[idx[t]]; z[i] = s / lu[diagPtr[i]] }
}

interface IterResult extends MethodRec { iters: number; ms: number; maxRelErr: number; relRes: number; status: string; itersToErr1e9: number | string; msToErr1e9: number | string }

/** 追踪首次把误差压到 1e-9 的迭代数与耗时 */
class Tracker {
  hitIter: number | string = '未达到'
  hitMs: number | string = '未达到'
  constructor(private ref: Float64Array, private t0: number) {}
  check(x: Float64Array, iter: number): number {
    const e = relErrVs(x, this.ref)
    if (this.hitIter === '未达到' && e <= 1e-9) { this.hitIter = iter; this.hitMs = +(performance.now() - this.t0).toFixed(2) }
    return e
  }
}

/** ILU(0) 预条件 BiCGSTAB（Van der Vorst 形式，r 保持真实残差） */
function bicgstab(A: Csr, b: Float64Array, ref: Float64Array, tol: number, maxIt: number): IterResult {
  const n = A.n
  const t0 = performance.now()
  const F = ilu0(A)
  const iluMs = performance.now() - t0
  if (!F.ok) return { iters: 0, ms: +(performance.now() - t0).toFixed(2), maxRelErr: Infinity, relRes: Infinity, status: 'ILU 失败', note: F.reason, itersToErr1e9: '未达到', msToErr1e9: '未达到' }
  const tr = new Tracker(ref, t0)
  const x = new Float64Array(n)
  const r = b.slice()
  const rhat = r.slice()
  const p = new Float64Array(n), v = new Float64Array(n), s = new Float64Array(n), t = new Float64Array(n)
  const phat = new Float64Array(n), shat = new Float64Array(n), tmp = new Float64Array(n)
  let rho = 1, alpha = 1, omega = 1, rhoOld = 1
  let status = '达上限'
  let it = 0
  const relres = (): number => maxAbs(r) / Math.max(1, maxAbs(x))
  for (; it < maxIt; it++) {
    rho = 0
    for (let i = 0; i < n; i++) rho += rhat[i] * r[i]
    if (!Number.isFinite(rho) || rho === 0) { status = '崩溃(rho=0)'; break }
    if (it === 0) { for (let i = 0; i < n; i++) p[i] = r[i] }
    else {
      const beta = (rho / rhoOld) * (alpha / omega)
      if (!Number.isFinite(beta)) { status = '崩溃(beta 非有限)'; break }
      for (let i = 0; i < n; i++) p[i] = r[i] + beta * (p[i] - omega * v[i])
    }
    iluApply(A, F.lu, F.diagPtr, p, phat)
    matvec(A, phat, v)
    let den = 0
    for (let i = 0; i < n; i++) den += rhat[i] * v[i]
    if (den === 0 || !Number.isFinite(den)) { status = '崩溃(rhat·v=0)'; break }
    alpha = rho / den
    for (let i = 0; i < n; i++) s[i] = r[i] - alpha * v[i]
    iluApply(A, F.lu, F.diagPtr, s, shat)
    matvec(A, shat, t)
    let ts = 0, tt = 0
    for (let i = 0; i < n; i++) { ts += t[i] * s[i]; tt += t[i] * t[i] }
    omega = tt === 0 ? 0 : ts / tt
    for (let i = 0; i < n; i++) x[i] += alpha * phat[i] + omega * shat[i]
    for (let i = 0; i < n; i++) r[i] = s[i] - omega * t[i]
    tr.check(x, it + 1)
    rhoOld = rho
    if (!Number.isFinite(x[0])) { status = '发散'; it++; break }
    if (relres() < tol) {
      // 递推残差可能漂移，用真残差复核
      matvec(A, x, tmp)
      for (let i = 0; i < n; i++) r[i] = b[i] - tmp[i]
      if (relres() < tol) { status = 'ok'; it++; break }
    }
    if (omega === 0) { status = '崩溃(omega=0)'; it++; break }
  }
  matvec(A, x, tmp)
  for (let i = 0; i < n; i++) r[i] = b[i] - tmp[i]
  return { iters: it, ms: +(performance.now() - t0).toFixed(2), iluMs: +iluMs.toFixed(2), maxRelErr: relErrVs(x, ref), relRes: relres(), status, itersToErr1e9: tr.hitIter, msToErr1e9: tr.hitMs }
}

/** ILU(0) 右预条件 GMRES(m) 重启版 */
function gmres(A: Csr, b: Float64Array, ref: Float64Array, tol: number, maxIt: number, m: number): IterResult {
  const n = A.n
  const t0 = performance.now()
  const F = ilu0(A)
  if (!F.ok) return { iters: 0, ms: +(performance.now() - t0).toFixed(2), maxRelErr: Infinity, relRes: Infinity, status: 'ILU 失败', note: F.reason, itersToErr1e9: '未达到', msToErr1e9: '未达到' }
  const tr = new Tracker(ref, t0)
  const x = new Float64Array(n)
  const r = new Float64Array(n), w = new Float64Array(n), z = new Float64Array(n), zs = new Float64Array(n)
  const V: Float64Array[] = []
  for (let i = 0; i <= m; i++) V.push(new Float64Array(n))
  const H = new Float64Array((m + 1) * m)
  const cs = new Float64Array(m), sn = new Float64Array(m), g = new Float64Array(m + 1)
  let it = 0, restarts = 0
  let status = '达上限'
  while (it < maxIt) {
    matvec(A, x, r)
    for (let i = 0; i < n; i++) r[i] = b[i] - r[i]
    if (maxAbs(r) / Math.max(1, maxAbs(x)) < tol) { status = 'ok'; break }
    let beta = 0
    for (let i = 0; i < n; i++) beta += r[i] * r[i]
    beta = Math.sqrt(beta)
    if (beta === 0) { status = 'ok'; break }
    for (let i = 0; i < n; i++) V[0][i] = r[i] / beta
    g.fill(0); g[0] = beta; H.fill(0)
    let k = 0
    for (let j = 0; j < m && it < maxIt; j++) {
      it++
      iluApply(A, F.lu, F.diagPtr, V[j], z)
      matvec(A, z, w)
      for (let i = 0; i <= j; i++) {
        const Vi = V[i]
        let d = 0
        for (let q = 0; q < n; q++) d += Vi[q] * w[q]
        H[i * m + j] = d
        for (let q = 0; q < n; q++) w[q] -= d * Vi[q]
      }
      let hn = 0
      for (let q = 0; q < n; q++) hn += w[q] * w[q]
      hn = Math.sqrt(hn)
      H[(j + 1) * m + j] = hn
      if (hn > 0) for (let q = 0; q < n; q++) V[j + 1][q] = w[q] / hn
      for (let i = 0; i < j; i++) {
        const a = cs[i] * H[i * m + j] + sn[i] * H[(i + 1) * m + j]
        H[(i + 1) * m + j] = -sn[i] * H[i * m + j] + cs[i] * H[(i + 1) * m + j]
        H[i * m + j] = a
      }
      const d2 = Math.hypot(H[j * m + j], H[(j + 1) * m + j])
      if (d2 === 0) { cs[j] = 1; sn[j] = 0 } else { cs[j] = H[j * m + j] / d2; sn[j] = H[(j + 1) * m + j] / d2 }
      H[j * m + j] = cs[j] * H[j * m + j] + sn[j] * H[(j + 1) * m + j]
      H[(j + 1) * m + j] = 0
      g[j + 1] = -sn[j] * g[j]; g[j] = cs[j] * g[j]
      k = j + 1
      if (hn === 0) break
    }
    const y = new Float64Array(k)
    for (let i = k - 1; i >= 0; i--) { let sv = g[i]; for (let j2 = i + 1; j2 < k; j2++) sv -= H[i * m + j2] * y[j2]; y[i] = sv / H[i * m + i] }
    zs.fill(0)
    for (let i = 0; i < k; i++) { const Vi = V[i], yi = y[i]; for (let q = 0; q < n; q++) zs[q] += yi * Vi[q] }
    iluApply(A, F.lu, F.diagPtr, zs, z)
    for (let q = 0; q < n; q++) x[q] += z[q]
    restarts++
    tr.check(x, it)
    if (!Number.isFinite(x[0])) { status = '发散'; break }
  }
  matvec(A, x, r)
  for (let i = 0; i < n; i++) r[i] = b[i] - r[i]
  return { iters: it, restarts, ms: +(performance.now() - t0).toFixed(2), maxRelErr: relErrVs(x, ref), relRes: maxAbs(r) / Math.max(1, maxAbs(x)), status, itersToErr1e9: tr.hitIter, msToErr1e9: tr.hitMs }
}

/** 自环预折叠形式的 SOR：x_i ← x_i + ω(b_i + Σ c_ij x_j − x_i)；ω=1 即 GS */
function sor(cs: Int32Array, cIdx: Int32Array, cVal: Float64Array, b: Float64Array, ref: Float64Array, omega: number, tol: number, maxSweeps: number, capMs: number): IterResult {
  const n = b.length
  const t0 = performance.now()
  const tr = new Tracker(ref, t0)
  const x = new Float64Array(n)
  let sweeps = 0, rel = Infinity, status = '达上限'
  for (; sweeps < maxSweeps; sweeps++) {
    for (let i = 0; i < n; i++) { let s = b[i]; for (let t = cs[i]; t < cs[i + 1]; t++) s += cVal[t] * x[cIdx[t]]; x[i] += omega * (s - x[i]) }
    let maxR = 0, maxX = 0
    for (let i = 0; i < n; i++) {
      let s = b[i]
      for (let t = cs[i]; t < cs[i + 1]; t++) s += cVal[t] * x[cIdx[t]]
      const r = Math.abs(s - x[i]); if (r > maxR) maxR = r
      const ax = Math.abs(x[i]); if (ax > maxX) maxX = ax
    }
    rel = maxR / Math.max(1, maxX)
    tr.check(x, sweeps + 1)
    if (!Number.isFinite(rel) || rel > 1e30) { status = '发散'; sweeps++; break }
    if (rel < tol) { status = 'ok'; sweeps++; break }
    if (performance.now() - t0 > capMs) { status = '到时间上限'; sweeps++; break }
  }
  return { iters: sweeps, ms: +(performance.now() - t0).toFixed(2), maxRelErr: relErrVs(x, ref), relRes: rel, status, itersToErr1e9: tr.hitIter, msToErr1e9: tr.hitMs }
}

/**
 * 最小残差聚合（Bertsekas–Castañon 1989 的原形：粗修正解最小二乘，不是加权 Galerkin）。
 * 修正量限制在分段常数子空间 P y 上，取 y 使 ‖r − (I−C)P y‖₂ 最小；固定分组下 (I−C)P 不随迭代变，
 * 只做一次薄 QR，以后每轮只要 Qᵀr 和回代。残差 2-范数单调不增，不会像加权 Galerkin 那样放大。
 */
function aggregationLsq(
  cs: Int32Array, cIdx: Int32Array, cVal: Float64Array, b: Float64Array, ref: Float64Array,
  group: Int32Array, nG: number, kSweeps: number, tol: number, maxRounds: number, capMs: number,
): IterResult {
  const n = b.length
  const t0 = performance.now()
  const tr = new Tracker(ref, t0)
  // AP = (I − C) P，n×nG 行主序
  const Q = new Float64Array(n * nG)
  for (let i = 0; i < n; i++) {
    Q[i * nG + group[i]] += 1
    for (let t = cs[i]; t < cs[i + 1]; t++) Q[i * nG + group[cIdx[t]]] -= cVal[t]
  }
  const norm0 = new Float64Array(nG)
  for (let i = 0; i < n; i++) for (let h = 0; h < nG; h++) norm0[h] += Q[i * nG + h] * Q[i * nG + h]
  for (let h = 0; h < nG; h++) norm0[h] = Math.sqrt(norm0[h])
  // 薄 QR：改进 Gram-Schmidt + 一次重正交
  const Rm = new Float64Array(nG * nG)
  const drop = new Uint8Array(nG)
  let dropped = 0
  for (let h = 0; h < nG; h++) {
    for (let pass = 0; pass < 2; pass++) {
      for (let g = 0; g < h; g++) {
        if (drop[g]) continue
        let d = 0
        for (let i = 0; i < n; i++) d += Q[i * nG + g] * Q[i * nG + h]
        Rm[g * nG + h] += d
        for (let i = 0; i < n; i++) Q[i * nG + h] -= d * Q[i * nG + g]
      }
    }
    let nrm = 0
    for (let i = 0; i < n; i++) nrm += Q[i * nG + h] * Q[i * nG + h]
    nrm = Math.sqrt(nrm)
    if (nrm <= 1e-12 * Math.max(1e-300, norm0[h])) { drop[h] = 1; dropped++; Rm[h * nG + h] = 1; for (let i = 0; i < n; i++) Q[i * nG + h] = 0; continue }
    Rm[h * nG + h] = nrm
    for (let i = 0; i < n; i++) Q[i * nG + h] /= nrm
  }
  const prepMs = performance.now() - t0

  const x = new Float64Array(n)
  const r = new Float64Array(n)
  const c = new Float64Array(nG)
  const y = new Float64Array(nG)
  let rounds = 0, rel = Infinity, status = '达上限'
  for (; rounds < maxRounds; rounds++) {
    for (let s = 0; s < kSweeps; s++) {
      for (let i = 0; i < n; i++) { let v = b[i]; for (let t = cs[i]; t < cs[i + 1]; t++) v += cVal[t] * x[cIdx[t]]; x[i] = v }
    }
    let maxR = 0, maxX = 0
    for (let i = 0; i < n; i++) {
      let v = b[i]
      for (let t = cs[i]; t < cs[i + 1]; t++) v += cVal[t] * x[cIdx[t]]
      r[i] = v - x[i]
      const a = Math.abs(r[i]); if (a > maxR) maxR = a
      const ax = Math.abs(x[i]); if (ax > maxX) maxX = ax
    }
    rel = maxR / Math.max(1, maxX)
    tr.check(x, rounds + 1)
    if (!Number.isFinite(rel) || rel > 1e30) { status = '发散'; rounds++; break }
    if (rel < tol) { status = 'ok'; rounds++; break }
    if (performance.now() - t0 > capMs) { status = '到时间上限'; rounds++; break }
    c.fill(0)
    for (let i = 0; i < n; i++) { const ri = r[i], base = i * nG; for (let h = 0; h < nG; h++) c[h] += Q[base + h] * ri }
    for (let h = nG - 1; h >= 0; h--) { let s = c[h]; for (let g = h + 1; g < nG; g++) s -= Rm[h * nG + g] * y[g]; y[h] = drop[h] ? 0 : s / Rm[h * nG + h] }
    for (let i = 0; i < n; i++) x[i] += y[group[i]]
  }
  return { iters: rounds, ms: +(performance.now() - t0).toFixed(2), prepMs: +prepMs.toFixed(2), droppedCols: dropped, maxRelErr: relErrVs(x, ref), relRes: rel, status, itersToErr1e9: tr.hitIter, msToErr1e9: tr.hitMs }
}

/** 稠密 LU（部分主元） */
function denseLu(nG: number, M: Float64Array): { ok: boolean; piv: Int32Array } {
  const piv = new Int32Array(nG)
  for (let k = 0; k < nG; k++) {
    let pmax = 0, pr = k
    for (let i = k; i < nG; i++) { const a = Math.abs(M[i * nG + k]); if (a > pmax) { pmax = a; pr = i } }
    if (pmax < 1e-300) return { ok: false, piv }
    piv[k] = pr
    if (pr !== k) for (let j = 0; j < nG; j++) { const t = M[k * nG + j]; M[k * nG + j] = M[pr * nG + j]; M[pr * nG + j] = t }
    const d = M[k * nG + k]
    for (let i = k + 1; i < nG; i++) {
      const f = M[i * nG + k] / d
      if (f === 0) continue
      M[i * nG + k] = f
      for (let j = k + 1; j < nG; j++) M[i * nG + j] -= f * M[k * nG + j]
    }
  }
  return { ok: true, piv }
}
function denseLuSolve(nG: number, M: Float64Array, piv: Int32Array, rhs: Float64Array): void {
  for (let k = 0; k < nG; k++) {
    const pr = piv[k]
    if (pr !== k) { const t = rhs[k]; rhs[k] = rhs[pr]; rhs[pr] = t }
    for (let i = k + 1; i < nG; i++) rhs[i] -= M[i * nG + k] * rhs[k]
  }
  for (let i = nG - 1; i >= 0; i--) { let s = rhs[i]; for (let j = i + 1; j < nG; j++) s -= M[i * nG + j] * rhs[j]; rhs[i] = s / M[i * nG + i] }
}

/**
 * 聚合/解聚（Bertsekas–Castañon 自适应聚合思路）。
 * 每轮：k 遍自环预折叠 GS → 按组权重做 Galerkin 聚合 (I−Q)y=r_c → x_i += y_{g(i)}。
 */
function aggregation(
  cs: Int32Array, cIdx: Int32Array, cVal: Float64Array, b: Float64Array, ref: Float64Array,
  group: Int32Array, nG: number, kSweeps: number, weightMode: 'uniform' | 'residual',
  tol: number, maxRounds: number, capMs: number,
): IterResult {
  const n = b.length
  const t0 = performance.now()
  const tr = new Tracker(ref, t0)
  const x = new Float64Array(n)
  const r = new Float64Array(n)
  const wgt = new Float64Array(n)
  const size = new Float64Array(nG)
  for (let i = 0; i < n; i++) size[group[i]]++
  const Q = new Float64Array(nG * nG)
  const rc = new Float64Array(nG)
  let luM: Float64Array | null = null
  let luPiv: Int32Array | null = null

  const buildQ = (): void => {
    Q.fill(0)
    for (let i = 0; i < n; i++) {
      const gi = group[i] * nG
      const wi = wgt[i]
      if (wi === 0) continue
      for (let t = cs[i]; t < cs[i + 1]; t++) Q[gi + group[cIdx[t]]] += wi * cVal[t]
    }
    for (let g = 0; g < nG; g++) for (let h = 0; h < nG; h++) Q[g * nG + h] = (g === h ? 1 : 0) - Q[g * nG + h]
  }

  if (weightMode === 'uniform') {
    for (let i = 0; i < n; i++) wgt[i] = 1 / size[group[i]]
    buildQ()
    luM = Q.slice()
    const f = denseLu(nG, luM)
    if (!f.ok) return { iters: 0, ms: +(performance.now() - t0).toFixed(2), maxRelErr: Infinity, relRes: Infinity, status: '聚合矩阵奇异', itersToErr1e9: '未达到', msToErr1e9: '未达到' }
    luPiv = f.piv
  }

  let rounds = 0, rel = Infinity, status = '达上限'
  for (; rounds < maxRounds; rounds++) {
    for (let s = 0; s < kSweeps; s++) {
      for (let i = 0; i < n; i++) { let v = b[i]; for (let t = cs[i]; t < cs[i + 1]; t++) v += cVal[t] * x[cIdx[t]]; x[i] = v }
    }
    let maxR = 0, maxX = 0
    for (let i = 0; i < n; i++) {
      let v = b[i]
      for (let t = cs[i]; t < cs[i + 1]; t++) v += cVal[t] * x[cIdx[t]]
      r[i] = v - x[i]
      const a = Math.abs(r[i]); if (a > maxR) maxR = a
      const ax = Math.abs(x[i]); if (ax > maxX) maxX = ax
    }
    rel = maxR / Math.max(1, maxX)
    tr.check(x, rounds + 1)
    if (!Number.isFinite(rel) || rel > 1e30) { status = '发散'; rounds++; break }
    if (rel < tol) { status = 'ok'; rounds++; break }
    if (performance.now() - t0 > capMs) { status = '到时间上限'; rounds++; break }

    if (weightMode === 'residual') {
      const sum = new Float64Array(nG)
      for (let i = 0; i < n; i++) sum[group[i]] += Math.abs(r[i])
      for (let i = 0; i < n; i++) { const g = group[i]; wgt[i] = sum[g] > 0 ? Math.abs(r[i]) / sum[g] : 1 / size[g] }
      buildQ()
      luM = Q.slice()
      const f = denseLu(nG, luM)
      if (!f.ok) { status = '聚合矩阵奇异'; rounds++; break }
      luPiv = f.piv
    }
    rc.fill(0)
    for (let i = 0; i < n; i++) rc[group[i]] += wgt[i] * r[i]
    denseLuSolve(nG, luM!, luPiv!, rc)
    let bad = false
    for (let g = 0; g < nG; g++) if (!Number.isFinite(rc[g])) { bad = true; break }
    if (bad) { status = '聚合解非有限'; rounds++; break }
    for (let i = 0; i < n; i++) x[i] += rc[group[i]]
  }
  return { iters: rounds, ms: +(performance.now() - t0).toFixed(2), maxRelErr: relErrVs(x, ref), relRes: rel, status, itersToErr1e9: tr.hitIter, msToErr1e9: tr.hitMs }
}

/** measure2 的稀疏 LU（最小度分桶 + SPA，GTH 式无主元消元）。会吃掉 ridx/rval/b。 */
function sparseLu(n: number, ridx: number[][], rval: number[][], b: Float64Array, capMs: number): { x: Float64Array | null; facMs: number; subMs: number; nnz: number; abort: string } {
  const t0 = performance.now()
  const refs: (Set<number> | null)[] = new Array(n)
  for (let i = 0; i < n; i++) for (const j of ridx[i]) { let s = refs[j]; if (!s) { s = new Set(); refs[j] = s } s.add(i) }
  const alive = new Uint8Array(n).fill(1)
  const degOf = new Int32Array(n).fill(-1)
  const buckets = new Map<number, Set<number>>()
  let minDeg = 0
  const setDeg = (i: number, d: number): void => {
    const old = degOf[i]
    if (old === d) return
    if (old >= 0) buckets.get(old)!.delete(i)
    degOf[i] = d
    let bk = buckets.get(d)
    if (!bk) { bk = new Set(); buckets.set(d, bk) }
    bk.add(i)
    if (d < minDeg) minDeg = d
  }
  for (let i = 0; i < n; i++) setDeg(i, ridx[i].length)
  const w = new Float64Array(n)
  const mark = new Uint8Array(n)
  const list: number[] = []
  const order: number[] = []
  let uNnz = 0, lNnz = 0, abort = ''
  for (let step = 0; step < n; step++) {
    if ((step & 31) === 0 && performance.now() - t0 > capMs) { abort = `time>${capMs}ms`; break }
    let k = -1
    while (k < 0) { const bk = buckets.get(minDeg); if (bk && bk.size) k = bk.values().next().value as number; else minDeg++ }
    buckets.get(minDeg)!.delete(k)
    degOf[k] = -1
    alive[k] = 0
    const ki = ridx[k], kv = rval[k]
    let selfC = 0, wp = 0
    for (let t = 0; t < ki.length; t++) { if (ki[t] === k) { selfC += kv[t] } else { ki[wp] = ki[t]; kv[wp] = kv[t]; wp++ } }
    ki.length = wp; kv.length = wp
    if (1 - selfC < 1e-12) { b[k] = Infinity; ki.length = 0; kv.length = 0 }
    else { const f = 1 / (1 - selfC); b[k] *= f; for (let t = 0; t < ki.length; t++) kv[t] *= f }
    uNnz += ki.length + 1
    order.push(k)
    const rs = refs[k]
    refs[k] = null
    if (rs) {
      for (const rr of rs) {
        if (!alive[rr] || rr === k) continue
        const ri = ridx[rr], rv = rval[rr]
        let a = 0
        for (let t = 0; t < ri.length; t++) {
          const j = ri[t]
          if (j === k) { a += rv[t]; continue }
          if (!mark[j]) { mark[j] = 1; w[j] = 0; list.push(j) }
          w[j] += rv[t]
        }
        if (a !== 0) {
          lNnz++
          b[rr] += a * b[k]
          for (let t = 0; t < ki.length; t++) {
            const j = ki[t]
            if (!mark[j]) { mark[j] = 1; w[j] = 0; list.push(j); let s = refs[j]; if (!s) { s = new Set(); refs[j] = s } s.add(rr) }
            w[j] += a * kv[t]
          }
        }
        ri.length = 0; rv.length = 0
        for (let t = 0; t < list.length; t++) { const j = list[t]; mark[j] = 0; const v = w[j]; if (v !== 0) { ri.push(j); rv.push(v) } }
        list.length = 0
        setDeg(rr, ri.length)
      }
    }
    if (uNnz + lNnz > 3_000_000) { abort = 'fill>3M'; break }
  }
  const facMs = performance.now() - t0
  if (abort) return { x: null, facMs, subMs: 0, nnz: uNnz + lNnz, abort }
  const tSub = performance.now()
  const xs = new Float64Array(n)
  for (let oi = order.length - 1; oi >= 0; oi--) {
    const k = order[oi]
    let v = b[k]
    const ki2 = ridx[k], kv2 = rval[k]
    for (let t = 0; t < ki2.length; t++) { const c = kv2[t]; if (c !== 0) v += c * xs[ki2[t]] }
    xs[k] = v
  }
  return { x: xs, facMs, subMs: performance.now() - tSub, nnz: uNnz + lNnz, abort: '' }
}

// ═══════════════════ 主流程 ═══════════════════

async function main(): Promise<void> {
  const wasmBinary = readFileSync(resolve(ROOT, 'desktop/resources/sql-wasm.wasm'))
  const SQL = await initSqlJs({ wasmBinary })
  const db = new SQL.Database(readFileSync(resolve(ROOT, 'shared/data/game.db')))
  const data = loadGameData(db)
  db.close()
  const cls = data.craft.classes.find((c) => c.code === 'Warstaff')!
  const modRow = (m: typeof cls.prefix[number]): Row => [m.family, m.name, m.tier, m.ilvl, m.weight, m.textEn, m.statId]
  const wsPrefix = cls.prefix.map(modRow)
  const wsSuffix = cls.suffix.map(modRow)
  const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
    rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))
  const pools: CraftRoutePools = {
    normal: [...toMods(wsPrefix, 'prefix'), ...toMods(wsSuffix, 'suffix')],
    desecrated: [...toMods(cls.desecrated.prefix.map(modRow), 'prefix'), ...toMods(cls.desecrated.suffix.map(modRow), 'suffix')],
    essence: cls.essence.map((e): SolEssence => ({ statId: e.statId, family: null, gen: e.gen, essenceName: e.essenceName, isPerfect: e.isPerfect, removes: e.removes })),
    socket: [],
  }
  const t1Row = (family: string, gen: 'prefix' | 'suffix', name: string): Row => {
    const row = (gen === 'prefix' ? wsPrefix : wsSuffix).find((r) => r[0] === family && r[1] === name && r[2] === 1)
    if (!row) throw new Error(`missing Warstaff T1 row: ${gen} ${name} ${family}`)
    return row
  }
  const targetFromRow = (row: Row, gen: 'prefix' | 'suffix'): TargetAffixSpec => ({
    targetId: `${gen}|${row[1]}|${row[0]}`, statId: row[6] ?? row[0], family: row[0], gen,
    label: `${row[1]}: ${row[5]}`, tier: { mode: 'exact', tier: 1 }, source: 'any', required: true,
  })
  const targets: TargetAffixSpec[] = [
    targetFromRow(t1Row('PhysicalDamage', 'prefix', 'Flaring'), 'prefix'),
    targetFromRow(t1Row('LocalPhysicalDamagePercent', 'prefix', 'Merciless'), 'prefix'),
    targetFromRow(t1Row('LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'prefix', "Dictator's"), 'prefix'),
    targetFromRow(t1Row('CriticalStrikeMultiplier', 'suffix', 'of Destruction'), 'suffix'),
    targetFromRow(t1Row('CriticalStrikeChanceIncrease', 'suffix', 'of Unmaking'), 'suffix'),
    targetFromRow(t1Row('IncreaseSocketedGemLevel', 'suffix', 'of War'), 'suffix'),
  ]
  const blankState: CraftItemState = {
    baseCode: 'Warstaff', itemLevel: 82, rarity: 'normal', corrupted: false, prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
  }

  const tSolve0 = performance.now()
  const sol: MdpSolution = solveMdp(
    { state: blankState, targets, pools },
    { costOf: (a) => mdpCostItems(a, targets, pools, 'Warstaff').reduce((s, it) => s + it.count * realPriceFor(it.currency), 0), homogenisingOk: true },
  )
  const solveMs = performance.now() - tSolve0
  const nodes = sol.nodes
  const total = nodes.length
  const value = sol.value
  const policy = sol.policy
  say(`[m3] solveMs=${solveMs.toFixed(0)} states=${total} transitions=${sol.transitions} converged=${sol.converged} ${memStr()}`)
  out.meta = { solveMs: +solveMs.toFixed(0), states: total, transitions: sol.transitions, converged: sol.converged, V0: value[sol.startId], node: process.version }
  flush()

  // ——— 策略图 Tarjan 抽块（与 measure2 相同） ———
  const t0t = performance.now()
  const idx = new Int32Array(total).fill(-1)
  const low = new Int32Array(total)
  const onStk = new Uint8Array(total)
  const stk: number[] = []
  const comps: number[][] = []
  let counter = 0
  const dfsV: number[] = [], dfsE: number[] = []
  const edgeStart = (id: number): number => { const p = policy[id]; return p < 0 ? 0 : nodes[id].transStart[p] }
  const edgeEnd = (id: number): number => { const p = policy[id]; return p < 0 ? 0 : nodes[id].transStart[p + 1] }
  for (let s0 = 0; s0 < total; s0++) {
    if (idx[s0] !== -1) continue
    idx[s0] = low[s0] = counter++; stk.push(s0); onStk[s0] = 1; dfsV.push(s0); dfsE.push(edgeStart(s0))
    while (dfsV.length) {
      const v = dfsV[dfsV.length - 1]
      const e = dfsE[dfsE.length - 1]
      if (e < edgeEnd(v)) {
        dfsE[dfsE.length - 1] = e + 1
        const ww = nodes[v].nexts[e]
        if (idx[ww] === -1) { idx[ww] = low[ww] = counter++; stk.push(ww); onStk[ww] = 1; dfsV.push(ww); dfsE.push(edgeStart(ww)) }
        else if (onStk[ww]) { if (idx[ww] < low[v]) low[v] = idx[ww] }
      } else {
        dfsV.pop(); dfsE.pop()
        if (dfsV.length) { const p = dfsV[dfsV.length - 1]; if (low[v] < low[p]) low[p] = low[v] }
        if (low[v] === idx[v]) { const comp: number[] = []; for (;;) { const ww = stk.pop()!; onStk[ww] = 0; comp.push(ww); if (ww === v) break } comps.push(comp) }
      }
    }
  }
  const big = comps.filter((c) => c.length >= 768).sort((a, b) => b.length - a.length)
  say(`[m3] tarjanMs=${(performance.now() - t0t).toFixed(0)} blocks>=768=${big.length} sizes=${big.map((c) => c.length).join(',')}`)

  const pick = process.env.M3_BLOCKS ? process.env.M3_BLOCKS.split(',').map(Number) : big.map((_, i) => i)
  const only = process.env.M3_ONLY ? new Set(process.env.M3_ONLY.split(',')) : null
  const want = (m: string): boolean => !only || only.has(m)

  const posBuf = new Int32Array(total).fill(-1)

  for (const bi of pick) {
    if (bi < 0 || bi >= big.length) continue
    const members = big[bi]
    const n = members.length
    if (leftMs() < 20_000) { say(`[m3] block#${bi} 跳过：全局时间不足（剩 ${(leftMs() / 1000).toFixed(0)}s）`); break }
    for (let i = 0; i < n; i++) posBuf[members[i]] = i

    // ——— 建行：块内后继留在矩阵里，块外后继的 V 并入右端 ———
    const tBuild0 = performance.now()
    const rowJ: number[][] = new Array(n)
    const rowP: number[][] = new Array(n)
    const selfArr = new Float64Array(n)
    const rhsArr = new Float64Array(n)
    let improper = 0, nnzOff = 0
    for (let i = 0; i < n; i++) {
      const sid = members[i]
      const node = nodes[sid]
      const p = policy[sid]
      const acc = new Map<number, number>()
      let selfP = 0
      let rhs = node.actions[p].cost
      for (let k = node.transStart[p]; k < node.transStart[p + 1]; k++) {
        const nx = node.nexts[k]
        const pr = node.probs[k]
        if (nx === sid) { selfP += pr; continue }
        const lj = posBuf[nx]
        if (lj >= 0) acc.set(lj, (acc.get(lj) ?? 0) + pr)
        else rhs += pr * value[nx]
      }
      if (selfP >= 1 - 1e-12) improper++
      const pairs = [...acc.entries()].sort((a, b) => a[0] - b[0])
      rowJ[i] = pairs.map((e) => e[0])
      rowP[i] = pairs.map((e) => e[1])
      selfArr[i] = selfP
      rhsArr[i] = rhs
      nnzOff += pairs.length
    }

    // ——— 自环预折叠形式 x = bF + C x（GS/SOR/聚合用） ———
    const cs = new Int32Array(n + 1)
    for (let i = 0; i < n; i++) cs[i + 1] = cs[i] + rowJ[i].length
    const cIdx = new Int32Array(cs[n]), cVal = new Float64Array(cs[n])
    const bF = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const f = 1 / (1 - selfArr[i])
      bF[i] = rhsArr[i] * f
      let w2 = cs[i]
      for (let t = 0; t < rowJ[i].length; t++) { cIdx[w2] = rowJ[i][t]; cVal[w2] = rowP[i][t] * f; w2++ }
    }
    // ——— A = I − C（折叠版）与 A = I − P（未折叠版），列号升序、对角显式 ———
    const mkA = (folded: boolean): { A: Csr; b: Float64Array } => {
      const ptr = new Int32Array(n + 1)
      for (let i = 0; i < n; i++) ptr[i + 1] = ptr[i] + rowJ[i].length + 1
      const ai = new Int32Array(ptr[n]), av = new Float64Array(ptr[n])
      const bb = new Float64Array(n)
      for (let i = 0; i < n; i++) {
        const f = folded ? 1 / (1 - selfArr[i]) : 1
        bb[i] = rhsArr[i] * f
        let w2 = ptr[i]
        let placed = false
        for (let t = 0; t < rowJ[i].length; t++) {
          const j = rowJ[i][t]
          if (!placed && j > i) { ai[w2] = i; av[w2] = folded ? 1 : 1 - selfArr[i]; w2++; placed = true }
          ai[w2] = j; av[w2] = -rowP[i][t] * f; w2++
        }
        if (!placed) { ai[w2] = i; av[w2] = folded ? 1 : 1 - selfArr[i]; w2++ }
      }
      return { A: { n, ptr, idx: ai, val: av }, b: bb }
    }

    const buildMs = performance.now() - tBuild0

    // ——— 分组：命中向量 / 命中向量 × 前缀填充总数 ———
    const gA = new Int32Array(n), gB = new Int32Array(n)
    const mapA = new Map<string, number>(), mapB = new Map<string, number>()
    for (let i = 0; i < n; i++) {
      const st = nodes[members[i]].state
      const kA = st.targetHits.join('')
      let a = mapA.get(kA); if (a == null) { a = mapA.size; mapA.set(kA, a) }
      gA[i] = a
      const kB = `${kA}|${st.prefixFillLow + st.prefixFillHigh}`
      let bb2 = mapB.get(kB); if (bb2 == null) { bb2 = mapB.size; mapB.set(kB, bb2) }
      gB[i] = bb2
    }

    const rec: BlockRec = out.blocks[String(bi)] ?? { index: bi, n, nnzOffDiag: nnzOff, improperRows: improper, groupsByHits: mapA.size, groupsByHitsFill: mapB.size, methods: {} }
    rec.index = bi; rec.n = n; rec.nnzOffDiag = nnzOff; rec.improperRows = improper
    rec.groupsByHits = mapA.size; rec.groupsByHitsFill = mapB.size
    rec.runAt = new Date().toISOString()
    out.blocks[String(bi)] = rec

    // ——— 参考解：稀疏 LU（吃掉自己的副本） ———
    const luIdx: number[][] = new Array(n), luVal: number[][] = new Array(n)
    for (let i = 0; i < n; i++) { luIdx[i] = Array.from(cIdx.subarray(cs[i], cs[i + 1])); luVal[i] = Array.from(cVal.subarray(cs[i], cs[i + 1])) }
    const luB = bF.slice()
    const lu = sparseLu(n, luIdx, luVal, luB, Math.min(70_000, leftMs() - 15_000))
    if (!lu.x) {
      rec.ref = { status: '未完成', reason: lu.abort, facMs: +lu.facMs.toFixed(0) }
      say(`[m3] block#${bi} 参考解 LU 中止：${lu.abort}`)
      for (let i = 0; i < n; i++) posBuf[members[i]] = -1
      flush()
      continue
    }
    const ref = lu.x
    // 参考解自检：折叠系统的相对残差
    let refR = 0, refX = 0
    for (let i = 0; i < n; i++) {
      let v = bF[i]
      for (let t = cs[i]; t < cs[i + 1]; t++) v += cVal[t] * ref[cIdx[t]]
      const rr = Math.abs(v - ref[i]); if (rr > refR) refR = rr
      const ax = Math.abs(ref[i]); if (ax > refX) refX = ax
    }
    rec.ref = {
      status: 'ok', facMs: +lu.facMs.toFixed(1), subMs: +lu.subMs.toFixed(2), nnzLplusU: lu.nnz,
      relResidual: refR / Math.max(1, refX), maxRelErrVsSolveMdp: relErrVs(ref, (() => { const v = new Float64Array(n); for (let i = 0; i < n; i++) v[i] = value[members[i]]; return v })()),
    }
    say(`[m3] block#${bi} n=${n} nnzOff=${nnzOff} 组数 A/B=${mapA.size}/${mapB.size} LU fac=${lu.facMs.toFixed(0)}ms refRes=${(refR / Math.max(1, refX)).toExponential(2)} ${memStr()}`)
    flush()

    const TOL = 1e-12
    // ——— 方法1：ILU(0) + BiCGSTAB ———
    if (want('m1')) {
      const tA0 = performance.now()
      const fold = mkA(true)
      const mkaMs = performance.now() - tA0
      const r1 = bicgstab(fold.A, fold.b, ref, TOL, 2000)
      r1.buildMs = +buildMs.toFixed(2)
      r1.csrMs = +mkaMs.toFixed(2)
      r1.endToEndMs = +(buildMs + mkaMs + (r1.ms as number)).toFixed(2)
      rec.methods['m1 ILU0+BiCGSTAB 折叠'] = r1
      say(`[m3] block#${bi} m1折叠 ${JSON.stringify(r1)}`)
      const raw = mkA(false)
      const r1b = bicgstab(raw.A, raw.b, ref, TOL, 2000)
      rec.methods['m1 ILU0+BiCGSTAB 未折叠'] = r1b
      say(`[m3] block#${bi} m1未折叠 ${JSON.stringify(r1b)}`)
      if (r1.status !== 'ok' || r1.maxRelErr > 1e-9) {
        const r1g = gmres(fold.A, fold.b, ref, TOL, 2000, 30)
        rec.methods['m1b ILU0+GMRES(30) 折叠'] = r1g
        say(`[m3] block#${bi} m1b GMRES ${JSON.stringify(r1g)}`)
      }
      flush()
    }

    // ——— 方法2：聚合/解聚 ———
    if (want('m2')) {
      const cap = 6_000
      // 诊断：按命中向量分组后，各组的聚合逃逸率（1 − 组内平均行和），说明粗系统有多接近奇异
      const esc: number[] = new Array(mapA.size).fill(0)
      const cnt: number[] = new Array(mapA.size).fill(0)
      for (let i = 0; i < n; i++) { let s = 0; for (let t = cs[i]; t < cs[i + 1]; t++) s += cVal[t]; esc[gA[i]] += 1 - s; cnt[gA[i]]++ }
      const escR = esc.map((e, g) => e / cnt[g]).sort((a, b) => a - b)
      rec.aggEscape = { min: escR[0], median: escR[escR.length >> 1], max: escR[escR.length - 1], zeroGroups: escR.filter((e) => e < 1e-15).length }
      for (const k of [1, 3]) {
        for (const wm of ['uniform', 'residual'] as const) {
          const r2 = aggregation(cs, cIdx, cVal, bF, ref, gA, mapA.size, k, wm, TOL, 500, cap)
          rec.methods[`m2 加权Galerkin聚合(命中向量) k=${k} ${wm === 'uniform' ? '均匀权' : '残差权'}`] = r2
          say(`[m3] block#${bi} m2 hits k=${k} ${wm} ${JSON.stringify(r2)}`)
          flush()
        }
      }
      for (const k of [1, 3]) {
        const r2 = aggregationLsq(cs, cIdx, cVal, bF, ref, gA, mapA.size, k, TOL, 500, cap)
        rec.methods[`m2c 最小残差聚合(命中向量) k=${k}`] = r2
        say(`[m3] block#${bi} m2c lsq hits k=${k} ${JSON.stringify(r2)}`)
        flush()
      }
      // 命中向量分组不够就换更细的：命中向量 × 前缀填充总数
      const best = Math.min(...Object.entries(rec.methods).filter(([kk]) => kk.startsWith('m2')).map(([, v]) => Number(v.maxRelErr)))
      if (!(best <= 1e-9)) {
        for (const k of [1, 3]) {
          const r2 = aggregationLsq(cs, cIdx, cVal, bF, ref, gB, mapB.size, k, TOL, 500, cap)
          rec.methods[`m2d 最小残差聚合(命中×前缀填充) k=${k}`] = r2
          say(`[m3] block#${bi} m2d lsq fill k=${k} ${JSON.stringify(r2)}`)
          flush()
        }
        const r2g = aggregation(cs, cIdx, cVal, bF, ref, gB, mapB.size, 1, 'uniform', TOL, 500, cap)
        rec.methods['m2e 加权Galerkin聚合(命中×前缀填充) k=1 均匀权'] = r2g
        say(`[m3] block#${bi} m2e galerkin fill k=1 ${JSON.stringify(r2g)}`)
        flush()
      }
    }

    // ——— 方法3：SOR 对照 ———
    if (want('m3')) {
      for (const om of [1.0, 1.5, 1.9]) {
        const r3 = sor(cs, cIdx, cVal, bF, ref, om, TOL, 20000, 4_000)
        rec.methods[`m3 SOR ω=${om.toFixed(1)}`] = r3
        say(`[m3] block#${bi} SOR ω=${om} ${JSON.stringify(r3)}`)
        flush()
      }
    }

    for (let i = 0; i < n; i++) posBuf[members[i]] = -1
    flush()
    say(`[m3] block#${bi} 完成，用时累计 ${(elapsed() / 1000).toFixed(0)}s ${memStr()}`)
  }

  flush()
  say(`[m3] done totalMs=${elapsed().toFixed(0)} ${memStr()}`)
}

main().catch((e) => { console.error(e); try { (out as Record<string, unknown>).error = String((e && (e as Error).stack) || e); flush() } catch { /* ignore */ } process.exit(1) })
