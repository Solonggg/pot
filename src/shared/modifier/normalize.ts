/**
 * 词库文本归一化（implementation-plan §2.2 匹配链）
 * 纯函数，零依赖，main / renderer / 单测共用，确保匹配规则唯一不漂移
 * author: wangjie
 */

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
