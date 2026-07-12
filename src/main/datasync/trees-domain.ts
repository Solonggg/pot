/**
 * 天赋树 / 异界树同步域（应用内数据同步 · 第三阶段）。
 * 复用构建管线抽出的抓取+解析+组装纯模块（../../../pipeline/lib/trees.mjs buildTrees）
 * 与写库器（../../../pipeline/build-trees/write-db.mjs writeTreePayloads），运行时形态与管线等价：
 *   版本解析 + 抓六份三语树 JSON（passive×3 + atlas×3）→ 合并双 TreePayload（预计算坐标 / 三语 name-stats /
 *   单向邻接）→ 节点图标本地化（tree-icons/）→ 官网 14 图集 JSON+图本地化（tree-sprites/，meta.image 改写）
 *   → 写 tree_payload 两行（passive/atlas）→ invalidateTreeCache 换库生效。
 *
 * 抓取：不落磁盘缓存（每次取 poe2db 最新数据；单请求失败重试一次）。任一树 JSON 抓取/解析失败即抛错
 *   整域中止（withWritableDb 未触发，磁盘副本不变）；素材下载失败仅回退省略该 icon / 该图集，不中止整域。
 * 素材双根：节点图标 / 图集下载到 userData/fx-assets/{tree-icons,tree-sprites}；已存在于 userData 或打包
 *   resources/fx-assets 的不重复下载（图集 JSON 因随版本变，始终写 userData 侧刷新）。
 * 缓存失效：由注册表 runDomain 换库后统一调 invalidateGameDb()→invalidateTreeCache()（本阶段已并入），
 *   本域不自行处理。
 * author: wangjie
 */
import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs'
import { extname, join } from 'path'
import { pool } from '../../../pipeline/lib/pool.mjs'
import { buildTrees } from '../../../pipeline/lib/trees.mjs'
import { writeTreePayloads } from '../../../pipeline/build-trees/write-db.mjs'
import { withWritableDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
const CAT_ICON = 'tree-icons'
const CAT_SPRITE = 'tree-sprites'

// 官网 poecdn 渲染图集（与 build-trees/index.mjs 一致）：底图 / 组底 / 头框 / 连线
// + 技能图集三态（skills / skills-disabled / mastery-effect-active） / 珠宝 / 珠宝半径 + 8 职业底图。
const SPRITE_BASE = 'https://web.poecdn.com/image/passive-skill/poe2'
const SPRITE_NAMES = [
  'background',
  'group-background',
  'frame',
  'line',
  'skills',
  'skills-disabled',
  'mastery-effect-active',
  'jewel',
  'jewel-radius',
  'background-witch',
  'background-ranger',
  'background-warrior',
  'background-sorceress',
  'background-huntress',
  'background-mercenary',
  'background-monk',
  'background-druid'
]

/** userData 侧素材根（运行时同步下载目标，读侧优先）。 */
function userFxAssetsDir(): string {
  return join(app.getPath('userData'), 'fx-assets')
}
/** 打包侧素材根（读侧回退；与 icons/index.ts fxAssetsDir 一致）。 */
function bundledFxAssetsDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'fx-assets')
    : join(app.getAppPath(), 'resources', 'fx-assets')
}

/**
 * 抓单页文本（不缓存，取最新）。失败重试一次后抛错——树 JSON 抓取失败即整域中止；
 * 版本探测处（trees.mjs probeVersion / resolveVersion）已 try/catch，抛错不影响探测回退。
 */
async function fetchText(url: string): Promise<{ text: string; cached: boolean }> {
  let lastErr = ''
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'application/json,text/html,*/*', 'accept-language': 'en-US,en;q=0.9' }
      })
      if (res.ok) return { text: await res.text(), cached: false }
      lastErr = `HTTP ${res.status}`
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e)
    }
  }
  throw new Error(`${lastErr || '抓取失败'}: ${url}`)
}

/** 下载二进制素材（节点图标 / 图集图）；失败重试一次，仍失败返回 null。 */
async function fetchBinary(url: string): Promise<Buffer | null> {
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'image/webp,image/*,*/*;q=0.8' } })
      if (!res.ok) continue
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > 0) return buf
    } catch {
      /* 重试 */
    }
  }
  return null
}

/** 某素材相对路径是否已存在于任一根（userData 优先 / 打包回退），非空即视作已就绪。 */
function assetExists(rel: string): boolean {
  for (const root of [userFxAssetsDir(), bundledFxAssetsDir()]) {
    const p = join(root, rel)
    try {
      if (existsSync(p) && statSync(p).size > 0) return true
    } catch {
      /* 忽略 */
    }
  }
  return false
}

/**
 * 节点图标 URL 集合 → 裸文件名映射（basename 全小写，去 query；撞名加 sha1 前 8 位前缀）。
 * 与 pipeline/build-trees/index.mjs mapIconNames 逻辑一致（节点 icon 存裸名，读侧前缀 tree-icons/）。
 */
function mapIconNames(urls: Iterable<string>): Map<string, string> {
  const byBn = new Map<string, string[]>()
  for (const u of urls) {
    const bn = (u.split('/').pop() ?? '').split('?')[0].toLowerCase()
    if (!byBn.has(bn)) byBn.set(bn, [])
    byBn.get(bn)!.push(u)
  }
  const urlToName = new Map<string, string>()
  for (const [bn, us] of byBn) {
    if (us.length === 1) urlToName.set(us[0], bn)
    else for (const u of us) urlToName.set(u, `${createHash('sha1').update(u).digest('hex').slice(0, 8)}_${bn}`)
  }
  return urlToName
}

type TreePayload = { nodes: Record<string, { icon?: string }>; spriteAssets: unknown }

/**
 * 执行天赋树 / 异界树域同步。push 上报进度（fetch 六份树 JSON、icons 图标下载、sprites/write 阶段）。
 * @param push 进度回调（datasync 注册表注入，广播到全部窗口）
 */
export async function runTreesSync(push: (ev: DataSyncProgress) => void): Promise<void> {
  // 1) 版本解析 + 抓六份三语树 JSON → 合并（任一失败抛错整域中止）
  const { passive, atlas, iconUrls } = (await buildTrees({
    fetchText,
    pool,
    onProgress: ({ done, total }: { done: number; total: number }) =>
      push({ domain: 'trees', phase: 'fetch', done, total })
  })) as { passive: TreePayload; atlas: TreePayload; iconUrls: Set<string> }

  if (Object.keys(passive.nodes).length === 0 || Object.keys(atlas.nodes).length === 0) {
    throw new Error('天赋树：passive/atlas 节点零产出，疑似数据端点变化，整域中止')
  }

  // 2) 节点图标本地化：下载到 userData/fx-assets/tree-icons（双根去重）
  const urlToName = mapIconNames(iconUrls)
  const failedIcons = new Set<string>()
  const iconList = [...urlToName.keys()]
  const iconTotal = iconList.length
  let iconDone = 0
  let iconTick = 0
  await pool(iconList, async (url: string) => {
    const rel = `${CAT_ICON}/${urlToName.get(url) as string}`
    if (!assetExists(rel)) {
      const buf = await fetchBinary(url)
      if (buf) {
        const target = join(userFxAssetsDir(), rel)
        mkdirSync(join(userFxAssetsDir(), CAT_ICON), { recursive: true })
        writeFileSync(target, buf)
      } else {
        failedIcons.add(url)
      }
    }
    iconDone++
    if (iconDone - iconTick >= 50 || iconDone === iconTotal) {
      iconTick = iconDone
      push({ domain: 'trees', phase: 'icons', done: iconDone, total: iconTotal })
    }
  })

  // 改写两树 node.icon：URL → 裸文件名；下载失败且两根均无 → 删字段（回退省略）
  const rewriteIcons = (payload: TreePayload): void => {
    for (const id in payload.nodes) {
      const n = payload.nodes[id]
      if (!n.icon) continue
      const name = urlToName.get(n.icon)
      if (name && !failedIcons.has(n.icon)) n.icon = name
      else delete n.icon
    }
  }
  rewriteIcons(passive)
  rewriteIcons(atlas)

  // 3) 官网渲染图集（JSON + 图）→ userData/fx-assets/tree-sprites；图随版本变但极少变，双根去重图，JSON 始终刷新
  push({ domain: 'trees', phase: 'sprites' })
  const spriteAssets: Record<string, { json: string; image: string }> = {}
  const spriteDir = join(userFxAssetsDir(), CAT_SPRITE)
  mkdirSync(spriteDir, { recursive: true })
  for (const name of SPRITE_NAMES) {
    try {
      const { text } = await fetchText(`${SPRITE_BASE}/${name}.json`)
      const atlasJson = JSON.parse(text) as { meta?: { image?: string } }
      const metaImage = atlasJson.meta?.image
      if (!metaImage) continue
      const imgLocal = `${name}${extname(metaImage) || '.webp'}`
      const jsonLocal = `${name}.json`
      const imgRel = `${CAT_SPRITE}/${imgLocal}`
      if (!assetExists(imgRel)) {
        const buf = await fetchBinary(`${SPRITE_BASE}/${metaImage}`)
        if (!buf) continue // 图下载失败：跳过该图集（不并入 spriteAssets，读侧回退无图）
        writeFileSync(join(userFxAssetsDir(), imgRel), buf)
      }
      // 改写 meta.image 为本地文件名，帧数据原样保留后落盘（JSON 小、随版本变，始终写 userData）
      atlasJson.meta!.image = imgLocal
      writeFileSync(join(spriteDir, jsonLocal), JSON.stringify(atlasJson))
      spriteAssets[name] = { json: jsonLocal, image: imgLocal }
    } catch {
      /* 单图集失败跳过，不中止整域 */
    }
  }
  // 两树共用同一套图集清单
  passive.spriteAssets = spriteAssets
  atlas.spriteAssets = spriteAssets

  // 4) 写库：DROP+重建 tree_payload 两行（passive/atlas）
  push({ domain: 'trees', phase: 'write' })
  await withWritableDb((db) => {
    writeTreePayloads(db, { passive, atlas })
  })
}
