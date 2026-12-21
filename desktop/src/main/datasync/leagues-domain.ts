/**
 * 联盟同步域（赛季轮换时单独刷新联盟清单，不必重建整个词库）。
 *
 * 联盟数据在应用内有两个来源，本域一次同步两侧，避免「标题栏能选新联盟但物价查不到」：
 *   1. 官方 trade2 /data/leagues（EN）→ game.db `league` 表 → modifier.leagues
 *      → 标题栏联盟下拉 / 设置默认联盟 / 交易搜索与收藏历史记录的联盟名；
 *   2. poe.ninja /poe2/api/data/index-state → prices 缓存内嵌 meta.leagues（含 isCurrent 与 divinePrice）
 *      → 物价页联盟解析、做装成本换算、汉化价格注入的神圣石折价。
 *
 * 写库只动 `league` 一张表（DELETE + 按官方顺序回灌），不 DROP 词库其它表——本域与 modifier 域
 * 是「轻量刷新」与「整域重建」的关系，混用会误删仍在用的词缀数据。
 * 物价侧 meta 刷新失败不中止整域：联盟表是本域主产物，物价站不可用时仍应让新赛季可选
 * （物价 meta 会在下次物价同步补齐）。
 * author: wangjie
 */
import { fetchLeagues } from '../../../pipeline/lib/modifier-fetch.mjs'
import { fetchWithTimeout } from '../lib/http'
import { client as pricesClient } from '../prices'
import { readCache, writeCache } from '../prices/sync'
import { withWritableDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

/**
 * 刷新物价缓存内嵌的 meta（联盟 + 分类）。无缓存时跳过——首次物价同步会带上最新 meta。
 * 只换 meta，不动 data；写前重读最新缓存，避免覆盖 await 期间并发落盘的新行情。
 */
async function refreshPricesMeta(): Promise<void> {
  const initial = readCache()
  if (!initial) return
  const meta = await pricesClient.meta(initial.league)
  const latest = readCache()
  if (!latest) return
  writeCache({ ...latest, meta })
}

/**
 * 执行联盟域同步。push 上报阶段进度（官方联盟 / 物价联盟各一格 + write 一格）。
 * @param push 进度回调（datasync 注册表注入，广播到全部窗口）
 */
export async function runLeaguesSync(push: (ev: DataSyncProgress) => void): Promise<void> {
  push({ domain: 'leagues', phase: 'fetch', done: 0, total: 2 })
  const leagues = await fetchLeagues({
    fetchImpl: (url, init) => fetchWithTimeout(String(url), init, 25_000)
  })
  // 空结果视为抓取异常：整域中止，宁可保留旧联盟表也不清空（清空会让联盟下拉与搜索全瘫）
  if (!leagues.length) throw new Error('EMPTY_LEAGUES')
  push({ domain: 'leagues', phase: 'fetch', done: 1, total: 2 })

  try {
    await refreshPricesMeta()
  } catch {
    // 物价站不可用不影响官方联盟表刷新（见文件头说明）
  }
  push({ domain: 'leagues', phase: 'fetch', done: 2, total: 2 })

  push({ domain: 'leagues', phase: 'write' })
  await withWritableDb((db) => {
    db.exec('DELETE FROM league')
    const ins = db.prepare('INSERT OR IGNORE INTO league (id, realm, sort, text) VALUES (?,?,?,?)')
    leagues.forEach((l, i) => ins.run(l.id, l.realm, i, l.text))
  })
}
