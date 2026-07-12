/**
 * 补丁公告类型
 * author: wangjie
 */
export interface PatchEntry {
  threadId: string
  title: string
  version: string | null
  url: string
  author: string | null
  date: string | null
  htmlEn: string
  /** 简中译文（数据管线预生成；运行时新帖为 null，随下次数据更新补齐） */
  htmlCn: string | null
}

/**
 * 去掉正文开头与页头重复的标题行。
 * 动机：论坛首楼 HTML 几乎都以 `<h3>帖标题</h3><br>` 开头，与阅读页页头的大标题重复
 * （实测打包数据 30 条中 29 条完全相等，1 条帖标题多了「 (Rolled back)」后缀，
 * 即正文标题是帖标题的前缀）；译文标题可能是中文（如「0.5.4B 热修复 3」），靠 version 兜底。
 * 满足任一条件即删除该标题行（及其后连续的 <br>）：
 * 1. 标题文本与 title 相等（大小写不敏感、空白归一）
 * 2. title 以该文本开头，或该文本以 title 开头（覆盖「 (Rolled back)」类后缀差异）
 * 3. version 非空且标题文本包含 version（大小写不敏感）
 * 否则原样返回。
 */
export function stripLeadingTitle(html: string, title: string, version?: string | null): string {
  // 匹配开头（允许前导空白）第一个 <h1..6>…</h1..6> 及其后连续的 <br>/<br/>（含周围空白）
  const m = html.match(/^\s*<h([1-6])(?:\s[^>]*)?>([\s\S]*?)<\/h\1\s*>(?:\s*<br\s*\/?\s*>)*\s*/i)
  if (!m) return html
  const norm = (s: string): string =>
    s
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  const text = norm(m[2])
  if (!text) return html
  const want = norm(title)
  const dup =
    text === want ||
    want.startsWith(text) ||
    text.startsWith(want) ||
    (!!version && text.includes(version.toLowerCase()))
  return dup ? html.slice(m[0].length) : html
}
