/**
 * 正则工具（游戏内商店/市场/仓库搜索高亮）：
 * 为选中词缀生成最短唯一正则片段（参照社区工具 poe2.re 思路），
 * 输出游戏搜索框语法：高亮组 alternation + "!排除" token，250 字符限制
 * 纯函数、零依赖
 * author: wangjie
 */

/** PoE2 游戏内搜索框字符上限 */
export const GAME_SEARCH_LIMIT = 250

/** 语料行：用于唯一性判定的词缀显示文本全集（同客户端语言） */
export type Corpus = string[]

/** 正则特殊字符（生成的片段避开它们，免转义省字符） */
const SPECIAL = /[.*+?^${}()|[\]\\\/]/

const HAS_CJK = /[\u4e00-\u9fff]/

/** 词缀模板 → 游戏内显示形态（# 在游戏内是数字，对匹配无用，切成文本片段；中文双字词如「精魂」「魔力」即有辨识度，英文保留 ≥3） */
export function displaySegments(template: string): string[] {
  return template
    .split('#')
    .map((s) => s.trim())
    .filter((s) => s.length >= (HAS_CJK.test(s) ? 2 : 3))
}

function normalize(s: string): string {
  return s.toLowerCase()
}

export interface TokenResult {
  token: string
  /** 该片段还会命中的集合外词缀（误高亮，游戏内同样不可避免，展示给用户知情） */
  collisions: string[]
}

const normCorpusCache = new WeakMap<Corpus, string[]>()

function normalizedCorpus(corpus: Corpus): string[] {
  let cached = normCorpusCache.get(corpus)
  if (!cached || cached.length !== corpus.length) {
    cached = corpus.map(normalize)
    normCorpusCache.set(corpus, cached)
  }
  return cached
}

/**
 * 为目标词缀生成最优片段：优先零误命中的最短子串；
 * 无法完全区分时（词缀家族文本互相包含，游戏内亦然），给出误命中最少的最短子串
 */
export function bestToken(target: string, targetSet: Set<string>, corpus: Corpus): TokenResult | null {
  const segments = displaySegments(target)
  if (segments.length === 0) return null
  const corpusNorm = normalizedCorpus(corpus)
  const targetNormSet = new Set([...targetSet].map(normalize))

  let best: { sub: string; collisions: number[] } | null = null
  for (const seg of segments) {
    const segNorm = normalize(seg)
    const n = segNorm.length
    const minLen = HAS_CJK.test(segNorm) ? 2 : 3
    for (let len = minLen; len <= n; len++) {
      for (let i = 0; i + len <= n; i++) {
        const sub = segNorm.slice(i, i + len)
        if (SPECIAL.test(sub)) continue
        const collisions: number[] = []
        // 剪枝：若碰撞数已不优于当前最优（更长或等长时 ≥ best，更短时 > best），提前中止扫描
        const limit = best ? (sub.length < best.sub.length ? best.collisions.length + 1 : best.collisions.length) : Infinity
        let pruned = false
        for (let c = 0; c < corpusNorm.length; c++) {
          if (corpusNorm[c].includes(sub) && !targetNormSet.has(corpusNorm[c])) {
            collisions.push(c)
            if (collisions.length >= limit) {
              pruned = true
              break
            }
          }
        }
        if (pruned) continue
        // 优先级：误命中更少 > 更短
        if (!best || collisions.length < best.collisions.length || (collisions.length === best.collisions.length && sub.length < best.sub.length)) {
          best = { sub, collisions }
        }
        if (best.collisions.length === 0 && best.sub.length === minLen) break
      }
      // 零误命中已达成：同片段更长子串不会更优
      if (best && best.collisions.length === 0) break
    }
  }
  if (!best) return null
  return { token: best.sub, collisions: best.collisions.map((i) => corpus[i]) }
}

/** 兼容旧签名：仅返回片段 */
export function shortestUniqueToken(target: string, targetSet: Set<string>, corpus: Corpus): string | null {
  return bestToken(target, targetSet, corpus)?.token ?? null
}

export interface RegexBuildResult {
  /** 游戏搜索框最终串 */
  output: string
  length: number
  overLimit: boolean
  /** 每个词缀的生成明细（含误命中提示） */
  tokens: { text: string; token: string | null; collisions: string[] }[]
  excludeTokens: { text: string; token: string | null; collisions: string[] }[]
}

/**
 * 高亮 token 组 + 排除 token → 游戏搜索片段列表。
 * 「含空格/多 token 加引号、排除项前缀 !」规则的唯一实现：buildSearchString 与
 * RegexToolView 的片段合并（vendor 场景）共用，禁止在视图层复制该 quoting 规则。
 */
export function assembleParts(hiTokens: string[], excludeTokens: string[]): string[] {
  const parts: string[] = []
  if (hiTokens.length) {
    const joined = hiTokens.join('|')
    parts.push(/\s/.test(joined) || hiTokens.length > 1 ? `"${joined}"` : joined)
  }
  for (const t of excludeTokens) parts.push(/\s/.test(t) ? `"!${t}"` : `!${t}`)
  return parts
}

/** 组装游戏搜索串：高亮组 "a|b|c" + 每个排除项 "!x"；含空格的 token 加引号 */
export function buildSearchString(highlights: string[], excludes: string[], corpus: Corpus): RegexBuildResult {
  const hiSet = new Set(highlights)
  const tokens = highlights.map((text) => {
    const r = bestToken(text, hiSet, corpus)
    return { text, token: r?.token ?? null, collisions: r?.collisions ?? [] }
  })
  const excludeTokens = excludes.map((text) => {
    const r = bestToken(text, new Set([text]), corpus)
    return { text, token: r?.token ?? null, collisions: r?.collisions ?? [] }
  })

  const parts = assembleParts(
    tokens.filter((t) => t.token).map((t) => t.token!),
    excludeTokens.filter((e) => e.token).map((e) => e.token!)
  )
  const output = parts.join(' ')
  return { output, length: output.length, overLimit: output.length > GAME_SEARCH_LIMIT, tokens, excludeTokens }
}

/** 测试预览：物品文本逐行匹配（高亮组命中行 + 是否被排除项否决） */
export function previewMatch(
  itemText: string,
  highlights: string[],
  excludes: string[],
  corpus: Corpus
): { lines: { text: string; hit: boolean }[]; excluded: boolean } {
  const hiSet = new Set(highlights)
  const hiTokens = highlights.map((t) => shortestUniqueToken(t, hiSet, corpus)).filter((t): t is string => !!t)
  const exTokens = excludes.map((t) => shortestUniqueToken(t, new Set([t]), corpus)).filter((t): t is string => !!t)
  const lines = itemText
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((line) => ({ text: line, hit: hiTokens.some((tk) => normalize(line).includes(tk)) }))
  const excluded = exTokens.some((tk) => lines.some((l) => normalize(l.text).includes(tk)))
  return { lines, excluded }
}
