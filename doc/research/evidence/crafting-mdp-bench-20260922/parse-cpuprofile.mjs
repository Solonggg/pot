// 汇总 .cpuprofile：按函数（名+文件:行）聚合 self time，输出前 N。用法：node parse-cpuprofile.mjs <file.cpuprofile> [N]
import { readFileSync } from 'node:fs'
const [file, nStr] = process.argv.slice(2)
const N = +(nStr ?? 15)
const prof = JSON.parse(readFileSync(file, 'utf8'))
const byId = new Map(prof.nodes.map((n) => [n.id, n]))
const selfUs = new Map()
let totalUs = 0
for (let i = 0; i < prof.samples.length; i++) {
  const dt = prof.timeDeltas[i] ?? 0
  if (dt <= 0) continue
  totalUs += dt
  selfUs.set(prof.samples[i], (selfUs.get(prof.samples[i]) ?? 0) + dt)
}
const agg = new Map()
for (const [id, us] of selfUs) {
  const n = byId.get(id)
  const cf = n.callFrame
  const url = (cf.url || '').replace(/^file:\/\//, '').split('/').slice(-2).join('/')
  const key = `${cf.functionName || '(anonymous)'} @ ${url || '(native)'}:${cf.lineNumber + 1}`
  agg.set(key, (agg.get(key) ?? 0) + us)
}
const rows = [...agg].sort((a, b) => b[1] - a[1])
console.log(`total sampled ms=${(totalUs / 1000).toFixed(0)}`)
for (const [k, us] of rows.slice(0, N)) console.log(`${((us / totalUs) * 100).toFixed(1).padStart(5)}%  ${(us / 1000).toFixed(0).padStart(6)}ms  ${k}`)
// 额外：按文件聚合
const byFile = new Map()
for (const [k, us] of rows) { const f = k.split(' @ ')[1].split(':')[0]; byFile.set(f, (byFile.get(f) ?? 0) + us) }
console.log('--- by file ---')
for (const [f, us] of [...byFile].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`${((us / totalUs) * 100).toFixed(1).padStart(5)}%  ${f}`)
