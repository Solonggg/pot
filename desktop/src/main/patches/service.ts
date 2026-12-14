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
import { parseList, parseThread, sanitize, sortByCreatedDesc } from './parse'
import { readJson, writeJsonAtomic } from '../lib/storage'
import { sharedPath } from '../lib/paths'
import { translateHtml } from './translator'

const FORUM = 'https://www.pathofexile.com/forum/view-forum/2212'
const BASE = 'https://www.pathofexile.com'
/** 复用登录窗的持久 session（含 cf_clearance），且 Chromium 能执行 Cloudflare JS 挑战 */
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
 * 用隐藏窗口加载页面并抓 HTML：论坛页受 Cloudflare JS 挑战保护，纯 fetch（任何 UA/cookie）
 * 都会被 429/挑战页拦截，只有 Chromium 执行挑战脚本后才能拿到真实内容
 */
async function loadHtml(win: BrowserWindow, url: string): Promise<string> {
  await win.loadURL(url).catch(() => undefined) // 挑战中途可能中断导航，忽略
  const deadline = Date.now() + 25000
  let ready = false
  while (Date.now() < deadline) {
    ready = await win.webContents
      .executeJavaScript(
        '!/just a moment|attention required|checking your browser/i.test(document.title || "") &&' +
          '(document.querySelector(\'a[href*="/forum/view-thread/"]\') != null || document.querySelector(".content") != null)'
      )
      .catch(() => false)
    if (ready) break
    await new Promise((r) => setTimeout(r, 700))
  }
  // 超时仍未就绪：拿到的是 Cloudflare 挑战页 → 明确抛错，避免把挑战页当正常内容解析成「0 新帖」
  if (!ready) throw new Error('论坛页加载超时或被 Cloudflare 拦截，未能获取真实内容，请稍后重试')
  return win.webContents.executeJavaScript('document.documentElement.outerHTML')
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

/** 隐藏窗口过 Cloudflare 抓列表页，新帖抓原文入运行时缓存；返回新帖数 */
async function doRefresh(): Promise<number> {
  const win = new BrowserWindow({ show: false, webPreferences: { partition: PARTITION, images: false } })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  try {
    const list = parseList(await loadHtml(win, FORUM))
    const knownIds = new Set(merged().map((p) => p.threadId))
    const fresh = list.filter((x) => !knownIds.has(x.threadId))
    if (fresh.length === 0) return 0

    const runtime = loadRuntime()
    for (const item of fresh) {
      const detail = parseThread(await loadHtml(win, `${BASE}/forum/view-thread/${item.threadId}`))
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
    }
    writeJsonAtomic(runtimeFile(), runtime)
    return fresh.length
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}
