/**
 * 补丁数据操作（implementation-plan §2.3 轨道二）：
 * 打包数据（resources/patches.json）+ 运行时增量抓新帖（userData 缓存，原文先行）
 * 解析用正则（结构已实测确认；Electron main 避免引入 cheerio→undici→node:sqlite 依赖链）
 * 论坛 HTML 结构变更时与 pipeline/build-patches 两处同改
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import { readFileSync } from 'fs'
import type { PatchEntry } from '@shared/patches'
import { parseList, parseThread } from './parse'
import { writeJsonAtomic } from '../lib/storage'

const UA = 'Pot/0.1 (contact: qq723201931@gmail.com)'
const FORUM = 'https://www.pathofexile.com/forum/view-forum/2212'
const BASE = 'https://www.pathofexile.com'
const runtimeFile = (): string => join(app.getPath('userData'), 'patches-runtime.json')
const bundledFile = (): string => join(app.getAppPath(), 'resources/patches.json')

function loadBundled(): PatchEntry[] {
  try {
    return (JSON.parse(readFileSync(bundledFile(), 'utf8')) as { patches: PatchEntry[] }).patches
  } catch {
    return []
  }
}

function loadRuntime(): PatchEntry[] {
  // 运行时缓存可能不存在；容错读
  try {
    return JSON.parse(readFileSync(runtimeFile(), 'utf8')) as PatchEntry[]
  } catch {
    return []
  }
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/** 合并视图：运行时新帖 + 打包数据（threadId 去重，打包数据优先含译文） */
export function merged(): PatchEntry[] {
  const bundled = loadBundled()
  const known = new Set(bundled.map((p) => p.threadId))
  return [...loadRuntime().filter((p) => !known.has(p.threadId)), ...bundled]
}

/** 增量刷新：抓列表页，新帖抓原文入运行时缓存；返回新帖数 */
export async function refresh(): Promise<number> {
  const list = parseList(await fetchText(FORUM))
  const knownIds = new Set(merged().map((p) => p.threadId))
  const fresh = list.filter((x) => !knownIds.has(x.threadId))
  if (fresh.length === 0) return 0

  const runtime = loadRuntime()
  for (const item of fresh) {
    const detail = parseThread(await fetchText(`${BASE}/forum/view-thread/${item.threadId}`))
    runtime.unshift({
      threadId: item.threadId,
      title: item.title,
      version: item.title.match(/\d+\.\d+\.\d+[a-z]?/)?.[0] ?? null,
      url: `${BASE}/forum/view-thread/${item.threadId}`,
      author: detail.author,
      date: detail.date,
      htmlEn: detail.html,
      htmlCn: null
    })
    await new Promise((r) => setTimeout(r, 1200))
  }
  writeJsonAtomic(runtimeFile(), runtime)
  return fresh.length
}
