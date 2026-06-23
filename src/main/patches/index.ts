/**
 * 补丁服务（implementation-plan §2.3 轨道二）：
 * 打包数据（resources/patches.json）+ 运行时增量抓新帖（userData 缓存，原文先行）
 * 解析用正则（结构已实测确认；Electron main 避免引入 cheerio→undici→node:sqlite 依赖链）
 * 论坛 HTML 结构变更时与 pipeline/build-patches 两处同改
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { IPC } from '@shared/ipc'
import type { PatchEntry } from '@shared/patches'
import { parseList, parseThread } from './parse'

const UA = 'PoePocket/0.1 (contact: qq723201931@gmail.com)'
const FORUM = 'https://www.pathofexile.com/forum/view-forum/2212'
const BASE = 'https://www.pathofexile.com'
const RUNTIME_FILE = (): string => join(app.getPath('userData'), 'patches-runtime.json')
const BUNDLED_FILE = (): string =>
  join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'resources/patches.json')

function loadBundled(): PatchEntry[] {
  try {
    return (JSON.parse(readFileSync(BUNDLED_FILE(), 'utf8')) as { patches: PatchEntry[] }).patches
  } catch {
    return []
  }
}

function loadRuntime(): PatchEntry[] {
  try {
    if (!existsSync(RUNTIME_FILE())) return []
    return JSON.parse(readFileSync(RUNTIME_FILE(), 'utf8')) as PatchEntry[]
  } catch {
    return []
  }
}

function saveRuntime(entries: PatchEntry[]): void {
  mkdirSync(dirname(RUNTIME_FILE()), { recursive: true })
  const tmp = RUNTIME_FILE() + '.tmp'
  writeFileSync(tmp, JSON.stringify(entries))
  renameSync(tmp, RUNTIME_FILE())
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/** 合并视图：运行时新帖 + 打包数据（threadId 去重，打包数据优先含译文） */
function merged(): PatchEntry[] {
  const bundled = loadBundled()
  const known = new Set(bundled.map((p) => p.threadId))
  return [...loadRuntime().filter((p) => !known.has(p.threadId)), ...bundled]
}

/** 增量刷新：抓列表页，新帖抓原文入运行时缓存；返回新帖数 */
async function refresh(): Promise<number> {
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
  saveRuntime(runtime)
  return fresh.length
}

export function registerPatchesIpc(): void {
  ipcMain.handle(IPC.patchesList, () => merged())
  ipcMain.handle(IPC.patchesRefresh, async () => {
    try {
      const fresh = await refresh()
      return { ok: true, fresh, patches: merged() }
    } catch (err) {
      return { ok: false, fresh: 0, patches: merged(), error: (err as Error).message }
    }
  })
}
