/**
 * 轻量 HTML 文本处理工具（不引第三方依赖）。
 *
 * 只做本管线需要的三件事：
 *   - decodeEntities：解码常见 HTML 实体；
 *   - stripText：剥掉所有标签取纯文本 + 折叠空白；
 *   - toSegs：把行内 HTML 切成 Seg[]，标出数值高亮段（colourDefault / mod-value）
 *     与关键词下划线段（<a class 含 KeywordPopups>，游戏内可悬浮关键词）。
 *
 * author: wangjie
 */

/** 解码常见 HTML 实体（含数字实体）。 */
export function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
}

/** 剥标签 + 解码 + 折叠连续空白（不 trim，保留边界空格供拼接）。 */
export function stripInline(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ')
}

/** 剥标签取纯文本并 trim（用于名称、标题这类整体文本）。 */
export function stripText(html) {
  return stripInline(html).trim()
}

/**
 * 行内 HTML → Seg[]。
 *   - <span class="ndash">…</span> 归一为 en-dash '–'
 *   - <span class='colourDefault'|'mod-value'>…</span> 内文标记为高亮段 hl:1
 *   - <a class 含 KeywordPopups>…</a> 内文标记为下划线段 u:1（游戏内可悬浮关键词），
 *     可与 hl 共存（两种标签可互相嵌套，用标签栈按深度计数）
 *   - 其余文本为普通段
 * 段内空白折叠；整行首尾空白去除；空段丢弃。
 * @returns {{t:string, hl?:1, u?:1}[]}
 */
export function toSegs(html) {
  const normalized = html.replace(/<span class="ndash">[\s\S]*?<\/span>/g, '–')

  // 标签级扫描：按 hl（高亮 span）/ u（关键词锚点）两个嵌套深度给文本块打标。
  const raw = [] // {h:string, hl:boolean, u:boolean} 原始文本块
  const stack = [] // 开标签栈：{tag, hl, u}
  let hlDepth = 0
  let uDepth = 0
  const classOf = (tag) => tag.match(/class=['"]([^'"]*)['"]/)?.[1] ?? ''
  const tokenRe = /<[^>]+>|[^<]+/g
  let m
  while ((m = tokenRe.exec(normalized))) {
    const tok = m[0]
    if (tok[0] !== '<') {
      raw.push({ h: tok, hl: hlDepth > 0, u: uDepth > 0 })
      continue
    }
    if (/^<[a-zA-Z][^>]*\/>$/.test(tok) || /^<(?:br|img|hr|input)\b/i.test(tok)) continue // 自闭合 / 空元素
    const close = tok.match(/^<\/\s*([a-zA-Z0-9]+)/)
    if (close) {
      // 弹栈到同名开标签（容错未闭合的内层标签）
      for (let i = stack.length - 1; i >= 0; i--) {
        const top = stack.pop()
        if (top.hl) hlDepth--
        if (top.u) uDepth--
        if (top.tag === close[1].toLowerCase()) break
      }
      continue
    }
    const open = tok.match(/^<([a-zA-Z0-9]+)/)
    if (!open) continue // 注释等杂项
    const tag = open[1].toLowerCase()
    const cls = classOf(tok)
    const hl = tag === 'span' && /^(?:colourDefault|mod-value)$/.test(cls)
    const u = tag === 'a' && /(?:^|\s)KeywordPopups(?:\s|$)/.test(cls)
    stack.push({ tag, hl, u })
    if (hl) hlDepth++
    if (u) uDepth++
  }

  // 相邻同标块合并后再解实体 / 折叠空白（保证跨标签的空白折叠行为与旧实现一致）
  const merged = []
  for (const r of raw) {
    const last = merged[merged.length - 1]
    if (last && last.hl === r.hl && last.u === r.u) last.h += r.h
    else merged.push({ ...r })
  }

  const segs = []
  for (const r of merged) {
    const t = stripInline(r.h)
    if (t === '') continue
    const seg = { t }
    if (r.hl) seg.hl = 1
    if (r.u) seg.u = 1
    segs.push(seg)
  }
  // 整行首尾去空白
  if (segs.length) {
    segs[0].t = segs[0].t.replace(/^\s+/, '')
    segs[segs.length - 1].t = segs[segs.length - 1].t.replace(/\s+$/, '')
    if (segs[0].t === '') segs.shift()
  }
  if (segs.length) {
    const lastSeg = segs[segs.length - 1]
    if (lastSeg.t === '') segs.pop()
  }
  return segs
}
