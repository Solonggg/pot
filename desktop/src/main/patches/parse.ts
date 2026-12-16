/**
 * 论坛 HTML / 新版 PoE2 社区 JSON 解析（纯函数，零依赖；结构已实测确认）
 * 1.0.0 正式版起 GGG 将补丁公告迁移至 pathofexile2.com/community/patch-notes（ProseMirror JSON API），
 * 保留旧论坛 HTML 解析函数以兼容历史测试与回退。
 * 与 pipeline/build-patches 保持一致。
 * author: wangjie
 */

/** 首楼 HTML 清洗：白名单标签，其余剥离（与管线 sanitize 行为对齐） */
export function sanitize(html: string): string {
  let s = html.replace(/<(script|style|iframe)\b[\s\S]*?<\/\1\s*>/gi, '')
  const ALLOW = 'p|br|ul|ol|li|strong|em|b|i|h1|h2|h3|h4|hr'
  // 剥离非白名单标签（保留内容）
  s = s.replace(new RegExp(`<(?!\\/?(?:${ALLOW})\\b)[^>]+>`, 'gi'), '')
  // 白名单标签去属性
  s = s.replace(new RegExp(`<(${ALLOW})\\b[^>]*>`, 'gi'), '<$1>')
  return s.trim()
}

const escHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

interface PmNode {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type?: string }[]
  content?: PmNode[]
}

/** 将 pathofexile2.com 社区接口的 ProseMirror/Tiptap 文档树渲染为清洗后的白名单 HTML。 */
export function renderProseMirrorHtml(node: unknown): string {
  const render = (n: PmNode | null | undefined): string => {
    if (!n || typeof n !== 'object') return ''
    const children = Array.isArray(n.content) ? n.content.map(render).join('') : ''
    switch (n.type) {
      case 'doc':
        return children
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
      case 'paragraph':
        return children ? `<p>${children}</p>\n` : ''
      case 'bulletList':
        return children ? `<ul>\n${children}</ul>\n` : ''
      case 'orderedList':
        return children ? `<ol>\n${children}</ol>\n` : ''
      case 'listItem':
        return children ? `<li>${children.replace(/^<p>([\s\S]*?)<\/p>\n?$/, '$1')}</li>\n` : ''
      case 'hardBreak':
        return '<br>'
      case 'horizontalRule':
        return '<hr>\n'
      case 'spoiler': {
        const label = typeof n.attrs?.title === 'string' && n.attrs.title.trim() ? `<p><strong>${escHtml(n.attrs.title.trim())}</strong></p>\n` : ''
        return label + children
      }
      case 'image':
        return ''
      default:
        return children
    }
  }
  return sanitize(render(node as PmNode))
}

export interface CommunityPostRaw {
  id: number | string
  title?: string
  createTime?: string
  author?: { name?: string } | null
  content?: unknown
}

export interface ParsedCommunityPost {
  threadId: string
  title: string
  version: string | null
  url: string
  author: string | null
  date: string | null
  html: string
}

/** 解析 pathofexile2.com/internal-api/community/posts 响应体。 */
export function parseCommunityPosts(payload: unknown): ParsedCommunityPost[] {
  const data = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { data?: unknown })?.data)
      ? ((payload as { data: unknown[] }).data)
      : []
  const out: ParsedCommunityPost[] = []
  const seen = new Set<string>()
  for (const raw of data as CommunityPostRaw[]) {
    if (!raw || raw.id == null) continue
    const idStr = String(raw.id)
    const threadId = `poe2:${idStr}`
    if (seen.has(threadId)) continue
    seen.add(threadId)
    const title = (raw.title ?? '').trim()
    if (!title) continue
    const author = (raw.author?.name ?? '').replace(/#\d+$/, '').trim() || null
    out.push({
      threadId,
      title,
      version: title.match(/\d+\.\d+\.\d+[a-z]?/)?.[0] ?? null,
      url: `https://pathofexile2.com/community/post/${idStr}`,
      author,
      date: raw.createTime?.trim() || null,
      html: renderProseMirrorHtml(raw.content)
    })
  }
  return out
}

/** 列表页解析：thread 链接与标题 */
export function parseList(html: string): { threadId: string; title: string }[] {
  const out: { threadId: string; title: string }[] = []
  // 容忍 href 非首属性（浏览器序列化 DOM 可能重排属性顺序）
  const re = /<a\b[^>]*\bhref="\/forum\/view-thread\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const title = m[2].replace(/<[^>]+>/g, '').trim()
    // 列表页同一 thread 出现多次（标题/最后回复），按首个标题为准
    if (title && !out.some((x) => x.threadId === m![1])) out.push({ threadId: m[1], title })
  }
  return out
}

/** 按创建时间倒序（最新在最上）；date 无法解析的视为最早，排末尾 */
export function sortByCreatedDesc<T extends { date: string | null }>(entries: T[]): T[] {
  const ms = (d: string | null): number => {
    const v = d ? new Date(d).getTime() : NaN
    return Number.isNaN(v) ? 0 : v
  }
  return [...entries].sort((a, b) => ms(b.date) - ms(a.date))
}

/** 从给定起点后提取第一个 `<div ... class="...content...">` 的完整配对内部 HTML（正确处理嵌套 div）。 */
function extractBalancedContentDiv(html: string, fromIndex: number): string | null {
  const openRe = /<div\b[^>]*\bclass="[^"]*\bcontent\b[^"]*"[^>]*>/gi
  openRe.lastIndex = fromIndex
  const open = openRe.exec(html)
  if (!open) return null
  const innerStart = open.index + open[0].length
  const tagRe = /<(\/?)div\b[^>]*>/gi
  tagRe.lastIndex = innerStart
  let depth = 1
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(html))) {
    if (m[1] === '/') {
      depth--
      if (depth === 0) return html.slice(innerStart, m.index)
    } else if (!/\/>$/.test(m[0])) {
      depth++
    }
  }
  return html.slice(innerStart)
}

/** 详情页解析：首楼正文 / 作者 / 时间（兼容大版本新闻帖 tr.newsPost 与普通帖 td.content-container）。 */
export function parseThread(html: string): { html: string; author: string | null; date: string | null } {
  const newsMatch = /<tr\b[^>]*\bclass="[^"]*\bnewsPost\b[^"]*"[^>]*>/i.exec(html)
  const containerMatch = /<td\b[^>]*\bclass="[^"]*\bcontent-container\b[^"]*"[^>]*>/i.exec(html)
  const rawContent =
    (newsMatch ? extractBalancedContentDiv(html, newsMatch.index) : null) ??
    (containerMatch ? extractBalancedContentDiv(html, containerMatch.index) : null) ??
    ''
  const author = html.match(/class="profile-link[^"]*"[^>]*>\s*<a[^>]*>([^<]+)<\/a>/)
  const date = html.match(/class="post_date">,?\s*([^<]+)</)
  return {
    html: sanitize(rawContent),
    author: author?.[1]?.trim() ?? null,
    date: date?.[1]?.trim() ?? null
  }
}
