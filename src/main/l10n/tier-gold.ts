/**
 * T1 词缀金色标记推导。
 *
 * 从英文 Mods 表按 Domain + GenerationType + Families + 有序 stat id 组合建立真实梯度，
 * 仅多阶梯度的最高 Level 行作为 T1，并携带各 stat 的可掷 Min/Max 区间供 CSD 条件着色。
 *
 * 金色标记（csd 描述行语法，见下）：对 T1 行的显示文本整句包
 * `<rgb(R,G,B)>{{文本}}`（双花括号体）。颜色取游戏通货金 rgb(170,158,120)
 * （符合项目金色纪律——落在游戏原生色板，不引入饱和三原色）。
 *
 * 两条汉化管线的 markup 花括号语法不同，务必区分（已用备份基线原生数据取证）：
 *   - mods.datc64 的 Name 列 = 纯显示文本，**不过格式化器**，用**单花括号**
 *     `<rgb(...)>{文本}`（P1 探针命中的全部样本来自此管线）；
 *   - csd 描述行 = 会过**格式化器**（解析 `{0}`/`{1}` 占位符），markup 用**双花括号**
 *     `<tag>{{...}}`：原生样本 `<enchanted>{{...}}` 1778 行、`<nemesismod>{{...}}` 55 行。
 *     格式化器**感知双花括号体边界**，故占位符可直接放在体内：986 个原生样本形如
 *     `1|# "<enchanted>{{{0}% increased Quantity ...}}"`；体以占位符结尾的
 *     `{0}}}` 三连括号也有原生样本（如 `"<enchanted>{{...降低 {0}}}%"`），边界安全。
 *   本模块的 T1 金色注入的是 csd 描述行 → 必须用双花括号整句包裹，占位符原样留体内。
 *   （旧实现按 `{0}` 切段、每段单花括号染色，产出 `<rgb(...)>{獲得等同}{0}...`，
 *    被格式化器把 `{獲得等同}` 当占位符解析 → 游戏内 STRING FORMAT ERROR，已废弃。）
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

/**
 * T1 高亮色：薄荷青 rgb(64,226,180)。
 * 2026-07-18 用户确认不复用游戏已有词条颜色（原用通货金 170,158,120 与游戏原生金色难区分），
 * 换成游戏色板中不存在的独立颜色——与稀有度（蓝/黄/金/橙）、元素（火红/冰蓝/电黄）、
 * 混沌绿均可肉眼区分。属游戏内文本域，不受应用 UI 金色纪律约束。
 */
export const GOLD_RGB = { r: 64, g: 226, b: 180 } as const

/**
 * 金色 markup 开标签 `<rgb(R,G,B)>`（不含花括号体）。
 * 抽成常量便于后备切换：万一 `<rgb>` 在 csd 渲染管线不被支持，可整体改为
 * `<enchanted>`（csd 原生附魔金色标签，1778 行样本，必受支持）——届时只改此常量与
 * wrapGold 的剥离断言，双花括号体语法不变。
 */
const GOLD_OPEN = `<rgb(${GOLD_RGB.r},${GOLD_RGB.g},${GOLD_RGB.b})>`

/**
 * 给 csd 描述行文本包金色标记。
 *
 * csd 描述行会过格式化器，markup 语法为**双花括号** `<tag>{{文本}}`，格式化器感知体
 * 边界，故整句直接包裹即可、`{0}`/`{1}` 占位符原样留在体内（原生 986 样本佐证，见文件头注）。
 * 产出形如 `<rgb(170,158,120)>{{獲得等同{0}%閃避值的偏斜值}}`；文本以占位符结尾时自然得到
 * `{0}}}` 三连括号，与原生样本一致、边界安全。
 *
 * 不切段：旧的按占位符切段、单花括号逐段染色的写法会被格式化器把 `{文本}` 段当占位符解析，
 * 触发游戏内 STRING FORMAT ERROR，已废弃。
 */
export function wrapGold(text: string, markGold: boolean): string {
  if (!markGold) return `★${text}` // 降级：纯文本星标
  return `${GOLD_OPEN}{{${text}}}` // 双花括号整句包裹，占位符原样留体内
}

/**
 * 参与 T1 推导的 Domain 白名单（2026-07-18 真实 mods 表逐域取样实证）：
 *   1=装备前后缀（主体）、10/13=珠宝系、28=深渊系词缀。
 * 排除的大头：3=药剂/护符（其 stat 与装备复用度高——如药剂移速 30-30 会把 30% 移速鞋
 * 错标成 T1）、6/23/24/25 等怪物与异界机制域、8=工艺台。csd 描述行按 stat 全局共享，
 * 非装备域的"T1 区间"注入会直接污染装备行判定，必须在源头过滤。
 */
const ITEM_DOMAINS: ReadonlySet<number> = new Set([1, 10, 13, 28])

/** 参与 T1 推导的 GenerationType：1=前缀、2=后缀（隐式/腐化/附魔等不入梯度）。 */
const ITEM_GENS: ReadonlySet<number> = new Set([1, 2])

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
    // 占位名 'TBD' 是未定稿数据，不参与梯度。
    if (!names[row] || names[row] === 'TBD') continue
    // 域过滤前置：非装备域（怪物/药剂/异界等）的区间会污染共享的 csd 描述行判定。
    const domain = readUint32(en, row, MODS_COLS.domain)
    const gen = readUint32(en, row, MODS_COLS.generationType)
    if (!ITEM_DOMAINS.has(domain) || !ITEM_GENS.has(gen)) continue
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
