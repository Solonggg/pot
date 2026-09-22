/**
 * T1/T2 词缀游戏内标记推导。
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
 * T1/T2 标记（csd 描述行语法，见 wrapGold）：**只把数值占位符染亮青**，并在首个数值后
 * 紧跟暗青阶级角标 T¹/T²；正文其余部分不动，颜色仍由游戏引擎按词缀来源决定（工艺 #b4b4ff、
 * 亵渎紫等）——CSD 规则无法区分词缀来源，同描述行各来源共用，故正文必须保持引擎原色。
 * 角标上标数字 ¹/² 取自 Latin-1（U+00B9/U+00B2），游戏繁中字体收录、无缺字风险，且上标字形
 * 是字符自带，不依赖 csd 未实测的字号标签。（最初为行首青色圆点 `{{·}}`/`{{··}}`，2026-07-18
 * 用户反馈点太小、T1/T2 不易分辨，改为本方案。）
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
 * 降级（探针 P1 若无样本）：markGold=false 时不加颜色标签，仅插纯文本角标 T¹/T²，见 wrapGold。
 *
 * author: wangjie
 */
import type { DatTable, StringColumn } from './datc64'
import {
  readColumn,
  readForeignRowArray,
  readForeignRowId,
  readInt32Array,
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
  statValues: [126, 134, 142, 150],
  /** 出现权重标签与权重值（平行数组；首个命中装备 tag 的值决定能否出现）。 */
  spawnWeightTags: 158,
  spawnWeightValues: 661
} as const

/**
 * 数值高亮色：薄荷青 rgb(64,226,180)。只染 T1/T2 词缀描述行里的**数值占位符**，正文不动。
 * 2026-07-18 用户确认不复用游戏已有词条颜色（原用通货金 170,158,120 与游戏原生金色难区分），
 * 换成游戏色板中不存在的独立颜色——与稀有度（蓝/黄/金/橙）、元素（火红/冰蓝/电黄）、
 * 混沌绿均可肉眼区分。属游戏内文本域，不受应用 UI 金色纪律约束。
 */
export const GOLD_RGB = { r: 64, g: 226, b: 180 } as const

/**
 * 阶级角标色：暗一档青 rgb(42,156,134)。染紧跟主数值的阶级角标（T¹/T²），比数值的亮青暗，
 * 让角标是「附属记号」而非第二个抢眼数字。同属青系，与数值高亮统一，仍避开游戏原有色板。
 */
export const BADGE_RGB = { r: 42, g: 156, b: 134 } as const

/**
 * 数值/角标 markup 开标签 `<rgb(R,G,B)>`（不含花括号体）。
 * 抽成常量便于后备切换：万一 `<rgb>` 在 csd 渲染管线不被支持，可整体改为
 * `<enchanted>`（csd 原生附魔金色标签，1778 行样本，必受支持）——届时只改此常量与
 * wrapGold 的断言，双花括号体语法不变。
 */
const GOLD_OPEN = `<rgb(${GOLD_RGB.r},${GOLD_RGB.g},${GOLD_RGB.b})>`
const BADGE_OPEN = `<rgb(${BADGE_RGB.r},${BADGE_RGB.g},${BADGE_RGB.b})>`

/**
 * 阶级角标上标数字：索引即 tier（1→¹、2→²）。
 * ¹ U+00B9 / ² U+00B2 属 Latin-1 Supplement，与旧记号 · U+00B7 同区，游戏繁中字体收录、
 * 无缺字风险；上标字形是**字符自带**，不依赖 csd 未实测的 `<size>`/`<italic>` 字号标签——
 * 故角标效果可由「已验证的 <rgb> 颜色 + 上标字符」独立保证。仅 1/2 两阶入表。
 */
const TIER_SUPERSCRIPT: readonly string[] = ['', '¹', '²']

/**
 * 给 csd 描述行文本打阶级标记：**只把数值占位符染亮青**，并在**首个数值后紧跟暗青阶级角标**
 * T¹（T1）/ T²（T2）。正文其余部分一字不动 → 颜色仍由游戏引擎按词缀来源决定（普通蓝 /
 * 工艺 #b4b4ff / 亵渎紫），不被覆盖。
 *
 * 产出示例（tier=1）：
 *   `+{0}最大生命`           → `+<rgb(64,226,180)>{{{0}}}<rgb(42,156,134)>{{T¹}}最大生命`
 *   `火焰抗性+{0}%`          → `火焰抗性+<rgb(...)>{{{0}}}<rgb(...)>{{T¹}}%`
 *   `附加{0}至{1}物理傷害`   → `附加<rgb(...)>{{{0}}}<rgb(...)>{{T¹}}至<rgb(...)>{{{1}}}物理傷害`
 * 复合词缀多数值行只在**首个**占位符后打一次角标；其余占位符仅染青。
 *
 * 语法安全：占位符入双花括号体产出 `<rgb(...)>{{{0}}}` 三连括号，格式化器感知体边界，原生
 * csd 有同形样本（见 probe-markup.ts）；角标体 `{{T¹}}` 为纯文本。`{0:+d}` 等带格式说明的
 * 占位符整体染青（正则匹配到右括号）。方括号替换 token `[Attack|攻擊]` 在体外原样保留。
 *
 * 无占位符的纯文本词缀行（无数值可染）退回行首角标 `<rgb(...)>{{T¹}} 原文`，仍保留阶级标记。
 *
 * 方案沿革：最初整行前置圆点记号 `<rgb(...)>{{·}} 原文`（2026-07-18 上线），用户反馈点太小、
 * T1/T2 不易分辨；改为本方案「数值染青 + 上标角标」。角标不依赖 csd 未实测的 `<size>`/
 * `<italic>`，靠上标字符 + 已验证 <rgb> 独立成立（见 TIER_SUPERSCRIPT）。更早的整行包色
 * 会覆盖来源色、按 `{0}` 切段单花括号染色触发 STRING FORMAT ERROR，均已废弃。
 *
 * 降级（markGold=false，探针 P1 无 rgb 样本时）：不加颜色标签，仅插纯文本角标 T¹/T²。
 */
export function wrapGold(text: string, markGold: boolean, tier: number = 1): string {
  const badge = `T${TIER_SUPERSCRIPT[tier] ?? ''}`
  let first = true
  const out = text.replace(/\{\d+(?::[^}]*)?\}/g, (ph) => {
    const value = markGold ? `${GOLD_OPEN}{{${ph}}}` : ph
    if (!first) return value
    first = false
    const tag = markGold ? `${BADGE_OPEN}{{${badge}}}` : badge
    return `${value}${tag}`
  })
  if (first) {
    // 无占位符：无数值可染，退回行首角标（正文体外原样，保持来源色）。
    const tag = markGold ? `${BADGE_OPEN}{{${badge}}} ` : `${badge} `
    return `${tag}${text}`
  }
  return out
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
 * 特殊来源词干黑名单：以下词缀系整体排除（既不作候选，也不进排他冲突索引）：
 *   - 精华（Essence*，自身 1..7 成梯）与魂灵之影（SoulInfluence）：其区间普遍压在
 *     掉落梯度 T1/T2 之上（FireResistanceEssence7 覆盖 of Magma 36..40）；
 * 裹手不再排除：新的装备 tag 路由会把 HandWraps 专属池与普通手套分开推导。
 */
const SPECIAL_STEM = /essence|soulinfluence/i

export interface TierStatRange {
  row: number
  /** 梯度内阶序（1=最高阶）。标记只作用于 1/2（角标 T¹ / T²），更低阶行仅参与排他判定。 */
  tier: number
  statIds: string[]
  ranges: { min: number; max: number }[]
}

/** 兼容别名（旧名）。 */
export type T1StatRange = TierStatRange

export interface TierSourceRow extends Omit<TierStatRange, 'tier'> {
  level: number
  magnitude: number
  groupKey: string
  spawnWeightTags: number[]
  spawnWeightValues: number[]
}

/** 阶内排序用数值幅度：各 stat 区间绝对值的最大者（负值词缀越负越高阶，取 abs）。 */
function magnitudeOf(ranges: { min: number; max: number }[]): number {
  let m = 0
  for (const r of ranges) m = Math.max(m, Math.abs(r.min), Math.abs(r.max))
  return m
}

/** 首个命中的 BaseItemTypes tag 决定出现权重；无命中即该基底不能出现此词缀。 */
export function canSpawnOn(row: TierSourceRow, baseTagRows: ReadonlySet<number>): boolean {
  const count = Math.min(row.spawnWeightTags.length, row.spawnWeightValues.length)
  for (let i = 0; i < count; i++) {
    if (baseTagRows.has(row.spawnWeightTags[i])) return row.spawnWeightValues[i] > 0
  }
  return false
}

export function parseTierSourceRows(
  en: DatTable,
  nameCol: StringColumn,
  statIdByRow: ReadonlyMap<number, string>
): TierSourceRow[] {
  const names = readColumn(en, nameCol)
  const ids = readColumn(en, { name: 'Id', offset: 0 })
  const out: TierSourceRow[] = []

  for (let row = 0; row < en.rowCount; row++) {
    if (!names[row] || names[row] === 'TBD') continue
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
    out.push({
      row,
      statIds,
      ranges,
      level,
      magnitude: magnitudeOf(ranges),
      groupKey: `${domain}|${gen}|${[...families].sort((a, b) => a - b).join(',')}|${statIds.join(',')}|${stem}`,
      spawnWeightTags: readForeignRowArray(en, row, MODS_COLS.spawnWeightTags),
      spawnWeightValues: readInt32Array(en, row, MODS_COLS.spawnWeightValues)
    })
  }
  return out
}

/**
 * 从英文 Mods 表推导全部梯度行的阶序与取值区间（供注入侧标记 + 全局排他判定）。
 * 梯度键显式包含有序 stat 组合与 Id 词干，避免同 family 内不同属性梯度互相吞并、
 * 特殊来源（精华等）劫持 maxLevel、以及单双手变体互相顶替。
 * 阶序 = 梯度内按 (Level, 数值幅度) 降序的去重名次（1=最高阶，同名次并列同阶）。
 * 返回**全部**行（含 tier 3+）：低阶行不标记，但注入侧需要它们做跨梯度排他裁剪
 * （数值区间被不同阶行覆盖的部分不标，宁缺勿错——修复"单手 T1 区间盖住双手 T3 roll"类误标）。
 */
export function deriveTierStatRanges(
  en: DatTable,
  nameCol: StringColumn,
  statIdByRow: ReadonlyMap<number, string>,
  /** 具体基底的 Tags row id；传入后只在该基底实际可出现的 Mods 内排阶。 */
  baseTagRows?: ReadonlySet<number>
): TierStatRange[] {
  return deriveTierStatRangesFromRows(parseTierSourceRows(en, nameCol, statIdByRow), baseTagRows)
}

/** 从已解析 Mods 行推导阶序；批量构建装备路由时避免为每个基底重复解析整张表。 */
export function deriveTierStatRangesFromRows(
  sources: readonly TierSourceRow[],
  baseTagRows?: ReadonlySet<number>
): TierStatRange[] {
  const groups = new Map<string, TierSourceRow[]>()
  for (const source of sources) {
    if (baseTagRows && !canSpawnOn(source, baseTagRows)) continue
    const list = groups.get(source.groupKey) ?? []
    list.push(source)
    groups.set(source.groupKey, list)
  }

  // 按 (Level, 幅度) 降序做去重名次分层并展开为带阶序的行列表（1=最高阶）。
  const out: TierStatRange[] = []
  for (const rows of groups.values()) {
    const sorted = [...rows].sort((a, b) => b.level - a.level || b.magnitude - a.magnitude)
    let tier = 0
    let prev: TierSourceRow | null = null
    for (const r of sorted) {
      if (!prev || prev.level !== r.level || prev.magnitude !== r.magnitude) tier++
      prev = r
      out.push({ row: r.row, tier, statIds: r.statIds, ranges: r.ranges })
    }
  }
  return out.sort((a, b) => a.row - b.row)
}
