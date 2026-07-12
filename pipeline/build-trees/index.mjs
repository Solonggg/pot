/**
 * 天赋树 / 异界树数据管线（poe2db data_{us|cn|tw}.json 三语版 GGG 官方树格式 + 官网 poecdn 渲染图集）。
 *
 * 流程：
 *   1) 版本解析 + 抓六份三语原始 JSON（passive×3 + atlas×3）→ 合并为双 TreePayload
 *      （共享 ../lib/trees.mjs：预计算节点 x/y、三语 name/stats、单向邻接 out）；
 *   2) 节点图标本地化：下载全部唯一 icon（webp）到 resources/fx-assets/tree-icons/，
 *      两树 node.icon 由 CDN URL 改写为本地文件名（运行时不再访问 poe2db）；
 *   3) 官网渲染图集：下载 14 个 poecdn sprite 图集 JSON + 各自 PNG/webp 到
 *      resources/fx-assets/tree-sprites/，JSON 的 meta.image 改写为本地文件名、帧数据原样保留，
 *      图集清单（图集名 → {json, image} 本地文件名）并入两 TreePayload 的 spriteAssets 字段；
 *   4) 写库：game.db#tree_payload（两行 passive/atlas，整份 payload JSON）；
 *   5) report.json：版本来源 / 双树节点组数 / 图标与图集下载统计 / 三语覆盖抽样。
 *
 * 素材文件名契约（与既有 fx-assets 一致）：
 *   节点图标 = CDN URL basename 全小写（撞名加 sha1 前 8 位前缀）；
 *   图集 JSON = <图集名>.json，图集图 = <图集名><原扩展名>（如 background.webp）。
 *
 * 用法：node pipeline/build-trees/index.mjs
 *   抓取一律走 http.mjs 磁盘缓存（6 份树 JSON + ~700 图标 + 14 图集，重跑近零流量）。
 *
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchBinary, fetchText, pool } from '../build-fx-skills/http.mjs'
import { buildTrees } from '../lib/trees.mjs'
import { writeTreePayloads } from './write-db.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, 'resources/game.db')
const ASSETS_DIR = resolve(ROOT, 'resources/fx-assets')
const ICON_DIR = resolve(ASSETS_DIR, 'tree-icons')
const SPRITE_DIR = resolve(ASSETS_DIR, 'tree-sprites')
const REPORT = resolve(ROOT, 'pipeline/build-trees/report.json')

// 官网 poecdn 渲染图集（100% 还原官网观感用）。底图 / 组底 / 头框 / 连线 / 珠宝 / 珠宝半径
// + 技能图集三态（skills 亮态 · skills-disabled 暗态 · mastery-effect-active 专精激活特效）
// + 8 张职业底图。skills/skills-disabled/mastery-effect-active 当前均为标准单 zoom {frames,meta}
// 格式（与其余图集一致），沿用同一下载 / meta.image 改写逻辑，无需多 zoom 裁剪。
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

const kb = (bytes) => (bytes / 1024).toFixed(1) + ' KB'

/** URL 集合 → 文件名映射：basename 全小写，撞名（不同 URL 同 basename）加 sha1 前 8 位前缀。 */
function mapIconNames(urls) {
  const byBasename = new Map()
  for (const u of urls) {
    const bn = u.split('/').pop().split('?')[0].toLowerCase()
    if (!byBasename.has(bn)) byBasename.set(bn, [])
    byBasename.get(bn).push(u)
  }
  const urlToName = new Map()
  for (const [bn, us] of byBasename) {
    if (us.length === 1) urlToName.set(us[0], bn)
    else for (const u of us) urlToName.set(u, `${createHash('sha1').update(u).digest('hex').slice(0, 8)}_${bn}`)
  }
  return urlToName
}

/** 二进制下载（http.mjs 已内置 2 次重试 + 磁盘缓存）；再包一层「用尽后重试一次」。 */
async function downloadOnce(url) {
  try {
    return (await fetchBinary(url)).buffer
  } catch {
    return (await fetchBinary(url)).buffer // 二次机会
  }
}

async function main() {
  console.log('== pot 天赋树 / 异界树数据管线（poe2db 三语 + 官网图集） ==')
  if (!existsSync(GAME_DB)) {
    console.error('❌ game.db 不存在:', GAME_DB, '（请先运行 pipeline:lexicon 与 pipeline:craft）')
    process.exit(1)
  }
  for (const d of [ASSETS_DIR, ICON_DIR, SPRITE_DIR]) {
    if (!existsSync(d)) mkdirSync(d, { recursive: true })
  }

  // 1) 抓取 + 合并（版本解析在模块内：动态抽取渲染脚本 poe2version → 探测确认）
  console.log('解析版本并抓取六份三语树 JSON …')
  const result = await buildTrees({
    fetchText,
    pool,
    onProgress: ({ done, total, label }) => console.log(`  [${done}/${total}] ${label}`)
  })
  const { passive, atlas, iconUrls, version, versionSource, stats } = result
  console.log(`版本: ${version}（来源：${versionSource}）`)
  console.log(
    `passive: ${stats.passive.nodes} 节点 / ${stats.passive.groups} 组 / ${stats.passive.classes} 职业；` +
      `cn 名覆盖 ${stats.passive.cnNameCoverage}`
  )
  console.log(
    `atlas: ${stats.atlas.nodes} 节点 / ${stats.atlas.groups} 组；cn 名覆盖 ${stats.atlas.cnNameCoverage}`
  )
  console.log(
    `官网合并(passive): ${stats.passive.officialMerged ? '已合并' : '降级 official=null'}；` +
      `x/y覆盖 ${stats.passive.xyFromOfficial} · masteryEffect ${stats.passive.masteryEffectCoverage} · ` +
      `mco ${stats.passive.mcoCoverage} · blighted ${stats.passive.blightedCoverage} · ` +
      `hideConn ${stats.passive.hideConnCoverage} · unlock ${stats.passive.unlockCoverage} · ` +
      `升华offset ${stats.passive.ascOffsetCoverage} · unused ${stats.passive.ascUnusedCoverage}`
  )
  if (stats.passive.cnMiss || stats.passive.twMiss || stats.atlas.cnMiss || stats.atlas.twMiss) {
    console.log(
      `  三语键差异：passive cn缺${stats.passive.cnMiss}/tw缺${stats.passive.twMiss}，` +
        `atlas cn缺${stats.atlas.cnMiss}/tw缺${stats.atlas.twMiss}（以 us 为准）`
    )
  }

  // 2) 节点图标本地化
  console.log(`本地化节点图标（${iconUrls.size} 唯一 URL）…`)
  const urlToName = mapIconNames(iconUrls)
  let iconOk = 0
  let iconSkip = 0
  const iconFail = [] // {url, error}
  await pool([...iconUrls], async (url) => {
    const name = urlToName.get(url)
    const target = resolve(ICON_DIR, name)
    if (existsSync(target) && statSync(target).size > 0) {
      iconSkip++
      return
    }
    try {
      writeFileSync(target, await downloadOnce(url))
      iconOk++
    } catch (e) {
      iconFail.push({ url, error: e.message })
      urlToName.delete(url) // 无本地文件 → 该 node.icon 回退删除
    }
  })
  console.log(`图标：下载 ${iconOk} / 跳过 ${iconSkip} / 失败 ${iconFail.length}`)

  // 改写两树 node.icon：CDN URL → 本地文件名；映射缺失（下载失败）则删字段
  const rewriteIcons = (payload) => {
    for (const id in payload.nodes) {
      const n = payload.nodes[id]
      if (!n.icon) continue
      const name = urlToName.get(n.icon)
      if (name) n.icon = name
      else delete n.icon
    }
  }
  rewriteIcons(passive)
  rewriteIcons(atlas)

  // 3) 官网渲染图集（JSON + 图）
  console.log(`下载官网渲染图集（${SPRITE_NAMES.length} 个）…`)
  const spriteAssets = {} // 图集名 → {json, image}
  let spriteJsonOk = 0
  let spriteImgOk = 0
  const spriteFail = [] // {name, error}
  for (const name of SPRITE_NAMES) {
    const jsonUrl = `${SPRITE_BASE}/${name}.json`
    try {
      const { text } = await fetchText(jsonUrl)
      const atlasJson = JSON.parse(text)
      const metaImage = atlasJson.meta?.image
      if (!metaImage) throw new Error('图集 meta.image 缺失')
      const imgUrl = `${SPRITE_BASE}/${metaImage}`
      const imgLocal = `${name}${extname(metaImage) || '.webp'}`
      const jsonLocal = `${name}.json`
      // 下载图集图
      const imgTarget = resolve(SPRITE_DIR, imgLocal)
      if (!(existsSync(imgTarget) && statSync(imgTarget).size > 0)) {
        writeFileSync(imgTarget, await downloadOnce(imgUrl))
      }
      spriteImgOk++
      // 改写 meta.image 为本地文件名，帧数据原样保留后落盘
      atlasJson.meta.image = imgLocal
      writeFileSync(resolve(SPRITE_DIR, jsonLocal), JSON.stringify(atlasJson))
      spriteJsonOk++
      spriteAssets[name] = { json: jsonLocal, image: imgLocal }
    } catch (e) {
      spriteFail.push({ name, error: e.message })
    }
  }
  console.log(`图集：JSON ${spriteJsonOk} / 图 ${spriteImgOk} / 失败 ${spriteFail.length}`)
  // 两树共用同一套图集清单
  passive.spriteAssets = spriteAssets
  atlas.spriteAssets = spriteAssets

  // 4) 写库
  console.log('写入 game.db#tree_payload（passive / atlas）…')
  const db = new DatabaseSync(GAME_DB)
  let rows
  try {
    rows = writeTreePayloads(db, { passive, atlas })
  } finally {
    db.close()
  }
  console.log(`写入 tree_payload：${rows} 行`)

  // 4.1 素材目录统计
  const dirStat = (dir) => {
    let bytes = 0
    let files = 0
    if (existsSync(dir)) {
      for (const nm of readdirSync(dir)) {
        const st = statSync(resolve(dir, nm))
        if (st.isFile()) {
          bytes += st.size
          files++
        }
      }
    }
    return { files, bytes }
  }
  const iconStat = dirStat(ICON_DIR)
  const spriteStat = dirStat(SPRITE_DIR)

  // 5) 报告
  const report = {
    builtAt: new Date().toISOString(),
    version,
    versionSource,
    passive: {
      nodes: stats.passive.nodes,
      groups: stats.passive.groups,
      classes: stats.passive.classes,
      cnNameCoverage: stats.passive.cnNameCoverage,
      cnStatsCoverage: stats.passive.cnStatsCoverage,
      withStats: stats.passive.withStats,
      cnMiss: stats.passive.cnMiss,
      twMiss: stats.passive.twMiss,
      // 官网 internal-api 权威合并统计（official=null 时全为 0/false）
      officialMerged: stats.passive.officialMerged,
      xyFromOfficial: stats.passive.xyFromOfficial,
      masteryEffectCoverage: stats.passive.masteryEffectCoverage,
      mcoCoverage: stats.passive.mcoCoverage,
      blightedCoverage: stats.passive.blightedCoverage,
      hideConnCoverage: stats.passive.hideConnCoverage,
      unlockCoverage: stats.passive.unlockCoverage,
      ascOffsetCoverage: stats.passive.ascOffsetCoverage,
      ascUnusedCoverage: stats.passive.ascUnusedCoverage
    },
    atlas: {
      nodes: stats.atlas.nodes,
      groups: stats.atlas.groups,
      classes: stats.atlas.classes,
      cnNameCoverage: stats.atlas.cnNameCoverage,
      cnStatsCoverage: stats.atlas.cnStatsCoverage,
      withStats: stats.atlas.withStats,
      cnMiss: stats.atlas.cnMiss,
      twMiss: stats.atlas.twMiss
    },
    icons: {
      unique: iconUrls.size,
      downloaded: iconOk,
      skipped: iconSkip,
      failed: iconFail.length,
      failSample: iconFail.slice(0, 20)
    },
    sprites: {
      requested: SPRITE_NAMES.length,
      jsonOk: spriteJsonOk,
      imageOk: spriteImgOk,
      failed: spriteFail.length,
      failSample: spriteFail.slice(0, 20),
      assets: spriteAssets
    },
    output: {
      'game.db#tree_payload': `${rows} 行`,
      'fx-assets/tree-icons/': `${iconStat.files} 文件 / ${kb(iconStat.bytes)}`,
      'fx-assets/tree-sprites/': `${spriteStat.files} 文件 / ${kb(spriteStat.bytes)}`
    }
  }
  writeFileSync(REPORT, JSON.stringify(report, null, 2) + '\n')

  console.log('---- 统计 ----')
  console.log(`版本: ${version}（${versionSource}）`)
  console.log(`passive: ${stats.passive.nodes} 节点 / ${stats.passive.groups} 组 / ${stats.passive.classes} 职业`)
  console.log(`atlas: ${stats.atlas.nodes} 节点 / ${stats.atlas.groups} 组`)
  console.log(
    `图标: 唯一 ${iconUrls.size} / 下载 ${iconOk} / 跳过 ${iconSkip} / 失败 ${iconFail.length}` +
      ` → ${iconStat.files} 文件 ${kb(iconStat.bytes)}`
  )
  console.log(
    `图集: JSON ${spriteJsonOk} / 图 ${spriteImgOk} / 失败 ${spriteFail.length}` +
      ` → ${spriteStat.files} 文件 ${kb(spriteStat.bytes)}`
  )
  console.log(`产出: ${GAME_DB}#tree_payload (${rows} 行)`)
  console.log(`产出: ${ICON_DIR} (${report.output['fx-assets/tree-icons/']})`)
  console.log(`产出: ${SPRITE_DIR} (${report.output['fx-assets/tree-sprites/']})`)
  console.log(`报告: ${REPORT}`)

  if (iconFail.length || spriteFail.length) {
    console.error(`⚠ 存在下载失败：图标 ${iconFail.length} / 图集 ${spriteFail.length}`)
    process.exitCode = 1
  }
}

main().catch((e) => {
  console.error('❌ 管线失败:', e)
  process.exit(1)
})
