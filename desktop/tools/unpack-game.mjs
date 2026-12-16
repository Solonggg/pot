/**
 * 游戏文件解包（研究用）：按目录树还原 Bundles2 / Content.ggpk 内的文件，并输出目录汇总。
 *
 * 用法：
 *   node tools/unpack-game.mjs <游戏根目录或 Content.ggpk> <输出目录> [前缀...]
 *   前缀缺省为 DEFAULT_PREFIXES（数据表、词缀描述与轻量 metadata）；传 "all" 解全部（数百 GB，慎用）。
 *
 * 产物：
 *   <输出目录>/<游戏内路径>      还原后的文件
 *   <输出目录>/_dirs.tsv         全量 index 的目录汇总（深度 1–4：文件数、解压后体积、主要扩展名）
 *   <输出目录>/_manifest.json    解包时间、index sha256、前缀与文件数
 *
 * 依赖 resources/bin/pot-bundle.exe（list / extract / index）；extract 按 basename 平铺输出，
 * 这里按输入顺序把平铺文件移回原目录结构。只读游戏目录，不改写任何游戏文件。
 * author: wangjie
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SIDECAR = resolve(
  HERE,
  '../resources/bin',
  process.platform === 'win32' ? 'pot-bundle.exe' : 'pot-bundle'
)

/** 默认只解研究常用的文本与数据；贴图、模型、着色器缓存体积巨大且无文本价值。 */
const DEFAULT_PREFIXES = ['data/', 'metadata/']
const DEFAULT_EXCLUDES = [
  'metadata/effects/',
  'metadata/terrain/',
  'metadata/art/',
  'metadata/materials/',
  'metadata/enginegraphs/',
  'metadata/legacy/',
]

function sidecar(args) {
  const out = execFileSync(SIDECAR, args, { encoding: 'utf8', maxBuffer: 1 << 30 })
  return JSON.parse(out)
}

/** 游戏根目录 → sidecar root：Steam 为 Bundles2 目录，独立客户端为 Content.ggpk 文件。 */
function resolveRoot(p) {
  if (/\.ggpk$/i.test(p)) return p
  const ggpk = join(p, 'Content.ggpk')
  if (existsSync(ggpk)) return ggpk
  const bundles = join(p, 'Bundles2')
  return existsSync(bundles) ? bundles : p
}

function summarize(files) {
  const agg = new Map()
  for (const f of files) {
    const parts = f.path.split('/')
    const ext = (parts[parts.length - 1].match(/\.[^./]+$/) || ['(none)'])[0]
    for (let d = 1; d <= Math.min(4, parts.length - 1); d++) {
      const key = parts.slice(0, d).join('/')
      let a = agg.get(key)
      if (!a) agg.set(key, (a = { n: 0, size: 0, ext: {} }))
      a.n++
      a.size += f.size
      a.ext[ext] = (a.ext[ext] || 0) + 1
    }
  }
  const rows = [...agg]
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([key, a]) => {
      const ext = Object.entries(a.ext)
        .sort((x, y) => y[1] - x[1])
        .slice(0, 4)
        .map(([e, n]) => `${e}:${n}`)
        .join(',')
      return [key.split('/').length, key, a.n, (a.size / 1048576).toFixed(1), ext].join('\t')
    })
  return ['depth\tpath\tfiles\tsizeMB\ttopExt', ...rows].join('\n')
}

function main() {
  const [gameArg, outArg, ...prefixArgs] = process.argv.slice(2)
  if (!gameArg || !outArg) {
    console.error('用法：node tools/unpack-game.mjs <游戏根目录或 Content.ggpk> <输出目录> [前缀...|all]')
    process.exit(1)
  }
  const root = resolveRoot(gameArg)
  const outDir = resolve(outArg)
  const all = prefixArgs.includes('all')
  const prefixes = all ? [''] : prefixArgs.length ? prefixArgs.map((p) => p.toLowerCase()) : DEFAULT_PREFIXES
  const excludes = all || prefixArgs.length ? [] : DEFAULT_EXCLUDES

  console.log(`[unpack] 读取 index：${root}`)
  const listed = sidecar(['list', root])
  if (!listed.ok) throw new Error(listed.error)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, '_dirs.tsv'), summarize(listed.files))

  const wanted = listed.files
    .map((f) => f.path)
    .filter((p) => prefixes.some((x) => p.startsWith(x)) && !excludes.some((x) => p.startsWith(x)))
  console.log(`[unpack] index ${listed.count} 个文件，本次解出 ${wanted.length} 个`)

  const flat = join(outDir, '_flat')
  rmSync(flat, { recursive: true, force: true })
  const pathsFile = join(outDir, '_paths.txt')
  writeFileSync(pathsFile, wanted.join('\n'))
  const res = sidecar(['extract', root, flat, '--paths-file', pathsFile])
  const failed = new Set(res.failures.map((f) => f.path))

  // extract 的 extracted 与输入同序（跳过失败项），据此把平铺文件移回原目录。
  let i = 0
  for (const p of wanted) {
    if (failed.has(p)) continue
    const dest = join(outDir, p)
    mkdirSync(dirname(dest), { recursive: true })
    renameSync(res.extracted[i++], dest)
  }
  rmSync(flat, { recursive: true, force: true })
  rmSync(pathsFile, { force: true })

  const index = sidecar(['index', root])
  writeFileSync(
    join(outDir, '_manifest.json'),
    JSON.stringify(
      {
        unpackedAt: new Date().toISOString(),
        root,
        indexSha256: index.sha256,
        prefixes,
        excludes,
        extracted: i,
        failures: res.failures,
      },
      null,
      2,
    ),
  )
  console.log(`[unpack] 完成：${i} 个文件 → ${outDir}（失败 ${res.failures.length}）`)
  if (statSync(outDir).isDirectory() && res.failures.length) process.exitCode = 2
}

main()
