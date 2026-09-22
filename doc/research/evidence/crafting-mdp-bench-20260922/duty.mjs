// 协作式时间片：算 N ms 让出 M ms，测 process.cpuUsage 口径下的占用
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { setTimeout as sleep } from 'node:timers/promises'
if (isMainThread) {
  const rss0 = process.memoryUsage()
  console.log('baseline rss MB', (rss0.rss/1048576).toFixed(1), 'heap', (rss0.heapUsed/1048576).toFixed(1), 'ext', (rss0.external/1048576).toFixed(1), 'ab', (rss0.arrayBuffers/1048576).toFixed(1))
  const w = new Worker(new URL(import.meta.url), { workerData: { work: 20, rest: 180, total: 6000 } })
  const c0 = process.cpuUsage(); const t0 = performance.now()
  w.on('message', (m) => {
    const c = process.cpuUsage(c0); const wall = performance.now() - t0
    console.log('worker done', m, 'proc cpu% =', ((c.user + c.system) / 1000 / wall * 100).toFixed(1))
    const mu = process.memoryUsage()
    console.log('after rss MB', (mu.rss/1048576).toFixed(1), 'heap', (mu.heapUsed/1048576).toFixed(1), 'ab', (mu.arrayBuffers/1048576).toFixed(1))
  })
} else {
  const { work, rest, total } = workerData
  // 5000 万级稀疏 GS 模拟数据（约 80MB TypedArray）
  const n = 2_000_000; const start = new Int32Array(n + 1); const nexts = new Int32Array(n * 6); const probs = new Float32Array(n * 6); const v = new Float64Array(n)
  for (let i = 0; i <= n; i++) start[i] = i * 6
  for (let i = 0; i < n * 6; i++) { nexts[i] = (i * 7919) % n; probs[i] = 1 / 6 }
  let sweeps = 0, iter = 0; const t0 = performance.now(); let cpu = 0
  while (performance.now() - t0 < total) {
    const s = performance.now(); const cs = process.cpuUsage()
    while (performance.now() - s < work) {
      const end = Math.min(iter + 20000, n)
      for (let i = iter; i < end; i++) { let acc = 0; for (let k = start[i]; k < start[i+1]; k++) acc += probs[k] * v[nexts[k]]; v[i] = 1 + 0.999 * acc }
      iter = end === n ? (sweeps++, 0) : end
    }
    const ce = process.cpuUsage(cs); cpu += ce.user + ce.system
    await sleep(rest)
  }
  parentPort.postMessage({ sweeps, threadCpuPct: (cpu / 1000 / (performance.now() - t0) * 100).toFixed(1), abMB: ((n*6*8 + n*8 + n*4)/1048576).toFixed(0) })
}
