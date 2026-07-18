/**
 * T1 词缀金色标记推导。
 *
 * 从英文 Mods 表按 Domain + GenerationType + Families + 有序 stat id 组合 + Id 词干建立真实梯度，
 * 取每个梯度的最高阶行（Level 最高，同 Level 按数值幅度最高）作为 T1，
 * 并携带各 stat 的可掷 Min/Max 区间供 CSD 条件着色。
 *
 * Id 词干（去尾部数字/下划线）参与分组的原因（2026-07-18 真实数据探针实证）：
 *   - 精华/魂灵等特殊来源行（SpellAddedFireDamageEssence7、SoulInfluence*）与掉落梯度同
 *     Domain/Gen/Families/stats，且 Level 常更高，会劫持 maxLevel 使真 T1（如 Cremating）漏标；
 *     词干不同 → 自然分离，另以 SPECIAL_STEM 黑名单整体排除（其区间普遍压在掉落 T1/T2 上）。
 *   - 单双手法杖变体（SpellAddedFireDamage9 / SpellAddedFireDamageTwoHand9）同键不同区间，
 *     词干分离后各自独立取 T1，两个变体都能标色。
 * 同 Level 平阶梯度（如晕眩回避 4 阶全为 Level 1）按首 stat 数值幅度取最高阶。
 * 单阶家族（游戏详情页同样显示阶层 1：深渊亵渎 Amanamu's/of Kurgal、星耀 of the Stars、
 * Malicious 等）也视为 T1，但仅当其区间不与任何其他家族的非 T1 行区间相交
 * （防宽区间特殊词缀把别家低阶 roll 染青，如 of the Soul 混沌抗 3..41 盖住整条抗性梯度）。
 *
 * T1 标记（csd 描述行语法，见下）：在 T1 行**行首前置**青色圆点记号
 * `<rgb(R,G,B)>{{●}} `（双花括号体只包住 "●"，正文不动）。
 * 2026-07-18 用户反馈整行包色会覆盖游戏引擎按词缀来源给的行色（工艺 #b4b4ff、
 * 亵渎紫等）——CSD 规则无法区分词缀来源，同描述行各来源共用，故正文必须保持
 * 引擎原色，T1 辨识靠行首记号（方案 A + ● 字形，用户确认）。
 * ● 取自 Big5/GBK 常用集，游戏繁中字体必然收录，无缺字风险。
 *
 * 两条汉化管线的 markup 花括号语法不同，务必区分（已用备份基线原生数据取证）：
 *   - mods.datc64 的 Name 列 = 纯显示文本，**不过格式化器**，用**单花括号**
 *     `<rgb(...)>{文本}`（P1 探针命中的全部样本来自此管线）；
 *   - csd 描述行 = 会过**格式化器**（解析 `{0}`/`{1}` 占位符），markup 用**双花括号**
 *     `<tag>{{...}}`：原生样本 `<enchanted>{{...}}` 1778 行、`<nemesismod>{{...}}` 55 行。
 *     格式化器**感知双花括号体边界**，故占位符可直接放在体内：986 个原生样本形如
 *     `1|# "<enchanted>{{{0}% increased Quantity ...}}"`；体以占位符结尾的
 *     `{0}}}` 三连括号也有原生样本（如 `"<enchanted>{{...降低 {0}}}%"`），边界安全。
 *   本模块的 T1 记号注入的是 csd 描述行 → markup 必须用双花括号体，正文原样跟在体外。
 *   （更早的整行包裹实现 `<rgb(...)>{{整句}}` 语法正确但覆盖来源色，已按方案 A 改为
 *    行首记号；再早的按 `{0}` 切段单花括号染色会触发 STRING FORMAT ERROR，均废弃。）
 *
 * 降级（探针 P1 若无样本）：markGold=false 时改用纯文本前缀 "●"，见 wrapGold。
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
 * 给 csd 描述行文本加阶级行首记号：T1 = ●，T2 = ●●。
 *
 * 产出 `<rgb(64,226,180)>{{●}} 原文`（T2 为 `{{●●}}`）：双花括号体只含记号（青色），
 * 正文跟在体外、一字不动 → 正文颜色仍由游戏引擎按词缀来源决定（普通蓝 / 工艺
 * #b4b4ff / 亵渎紫），不被覆盖。占位符 `{0}`/`{1}` 在体外原样保留，格式化器照常展开。
 * 行首 markup 与原生样本形态一致（`<enchanted>{{...` 等 1778 行均为行首开体）。
 *
 * 不整行包裹：整句 `<rgb(...)>{{原文}}` 会把工艺/亵渎等来源色整行染青（用户实测反馈），
 * 已废弃；更早的按占位符切段单花括号染色会触发 STRING FORMAT ERROR，同废弃。
 */
export function wrapGold(text: string, markGold: boolean, tier: 1 | 2 = 1): string {
  const dots = '●'.repeat(tier)
  if (!markGold) return `${dots}${text}` // 降级：纯文本记号
  return `${GOLD_OPEN}{{${dots}}} ${text}` // 青色行首记号，正文保持引擎来源色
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

/** 梯度 Id 词干：去掉尾部数字/下划线。同梯度各阶共享词干（IncreasedLife1..13）；
    精华/魂灵等特殊来源与单双手变体词干不同，自然分离成独立梯度。 */
function idStem(id: string): string {
  return id.replace(/[_0-9]+$/, '')
}

/**
 * 特殊来源词干黑名单：精华（Essence*，自身 1..7 成梯）与魂灵之影（SoulInfluence）专属词缀
 * 不参与 T1 标色——它们的"T1 区间"普遍压在掉落梯度 T1/T2 之上，注入会把掉落 T2 roll
 * 误染成 T1（真实数据实证：FireResistanceEssence7 区间覆盖 of Magma 36..40）。
 */
const SPECIAL_STEM = /essence|soulinfluence/i

export interface TierStatRange {
  row: number
  /** 1=最高阶（记号 ●），2=次高阶（记号 ●●）。 */
  tier: 1 | 2
  statIds: string[]
  ranges: { min: number; max: number }[]
}

/** 兼容别名（旧名）。 */
export type T1StatRange = TierStatRange

/** 阶内排序用数值幅度：各 stat 区间绝对值的最大者（负值词缀越负越高阶，取 abs）。 */
function magnitudeOf(ranges: { min: number; max: number }[]): number {
  let m = 0
  for (const r of ranges) m = Math.max(m, Math.abs(r.min), Math.abs(r.max))
  return m
}

/**
 * 从英文 Mods 表推导 T1/T2 的 stat id 与取值区间。
 * 梯度键显式包含有序 stat 组合与 Id 词干，避免同 family 内不同属性梯度互相吞并、
 * 特殊来源（精华等）劫持 maxLevel、以及单双手变体互相顶替。
 * 阶序 = 按 (Level, 数值幅度) 降序的去重名次：第 1 名 T1、第 2 名 T2；同名次并列取全部。
 * 单阶家族只有 T1；多阶梯度 T1/T2 都产出。
 */
export function deriveTierStatRanges(
  en: DatTable,
  nameCol: StringColumn,
  statIdByRow: ReadonlyMap<number, string>
): TierStatRange[] {
  const names = readColumn(en, nameCol)
  const ids = readColumn(en, { name: 'Id', offset: 0 })
  interface Row extends Omit<TierStatRange, 'tier'> {
    level: number
    magnitude: number
  }
  const groups = new Map<string, Row[]>()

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

    const stem = idStem(ids[row])
    if (SPECIAL_STEM.test(stem)) continue
    const families = readForeignRowArray(en, row, MODS_COLS.families)
    const level = readInt32(en, row, MODS_COLS.level)
    const key = `${domain}|${gen}|${[...families].sort((a, b) => a - b).join(',')}|${statIds.join(',')}|${stem}`
    const list = groups.get(key) ?? []
    list.push({ row, statIds, ranges, level, magnitude: magnitudeOf(ranges) })
    groups.set(key, list)
  }

  // 按 (Level, 幅度) 降序做去重名次分层：ranked[0]=T1 行、ranked[1]=T2 行（同名次并列同层）。
  const rankTiers = (rows: Row[]): Row[][] => {
    const sorted = [...rows].sort((a, b) => b.level - a.level || b.magnitude - a.magnitude)
    const tiers: Row[][] = []
    for (const r of sorted) {
      const last = tiers[tiers.length - 1]
      if (last && last[0].level === r.level && last[0].magnitude === r.magnitude) last.push(r)
      else tiers.push([r])
    }
    return tiers
  }
  const groupTiers = new Map<string, Row[][]>()
  for (const [key, rows] of groups) groupTiers.set(key, rankTiers(rows))

  // 污染索引：全部「非 T1 行」的 stat → 归一化区间列表（含 T2 行——对单阶候选保持
  // 与仅标 T1 时相同的保守口径）。供单阶候选检查：其区间若与任何其他家族的低阶
  // roll 区间相交，注入会把对方低阶染上记号。
  const nonT1ByStat = new Map<string, { min: number; max: number }[]>()
  for (const [key, rows] of groups) {
    const t1 = new Set(groupTiers.get(key)![0])
    for (const r of rows) {
      if (t1.has(r)) continue
      for (let i = 0; i < r.statIds.length; i++) {
        const list = nonT1ByStat.get(r.statIds[i]) ?? []
        const g = r.ranges[i]
        list.push({ min: Math.min(g.min, g.max), max: Math.max(g.min, g.max) })
        nonT1ByStat.set(r.statIds[i], list)
      }
    }
  }

  const out: TierStatRange[] = []
  for (const [key, rows] of groups) {
    const tiers = groupTiers.get(key)!
    if (rows.length >= 2) {
      // 多阶梯度：T1/T2 直接采纳（跨部位同 stat 区间重叠是既有的 CSD 粒度非目标）。
      for (const r of tiers[0]) out.push({ row: r.row, tier: 1, statIds: r.statIds, ranges: r.ranges })
      for (const r of tiers[1] ?? []) out.push({ row: r.row, tier: 2, statIds: r.statIds, ranges: r.ranges })
      continue
    }
    // 单阶家族（游戏详情页同样显示阶层 1，应标色——深渊亵渎/星耀等大多在此），
    // 但仅当区间与任何其他家族的非 T1 行不相交，避免宽区间一次性特殊词缀
    // （如 of the Soul 混沌抗 3..41）把别家整条梯度染上记号。单阶无 T2。
    const r = tiers[0][0]
    const polluted = r.statIds.some((sid, i) => {
      const g = r.ranges[i]
      const lo = Math.min(g.min, g.max)
      const hi = Math.max(g.min, g.max)
      return (nonT1ByStat.get(sid) ?? []).some((o) => lo <= o.max && o.min <= hi)
    })
    if (!polluted) out.push({ row: r.row, tier: 1, statIds: r.statIds, ranges: r.ranges })
  }
  return out.sort((a, b) => a.row - b.row)
}
