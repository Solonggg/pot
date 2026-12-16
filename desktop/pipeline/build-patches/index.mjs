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
/** 1.0.0 正式版起官方补丁公告迁至 pathofexile2.com 社区接口。 */
const COMMUNITY_API = 'https://pathofexile2.com/internal-api/community/posts'
/** 旧 EA 论坛的 1.0.0 跳转占位帖（被真实 poe2:683 替代后自动移除避免重复标题）。 */
const LEGACY_REDIRECT_IDS = new Set(['4023062'])

async function fetchJson(url, tries = 3) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 30000)
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
      return await res.json()
    } catch (err) {
      lastErr = err
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1000 * (i + 1)))
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastErr
}

const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function renderProseMirrorHtml(node) {
  const render = (n) => {
    if (!n || typeof n !== 'object') return ''
    const children = Array.isArray(n.content) ? n.content.map(render).join('') : ''
    switch (n.type) {
      case 'doc': return children
      case 'text': {
        let out = escHtml(n.text ?? '')
        for (const m of n.marks ?? []) {
          if (m?.type === 'bold' || m?.type === 'strong') out = `<strong>${out}</strong>`
          else if (m?.type === 'italic' || m?.type === 'em') out = `<em>${out}</em>`
        }
        return out
      }
      case 'heading': {
        const lvl = Math.min(4, Math.max(1, Number(n.attrs?.level) || 2))
        return children ? `<h${lvl}>${children}</h${lvl}>\n` : ''
      }
      case 'paragraph': return children ? `<p>${children}</p>\n` : ''
      case 'bulletList': return children ? `<ul>\n${children}</ul>\n` : ''
      case 'orderedList': return children ? `<ol>\n${children}</ol>\n` : ''
      case 'listItem': return children ? `<li>${children.replace(/^<p>([\s\S]*?)<\/p>\n?$/, '$1')}</li>\n` : ''
      case 'hardBreak': return '<br>'
      case 'horizontalRule': return '<hr>\n'
      case 'spoiler': {
        const label = typeof n.attrs?.title === 'string' && n.attrs.title.trim() ? `<p><strong>${escHtml(n.attrs.title.trim())}</strong></p>\n` : ''
        return label + children
      }
      case 'image': return ''
      default: return children
    }
  }
  return sanitize(render(node))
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
console.log('== pot 补丁管线（pathofexile2.com 社区接口） ==')
const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { patches: [] }
const known = new Map(existing.patches.filter((p) => !LEGACY_REDIRECT_IDS.has(p.threadId)).map((p) => [p.threadId, p]))
const terms = existsSync(TERMS) ? JSON.parse(readFileSync(TERMS, 'utf8')).terms : []

// 分页拉取新版补丁公告（每页 40 条，最多 3 页）
const list = []
for (let page = 0; page < 3; page++) {
  const payload = await fetchJson(`${COMMUNITY_API}?limit=40&offset=${page * 40}&sort=new&tags[]=patch-notes`)
  const rows = Array.isArray(payload?.data) ? payload.data : []
  for (const raw of rows) {
    if (!raw || raw.id == null) continue
    const threadId = `poe2:${raw.id}`
    if (!list.some((x) => x.threadId === threadId)) list.push({ threadId, raw })
  }
  if (rows.length < 40) break
}
console.log(`社区列表 ${list.length} 帖，已入库 ${known.size} 帖`)

let fetched = 0
let translated = 0
const patches = []
for (const { threadId, raw } of list) {
  let entry = known.get(threadId)
  if (!entry) {
    const title = (raw.title ?? '').trim()
    entry = {
      threadId,
      title,
      version: title.match(/\d+\.\d+\.\d+[a-z]?/)?.[0] ?? null,
      url: `https://pathofexile2.com/community/post/${raw.id}`,
      author: (raw.author?.name ?? '').replace(/#\d+$/, '').trim() || null,
      date: raw.createTime?.trim() || null,
      htmlEn: renderProseMirrorHtml(raw.content),
      htmlCn: null
    }
    fetched++
    console.log(`抓取 ${title} OK`)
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

// 保留历史 EA 存量（按日期倒序）
for (const [tid, p] of known) if (!patches.some((x) => x.threadId === tid)) patches.push(p)
patches.sort((a, b) => (Date.parse(b.date ?? '') || 0) - (Date.parse(a.date ?? '') || 0))

writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), patches }, null, 1))
const pending = patches.filter((p) => !p.htmlCn).length
console.log(`
== 完成 ==
共 ${patches.length} 帖（本次新抓 ${fetched}，新译 ${translated}，待译 ${pending}${process.env.LLM_API_KEY ? '' : '，未配置 LLM_API_KEY 跳过翻译'}）
产物: ${OUT}
`)
