/**
 * 占空比实测的后处理：把 bench2-duty-*.json 里的 allWindows 还原成一条连续的 CPU 时间线，
 * 再按严格滑动窗口重新统计占比。
 *
 * 时间线还原：每个采样窗口覆盖 [tMs-wallMs, tMs]，窗口内的 cpuMs 按线性速率摊平；
 * 相邻窗口首尾相接（有缝隙就贴到前一个窗口末尾）。滑动窗口的 CPU 用积分取差得到，
 * 占比 = 窗口 CPU 毫秒 / 窗口宽度毫秒。
 *
 * 用法：
 *   node bench-out/duty-windows.mjs <标签>=<json路径>[=<ps采样路径>] ...
 *   node bench-out/duty-windows.mjs <json路径> ...
 *   附加 --json=<输出路径> 把结果存成 JSON
 * author: wangjie
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { basename } from 'node:path'

const WIN_100 = { width: 100, step: 10, name: '100ms' }
const WIN_1S = { width: 1000, step: 100, name: '1s' }
const SKIP_HEAD_MS = 1000 // 稳态口径跳过的启动时间

/** 把采样窗口列表还原成首尾相接的 CPU 时间线片段 */
function toSegments(windows) {
  const segs = []
  let prevEnd = null
  for (const w of windows) {
    let start = prevEnd === null ? w.tMs - w.wallMs : prevEnd
    const end = w.tMs
    if (end <= start) { prevEnd = end; continue }
    segs.push({ start, end, cpu: w.cpuMs })
    prevEnd = end
  }
  return segs
}

/** 时间线上 [起点, t] 的累计 CPU 毫秒 */
function makeCum(segs) {
  const cum = new Float64Array(segs.length + 1)
  for (let i = 0; i < segs.length; i++) cum[i + 1] = cum[i] + segs[i].cpu
  const t0 = segs[0].start
  const tEnd = segs[segs.length - 1].end
  return (t) => {
    if (t <= t0) return 0
    if (t >= tEnd) return cum[segs.length]
    let lo = 0, hi = segs.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (segs[mid].end <= t) lo = mid + 1; else hi = mid
    }
    const s = segs[lo]
    return cum[lo] + s.cpu * ((t - s.start) / (s.end - s.start))
  }
}

const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.round(q * (sorted.length - 1)))] : NaN)

/** 严格滑动窗口统计 */
function slide(segs, width, step, fromMs) {
  const t0 = Math.max(segs[0].start, fromMs ?? segs[0].start)
  const tEnd = segs[segs.length - 1].end
  if (tEnd - t0 < width) return { n: 0, p50: NaN, p90: NaN, max: NaN, over30: NaN }
  const cum = makeCum(segs)
  const ratios = []
  for (let s = t0; s + width <= tEnd + 1e-6; s += step) ratios.push((cum(s + width) - cum(s)) / width)
  const sorted = [...ratios].sort((a, b) => a - b)
  return {
    n: ratios.length,
    p50: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    max: sorted[sorted.length - 1],
    over30: ratios.filter((r) => r > 0.3).length / ratios.length,
  }
}

/** 日志里若有分候选进度就取候选 1 的墙钟，取不到返回 null */
function candidate1WallMs(jsonPath) {
  const logPath = jsonPath.replace(/\.json$/, '-log.txt')
  if (!existsSync(logPath)) return null
  const text = readFileSync(logPath, 'utf8')
  const m = text.match(/候选\s*1[^\n]*?墙钟[=:：]\s*([\d.]+)\s*ms/)
  return m ? Number(m[1]) : null
}

/** 外部 ps 采样：每行 "<epoch秒> <%cpu> <M:SS.ss>" */
function parsePs(path) {
  if (!path || !existsSync(path)) return null
  const rows = []
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.trim().match(/^([\d.]+)\s+([\d.]+)\s+(\d+):(\d+\.\d+)$/)
    if (!m) continue
    rows.push({ t: Number(m[1]), pct: Number(m[2]), cpu: Number(m[3]) * 60 + Number(m[4]) })
  }
  if (rows.length < 3) return null
  const pct = rows.map((r) => r.pct).sort((a, b) => a - b)
  const deltas = []
  for (let i = 1; i < rows.length; i++) {
    const dw = rows[i].t - rows[i - 1].t
    const dc = rows[i].cpu - rows[i - 1].cpu
    if (dw > 0.05 && dc >= 0) deltas.push(dc / dw)
  }
  const ds = [...deltas].sort((a, b) => a - b)
  return {
    samples: rows.length,
    pctP50: quantile(pct, 0.5) / 100,
    pctMax: pct[pct.length - 1] / 100,
    deltaP50: quantile(ds, 0.5),
    deltaP90: quantile(ds, 0.9),
    deltaMax: ds[ds.length - 1],
    deltaOver30: ds.filter((r) => r > 0.3).length / ds.length,
  }
}

function analyse(label, jsonPath, psPath) {
  const raw = JSON.parse(readFileSync(jsonPath, 'utf8'))
  const segs = toSegments(raw.allWindows)
  const empty = { n: 0, p50: NaN, p90: NaN, max: NaN, over30: NaN }
  // 不节拍时求解全程不让出，进程内采样器一次都没触发，只能给总量与外部采样
  if (!segs.length) {
    return {
      label, workMs: raw.workMs, restMs: raw.restMs,
      totalCpuMs: raw.startup.cpuMs + raw.solve.cpuMs,
      totalWallMs: raw.startup.wallMs + raw.solve.wallMs,
      solveCpuMs: raw.solve.cpuMs, solveWallMs: raw.solve.wallMs,
      v0: raw.v0, progressTicks: raw.progressTicks,
      timelineMs: 0, timelineCpuMs: 0, noWindows: true,
      w100: empty, w1s: empty, w100steady: empty, w1sSteady: empty,
      cand1WallMs: candidate1WallMs(jsonPath), ps: parsePs(psPath),
    }
  }
  const t0 = segs[0].start
  const out = {
    label,
    workMs: raw.workMs,
    restMs: raw.restMs,
    totalCpuMs: raw.startup.cpuMs + raw.solve.cpuMs,
    totalWallMs: raw.startup.wallMs + raw.solve.wallMs,
    solveCpuMs: raw.solve.cpuMs,
    solveWallMs: raw.solve.wallMs,
    v0: raw.v0,
    progressTicks: raw.progressTicks,
    timelineMs: segs[segs.length - 1].end - t0,
    timelineCpuMs: segs.reduce((s, x) => s + x.cpu, 0),
    w100: slide(segs, WIN_100.width, WIN_100.step),
    w1s: slide(segs, WIN_1S.width, WIN_1S.step),
    w100steady: slide(segs, WIN_100.width, WIN_100.step, t0 + SKIP_HEAD_MS),
    w1sSteady: slide(segs, WIN_1S.width, WIN_1S.step, t0 + SKIP_HEAD_MS),
    cand1WallMs: candidate1WallMs(jsonPath),
    ps: parsePs(psPath),
  }
  return out
}

const pct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—')
const sec = (ms) => `${(ms / 1000).toFixed(1)}s`

const args = process.argv.slice(2)
const jsonOut = args.find((a) => a.startsWith('--json='))?.slice(7)
const specs = args.filter((a) => !a.startsWith('--'))
const results = []
for (const spec of specs) {
  const parts = spec.split('=')
  const [label, jsonPath, psPath] = parts.length >= 2 ? parts : [basename(parts[0]).replace(/\.json$/, ''), parts[0], undefined]
  if (!existsSync(jsonPath)) { console.log(`[跳过] 找不到 ${jsonPath}`); continue }
  results.push(analyse(label, jsonPath, psPath))
}

for (const r of results) {
  console.log(`\n=== ${r.label}  (work=${r.workMs}ms rest=${r.restMs}ms 让出点=${r.progressTicks})`)
  console.log(`  总 CPU=${sec(r.totalCpuMs)}  总墙钟=${sec(r.totalWallMs)}  整体占比=${pct(r.totalCpuMs / r.totalWallMs)}`)
  console.log(`  时间线长度=${sec(r.timelineMs)} 时间线 CPU=${sec(r.timelineCpuMs)}（与总 CPU 对账）`)
  console.log(`  100ms 滑窗(步长10ms, 全程 n=${r.w100.n})  p50=${pct(r.w100.p50)} p90=${pct(r.w100.p90)} max=${pct(r.w100.max)} 超30%占比=${pct(r.w100.over30)}`)
  console.log(`  100ms 滑窗(跳过前1s, n=${r.w100steady.n})  p50=${pct(r.w100steady.p50)} p90=${pct(r.w100steady.p90)} max=${pct(r.w100steady.max)} 超30%占比=${pct(r.w100steady.over30)}`)
  console.log(`  1s  滑窗(步长100ms, 全程 n=${r.w1s.n})     p50=${pct(r.w1s.p50)} p90=${pct(r.w1s.p90)} max=${pct(r.w1s.max)} 超30%占比=${pct(r.w1s.over30)}`)
  console.log(`  1s  滑窗(跳过前1s, n=${r.w1sSteady.n})     p50=${pct(r.w1sSteady.p50)} p90=${pct(r.w1sSteady.p90)} max=${pct(r.w1sSteady.max)} 超30%占比=${pct(r.w1sSteady.over30)}`)
  console.log(`  候选1 单独墙钟=${r.cand1WallMs === null ? '未拆' : sec(r.cand1WallMs)}   V0=${r.v0.map((v) => v.toFixed(2)).join(' / ')}`)
  if (r.ps) {
    console.log(`  外部 ps（${r.ps.samples} 次, 0.5s 间隔）%cpu p50=${pct(r.ps.pctP50)} max=${pct(r.ps.pctMax)}`)
    console.log(`  外部 ps 累计 CPU 差分（真 0.5s 窗口）p50=${pct(r.ps.deltaP50)} p90=${pct(r.ps.deltaP90)} max=${pct(r.ps.deltaMax)} 超30%占比=${pct(r.ps.deltaOver30)}`)
  }
}

if (jsonOut) { writeFileSync(jsonOut, JSON.stringify(results, null, 2)); console.log(`\n[写出] ${jsonOut}`) }
