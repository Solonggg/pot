/**
 * 官网 UI 控件套件素材抓取（一次性，不入常规管线）。
 *
 * 用途：把 pathofexile2.com skilltree 面板的按钮/下拉/输入框/面板装饰素材下载到
 * resources/fx-assets/ui-kit/，供 poe2-ui.css 经 pot-icon://r/ui-kit/ 协议引用。
 *
 * 独立于 tooltip 的 fx-assets/ui/（后者由 build-fx-skills 管理并会 prune 非清单文件），
 * 故用 ui-kit/ 子目录（已加入 pot-icon ASSET_DIRS 白名单），两套素材互不干扰。
 *
 * 磁盘缓存：cache/ 下按 URL sha1 落 .bin，命中即零网络（重跑近零流量）。
 * 签名 URL 的 key 换版会失效——失败会打印失败的逻辑名与 URL，按 README 重扫 CSS 取新 key。
 *
 * 产出 manifest.json：{ "<name>": { file, source } }（非游戏内容数据，允许 JSON）。
 *
 * 运行：npm run pipeline:ui-assets
 * author: wangjie
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOST, UI_ASSETS, landingName } from './assets.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const CACHE_DIR = resolve(HERE, 'cache')
const OUT_DIR = resolve(HERE, '..', '..', 'resources', 'fx-assets', 'ui-kit')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
const TIMEOUT_MS = 30_000
const RETRIES = 2

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** URL → 二进制缓存路径（sha1）。 */
function cacheBinPath(url) {
  return resolve(CACHE_DIR, createHash('sha1').update(url).digest('hex') + '.bin')
}

/** 图片魔数校验（webp RIFF….WEBP 或 png \x89PNG），防把 403/HTML 错误页当图片落盘。 */
function isImage(buf) {
  const webp =
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  const png =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  return webp || png
}

/** 抓取单素材二进制（优先缓存），返回 Buffer；失败抛错。 */
async function fetchBinary(url) {
  const cp = cacheBinPath(url)
  if (existsSync(cp)) {
    const buf = readFileSync(cp)
    if (buf.length > 0) return buf
  }
  let lastErr
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) await sleep(500 * attempt)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(url, {
        headers: {
          'user-agent': UA,
          accept: 'image/webp,image/*,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.9'
        },
        signal: ctrl.signal
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length === 0) throw new Error('空响应')
      writeFileSync(cp, buf)
      return buf
    } catch (e) {
      lastErr = e
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(`抓取失败 ${url}: ${lastErr && lastErr.message}`)
}

async function main() {
  mkdirSync(CACHE_DIR, { recursive: true })
  mkdirSync(OUT_DIR, { recursive: true })

  const manifest = {}
  const failures = []
  let bytes = 0

  for (const asset of UI_ASSETS) {
    const file = landingName(asset.url)
    const url = HOST + asset.url
    try {
      const buf = await fetchBinary(url)
      if (!isImage(buf)) {
        failures.push(`${asset.name}: 非图片（可能签名失效返回错误页）→ ${url}`)
        continue
      }
      writeFileSync(resolve(OUT_DIR, file), buf)
      manifest[asset.name] = { file, source: asset.url }
      bytes += buf.length
      console.log(`  ✓ ${asset.name} → ui-kit/${file} (${(buf.length / 1024).toFixed(1)} KB)`)
    } catch (e) {
      failures.push(`${asset.name}: ${e.message}`)
    }
  }

  // 自愈：ui-kit/ 只应含清单文件 + manifest.json，删除历史残留。
  const keep = new Set([...Object.values(manifest).map((v) => v.file), 'manifest.json'])
  for (const name of readdirSync(OUT_DIR)) {
    const p = resolve(OUT_DIR, name)
    if (statSync(p).isFile() && !keep.has(name)) rmSync(p)
  }

  writeFileSync(resolve(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')

  console.log(
    `\nUI 套件：${Object.keys(manifest).length}/${UI_ASSETS.length} 素材命中，` +
      `${(bytes / 1024).toFixed(1)} KB → ${OUT_DIR}`
  )
  if (failures.length) {
    console.error(`\n❌ ${failures.length} 个素材失败（签名可能换版失效，按 README 重扫 CSS 取新 key）：`)
    for (const f of failures) console.error('   ' + f)
    process.exit(1)
  }
  console.log('✅ 全部素材下载完成，manifest.json 已写入。')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
