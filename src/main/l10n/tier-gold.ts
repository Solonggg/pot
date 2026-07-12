/**
 * T1 词缀金色标记推导。
 *
 * 从英文 Mods 表按 Domain + GenerationType + Families + 有序 stat id 组合建立真实梯度，
 * 仅多阶梯度的最高 Level 行作为 T1，并携带各 stat 的可掷 Min/Max 区间供 CSD 条件着色。
 *
 * 金色标记：对 T1 行的显示文本包 `<rgb(R,G,B)>{文本}`（P1 已实测游戏自带此语法，见报告）。
 * 颜色取游戏通货金 rgb(170,158,120)（符合项目金色纪律——落在游戏原生色板，不引入饱和三原色）。
 *
 * 降级（探针 P1 若无样本）：markGold=false 时改用纯文本前缀 "★"，见 wrapGold。
 *
 * author: wangjie
 */
import type { DatTable, StringColumn } from './datc64'
import {
  readColumn,
  readForeignRowArray,
  readForeignRowId,
  readInt32,
  readUint32
} from './datc64'

/** Mods 表内用于 tier 推导的列偏移（已实测校准，见 datc64.ts 头注）。 */
export const MODS_COLS = {
  /** Level (i32) 行内偏移。 */
  level: 26,
  /** Domain (enumrow u32) 行内偏移。 */
  domain: 94,
  /** GenerationType (enumrow u32) 行内偏移。 */
  generationType: 106,
  /** Families (foreignrow array) 行内偏移。 */
  families: 110,
  /** Stat1..4（foreignrow scalar）行内偏移。 */
  stats: [30, 46, 62, 78],
  /** Stat1Value..4Value（i32 interval：min/max）行内偏移。 */
  statValues: [126, 134, 142, 150]
} as const

/** 游戏通货金（rgb），符合金色纪律。 */
export const GOLD_RGB = { r: 170, g: 158, b: 120 } as const

/** 匹配格式占位符：{0}、{1}、{0:+d}、{0} 中的 {0} 等，正文不含花括号。 */
const PLACEHOLDER_RE = /\{[^{}]*\}/g

/**
 * 用 P1 实测语法给文本包金色标记。
 *
 * 游戏富文本标记 `<rgb(R,G,B)>{正文}` 的正文分隔符也是 `{}`，且解析器是朴素的
 * “首 `{` 与其后第一个 `}` 配对”（不可嵌套、不感知占位符）。若把含格式占位符
 * `{0}` `{0:+d}` 的整句直接包进标记体，占位符边界会被标记的 `}` 破坏，游戏内报
 * STRING FORMAT ERROR。故 markGold 时按占位符切段染色：普通文本段各自入标记，
 * 占位符段原样留在标记外。
 *
 * 不变式：
 *   1. 每个 `<rgb(...)>` 标记体内不含任何 `{` 或 `}`；
 *   2. 剥除所有 `<rgb(...)>{...}` 标记还原后逐字等于原文本；
 *   3. 不产出空标记 `<rgb(...)>{}`（占位符开头/结尾、连续占位符、空文本均满足）。
 */
export function wrapGold(text: string, markGold: boolean): string {
  if (!markGold) return `★${text}` // 降级：纯文本星标
  const { r, g, b } = GOLD_RGB
  const open = `<rgb(${r},${g},${b})>{`
  let out = ''
  let last = 0
  PLACEHOLDER_RE.lastIndex = 0
  for (let m = PLACEHOLDER_RE.exec(text); m !== null; m = PLACEHOLDER_RE.exec(text)) {
    if (m.index > last) out += `${open}${text.slice(last, m.index)}}` // 占位符前的普通文本段染色
    out += m[0] // 占位符原样留在标记外
    last = m.index + m[0].length
  }
  if (last < text.length) out += `${open}${text.slice(last)}}` // 末尾普通文本段染色
  return out
}

/** 分组键：Domain|Gen|排序后的家族 id。 */
function ladderKey(domain: number, gen: number, families: number[]): string {
  return `${domain}|${gen}|${[...families].sort((a, b) => a - b).join(',')}`
}

export interface T1StatRange {
  row: number
  statIds: string[]
  ranges: { min: number; max: number }[]
}

/**
 * 从英文 Mods 表推导 T1 的 stat id 与取值区间。
 * 梯度键显式包含有序 stat 组合，避免同 family 内不同属性梯度互相吞并。
 */
export function deriveT1StatRanges(
  en: DatTable,
  nameCol: StringColumn,
  statIdByRow: ReadonlyMap<number, string>
): T1StatRange[] {
  const names = readColumn(en, nameCol)
  const groups = new Map<string, { maxLevel: number; rows: T1StatRange[]; levels: Set<number> }>()

  for (let row = 0; row < en.rowCount; row++) {
    if (!names[row]) continue
    const statIds: string[] = []
    const ranges: { min: number; max: number }[] = []
    let invalid = false
    for (let i = 0; i < MODS_COLS.stats.length; i++) {
      const statRow = readForeignRowId(en, row, MODS_COLS.stats[i])
      if (statRow === null) continue
      const statId = statIdByRow.get(statRow)
      if (!statId) {
        invalid = true
        break
      }
      statIds.push(statId)
      ranges.push({
        min: readInt32(en, row, MODS_COLS.statValues[i]),
        max: readInt32(en, row, MODS_COLS.statValues[i] + 4)
      })
    }
    if (invalid || statIds.length === 0) continue

    const domain = readUint32(en, row, MODS_COLS.domain)
    const gen = readUint32(en, row, MODS_COLS.generationType)
    const families = readForeignRowArray(en, row, MODS_COLS.families)
    const level = readInt32(en, row, MODS_COLS.level)
    const key = `${ladderKey(domain, gen, families)}|${statIds.join(',')}`
    const candidate: T1StatRange = { row, statIds, ranges }
    const group = groups.get(key)
    if (!group) {
      groups.set(key, { maxLevel: level, rows: [candidate], levels: new Set([level]) })
    } else if (level > group.maxLevel) {
      group.levels.add(level)
      group.maxLevel = level
      group.rows = [candidate]
    } else if (level === group.maxLevel) {
      group.levels.add(level)
      group.rows.push(candidate)
    } else {
      group.levels.add(level)
    }
  }

  return [...groups.values()]
    .filter((group) => group.levels.size >= 2)
    .flatMap((group) => group.rows)
    .sort((a, b) => a.row - b.row)
}
