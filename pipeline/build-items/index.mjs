/**
 * 物品域数据管线（poe2db 各物品分类页「物品」标签页 → game.db#item_detail）。
 *
 * 流程：
 *   1) 抓 CLASS_GROUPS 全部分类三语页（us/cn/tw），解析每页「物品」标签页的基础物品网格
 *      → items[slug] = { cls, group, icon?, en, cn?, tw? }（共享 ../lib/items.mjs）；
 *   2) 素材本地化：下载全部唯一 icon 到 resources/fx-assets/item-icons/，
 *      items.icon 由 CDN URL 改写为「item-icons/<文件名>」相对路径（运行时不再访问 poe2db）；
 *   3) 写库：item_detail 表（DROP+CREATE+事务写入，复用 resources/game.db）；
 *   4) 校验：断言每个 icon 均为纯分类文件名且文件存在非空；
 *   5) 报告：pipeline/build-items/report.json（各分类行数、空分类、抓取失败、素材统计）。
 *
 * 抓取走 http.mjs 磁盘缓存（cache/），重跑近零流量；单请求失败自动重试（http.mjs 内置）。
 * 素材文件名契约同 fx-assets：文件名 = CDN URL path basename 全小写；同名不同 URL → <sha1 前 8 位>_<basename>。
 *
 * 用法：node pipeline/build-items/index.mjs
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchBinary, fetchText, pool } from '../build-fx-skills/http.mjs'
import { buildItemDetails, CLASS_GROUPS } from '../lib/items.mjs'
import { writeItemDetails } from './write-db.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, 'resources/game.db')
const ASSETS_DIR = resolve(ROOT, 'resources/fx-assets')
const CAT_ITEM = 'item-icons'
const ITEM_ICON_DIR = resolve(ASSETS_DIR, CAT_ITEM)
const REPORT = resolve(dirname(fileURLToPath(import.meta.url)), 'report.json')

const kb = (bytes) => (bytes / 1024).toFixed(1) + ' KB'

/**
 * icon URL 集合 → "item-icons/<文件名>" 映射（basename 全小写；同名不同 URL 撞名加 sha1 前缀）。
 * @param {Iterable<string>} urls
 * @returns {Map<string,string>}
 */
function mapItemIcons(urls) {
  const byBn = new Map()
  for (const u of urls) {
    const bn = u.split('/').pop().toLowerCase()
    if (!byBn.has(bn)) byBn.set(bn, [])
    byBn.get(bn).push(u)
  }
  const urlToRel = new Map()
  for (const [bn, us] of byBn) {
    if (us.length === 1) {
      urlToRel.set(us[0], `${CAT_ITEM}/${bn}`)
    } else {
      for (const u of us) {
        const h = createHash('sha1').update(u).digest('hex').slice(0, 8)
        urlToRel.set(u, `${CAT_ITEM}/${h}_${bn}`)
      }
    }
  }
  return urlToRel
}

/** 目录文件数与体积统计（排除 manifest.json）。 */
function dirStat(dir) {
  let bytes = 0
  let files = 0
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (name === 'manifest.json') continue
      const st = statSync(resolve(dir, name))
      if (st.isFile()) {
        bytes += st.size
        files++
      }
    }
  }
  return { files, bytes }
}

async function main() {
  console.log('== pot 物品域数据管线（poe2db 三语） ==')
  if (!existsSync(GAME_DB)) {
    console.error('❌ game.db 不存在:', GAME_DB, '\n请先运行 pipeline:modifier 与 pipeline:craft 建库')
    process.exit(1)
  }
  const totalClasses = Object.values(CLASS_GROUPS).reduce((a, l) => a + l.length, 0)
  console.log(`分类总数 ${totalClasses}（${Object.keys(CLASS_GROUPS).length} 组）× 三语 = ${totalClasses * 3} 页`)

  // 1) 抓取 + 解析 + 组装
  let lastPct = -1
  const result = await buildItemDetails({
    fetchText,
    pool,
    log: console.log,
    onProgress: ({ done, total }) => {
      const pct = Math.floor((done / total) * 100)
      if (pct >= lastPct + 10) {
        lastPct = pct
        console.log(`  抓取解析进度 ${done}/${total}（${pct}%）`)
      }
    }
  })
  const { items, iconUrls, emptyClasses, fetchErrors, perClass, crossClassDup, cnJoined, twJoined } =
    result
  const { listCacheHits, listFetches, backfill } = result
  const rowCount = Object.keys(items).length
  console.log(
    `分类页：缓存命中 ${listCacheHits} / 新抓 ${listFetches}；入库物品 ${rowCount} 条`
  )
  if (emptyClasses.length) console.log(`  空分类（0 条）：${emptyClasses.join(', ')}`)
  if (fetchErrors.length) {
    console.log(`  抓取失败 ${fetchErrors.length} 次：`)
    for (const e of fetchErrors.slice(0, 10)) console.log(`    ${e.cls}/${e.lang}: ${e.msg}`)
  }

  // 2) 素材本地化：下载 icon 到 item-icons/，字段改写为「item-icons/<文件名>」
  if (!existsSync(ITEM_ICON_DIR)) mkdirSync(ITEM_ICON_DIR, { recursive: true })
  const urlToRel = mapItemIcons(iconUrls)
  console.log(`本地化物品图标（${iconUrls.size} 唯一 URL）…`)
  let dlOk = 0
  let dlSkip = 0
  const dlFail = [] // {url, file, error}
  await pool([...iconUrls], async (url) => {
    const rel = urlToRel.get(url)
    const target = resolve(ASSETS_DIR, rel)
    if (existsSync(target) && statSync(target).size > 0) {
      dlSkip++
      return
    }
    try {
      const { buffer } = await fetchBinary(url)
      writeFileSync(target, buffer)
      dlOk++
    } catch (e) {
      dlFail.push({ url, file: rel, error: e.message })
      urlToRel.delete(url) // 下载失败：该字段本轮回退为省略
    }
  })
  console.log(`图标：下载 ${dlOk} / 跳过 ${dlSkip} / 失败 ${dlFail.length}`)

  // 改写 icon 字段：URL → 相对路径；映射缺失（下载失败）则删字段
  for (const slug in items) {
    const it = items[slug]
    if (it.icon) {
      const rel = urlToRel.get(it.icon)
      if (rel) it.icon = rel
      else delete it.icon
    }
  }

  // 3) 写库
  console.log('写入 game.db（item_detail）…')
  const db = new DatabaseSync(GAME_DB)
  let written
  try {
    written = writeItemDetails(db, items)
  } finally {
    db.close()
  }
  console.log(`写入 game.db item_detail：${written} 行`)

  // 4) 校验：每个 icon 均为「item-icons/<文件名>」且文件存在非空
  const vErrors = []
  let vChecked = 0
  for (const slug in items) {
    const val = items[slug].icon
    if (!val) continue
    vChecked++
    if (typeof val !== 'string' || !/^item-icons\/[^/:]+$/.test(val)) {
      vErrors.push(`${slug}.icon 非法路径 → ${val}`)
      continue
    }
    const p = resolve(ASSETS_DIR, val)
    if (!existsSync(p) || statSync(p).size === 0) vErrors.push(`${slug}.icon 文件缺失或为空 → ${val}`)
  }
  if (vErrors.length) {
    console.error(`❌ 图标校验失败 ${vErrors.length} 处：`)
    for (const e of vErrors.slice(0, 20)) console.error('   ' + e)
  } else {
    console.log(`✅ 图标校验通过：${vChecked} 个引用全部为本地文件且非空`)
  }

  // 分组行数分布（写库后从 items 直接汇总）
  const groupDist = {}
  for (const slug in items) {
    const g = items[slug].group
    groupDist[g] = (groupDist[g] || 0) + 1
  }
  const iconStat = dirStat(ITEM_ICON_DIR)

  // 5) 报告
  const report = {
    builtAt: new Date().toISOString(),
    classes: totalClasses,
    groups: Object.keys(CLASS_GROUPS).length,
    rows: written,
    groupDist,
    cnJoined,
    twJoined,
    crossClassDup,
    backfill,
    emptyClasses,
    fetchErrors,
    perClass: perClass.sort((a, b) => b.count - a.count),
    fetch: { listCacheHits, listFetches },
    assets: {
      iconUrls: iconUrls.size,
      downloaded: dlOk,
      skipped: dlSkip,
      failed: dlFail.length,
      failSample: dlFail.slice(0, 20),
      dir: { 'item-icons': { files: iconStat.files, size: kb(iconStat.bytes) } }
    },
    validation: { checked: vChecked, bad: vErrors.length, errors: vErrors.slice(0, 20) },
    output: {
      'game.db#item_detail': `${written} 行`,
      'fx-assets/item-icons/': `${iconStat.files} 文件 / ${kb(iconStat.bytes)}`
    }
  }
  writeFileSync(REPORT, JSON.stringify(report, null, 2) + '\n')

  console.log('---- 统计 ----')
  console.log(`物品总行数: ${written}`)
  console.log(`分组分布: ${JSON.stringify(groupDist)}`)
  console.log(`三语补全: cn ${cnJoined} / tw ${twJoined}（跨类撞键 ${crossClassDup}）`)
  console.log(`详情补抓: 待补 ${backfill.attempted} / 补全 ${backfill.filled} / 仍空 ${backfill.stillEmpty}`)
  console.log(`空分类: ${emptyClasses.length ? emptyClasses.join(', ') : '无'}`)
  console.log(
    `图标: 唯一 ${iconUrls.size} / 下载 ${dlOk} / 跳过 ${dlSkip} / 失败 ${dlFail.length}；` +
      `item-icons ${iconStat.files} 文件 ${kb(iconStat.bytes)}`
  )
  console.log(`校验: 图标 ${vChecked - vErrors.length}/${vChecked}${vErrors.length ? `（${vErrors.length} 处失败）` : ''}`)
  console.log(`产出: ${GAME_DB}#item_detail (${written} 行)`)
  console.log(`产出: ${ITEM_ICON_DIR} (${iconStat.files} 文件 / ${kb(iconStat.bytes)})`)
  console.log(`报告: ${REPORT}`)

  if (vErrors.length) process.exit(1)
}

main().catch((e) => {
  console.error('❌ 物品域管线失败:', e)
  process.exit(1)
})
