/**
 * 技能/通货/暗金详情同步域（应用内数据同步 · 第二阶段，一个域覆盖三块）。
 * 复用构建管线抽出的抓取+解析+组装纯模块（../../../pipeline/lib/fx-gems|fx-currency|fx-uniques.mjs）
 * 与写库器（../../../pipeline/build-fx-skills/write-db.mjs），运行时形态与管线「未提供 Bundles2」跑法同语义：
 *   重建 fx_gem_detail / currency_detail / unique_detail；fx_skill 不动（特效目录对齐需 sidecar + 游戏
 *   Bundles2，运行时第一版跳过，保留库中现有行）。
 *
 * 抓取：不落磁盘缓存（每次同步取 poe2db 最新数据；单条 URL 失败重试一次，仍失败则该项当解析失败计入失败率，
 *   不因单条网络抖动中止整域）；解析失败率 >5%（任一区块）或某区块零产出 → 整域中止不落盘（withWritableDb 未触发）。
 * 素材双根：新宝石图标 / 悬浮底图下载到 userData/fx-assets/{skill-icons,hover-art}；已存在于 userData 或
 *   打包 resources/fx-assets 的不重复下载。读侧 icons/index.ts 按 userData 优先→resources 回退解析。
 * author: wangjie
 */
import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { pool } from '../../../pipeline/lib/pool.mjs'
import { buildGemDetails } from '../../../pipeline/lib/fx-gems.mjs'
import { buildCurrencyDetailsData } from '../../../pipeline/lib/fx-currency.mjs'
import { buildUniqueDetailsData } from '../../../pipeline/lib/fx-uniques.mjs'
import { mapAssetUrls } from '../../../pipeline/lib/fx-assets.mjs'
import {
  writeFxGemDetails,
  writeCurrencyDetails,
  writeUniqueDetails
} from '../../../pipeline/build-fx-skills/write-db.mjs'
import { withWritableDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
/** 解析失败率上限：任一区块超过即整域中止不落盘。 */
const MAX_FAIL_RATE = 0.05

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
 * 抓单页文本（不缓存，取最新）。失败重试一次；仍失败返回空串（交解析层判失败，计入失败率），
 * 不抛错——单条网络抖动不中止整域，系统性故障由失败率阈值拦截。
 */
async function fetchText(url: string): Promise<{ text: string; cached: boolean }> {
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9' }
      })
      if (res.ok) return { text: await res.text(), cached: false }
    } catch {
      /* 重试 */
    }
  }
  return { text: '', cached: false }
}

/** 下载二进制素材（图标 / 悬浮底图）；失败重试一次，仍失败返回 null（该字段回退省略）。 */
async function fetchBinary(url: string): Promise<Buffer | null> {
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'user-agent': UA,
          accept: 'image/webp,image/*,*/*;q=0.8',
          // CDN 防盗链：无同源 Referer 返回 403。
          referer: 'https://poe2db.tw/'
        }
      })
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
 * 暗金图标 URL 集合 → "unique-icons/<文件名>" 映射（basename 全小写；同名不同 URL 撞名加 sha1 前 8 位前缀）。
 * 与 pipeline/build-fx-skills/uniques.mjs mapUniqueIcons 逻辑一致（素材文件名契约零漂移）。
 */
function mapUniqueIcons(urls: Iterable<string>): Map<string, string> {
  const byBn = new Map<string, string[]>()
  for (const u of urls) {
    const bn = (u.split('/').pop() ?? '').toLowerCase()
    if (!byBn.has(bn)) byBn.set(bn, [])
    byBn.get(bn)!.push(u)
  }
  const urlToRel = new Map<string, string>()
  for (const [bn, us] of byBn) {
    if (us.length === 1) {
      urlToRel.set(us[0], `unique-icons/${bn}`)
    } else {
      for (const u of us) {
        const h = createHash('sha1').update(u).digest('hex').slice(0, 8)
        urlToRel.set(u, `unique-icons/${h}_${bn}`)
      }
    }
  }
  return urlToRel
}

/** 校验解析失败率；超阈值或零产出即抛错（整域中止，磁盘副本不变）。 */
function assertFailRate(label: string, ok: number, failCount: number, attempts: number): void {
  if (ok === 0) throw new Error(`${label}：零产出，疑似 poe2db 结构变化或网络故障，整域中止`)
  if (attempts > 0 && failCount / attempts > MAX_FAIL_RATE) {
    const pct = ((failCount / attempts) * 100).toFixed(1)
    throw new Error(`${label}：解析失败率 ${pct}% 超过 ${MAX_FAIL_RATE * 100}%，整域中止`)
  }
}

/**
 * 执行技能/通货/暗金详情域同步。push 上报进度（三区块各按 done/total 推送，宝石详情每 25 个 tick 一次）。
 * @param push 进度回调（datasync 注册表注入，广播到全部窗口）
 */
export async function runGameDetailsSync(push: (ev: DataSyncProgress) => void): Promise<void> {
  const LANGS3 = 3

  // 1) 宝石三语详情（主动+精神+辅助）
  let lastTick = 0
  const gem = await buildGemDetails({
    fetchText,
    pool,
    onProgress: ({ done, total }) => {
      if (done - lastTick >= 25 || done === total) {
        lastTick = done
        push({ domain: 'gamedetails', phase: 'gems', done, total })
      }
    }
  })
  const gemAttempts = gem.gems.length * LANGS3
  assertFailRate('技能宝石详情', Object.keys(gem.details).length, gem.parseFail.length, gemAttempts)

  // 2) 通货三语详情
  let curTick = 0
  const currency = await buildCurrencyDetailsData({
    fetchText,
    pool,
    onProgress: ({ done, total }) => {
      if (done - curTick >= 25 || done === total) {
        curTick = done
        push({ domain: 'gamedetails', phase: 'currency', done, total })
      }
    }
  })
  assertFailRate('通货详情', currency.report.ok, currency.report.failCount, currency.report.total * LANGS3)

  // 3) 暗金三语详情
  let uniTick = 0
  const unique = await buildUniqueDetailsData({
    fetchText,
    pool,
    onProgress: ({ done, total }) => {
      if (done - uniTick >= 25 || done === total) {
        uniTick = done
        push({ domain: 'gamedetails', phase: 'unique', done, total })
      }
    }
  })
  assertFailRate('暗金详情', unique.report.ok, unique.report.failCount, unique.report.total * LANGS3)

  // 4) 素材双根本地化：新宝石图标 / 悬浮底图下载到 userData/fx-assets/{skill-icons,hover-art}，
  //    暗金图标下载到 userData/fx-assets/unique-icons。已存在于任一根的不重复下载。
  push({ domain: 'gamedetails', phase: 'assets' })
  const urlToRel = mapAssetUrls(gem.iconUrls, gem.hoverUrls)
  const uniqueUrlToRel = mapUniqueIcons(unique.iconUrls as Set<string>)
  const failedUrls = new Set<string>()
  const allAssetUrls = [...urlToRel.keys(), ...uniqueUrlToRel.keys()]
  const relOf = (url: string): string | undefined => urlToRel.get(url) ?? uniqueUrlToRel.get(url)
  await pool(allAssetUrls, async (url) => {
    const rel = relOf(url) as string
    if (assetExists(rel)) return // 两根任一已有非空文件即跳过，不重复下载
    const buf = await fetchBinary(url)
    if (!buf) {
      failedUrls.add(url)
      return
    }
    const target = join(userFxAssetsDir(), rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, buf)
  })

  // 改写 details 的 icon / hoverBg：URL → "<分类>/<文件名>"；下载失败且两根均无 → 删字段（回退省略）
  const localize = (obj: Record<string, unknown>, key: string): void => {
    const url = obj[key] as string | undefined
    if (!url) return
    const rel = relOf(url)
    if (rel && !failedUrls.has(url)) obj[key] = rel
    else delete obj[key]
  }
  for (const id in gem.details) {
    const d = gem.details[id] as Record<string, unknown>
    localize(d, 'icon')
    localize(d, 'hoverBg')
  }
  for (const name in unique.details) {
    localize(unique.details[name] as Record<string, unknown>, 'icon')
  }

  // 5) 写库：重建 item_gem_detail / item_currency_detail / item_unique_detail（item_skill_effect 不动，保留现有行）。
  // color 从现库 item_gem_detail 保留（gemId→color 经 item_ref('poe2db-gem') 反查），避免重建丢宝石主色（运行时无 sidecar skills 来源）。
  push({ domain: 'gamedetails', phase: 'write' })
  await withWritableDb((db) => {
    const colorByGem: Record<string, string> = {}
    for (const r of db
      .prepare(
        "SELECT r.ext_key g, d.color c FROM item_gem_detail d JOIN item_ref r ON r.item_id=d.item_id AND r.source='poe2db-gem' WHERE d.color IS NOT NULL"
      )
      .all())
      colorByGem[String(r.g)] = String(r.c)
    writeFxGemDetails(db, gem.details, colorByGem)
    writeCurrencyDetails(db, currency.details)
    writeUniqueDetails(db, unique.details)
  })
}
