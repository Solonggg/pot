/**
 * 词缀三语匹配（implementation-plan §2.2 匹配链）：
 * 输入归一化 → cn/tw/en 文本前缀+包含匹配 → 按匹配位置与长度排序 → 限 8 条
 * 纯函数，零依赖，供 renderer 与单测共用
 * author: wangjie
 */

/** lexicon.json stats 行：[id, type, text_en, text_tw, text_cn, tags?] */
export type StatRow = [string, string, string, string | null, string | null, string[]?]

export interface StatSuggestion {
  id: string
  type: string
  /** 按显示语言解析后的文本（回退链 cn→tw→en） */
  display: string
  en: string
  /** 显示文本是否为英文回退 */
  fallback: boolean
}

export type DisplayLang = 'cn' | 'tw' | 'en'

/** 归一化：去空格、全角转半角、统一小写 */
export function normalize(input: string): string {
  return input
    .replace(/[\s　]+/g, '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase()
}

/**
 * 匹配用归一化：词库文本的占位符常在中间（如"增加#%物理傷害"），
 * 剥离 #/%/数字/符号后才能与用户的自然语言输入做包含匹配
 */
export function normalizeForMatch(input: string): string {
  const stripped = normalize(input).replace(/[#%+\-–—\d().,:：，。'"]/g, '')
  return stripped || normalize(input) // 纯符号查询回退
}

/** rows -> 预归一化匹配文本缓存（[cnN, twN, enN]，与 rows 同序） */
const matchCache = new WeakMap<StatRow[], [string, string | null, string][]>()

function getMatchTexts(rows: StatRow[]): [string, string | null, string][] {
  let cached = matchCache.get(rows)
  if (!cached) {
    cached = rows.map((r) => [
      r[4] ? normalizeForMatch(r[4]) : '',
      r[3] ? normalizeForMatch(r[3]) : null,
      normalizeForMatch(r[2])
    ])
    matchCache.set(rows, cached)
  }
  return cached
}

function displayText(row: StatRow, lang: DisplayLang): { text: string; fallback: boolean } {
  const [, , en, tw, cn] = row
  if (lang === 'cn' && cn) return { text: cn, fallback: false }
  if (lang === 'tw' && tw) return { text: tw, fallback: false }
  if (lang === 'en') return { text: en, fallback: false }
  return { text: en, fallback: true }
}

/** 三语匹配：query 同时尝试命中 en/tw/cn 任一文本（占位符已剥离） */
export function searchStats(rows: StatRow[], query: string, lang: DisplayLang, limit = 8): StatSuggestion[] {
  const q = normalizeForMatch(query)
  if (!q) return []
  const texts = getMatchTexts(rows)
  const scored: { score: number; s: StatSuggestion }[] = []
  for (let i = 0; i < rows.length; i++) {
    const [id, type, en] = rows[i]
    let best = -1
    for (const text of texts[i]) {
      if (!text) continue
      const idx = text.indexOf(q)
      if (idx < 0) continue
      // 前缀命中优于包含；文本越短越具体
      const score = (idx === 0 ? 0 : 1000) + idx * 10 + text.length
      if (best < 0 || score < best) best = score
    }
    if (best >= 0) {
      const d = displayText(rows[i], lang)
      scored.push({ score: best, s: { id, type, display: d.text, en, fallback: d.fallback } })
    }
  }
  scored.sort((a, b) => a.score - b.score)
  // 同一 stat id 多文本变体只保留最优一条
  const seen = new Set<string>()
  const out: StatSuggestion[] = []
  for (const { s } of scored) {
    if (seen.has(s.id)) continue
    seen.add(s.id)
    out.push(s)
    if (out.length >= limit) break
  }
  return out
}
