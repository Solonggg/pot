/**
 * 论坛 HTML 解析（纯函数，零依赖；结构已实测确认）
 * 论坛结构变更时与 pipeline/build-patches 两处同改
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
