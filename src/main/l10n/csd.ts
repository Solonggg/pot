/**
 * .csd（StatDescriptions）繁→简转换器。
 *
 * 格式（实测 data/statdescriptions/*.csd）：UTF-16LE + BOM 的文本 DSL。结构：
 *   description
 *     <N> <stat ids...>
 *     <N>
 *       # <handler> "文本" ...
 *     lang "German"
 *       ...
 *     lang "Traditional Chinese"
 *       # table_only "不能被冰緩"
 *     lang "Simplified Chinese"
 *       # table_only "无法被冰缓"
 *   每个 description 的首个（无 lang 标签）块为英文；之后每个 lang "X" 段落归属该语言，
 *   直到下一个 lang "..." 或下一个 description。
 *
 * 本转换只改 `lang "Traditional Chinese"` 段落内的双引号字符串（游戏繁中文本源）。
 * 其余语言段（含已存在的 Simplified Chinese）与结构一律逐字保留 → roundtrip 安全。
 *
 * author: wangjie
 */

/** UTF-16LE BOM。 */
const BOM = 0xfeff

/** 待转换文本的转换函数签名（注入 opencc + 术语覆盖）。 */
export type TextTransform = (tw: string) => string

/** lang 段标识匹配：行内 `lang "<名称>"`（导出供扫描器复用结构解析）。 */
export const LANG_RE = /^\s*lang\s+"([^"]*)"/
/** description 段开始（顶格）。 */
export const DESC_RE = /^description\b/

/** 目标语言段名（繁中文本源）。 */
export const TARGET_LANG = 'Traditional Chinese'

/**
 * 遍历一行内成对双引号，对每个引号内内容调用 visit（只读遍历）。
 * 供 convertCsdText（转换）与扫描器（收集未翻译）共用，避免复制引号切分逻辑。
 * 说明：PoE csd 字符串内未见转义引号 `\"`，故按行内成对双引号切分。
 */
export function forEachQuotedString(line: string, visit: (content: string) => void): void {
  let i = 0
  while (i < line.length) {
    const q = line.indexOf('"', i)
    if (q < 0) break
    const end = line.indexOf('"', q + 1)
    if (end < 0) break // 无配对引号：忽略剩余
    visit(line.slice(q + 1, end))
    i = end + 1
  }
}

/**
 * 解析文本内容（已去 BOM 的纯字符串），对 Traditional Chinese 段内的引号字符串逐个转换。
 * 返回转换后的纯字符串（不含 BOM）。
 *
 * 说明：字符串内不含转义引号（PoE csd 未见 `\"`），故按行内成对双引号切分。
 */
export function convertCsdText(content: string, transform: TextTransform): string {
  // 保留原换行风格：按 \n 切但记录 \r。csd 实测用 \r\n。
  const lines = content.split('\n')
  let inTarget = false
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    const cr = raw.endsWith('\r') ? '\r' : ''

    if (DESC_RE.test(line)) {
      // 新 description → 回到英文默认段。
      inTarget = false
      continue
    }
    const m = LANG_RE.exec(line)
    if (m) {
      inTarget = m[1] === TARGET_LANG
      continue // lang 声明行本身不含待译文本
    }
    if (inTarget && line.includes('"')) {
      lines[i] = transformQuotedStrings(line, transform) + cr
    }
  }
  return lines.join('\n')
}

/** 转换一行内所有成对双引号字符串的内容。 */
function transformQuotedStrings(line: string, transform: TextTransform): string {
  let out = ''
  let i = 0
  while (i < line.length) {
    const q = line.indexOf('"', i)
    if (q < 0) {
      out += line.slice(i)
      break
    }
    const end = line.indexOf('"', q + 1)
    if (end < 0) {
      // 无配对引号，原样输出剩余。
      out += line.slice(i)
      break
    }
    out += line.slice(i, q + 1) // 含起始引号
    out += transform(line.slice(q + 1, end)) // 引号内内容
    out += '"' // 结束引号
    i = end + 1
  }
  return out
}

/** 从 csd 字节（UTF-16LE，可能带 BOM）解码为纯字符串。返回内容与是否含 BOM。 */
export function decodeCsd(buffer: Buffer): { text: string; hadBom: boolean } {
  let text = buffer.toString('utf16le')
  const hadBom = text.charCodeAt(0) === BOM
  if (hadBom) text = text.slice(1)
  return { text, hadBom }
}

/** 把纯字符串编码回 csd 字节（UTF-16LE，按需补 BOM）。 */
export function encodeCsd(text: string, withBom: boolean): Buffer {
  const body = Buffer.from((withBom ? '﻿' : '') + text, 'utf16le')
  return body
}

/** 端到端：转换整块 csd 字节，保持 BOM 存在性。 */
export function convertCsdBuffer(buffer: Buffer, transform: TextTransform): Buffer {
  const { text, hadBom } = decodeCsd(buffer)
  return encodeCsd(convertCsdText(text, transform), hadBom)
}
