// 时间片测试（带分配版本）：工作段每次内层迭代分配临时对象，模拟建图阶段的 transition() 垃圾；
// 主线程每 1 秒采样一次 process.cpuUsage 增量，报告 1 秒窗口的最大值与均值。
// 用法：node duty2.mjs <work ms> <rest ms> <alloc 0|1>
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { setTimeout as sleep } from 'node:timers/promises'
if (isMainThread) {
  const [work, rest, alloc] = process.argv.slice(2).map(Number)
  const w = new Worker(new URL(import.meta.url), { workerData: { work, rest, alloc, total: 8000 } })
  const windows = []
  let last = process.cpuUsage(); let lastT = performance.now()
  const timer = setInterval(() => {
    const now = process.cpuUsage(); const t = performance.now()
    windows.push((now.user - last.user + now.system - last.system) / 1000 / (t - lastT) * 100)
    last = now; lastT = t
  }, 1000)
  const c0 = process.cpuUsage(); const t0 = performance.now()
  w.on('message', (m) => {
    clearInterval(timer)
    const c = process.cpuUsage(c0); const wall = performance.now() - t0
    const mx = Math.max(...windows); const avg = windows.reduce((a, b) => a + b, 0) / windows.length
    console.log(JSON.stringify({ work, rest, alloc, ...m, procCpuPctTotal: +((c.user + c.system) / 1000 / wall * 100).toFixed(1), window1s: { max: +mx.toFixed(1), avg: +avg.toFixed(1), all: windows.map((x) => +x.toFixed(1)) }, rssMB: +(process.memoryUsage().rss / 1048576).toFixed(0) }))
  })
} else {
  const { work, rest, alloc, total } = workerData
  const n = 1_000_000; const start = new Int32Array(n + 1); const nexts = new Int32Array(n * 6); const probs = new Float64Array(n * 6); const v = new Float64Array(n)
  for (let i = 0; i <= n; i++) start[i] = i * 6
  for (let i = 0; i < n * 6; i++) { nexts[i] = (i * 7919) % n; probs[i] = 1 / 6 }
  let sweeps = 0, iter = 0, objs = 0; const t0 = performance.now(); let threadCpu = 0; let sink = 0
  while (performance.now() - t0 < total) {
    const s = performance.now(); const cs = process.cpuUsage()
    while (performance.now() - s < work) {
      const end = Math.min(iter + 5000, n)
      for (let i = iter; i < end; i++) {
        let acc = 0
        for (let k = start[i]; k < start[i + 1]; k++) {
          if (alloc) { const t = { next: nexts[k], prob: probs[k], tag: k & 7 }; acc += t.prob * v[t.next]; objs++; if ((k & 1023) === 0) sink += t.tag } else acc += probs[k] * v[nexts[k]]
        }
        v[i] = 1 + 0.999 * acc
      }
      iter = end === n ? (sweeps++, 0) : end
    }
    const ce = process.cpuUsage(cs); threadCpu += ce.user + ce.system
    await sleep(rest)
  }
  parentPort.postMessage({ sweeps, objsAllocated: objs, workSegCpuPct: +(threadCpu / 1000 / (performance.now() - t0) * 100).toFixed(1), sink })
}
