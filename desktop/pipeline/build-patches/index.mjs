/**
 * 补丁数据构建管线：
 * 抓官方论坛历史补丁 → 解析首楼 → LLM 翻译（术语表约束，无 API key 则跳过）→ shared/data/patches.json
 * 增量执行：已入库帖子跳过抓取与翻译（产物即状态，不重复处理）
 * 环境变量：LLM_API_KEY / LLM_BASE_URL（OpenAI 兼容）/ LLM_MODEL
 * 用法：node pipeline/build-patches/index.mjs
 * author: wangjie
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as cheerio from 'cheerio'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = resolve(ROOT, '../shared/data/patches.json')
const TERMS = resolve(ROOT, 'resources/terms.json')

const UA = 'pot/0.1'
const FORUM = 'https://www.pathofexile.com/forum/view-forum/2212'
const BASE = 'https://www.pathofexile.com'

async function fetchText(url, tries = 3) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 30000) // 30s 超时，避免单页挂起卡死整批
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
      return await res.text()
    } catch (err) {
      lastErr = err
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1000 * (i + 1))) // 线性退避后重试
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastErr
}

/** 首楼 HTML 清洗：白名单标签，其余剥离 */
function sanitize(html) {
  const $ = cheerio.load(html)
  $('script, style, iframe').remove()
  const ALLOW = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'h1', 'h2', 'h3', 'h4', 'hr'])
  const STRUCTURE = new Set(['html', 'head', 'body']) // cheerio 包裹标签，保留骨架
  $('*').each((_, el) => {
    if (STRUCTURE.has(el.tagName)) return
    if (!ALLOW.has(el.tagName)) $(el).replaceWith($(el).contents())
    else el.attribs = {}
  })
  return $('body').html()?.trim() ?? ''
}

/** 解析列表页：[{threadId, title, date}] */
function parseList(html) {
  const $ = cheerio.load(html)
  const out = []
  $('.thread_title .title a').each((_, a) => {
    const href = $(a).attr('href') ?? ''
    const m = href.match(/view-thread\/(\d+)/)
    if (m) out.push({ threadId: m[1], title: $(a).text().trim() })
  })
  return out
}

/** 解析详情页首楼：{ html, author, date } */
function parseThread(html) {
  const $ = cheerio.load(html)
  // 大版本补丁帖是新闻版式（tr.newsPost），普通楼层在 td.content-container；先取新闻版式，没有再取首个楼层
  const news = $('tr.newsPost .content').first()
  const content = news.length ? news : $('td.content-container').first().find('.content').first()
  const author = $('.profile-link a').first().text().trim() || null
  const date = $('.post_date').first().text().replace(/^,\s*/, '').trim() || null
  return { html: sanitize(content.html() ?? ''), author, date }
}

/** LLM 翻译（OpenAI 兼容 chat/completions），术语表注入；无 key 返回 null */
async function translate(title, htmlEn, terms) {
  const key = process.env.LLM_API_KEY
  if (!key) return null
  const base = process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1'
  const model = process.env.LLM_MODEL ?? 'gpt-4o-mini'
  const glossary = terms
    .filter((t) => t.cn)
    .slice(0, 400)
    .map((t) => `${t.en} = ${t.cn}`)
    .join('\n')
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content:
            '你是 Path of Exile 2 补丁公告翻译，把 HTML 译为简体中文：保留全部 HTML 标签结构与数值不变；游戏术语严格按术语表；只输出译文 HTML。\n术语表：\n' +
            glossary
        },
        { role: 'user', content: `标题：${title}\n\n${htmlEn}` }
      ]
    })
  })
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const json = await res.json()
  return json.choices?.[0]?.message?.content?.trim() ?? null
}

// ---- 主流程 ----
console.log('== pot 补丁管线 ==')
const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { patches: [] }
const known = new Map(existing.patches.map((p) => [p.threadId, p]))
const terms = existsSync(TERMS) ? JSON.parse(readFileSync(TERMS, 'utf8')).terms : []

// 读前 3 页列表（每页 30 帖）：两次运行间隔较久时，第 1 页之后的帖子也能补上；只有未入库的帖子才抓详情
const list = []
for (let page = 1; page <= 3; page++) {
  const items = parseList(await fetchText(page === 1 ? FORUM : `${FORUM}/page/${page}`))
  for (const it of items) if (!list.some((x) => x.threadId === it.threadId)) list.push(it)
  if (!items.length) break
}
console.log(`论坛列表 ${list.length} 帖，已入库 ${known.size} 帖`)

let fetched = 0
let translated = 0
const patches = []
for (const item of list) {
  let entry = known.get(item.threadId)
  if (!entry) {
    process.stdout.write(`抓取 ${item.title} ... `)
    const detail = parseThread(await fetchText(`${BASE}/forum/view-thread/${item.threadId}`))
    entry = {
      threadId: item.threadId,
      title: item.title,
      version: item.title.match(/\d+\.\d+\.\d+[a-z]?/)?.[0] ?? null,
      url: `${BASE}/forum/view-thread/${item.threadId}`,
      author: detail.author,
      date: detail.date,
      htmlEn: detail.html,
      htmlCn: null
    }
    fetched++
    console.log('OK')
    await new Promise((r) => setTimeout(r, 1200)) // 抓取限速，对论坛友好
  }
  if (!entry.htmlCn && entry.htmlEn) {
    try {
      const cn = await translate(entry.title, entry.htmlEn, terms)
      if (cn) {
        entry.htmlCn = cn
        translated++
        console.log(`翻译 ${entry.title} OK`)
      }
    } catch (err) {
      console.warn(`翻译失败 ${entry.title}: ${err.message}`)
    }
  }
  patches.push(entry)
}

// 保留列表页之外的历史存量（翻页历史不丢）
for (const [tid, p] of known) if (!patches.some((x) => x.threadId === tid)) patches.push(p)

writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), patches }, null, 1))
const pending = patches.filter((p) => !p.htmlCn).length
console.log(`
== 完成 ==
共 ${patches.length} 帖（本次新抓 ${fetched}，新译 ${translated}，待译 ${pending}${process.env.LLM_API_KEY ? '' : '，未配置 LLM_API_KEY 跳过翻译'}）
产物: ${OUT}
`)
