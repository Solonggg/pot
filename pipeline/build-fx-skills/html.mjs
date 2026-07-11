/**
 * 轻量 HTML 文本处理工具（不引第三方依赖）。
 *
 * 只做本管线需要的三件事：
 *   - decodeEntities：解码常见 HTML 实体；
 *   - stripText：剥掉所有标签取纯文本 + 折叠空白；
 *   - toSegs：把行内 HTML 切成 Seg[]，标出数值高亮段（colourDefault / mod-value）。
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
 *   - 其余文本为普通段
 * 段内空白折叠；整行首尾空白去除；空段丢弃。
 * @returns {{t:string, hl?:1}[]}
 */
export function toSegs(html) {
  const normalized = html.replace(/<span class="ndash">[\s\S]*?<\/span>/g, '–')
  const re = /<span class=['"](?:colourDefault|mod-value)['"]>([\s\S]*?)<\/span>/g
  const raw = []
  let last = 0
  let m
  while ((m = re.exec(normalized))) {
    raw.push({ h: normalized.slice(last, m.index), hl: 0 })
    raw.push({ h: m[1], hl: 1 })
    last = re.lastIndex
  }
  raw.push({ h: normalized.slice(last), hl: 0 })

  const segs = []
  for (const r of raw) {
    const t = stripInline(r.h)
    if (t === '') continue
    segs.push(r.hl ? { t, hl: 1 } : { t })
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
