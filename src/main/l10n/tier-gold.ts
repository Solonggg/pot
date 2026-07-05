/**
 * T1 词缀金色标记推导。
 *
 * 从**英文 Mods 表**推导每行 tier（参照 doc/specs/20260618官方词缀快照与T级搜索/design.md §5）：
 *   - 按梯度分组：分组键 = Domain + GenerationType + Families(家族 id 集合)。
 *     （spec 还含 stat 组合与适用标签；家族本身已按 stat 组合划分梯度——Strength1/2/3 同家族 147，
 *      故用家族 id 作为梯度键在 KISS 前提下足够；同键不同 stat 的极少数情况不影响“最高档金色”结论。）
 *   - 分组内按 Level（required level）降序，最高 Level = T1。
 *   - 仅对有名字（Name 非空）的可显示词缀参与；无名词缀（怪物/系统内部）不金色。
 *
 * 金色标记：对 T1 行的显示文本包 `<rgb(R,G,B)>{文本}`（P1 已实测游戏自带此语法，见报告）。
 * 颜色取游戏通货金 rgb(170,158,120)（符合项目金色纪律——落在游戏原生色板，不引入饱和三原色）。
 *
 * 降级（探针 P1 若无样本）：markGold=false 时改用纯文本前缀 "★"，见 wrapGold。
 *
 * author: wangjie
 */
import type { DatTable, StringColumn } from './datc64'
import { readColumn, readForeignRowArray, readInt32, readUint32 } from './datc64'

/** Mods 表内用于 tier 推导的列偏移（已实测校准，见 datc64.ts 头注）。 */
export const MODS_COLS = {
  /** Level (i32) 行内偏移。 */
  level: 26,
  /** Domain (enumrow u32) 行内偏移。 */
  domain: 94,
  /** GenerationType (enumrow u32) 行内偏移。 */
  generationType: 106,
  /** Families (foreignrow array) 行内偏移。 */
  families: 110
} as const

/** 游戏通货金（rgb），符合金色纪律。 */
export const GOLD_RGB = { r: 170, g: 158, b: 120 } as const

/** 用 P1 实测语法给文本包金色标记。 */
export function wrapGold(text: string, markGold: boolean): string {
  if (!markGold) return `★${text}` // 降级：纯文本星标
  const { r, g, b } = GOLD_RGB
  return `<rgb(${r},${g},${b})>{${text}}`
}

/** 分组键：Domain|Gen|排序后的家族 id。 */
function ladderKey(domain: number, gen: number, families: number[]): string {
  return `${domain}|${gen}|${[...families].sort((a, b) => a - b).join(',')}`
}

/**
 * 从英文 Mods 表推导 T1 行号集合。
 * @param en 英文 Mods 表（DatTable）。
 * @param nameCol 英文 Name 列定义（用于判定“有名字”）。
 * @returns 判定为 T1 的行号集合。
 */
export function deriveT1Rows(en: DatTable, nameCol: StringColumn): Set<number> {
  const names = readColumn(en, nameCol)
  // 梯度键（Domain|Gen|families）→ { maxLevel, rows }。
  const groups = new Map<string, { maxLevel: number; rows: { row: number; level: number }[] }>()

  for (let row = 0; row < en.rowCount; row++) {
    if (!names[row]) continue // 无名字不参与
    const domain = readUint32(en, row, MODS_COLS.domain)
    const gen = readUint32(en, row, MODS_COLS.generationType)
    const families = readForeignRowArray(en, row, MODS_COLS.families)
    const level = readInt32(en, row, MODS_COLS.level)
    const key = ladderKey(domain, gen, families)
    let g = groups.get(key)
    if (!g) {
      g = { maxLevel: level, rows: [] }
      groups.set(key, g)
    }
    g.rows.push({ row, level })
    if (level > g.maxLevel) g.maxLevel = level
  }

  const t1 = new Set<number>()
  for (const g of groups.values()) {
    for (const r of g.rows) {
      if (r.level === g.maxLevel) t1.add(r.row) // 最高档（含并列）金色
    }
  }
  return t1
}
