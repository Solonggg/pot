/**
 * 批量洗底仓库高亮正则生成器（严格控制在 PoE2 游戏搜索框 250 字符以内）。
 *
 * 用于替代违禁自动连点脚本：玩家一次在仓库铺满 10–30 个底子批量蜕变/增幅/混沌，
 * 贴入本模块生成的精准正则，命中目标高阶词缀的装备立即高亮发光。
 *
 * author: wangjie
 */

export interface BatchRegexModInput {
  /** 游戏内词缀名称（如 Tyrannical / Merciless）或词缀原文文本 */
  modName?: string | null
  textEn: string
  textTw?: string | null
}

export interface BatchRegexResult {
  regex: string
  length: number
  overLimit: boolean
  tokens: string[]
}

const MAX_STASH_REGEX = 250

/** 将单条词缀文本提炼为适合游戏内仓库搜索框的最短唯一识别片段。 */
function extractFragment(item: BatchRegexModInput, clientLang: 'en' | 'tw'): string {
  if (clientLang === 'en' && item.modName && item.modName.trim().length >= 3) {
    return item.modName.trim().toLowerCase()
  }
  const raw = clientLang === 'tw' ? (item.textTw || item.textEn) : item.textEn
  // 去掉数值区间、符号和换行，取最核心的语义片段
  const firstLine = raw.split('\n')[0] ?? raw
  const cleaned = firstLine
    .replace(/\([^)]*\)/g, '')
    .replace(/[+#%]/g, '')
    .replace(/\d+(?:\.\d+)?/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (clientLang === 'en') {
    const words = cleaned
      .toLowerCase()
      .split(' ')
      .filter((w) => w.length >= 3 && !['to', 'of', 'all', 'the', 'and', 'with', 'for', 'from', 'your'].includes(w))
    return words.slice(0, 3).join(' ')
  }
  // 繁中直接截取最核心 4–7 字（去掉前导「增加」「提高」「附加」）
  const zh = cleaned.replace(/^(?:增加|提高|附加|獲得|所有|最大)/, '').trim()
  return zh.slice(0, 6) || cleaned.slice(0, 6)
}

function escapeToken(tok: string): string {
  return tok.replace(/[.*+?^${}()|[\]\\"]/g, '').trim()
}

/**
 * 为一组目标词缀（及可选排除词缀）生成 PoE2 仓库搜索框高亮正则。
 */
export function generateBatchStashRegex(
  targets: readonly BatchRegexModInput[],
  clientLang: 'en' | 'tw',
  excludes: readonly string[] = []
): BatchRegexResult {
  const seen = new Set<string>()
  const tokens: string[] = []
  for (const t of targets) {
    const frag = escapeToken(extractFragment(t, clientLang))
    if (frag && !seen.has(frag)) {
      seen.add(frag)
      tokens.push(frag)
    }
  }

  const exTokens = excludes.map(escapeToken).filter(Boolean)
  const exPart = exTokens.length ? ` "!${exTokens.join('|')}"` : ''

  // 在 250 字符限制内按优先级装入尽可能多的词缀片段
  const kept: string[] = []
  for (const tok of tokens) {
    const nextList = [...kept, tok]
    const candidate = `"${nextList.join('|')}"${exPart}`
    if (candidate.length <= MAX_STASH_REGEX) {
      kept.push(tok)
    }
  }

  const regex = kept.length ? `"${kept.join('|')}"${exPart}` : exPart.trim()
  return {
    regex,
    length: regex.length,
    overLimit: regex.length > MAX_STASH_REGEX,
    tokens: kept
  }
}
