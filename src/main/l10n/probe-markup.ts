/**
 * 探针 P1：颜色标记语法侦测。
 *
 * 结论（本机实测 F:\Steam...\data\balance\traditional chinese\mods.datc64，见交付报告）：
 *   游戏自带文本**已使用**颜色标记语法，样本（原文逐字）：
 *     <rgb(219,217,206)>{火焰符文}
 *     <font:'fontin'>{<italic>{<rgb(110,87,66)>{怪物獲得：}}}
 *     <rgb(135,134,253)>{額外火焰傷害}
 *   语法规则：`<rgb(R,G,B)>{文本}`（RGB 0-255 三元组，文本包在花括号内）；
 *   另有 `<font:'名'>{..}`、`<italic>{..}`、命名引用 `<<Token>>`。
 *   → T1 金色采用 `<rgb(R,G,B)>{文本}`，无需降级。
 *
 *   ⚠️ 解析器实测结论（原头注误记“可嵌套”，此处更正）：解析器为**朴素首 `}` 匹配、
 *   不可嵌套**——标记开 `{` 只与其后**第一个** `}` 配对。因此**格式占位符
 *   `{0}` `{1}` `{0:+d}` 不得放入标记体**，否则占位符的 `}` 被提前吃掉、边界破坏，
 *   游戏内报 `[STRING FORMAT ERROR ...]`。含占位符文本必须按占位符切段、逐段染色，
 *   占位符留在标记外（见 wrapGold）。方括号替换 token `[Attack|攻擊]` 在标记体内可正常解析。
 *
 * 本模块提供：
 *   - 已知语法正则（用于从任意提取文本中再侦测样本，供回归/重打时复核）；
 *   - probeMarkup(datBuffers)：对给定文本集扫描并返回命中样本，判定是否可用 rgb 语法。
 *
 * author: wangjie
 */
import { parseDat, readColumn, type StringColumn } from './datc64'

/** rgb 标记正则：<rgb(1,2,3)>{...}。 */
export const RGB_MARKUP_RE = /<rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)>\{/

/** 广义标记 token（含 font/italic/命名引用）。 */
export const MARKUP_TOKEN_RE = /<[a-zA-Z<][^>]*>/g

/** P1 侦测结果。 */
export interface MarkupProbeResult {
  /** 是否发现 rgb 颜色标记样本（true → T1 金色用 rgb 语法，不降级）。 */
  rgbSupported: boolean
  /** 命中的原文样本（去重，最多 20 条）。 */
  samples: string[]
  /** 扫描的字符串总数。 */
  scanned: number
}

/**
 * 对一组文本扫描颜色标记样本。
 */
export function scanMarkup(texts: Iterable<string>): MarkupProbeResult {
  const samples = new Set<string>()
  let scanned = 0
  let rgb = false
  for (const t of texts) {
    scanned++
    if (!t) continue
    if (RGB_MARKUP_RE.test(t)) {
      rgb = true
      if (samples.size < 20) samples.add(t)
    }
  }
  return { rgbSupported: rgb, samples: [...samples], scanned }
}

/**
 * 从繁中 Mods 表 buffer 提取 Name 列并扫描标记（Name 列偏移 98，已校准）。
 */
export function probeModsMarkup(modsTwBuffer: Buffer): MarkupProbeResult {
  const t = parseDat(modsTwBuffer)
  const nameCol: StringColumn = { name: 'Name', offset: 98 }
  return scanMarkup(readColumn(t, nameCol))
}
