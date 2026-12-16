/**
 * 补丁运行时数据操作：
 * 随包数据（shared/data/patches.json）+ 运行时增量抓新帖（userData 缓存，原文先行）
 * 解析用正则（结构已实测确认；Electron main 避免引入 cheerio→undici→node:sqlite 依赖链）
 * 论坛 HTML 结构变更时与 pipeline/build-patches 两处同改
 * author: wangjie
 */
import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { readFileSync } from 'fs'
import { stripLeadingTitle, type PatchEntry } from '@shared/patches'
import type { TranslatorTool } from '@shared/auth'
import { parseCommunityPosts, sanitize, sortByCreatedDesc } from './parse'
import { readJson, writeJsonAtomic } from '../lib/storage'
import { sharedPath } from '../lib/paths'
import { translateHtml } from './translator'

/** 1.0.0 正式版起官方补丁公告迁至 pathofexile2.com/community/patch-notes（JSON API）。 */
export const COMMUNITY_PATCH_NOTES_API =
  'https://pathofexile2.com/internal-api/community/posts?limit=40&offset=0&sort=new&tags[]=patch-notes'
const COMMUNITY_PATCH_NOTES_PAGE = 'https://pathofexile2.com/community/patch-notes'
/** 复用登录窗的持久 session（含 cf_clearance），直连受限时回退 Chromium */
const PARTITION = 'persist:poe'
const runtimeFile = (): string => join(app.getPath('userData'), 'patches-runtime.json')
const bundledFile = (): string => sharedPath('data', 'patches.json')
/** 本地翻译结果：threadId → 简中 HTML（叠加到 merged 视图） */
const translationsFile = (): string => join(app.getPath('userData'), 'patches-cn.json')

function loadTranslations(): Record<string, string> {
  return readJson<Record<string, string>>(translationsFile(), {})
}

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

/**
 * 抓取新版 pathofexile2.com 社区补丁公告 JSON：优先直连 fetch（无挑战时毫秒返回），
 * 若遇到 Cloudflare 拦截（403/429/非 JSON）再回退到隐藏窗口同源 fetch。
 */
async function fetchCommunityPostsJson(): Promise<unknown> {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 15000)
    try {
      const res = await fetch(COMMUNITY_PATCH_NOTES_API, {
        headers: { 'User-Agent': 'Pot/0.1', Accept: 'application/json' },
        signal: ctrl.signal
      })
      if (res.ok && (res.headers.get('content-type') ?? '').includes('application/json')) {
        return await res.json()
      }
    } finally {
      clearTimeout(timer)
    }
  } catch {
    // 直连超时或网络受限时走下方隐藏窗口兜底
  }

  const win = new BrowserWindow({ show: false, webPreferences: { partition: PARTITION, images: false } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  try {
    await win.loadURL(COMMUNITY_PATCH_NOTES_PAGE).catch(() => undefined)
    const deadline = Date.now() + 25000
    while (Date.now() < deadline) {
      const payload = await win.webContents
        .executeJavaScript(
          `(async () => {
            if (/just a moment|attention required|checking your browser/i.test(document.title || '')) return null;
            const r = await fetch(${JSON.stringify(COMMUNITY_PATCH_NOTES_API)}, { headers: { Accept: 'application/json' } });
            if (!r.ok) return null;
            const ct = r.headers.get('content-type') || '';
            return ct.includes('application/json') ? await r.json() : null;
          })()`
        )
        .catch(() => null)
      if (payload) return payload
      await new Promise((r) => setTimeout(r, 700))
    }
    throw new Error('补丁公告接口加载超时或被 Cloudflare 拦截，未能获取真实内容，请稍后重试')
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

/** 合并视图：运行时新帖 + 打包数据（threadId 去重）；翻译覆盖 htmlCn；按创建时间倒序 */
export function merged(): PatchEntry[] {
  const bundled = loadBundled()
  const known = new Set(bundled.map((p) => p.threadId))
  const all = [...loadRuntime().filter((p) => !known.has(p.threadId)), ...bundled]
  const trans = loadTranslations()
  const withCn = all.map((p) => (trans[p.threadId] ? { ...p, htmlCn: trans[p.threadId] } : p))
  return sortByCreatedDesc(withCn)
}

/** 调本地 CLI 翻译指定帖，原文+译文都落本地（译文存 patches-cn.json），返回更新后的条目 */
export async function translate(threadId: string, tool: TranslatorTool): Promise<PatchEntry> {
  const entry = merged().find((p) => p.threadId === threadId)
  if (!entry) throw new Error('未找到该公告')
  // 送翻前剥掉正文自带的重复标题行（与页头大标题重复），译文不再带重复标题；
  // 译文出自本地 LLM CLI（内容受论坛原文影响，可被提示注入夹带标签），与英文原文同过白名单清洗后才落盘/返回
  const htmlCn = sanitize(await translateHtml(stripLeadingTitle(entry.htmlEn, entry.title, entry.version), tool))
  if (!htmlCn) throw new Error('翻译结果为空')
  const trans = loadTranslations()
  trans[threadId] = htmlCn
  writeJsonAtomic(translationsFile(), trans)
  return { ...entry, htmlCn }
}

/** 增量刷新（单飞）：并发调用复用同一次进行中的刷新，避免多开隐藏窗口竞争写运行时缓存 */
let refreshInFlight: Promise<number> | null = null
export function refresh(): Promise<number> {
  if (refreshInFlight) return refreshInFlight
  refreshInFlight = doRefresh().finally(() => { refreshInFlight = null })
  return refreshInFlight
}

/** 从 pathofexile2.com 社区补丁接口增量拉取新公告写入运行时缓存；返回新帖数 */
async function doRefresh(): Promise<number> {
  const posts = parseCommunityPosts(await fetchCommunityPostsJson())
  const knownIds = new Set(merged().map((p) => p.threadId))
  const fresh = posts.filter((x) => !knownIds.has(x.threadId))
  if (fresh.length === 0) return 0

  const runtime = loadRuntime()
  for (const item of fresh) {
    runtime.unshift({
      threadId: item.threadId,
      title: item.title,
      version: item.version,
      url: item.url,
      author: item.author,
      date: item.date,
      htmlEn: item.html,
      htmlCn: null
    })
  }
  writeJsonAtomic(runtimeFile(), runtime)
  return fresh.length
}
