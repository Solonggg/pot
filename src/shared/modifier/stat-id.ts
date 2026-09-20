/**
 * stat id 前缀处理
 *
 * 同一词缀在 explicit/fractured/crafted 等前缀下是同一 hash 的变体，去重时按剥前缀后的 id 比较。
 * author: wangjie
 */

/** 剥离 stat id 的前缀段（'explicit.stat_X' → 'stat_X'；无点号原样返回） */
export function stripStatPrefix(statId: string): string {
  const dot = statId.indexOf('.')
  return dot >= 0 ? statId.slice(dot + 1) : statId
}
