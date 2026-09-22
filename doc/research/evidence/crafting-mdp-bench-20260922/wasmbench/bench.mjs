import { readFileSync } from 'node:fs'
// 规模对齐实测：3.27 万状态、634 万转移（平均每状态 194 条）
const n = 32700, deg = 194, m = n * deg
const wasmMem = new WebAssembly.Memory({ initial: Math.ceil((m * 8 + n * 12 + 8) / 65536) + 1 })
const buf = wasmMem.buffer
let off = 0
const start = new Int32Array(buf, off, n + 1); off += (n + 1) * 4; off = (off + 7) & ~7
const nexts = new Int32Array(buf, off, m); const oNexts = off; off += m * 4
const probs = new Float32Array(buf, off, m); const oProbs = off; off += m * 4
const v = new Float64Array(buf, off, n); const oV = off
for (let i = 0; i <= n; i++) start[i] = i * deg
let seed = 1
for (let k = 0; k < m; k++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; nexts[k] = seed % n; probs[k] = 1 / deg }
const gamma = 0.999
function jsSweep() {
  let delta = 0
  for (let i = 0; i < n; i++) {
    let acc = 0; const b = start[i + 1]
    for (let k = start[i]; k < b; k++) acc += probs[k] * v[nexts[k]]
    const nv = 1 + gamma * acc; const d = nv - v[i]; delta += d < 0 ? -d : d; v[i] = nv
  }
  return delta
}
function time(label, fn, rounds = 30) {
  v.fill(0); for (let i = 0; i < 3; i++) fn()
  const t = performance.now(); for (let i = 0; i < rounds; i++) fn()
  const per = (performance.now() - t) / rounds
  console.log(label.padEnd(12), per.toFixed(2), 'ms/sweep', (m / per / 1e3).toFixed(0), "M edge/s")
  return per
}
const js = time('js', jsSweep)
for (const f of ['gs.wasm', 'gs_simd.wasm']) {
  const { instance } = await WebAssembly.instantiate(readFileSync(f), { env: { memory: wasmMem, abort() {} } })
  const sw = instance.exports.sweep
  const w = time(f, () => sw(n, start.byteOffset, oNexts, oProbs, oV, gamma))
  console.log('  speedup vs js', (js / w).toFixed(2) + 'x')
}
