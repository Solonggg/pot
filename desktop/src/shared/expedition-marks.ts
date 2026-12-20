/**
 * 探险（先祖秘藏 2.0 / 阿德尔的符文）纯原生游戏补丁共享数据与配置逻辑。
 *
 * 纯原生（零浮层、零读内存）提效套件：
 *   1. 石碑词缀防翻车与高收益高亮（expedition_relic_stat_descriptions.csd + special）；
 *   2. 33 枚符文「全覆盖两行大字贴图」（RemnantRune*.dds & TomeRune*.dds，4 档分色 + 视觉降噪）；
 *   3. 方案 1 · 石碑悬停符文行直接内联大白话效果 + 4 档配色（expedition_relic_stat_descriptions.csd）；
 *   4. 方案 2 · 符文二级弹窗危词标红 + 末尾大奖配方用途速查（keywordpopups.datc64）；
 *   5. 方案 3 · 石碑/密典「词缀传递槽」亮青发光外框强化（RunePropagation.dds & RunePropagationTome.dds）；
 *   6. 方案 4 · 怪血条上方 6 枚易暴毙战斗符文醒目红框预警（EnemyHealthBars/Runes/EnemyRune*.dds）；
 *   7. 符形密典「未發現」亮金高亮（clientstrings.datc64）；
 *   8. 探险日志小地图全量图标补全（minimapicons.datc64 + player.dds）+ 特殊遗物 3D 光柱（.ao）；
 *   9. 未知海域岛屿传言附带岛屿专属特殊遗物 / Boss 特性说明。
 *
 * 所有 statId、符文文件名、KeywordPopup ID 与区域 ID 均经 PoE2 1.0 实机 Bundles2 核验。
 * author: wangjie
 */
import type { TriText } from './atlas-marks'

/** 石碑词缀分组：致命（鲜红）/ 高危（亮橙）/ 核心收益（亮金/翠绿）。 */
export type ExpeditionRemnantTier = 'danger' | 'warn' | 'reward'

export interface ExpeditionRemnantModDef {
  /** 游戏内 statId（与 expedition_relic*_stat_descriptions.csd 块首一致）。 */
  statId: string
  /** 所在描述文件：main = expedition_relic_stat_descriptions.csd，special = expedition_relic_special_stat_descriptions.csd。 */
  file: 'main' | 'special'
  tier: ExpeditionRemnantTier
  /** 收益词里的特殊色（如加槽位/魂灵/庇佑用翠绿，其余收益用亮金）。 */
  accent?: 'emerald'
  /** 游戏内前置短标签（三语）。 */
  tag: TriText
  /** Pot 设置页展示说明（三语）。 */
  text: TriText
  /** 默认是否开启（对应通用防翻车 + 核心收益基线）。 */
  defaultOn?: boolean
}

/**
 * 精选实机高影响探险石碑词缀目录（均在 PoE2 1.0 Bundles2 核验）。
 * 原版仅 5 条伤害免疫带 <nemesismod> 暗橙色，禁暴/石化/禁偷取/秒回/扣盾/加槽/复制均为普通蓝/白字。
 */
export const EXPEDITION_REMNANT_MODS: readonly ExpeditionRemnantModDef[] = [
  // ---- 致命 / 废 BD 词（鲜红强标） ----
  {
    statId: 'base_cold_immunity',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·冰免】', tw: '【致命·冰免】', en: '[IMMUNE: COLD] ' },
    text: { cn: '怪物免疫冰霜伤害', tw: '怪物免疫冰冷傷害', en: 'Monsters are Immune to Cold Damage' }
  },
  {
    statId: 'base_fire_immunity',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·火免】', tw: '【致命·火免】', en: '[IMMUNE: FIRE] ' },
    text: { cn: '怪物免疫火焰伤害', tw: '怪物免疫火焰傷害', en: 'Monsters are Immune to Fire Damage' }
  },
  {
    statId: 'base_lightning_immunity',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·电免】', tw: '【致命·電免】', en: '[IMMUNE: LIGHTNING] ' },
    text: { cn: '怪物免疫闪电伤害', tw: '怪物免疫閃電傷害', en: 'Monsters are Immune to Lightning Damage' }
  },
  {
    statId: 'physical_immunity',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·物免】', tw: '【致命·物免】', en: '[IMMUNE: PHYS] ' },
    text: { cn: '怪物免疫物理伤害', tw: '怪物免疫物理傷害', en: 'Monsters are Immune to Physical Damage' }
  },
  {
    statId: 'chaos_immunity',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·混免】', tw: '【致命·混免】', en: '[IMMUNE: CHAOS] ' },
    text: { cn: '怪物免疫混沌伤害', tw: '怪物免疫混沌傷害', en: 'Monsters are Immune to Chaos Damage' }
  },
  {
    statId: 'never_take_critical_strike',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·禁暴】', tw: '【致命·禁暴】', en: '[NO CRIT] ' },
    text: { cn: '击中怪物不能造成暴击（原版无色）', tw: '對怪物的擊中不能暴擊（原版無色）', en: 'Hits against Monsters cannot be Critical Hits' }
  },
  {
    statId: 'kill_enemy_on_hit_if_under_20%_life',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·20%斩杀】', tw: '【致命·20%斬殺】', en: '[CULL 20%] ' },
    text: { cn: '怪物击中时直接斩杀低于 20% 生命目标', tw: '怪物擊中時會擊殺低於 20% 生命的單位', en: 'Monsters kill things with 20% or lower Life on Hit' }
  },
  {
    statId: 'apply_petrification_for_X_seconds_on_hit',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·石化】', tw: '【致命·石化】', en: '[PETRIFY] ' },
    text: { cn: '符文怪物击中施加石化（原版无色）', tw: '符文怪物擊中時造成石化（原版無色）', en: 'Runic Monsters inflict Petrification on Hit' }
  },
  {
    statId: 'remove_%_of_current_energy_shield_on_hit',
    file: 'main',
    tier: 'danger',
    defaultOn: true,
    tag: { cn: '【致命·扣护盾】', tw: '【致命·扣護盾】', en: '[ES DRAIN] ' },
    text: { cn: '怪物击中移除当前百分比能量护盾', tw: '怪物的擊中移除目前百分比能量護盾', en: "Monsters' Hits remove % of current Energy Shield" }
  },
  {
    statId: 'base_cannot_have_life_leeched_from',
    file: 'main',
    tier: 'danger',
    defaultOn: false,
    tag: { cn: '【致命·禁偷血】', tw: '【致命·禁偷血】', en: '[NO LIFE LEECH] ' },
    text: { cn: '无法从怪物身上偷取生命', tw: '無法從怪物身上偷取生命', en: 'Life cannot be Leeched from Monsters' }
  },
  {
    statId: 'base_cannot_have_mana_leeched_from',
    file: 'main',
    tier: 'danger',
    defaultOn: false,
    tag: { cn: '【致命·禁偷蓝】', tw: '【致命·禁偷魔】', en: '[NO MANA LEECH] ' },
    text: { cn: '无法从怪物身上偷取魔力', tw: '無法從怪物身上偷取魔力', en: 'Mana cannot be Leeched from Monsters' }
  },

  // ---- 高危词条（亮橙警告） ----
  {
    statId: 'always_crit',
    file: 'main',
    tier: 'warn',
    defaultOn: true,
    tag: { cn: '【高危·必暴】', tw: '【高危·必暴】', en: '[ALWAYS CRIT] ' },
    text: { cn: '怪物的击中必定暴击', tw: '怪物的擊中必定暴擊', en: "Monsters' Hits are always Critical Hits" }
  },
  {
    statId: 'guardian_gain_life_regeneration_per_minute_%_for_1_second_every_10_seconds',
    file: 'main',
    tier: 'warn',
    defaultOn: true,
    tag: { cn: '【高危·瞬回血】', tw: '【高危·瞬回血】', en: '[REGEN BURST] ' },
    text: { cn: '每 4 秒符文怪物在 1 秒内大幅回血', tw: '每 4 秒符文怪物在 1 秒內回復大量生命', en: 'Every 4 seconds, Runic Monsters Regenerate Life over 1s' }
  },
  {
    statId: 'global_always_hit',
    file: 'main',
    tier: 'warn',
    defaultOn: false,
    tag: { cn: '【高危·必中】', tw: '【高危·必中】', en: '[CANT EVADE] ' },
    text: { cn: '怪物的击中无法被闪避', tw: '怪物的擊中不能被閃避', en: "Monsters' Hits can't be Evaded" }
  },
  {
    statId: 'remove_%_of_current_mana_on_hit',
    file: 'main',
    tier: 'warn',
    defaultOn: false,
    tag: { cn: '【高危·扣蓝】', tw: '【高危·扣魔】', en: '[MANA DRAIN] ' },
    text: { cn: '怪物击中移除当前百分比魔力', tw: '怪物的擊中移除目前百分比魔力', en: "Monsters' Hits remove % of current Mana" }
  },
  {
    statId: 'enemy_phys_reduction_%_penalty_vs_hit',
    file: 'main',
    tier: 'warn',
    defaultOn: false,
    tag: { cn: '【高危·破物减】', tw: '【高危·鎮壓物減】', en: '[OVERWHELM] ' },
    text: { cn: '怪物击中镇压物理伤害减免', tw: '怪物的擊中鎮壓物理傷害減免', en: "Monsters' Hits Overwhelm Physical Damage Reduction" }
  },
  {
    statId: 'monster_grants_no_flask_charges',
    file: 'main',
    tier: 'warn',
    defaultOn: false,
    tag: { cn: '【高危·无药充】', tw: '【高危·無藥充】', en: '[NO FLASK] ' },
    text: { cn: '怪物被击杀时不给予药剂充能', tw: '怪物被擊殺時不會賦予藥劑充能', en: 'Monsters do not grant Flask Charges when Slain' }
  },
  {
    statId: 'immune_to_curses',
    file: 'main',
    tier: 'warn',
    defaultOn: false,
    tag: { cn: '【高危·免诅咒】', tw: '【高危·免詛咒】', en: '[CURSE IMMUNE] ' },
    text: { cn: '怪物免疫诅咒', tw: '怪物免疫詛咒', en: 'Monsters are Immune to Curses' }
  },
  {
    statId: 'monster_base_block_%',
    file: 'main',
    tier: 'warn',
    defaultOn: false,
    tag: { cn: '【高危·格挡】', tw: '【高危·格擋】', en: '[BLOCK] ' },
    text: { cn: '怪物获得额外攻击伤害格挡率', tw: '怪物獲得額外攻擊傷害格擋率', en: 'Monsters have +% Chance to Block Attack Damage' }
  },

  // ---- 核心高收益 & 特殊加槽（亮金 / 翠绿） ----
  {
    statId: 'expedition_remnant_runic_henge_bouns',
    file: 'special',
    tier: 'reward',
    accent: 'emerald',
    defaultOn: true,
    tag: { cn: '★【+1铭刻槽·必炸】', tw: '★【+1銘刻槽·必炸】', en: '★ [+1 SLOT] ' },
    text: { cn: '为残片添加一个可铭刻栏位（符文石阵）', tw: '為遺物添加一個銘刻槽位（符文石陣）', en: 'Adds an Inscribable slot to the Remnant (Runic Henge)' }
  },
  {
    statId: 'expedition_twinned_elites',
    file: 'main',
    tier: 'reward',
    defaultOn: true,
    tag: { cn: '★【双倍符文怪】', tw: '★【雙倍符文怪】', en: '★ [DUPLICATED RUNIC] ' },
    text: { cn: '复制符文怪物（双倍产出）', tw: '符文怪物被複製（雙倍產出）', en: 'Runic Monsters are Duplicated' }
  },
  {
    statId: 'expedition_monsters_logbook_chance_+%',
    file: 'main',
    tier: 'reward',
    defaultOn: true,
    tag: { cn: '★【日志+量】', tw: '★【日誌+量】', en: '★ [LOGBOOK QTY] ' },
    text: { cn: '符文怪物掉落探险日志数量提高', tw: '增加符文怪物掉落探險日誌的數量', en: 'Increased Quantity of Expedition Logbooks dropped by Runic Monsters' }
  },
  {
    statId: 'expedition_remnant_azmeri_wisp_bonus',
    file: 'special',
    tier: 'reward',
    accent: 'emerald',
    defaultOn: true,
    tag: { cn: '★【阿兹莫里魂灵】', tw: '★【阿茲莫里魂靈】', en: '★ [AZMERI WISP] ' },
    text: { cn: '包含阿兹莫里魂灵（特殊遗物）', tw: '含有一個阿茲莫里魂靈（特殊遺物）', en: 'Contains an Azmeri Spirit' }
  },
  {
    statId: 'expedition_remnant_karui_totem_bonus',
    file: 'special',
    tier: 'reward',
    accent: 'emerald',
    defaultOn: true,
    tag: { cn: '★【冈姆庇佑】', tw: '★【岡姆祝福】', en: '★ [KAOM BLESSING] ' },
    text: { cn: '受到冈姆庇佑（卡鲁图腾）', tw: '受到岡姆祝福（卡魯圖騰）', en: 'Blessed by Kaom (Karui Totem)' }
  },
  {
    statId: 'map_pack_size_+%',
    file: 'main',
    tier: 'reward',
    defaultOn: true,
    tag: { cn: '★【怪群规模】', tw: '★【怪群大小】', en: '★ [PACK SIZE] ' },
    text: { cn: '怪物群规模提高', tw: '增加怪物群大小', en: 'Increased Pack Size' }
  },
  {
    statId: 'from_league_item_quantity_+%_permyriad',
    file: 'main',
    tier: 'reward',
    defaultOn: true,
    tag: { cn: '★【掉落数量】', tw: '★【掉落數量】', en: '★ [ITEM QTY] ' },
    text: { cn: '怪物掉落物品数量提高', tw: '增加怪物掉落物品的數量', en: 'Increased Quantity of Items Dropped by Monsters' }
  },
  {
    statId: 'from_league_item_rarity_+%_permyriad',
    file: 'main',
    tier: 'reward',
    defaultOn: true,
    tag: { cn: '★【掉落稀有度】', tw: '★【掉落稀有度】', en: '★ [ITEM RARITY] ' },
    text: { cn: '怪物掉落物品稀有度提高', tw: '增加怪物掉落物品的稀有度', en: 'Increased Rarity of Items Dropped by Monsters' }
  },
  {
    statId: 'expedition_monsters_currency_drop_quantity_+%',
    file: 'main',
    tier: 'reward',
    defaultOn: false,
    tag: { cn: '★【文物+量】', tw: '★【文物+量】', en: '★ [ARTIFACTS] ' },
    text: { cn: '怪物掉落文物数量提高', tw: '增加怪物掉落文物的數量', en: 'Increased Quantity of Artifacts dropped by Monsters' }
  },
  {
    statId: 'expedition_elite_%_to_drop_currency',
    file: 'main',
    tier: 'reward',
    defaultOn: true,
    tag: { cn: '★【额外通货】', tw: '★【額外通貨】', en: '★ [EXTRA CURRENCY] ' },
    text: { cn: '符文怪物有几率掉落额外通货', tw: '符文怪物有機率掉落額外通貨', en: 'Runic Monsters have chance to drop additional Currency' }
  },
  {
    statId: 'map_number_of_rare_packs_+%',
    file: 'main',
    tier: 'reward',
    defaultOn: false,
    tag: { cn: '★【稀有怪+量】', tw: '★【稀有怪+量】', en: '★ [RARE PACKS] ' },
    text: { cn: '稀有怪物数量提高', tw: '增加稀有怪物的數量', en: 'Increased number of Rare Monsters' }
  }
]

export const EXPEDITION_REMNANT_MOD_MAP = new Map<string, ExpeditionRemnantModDef>(
  EXPEDITION_REMNANT_MODS.map((m) => [m.statId, m])
)

/** 石碑词缀一键快捷预设。 */
export interface ExpeditionRemnantPreset {
  key: 'iceshot' | 'general' | 'reward'
  dangerStats: string[]
  warnStats: string[]
  rewardStats: string[]
}

export const EXPEDITION_REMNANT_PRESETS: readonly ExpeditionRemnantPreset[] = [
  {
    key: 'iceshot',
    dangerStats: [
      'base_cold_immunity',
      'base_fire_immunity',
      'never_take_critical_strike',
      'apply_petrification_for_X_seconds_on_hit',
      'kill_enemy_on_hit_if_under_20%_life',
      'remove_%_of_current_energy_shield_on_hit'
    ],
    warnStats: ['always_crit', 'guardian_gain_life_regeneration_per_minute_%_for_1_second_every_10_seconds'],
    rewardStats: [
      'expedition_remnant_runic_henge_bouns',
      'expedition_twinned_elites',
      'expedition_monsters_logbook_chance_+%',
      'expedition_remnant_azmeri_wisp_bonus',
      'expedition_remnant_karui_totem_bonus',
      'map_pack_size_+%',
      'from_league_item_quantity_+%_permyriad',
      'from_league_item_rarity_+%_permyriad',
      'expedition_elite_%_to_drop_currency'
    ]
  },
  {
    key: 'general',
    dangerStats: EXPEDITION_REMNANT_MODS.filter((m) => m.tier === 'danger' && m.defaultOn).map((m) => m.statId),
    warnStats: EXPEDITION_REMNANT_MODS.filter((m) => m.tier === 'warn' && m.defaultOn).map((m) => m.statId),
    rewardStats: EXPEDITION_REMNANT_MODS.filter((m) => m.tier === 'reward' && m.defaultOn).map((m) => m.statId)
  },
  {
    key: 'reward',
    dangerStats: [],
    warnStats: [],
    rewardStats: EXPEDITION_REMNANT_MODS.filter((m) => m.tier === 'reward').map((m) => m.statId)
  }
]

/** 探险符文 4 档视觉分级：亮金正面收益 / 绯红高危避坑 / 蓝青肉度机制 / 暗灰降噪。 */
export type ExpeditionRuneTier = 'gold' | 'danger' | 'tank' | 'muted'

/** 二级弹窗内单条效果着色语义。 */
export type ExpeditionPopupTone = 'gold' | 'danger' | 'warn' | 'tank' | 'muted'

export interface ExpeditionPopupLine {
  tone: ExpeditionPopupTone
  text: TriText
}

/** PoE2 1.0 全部 33 枚可玩探险石碑符文定义（10 枚稀有 + 23 枚常规，文件名、CSD 与 KeywordPopup ID 全量实机核验）。 */
export interface ExpeditionRuneDef {
  /** 规范 ID（小写，同 expedition_relic_stat_descriptions.csd 的 dummy_expedition_sentinel_<id>_rune）。 */
  id: string
  /** 是否属于 10 枚游戏定义稀有符文（*RareRune*）。 */
  rare: boolean
  /** 实战 4 档强分色等级。 */
  tier: ExpeditionRuneTier
  /** 是否属于魔镜 / 发丝 / 10D / 10 槽赐福核心大奖原料。 */
  jackpot?: boolean
  /** 是否在怪物血条上方启用高危战斗红框预警（方案 4）。 */
  combatAlert?: boolean
  /** 效果作用主体：remnant = 石碑/场地技能，power = 强化石碑上其他符文，monster = 怪物获得。 */
  scope: 'monster' | 'remnant' | 'power'
  /** 石碑贴图文件基准名（不含路径与扩展名，如 RemnantRareRuneTime / RemnantRuneEnrage）。 */
  remnantFile: string
  /** 符形密典贴图文件基准名（不含路径与扩展名，如 TomeRareRuneTime / TomeRuneEnrage）。 */
  tomeFile: string
  /** 怪物血条上方符文贴图文件基准名（如 EnemyRareRuneTime / EnemyRuneEnrage）。 */
  enemyFile: string
  /** 石碑词缀 CSD statId。 */
  csdStatId: string
  /** keywordpopups.datc64 主键 ID（如 PowerRune / RageRune / GaspRune）。 */
  keywordPopupId: string
  /** 三语原名（石碑/Pot 展示）。 */
  name: TriText
  /** 贴图全覆盖两行大白话大字（80×80 / 59×59 / 67×67 / 49×49）。 */
  tileLines: {
    cn: readonly [string, string]
    tw: readonly [string, string]
    en: readonly [string, string]
  }
  /** 怪血条 40×40 预警小标（仅 combatAlert 符文使用）。 */
  combatTag?: TriText
  /** 方案 1：石碑悬停词条行直接内联的大白话效果说明。 */
  inlineEffect: TriText
  /** 方案 2：二级弹窗内的分色效果行。 */
  popupLines: readonly ExpeditionPopupLine[]
  /** 方案 2：二级弹窗末尾的 324 配方大奖原料速查提示。 */
  recipeNote: TriText
}

interface RuneSeed {
  id: string
  rare: boolean
  tier: ExpeditionRuneTier
  jackpot?: boolean
  combatAlert?: boolean
  scope?: 'monster' | 'remnant' | 'power'
  fileSuffix: string
  popupId: string
  name: TriText
  tileLines: {
    cn: readonly [string, string]
    tw: readonly [string, string]
    en: readonly [string, string]
  }
  combatTag?: TriText
  inlineEffect: TriText
  popupLines: readonly ExpeditionPopupLine[]
  recipeNote: TriText
}

const mkRune = (s: RuneSeed): ExpeditionRuneDef => ({
  id: s.id,
  rare: s.rare,
  tier: s.tier,
  jackpot: s.jackpot,
  combatAlert: s.combatAlert,
  scope: s.scope ?? 'monster',
  remnantFile: `${s.rare ? 'RemnantRareRune' : 'RemnantRune'}${s.fileSuffix}`,
  tomeFile: `${s.rare ? 'TomeRareRune' : 'TomeRune'}${s.fileSuffix}`,
  enemyFile: `${s.rare ? 'EnemyRareRune' : 'EnemyRune'}${s.fileSuffix}`,
  csdStatId: `dummy_expedition_sentinel_${s.id}_rune`,
  keywordPopupId: s.popupId,
  name: s.name,
  tileLines: s.tileLines,
  combatTag: s.combatTag,
  inlineEffect: s.inlineEffect,
  popupLines: s.popupLines,
  recipeNote: s.recipeNote
})

/** 全部 33 枚符文（按实战 4 档分组排列：亮金 8 → 绯红 10 → 蓝青 7 → 暗灰 8）。 */
export const EXPEDITION_RUNES: readonly ExpeditionRuneDef[] = [
  // ==================== 1. 亮金 · 正面收益 / 打宝 / 多怪（8 枚） ====================
  mkRune({
    id: 'power',
    rare: true,
    tier: 'gold',
    jackpot: true,
    scope: 'power',
    fileSuffix: 'Power',
    popupId: 'PowerRune',
    name: { cn: '力量', tw: '力量', en: 'Power' },
    tileLines: { cn: ['强化', '其他'], tw: ['強化', '其他'], en: ['BUFF', 'ALL'] },
    inlineEffect: {
      cn: '把本石其他所有符文的效果和奖励全部升级（第一核心）',
      tw: '把本石其他所有符文的效果和獎勵全部升級（第一核心）',
      en: 'Upgrades ALL other runes on this stone & boosts rewards (T0)'
    },
    popupLines: [
      {
        tone: 'gold',
        text: {
          cn: '把这块石碑上所有其他符文的效果和奖励全部升级变强',
          tw: '把這塊石碑上所有其他符文的效果和獎勵全部升級變強',
          en: 'Upgrades every other rune on this Remnant to stronger, more rewarding versions'
        }
      }
    ],
    recipeNote: {
      cn: '★ 全表第一核心：9槽占7/8（魔镜 / 发丝 / 10D / 全部10槽赐福）',
      tw: '★ 全表第一核心：9槽占7/8（魔鏡 / 髮絲 / 10D / 全部10槽賜福）',
      en: '★ Top Recipe Core: 7/8 9-slot (Mirror / Lock / 10D / All 10-slot)'
    }
  }),
  mkRune({
    id: 'opulent',
    rare: false,
    tier: 'gold',
    jackpot: true,
    fileSuffix: 'Opulent',
    popupId: 'OpulentRune',
    name: { cn: '奢华', tw: '奢華', en: 'Opulent' },
    tileLines: { cn: ['提高', '掉宝'], tw: ['提高', '掉寶'], en: ['MORE', 'RARITY'] },
    inlineEffect: {
      cn: '怪物掉落稀有度提高（纯正面打宝）',
      tw: '怪物掉落稀有度提高（純正面打寶）',
      en: 'Increased Monster Item Rarity (pure loot)'
    },
    popupLines: [
      {
        tone: 'gold',
        text: {
          cn: '怪物掉落物品的稀有度提高（无任何负面效果）',
          tw: '怪物掉落物品的稀有度提高（無任何負面效果）',
          en: 'Increased Monster Rarity (zero downside)'
        }
      }
    ],
    recipeNote: {
      cn: '★ 核心大奖原料：魔镜 / 发丝 / 全部 6 件 8 槽 Boss 限定传奇',
      tw: '★ 核心大獎原料：魔鏡 / 髮絲 / 全部 6 件 8 槽頭目限定傳奇',
      en: '★ Top Recipe Staple: Mirror / Lock / All 6 Boss Uniques'
    }
  }),
  mkRune({
    id: 'bond',
    rare: true,
    tier: 'gold',
    jackpot: true,
    fileSuffix: 'Bond',
    popupId: 'BondRune',
    name: { cn: '羁绊', tw: '羈絆', en: 'Bond' },
    tileLines: { cn: ['更多', '黄怪'], tw: ['更多', '黃怪'], en: ['RARE', 'PACKS'] },
    inlineEffect: {
      cn: '概率出成群黄怪且词缀更多（掉更多东西）',
      tw: '機率出成群黃怪且詞綴更多（掉更多東西）',
      en: 'Chance for Rare packs + Rares have more mods'
    },
    popupLines: [
      {
        tone: 'gold',
        text: {
          cn: '概率刷出成群黄怪（稀有怪物群）且携带更多词缀',
          tw: '機率刷出成群黃怪（稀有怪物群）且攜帶更多詞綴',
          en: 'Chance to spawn Rare monster packs with extra modifiers'
        }
      },
      {
        tone: 'muted',
        text: {
          cn: '黄怪死时可能把 1 条词缀传给旁边怪',
          tw: '黃怪死時可能把 1 條詞綴傳給旁邊怪',
          en: 'Rare monsters may transfer 1 mod on death'
        }
      }
    ],
    recipeNote: {
      cn: '★ 核心大奖原料：魔镜 / 发丝(需2枚) / 全部 5 个 10 槽赐福',
      tw: '★ 核心大獎原料：魔鏡 / 髮絲(需2枚) / 全部 5 個 10 槽賜福',
      en: '★ Top Recipe Staple: Mirror / Lock (×2) / All 10-slot Blessings'
    }
  }),
  mkRune({
    id: 'time',
    rare: true,
    tier: 'gold',
    jackpot: true,
    fileSuffix: 'Time',
    popupId: 'TimeRune',
    name: { cn: '时间', tw: '時間', en: 'Time' },
    tileLines: { cn: ['复活', '变稀有'], tw: ['復活', '變稀有'], en: ['REVIVE', 'HIGHER'] },
    inlineEffect: {
      cn: '怪死后偶发复活并升级成更高品质（白→蓝→黄）',
      tw: '怪死後偶發復活並升級成更高品質（白→藍→黃）',
      en: 'Slain monsters may respawn at higher rarity'
    },
    popupLines: [
      {
        tone: 'gold',
        text: {
          cn: '被击杀的怪偶尔复活并升成更高稀有度（白→蓝→黄，翻倍产出）',
          tw: '被擊殺的怪偶爾復活並升成更高稀有度（白→藍→黃，翻倍產出）',
          en: 'Slain monsters occasionally respawn at higher rarity'
        }
      }
    ],
    recipeNote: {
      cn: '★ 核心大奖原料：魔镜 / 发丝 / 全部10槽赐福 / 远古合金 / 阿德尔日志',
      tw: '★ 核心大獎原料：魔鏡 / 髮絲 / 全部10槽賜福 / 遠古合金 / 阿德爾日誌',
      en: '★ Top Recipe Staple: Mirror / Lock / All 10-slot / Ancient Alloy'
    }
  }),
  mkRune({
    id: 'death',
    rare: true,
    tier: 'gold',
    jackpot: true,
    fileSuffix: 'Death',
    popupId: 'DeathRune',
    name: { cn: '死亡', tw: '死亡', en: 'Death' },
    tileLines: { cn: ['合成', '强怪'], tw: ['合成', '強怪'], en: ['MERGE', 'ELITE'] },
    inlineEffect: {
      cn: '死掉的怪融合成一只更强的高掉落精英怪',
      tw: '死掉的怪融合成一隻更強的高掉落精英怪',
      en: 'Slain monsters coalesce into stronger monsters'
    },
    popupLines: [
      {
        tone: 'gold',
        text: {
          cn: '死掉的怪会融合成更强的高掉落怪物',
          tw: '死掉的怪會融合成更強的高掉落怪物',
          en: 'Slain monsters coalesce into stronger, higher-loot monsters'
        }
      }
    ],
    recipeNote: {
      cn: '★ 核心大奖原料：魔镜 / 发丝 / 10D / 卡鲁格合金',
      tw: '★ 核心大獎原料：魔鏡 / 髮絲 / 10D / 卡魯格合金',
      en: '★ Top Recipe Staple: Mirror / Lock / 10D / Kalguuran Alloy'
    }
  }),
  mkRune({
    id: 'wisdom',
    rare: false,
    tier: 'gold',
    jackpot: true,
    fileSuffix: 'Wisdom',
    popupId: 'WisdomRune',
    name: { cn: '智慧', tw: '智慧', en: 'Wisdom' },
    tileLines: { cn: ['多给', '经验'], tw: ['多給', '經驗'], en: ['MORE', 'EXP'] },
    inlineEffect: {
      cn: '怪物提供的经验值提高',
      tw: '怪物提供的經驗值提高',
      en: 'Increased Experience gained from monsters'
    },
    popupLines: [
      {
        tone: 'gold',
        text: {
          cn: '击杀怪物获得的经验值提高（无任何负面效果）',
          tw: '擊殺怪物獲得的經驗值提高（無任何負面效果）',
          en: 'Increased Experience (zero downside)'
        }
      }
    ],
    recipeNote: {
      cn: '★ 全部 5 个 10 槽赐福刚需 + 7 槽占 8/11',
      tw: '★ 全部 5 個 10 槽賜福剛需 + 7 槽占 8/11',
      en: '★ Required by all 5 10-slot Blessings + 8/11 7-slot'
    }
  }),
  mkRune({
    id: 'rebirth',
    rare: false,
    tier: 'gold',
    fileSuffix: 'Rebirth',
    popupId: 'RebirthRune',
    name: { cn: '重生', tw: '重生', en: 'Rebirth' },
    tileLines: { cn: ['概率', '复活'], tw: ['機率', '復活'], en: ['CHANCE', 'REVIVE'] },
    inlineEffect: {
      cn: '怪死后有概率复活再打一次',
      tw: '怪死後有機率復活再打一次',
      en: 'Monsters have a chance to revive on death'
    },
    popupLines: [
      {
        tone: 'gold',
        text: {
          cn: '怪物死亡时有概率复活再打一遍（多一份掉落）',
          tw: '怪物死亡時有機率復活再打一遍（多一份掉落）',
          en: 'Chance to revive on death (extra kills & loot)'
        }
      }
    ],
    recipeNote: {
      cn: '◆ 发丝 + 全部 4 种高价合金原料',
      tw: '◆ 髮絲 + 全部 4 種高價合金原料',
      en: '◆ Used in Lock + all 4 high-tier Alloys'
    }
  }),
  mkRune({
    id: 'oath',
    rare: true,
    tier: 'gold',
    fileSuffix: 'Oath',
    popupId: 'OathRune',
    name: { cn: '效忠', tw: '效忠', en: 'Oath' },
    tileLines: { cn: ['召唤', '小怪'], tw: ['召喚', '小怪'], en: ['SUMMON', 'MOBS'] },
    inlineEffect: {
      cn: '怪物额外召唤帮手小怪（多怪多掉）',
      tw: '怪物額外召喚幫手小怪（多怪多掉）',
      en: 'Monsters summon allied monsters'
    },
    popupLines: [
      {
        tone: 'gold',
        text: {
          cn: '怪物会额外召唤友方小怪参战（增加刷怪量）',
          tw: '怪物會額外召喚友方小怪參戰（增加刷怪量）',
          en: 'A monster summons allied reinforcements'
        }
      }
    ],
    recipeNote: {
      cn: '◆ 魔镜原料 + 6 槽高频原料（15 条）',
      tw: '◆ 魔鏡原料 + 6 槽高頻原料（15 條）',
      en: '◆ Used in Mirror + 15 6-slot recipes'
    }
  }),

  // ==================== 2. 绯红 · 高危避坑 / 易翻车（10 枚） ====================
  mkRune({
    id: 'bloodletting',
    rare: false,
    tier: 'danger',
    combatAlert: true,
    fileSuffix: 'Bloodletting',
    popupId: 'BloodlettingRune',
    name: { cn: '放血', tw: '放血', en: 'Bloodletting' },
    tileLines: { cn: ['禁吸血', '腐化血'], tw: ['禁吸血', '腐化血'], en: ['NO LEECH', 'CB BLEED'] },
    combatTag: { cn: '禁吸', tw: '禁吸', en: 'NO LC' },
    inlineEffect: {
      cn: '玩家吸不了血 + 被打叠腐化之血',
      tw: '玩家吸不了血 + 被打疊腐化之血',
      en: 'Cannot Leech Life + Corrupted Blood on hit'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '你无法从怪身上偷取生命（废吸血 BD）',
          tw: '你無法從怪身上偷取生命（廢吸血 BD）',
          en: 'Life cannot be Leeched from Monsters'
        }
      },
      {
        tone: 'danger',
        text: {
          cn: '被打中时叠加腐化之血持续掉血',
          tw: '被打中時疊加腐化之血持續掉血',
          en: 'Monsters inflict Corrupted Blood on hit'
        }
      },
      {
        tone: 'muted',
        text: { cn: '怪物自身获得生命偷取', tw: '怪物自身獲得生命偷取', en: 'Monsters gain Life Leech' }
      }
    ],
    recipeNote: {
      cn: '○ 0 个 9 槽 / 0 个 10 槽需求，刷图优先避开',
      tw: '○ 0 個 9 槽 / 0 個 10 槽需求，刷圖優先避開',
      en: '○ Zero 9-slot or 10-slot recipes — skip freely'
    }
  }),
  mkRune({
    id: 'vision',
    rare: false,
    tier: 'danger',
    combatAlert: true,
    fileSuffix: 'Vision',
    popupId: 'VisionRune',
    name: { cn: '视界', tw: '視界', en: 'Vision' },
    tileLines: { cn: ['反诅咒', '反冰电'], tw: ['反詛咒', '反冰電'], en: ['REFLECT', 'CURSE'] },
    combatTag: { cn: '反咒', tw: '反咒', en: 'REFL' },
    inlineEffect: {
      cn: '反射你的诅咒 + 概率反弹感电和冰缓',
      tw: '反射你的詛咒 + 機率反彈感電和冰緩',
      en: 'Reflects Curses + chance to reflect Shock & Chill'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '把你的诅咒直接反射到你自己身上',
          tw: '把你的詛咒直接反射到你自己身上',
          en: 'Reflects Curses back onto you'
        }
      },
      {
        tone: 'danger',
        text: {
          cn: '概率把感电和冰缓也反弹给你',
          tw: '機率把感電和冰緩也反彈給你',
          en: 'Chance to reflect Shock & Chill'
        }
      }
    ],
    recipeNote: {
      cn: '○ 仅常规配方，带诅咒/感电/冰缓 BD 极易坑死自己',
      tw: '○ 僅常規配方，帶詛咒/感電/冰緩 BD 極易坑死自己',
      en: '○ Routine recipes only — dangerous for curse/ailment builds'
    }
  }),
  mkRune({
    id: 'electrocuting',
    rare: false,
    tier: 'danger',
    combatAlert: true,
    fileSuffix: 'Electrocuting',
    popupId: 'ElectrocutingRune',
    name: { cn: '电刑', tw: '電刑', en: 'Electrocuting' },
    tileLines: { cn: ['触电', '定身'], tw: ['觸電', '定身'], en: ['ZAP', 'STUN'] },
    combatTag: { cn: '触电', tw: '觸電', en: 'ZAP' },
    inlineEffect: {
      cn: '怪的电伤会把你电晕定身 + 踩感电地面',
      tw: '怪的電傷會把你電暈定身 + 踩感電地面',
      en: 'Lightning inflicts Electrocute + Shocked Ground trail'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '怪物闪电伤害会让你触电定身（长时间动不了）',
          tw: '怪物閃電傷害會讓你觸電定身（長時間動不了）',
          en: 'Lightning damage inflicts Electrocute (hard lock)'
        }
      },
      {
        tone: 'warn',
        text: {
          cn: '怪加额外电伤 + 走过留下感电地面',
          tw: '怪加額外電傷 + 走過留下感電地面',
          en: 'Extra Lightning damage + Shocked Ground trail'
        }
      }
    ],
    recipeNote: {
      cn: '○ 0 个 8 槽 / 0 个 10 槽需求，高风险低回报',
      tw: '○ 0 個 8 槽 / 0 個 10 槽需求，高風險低回報',
      en: '○ Zero 8-slot or 10-slot recipes — high risk, low reward'
    }
  }),
  mkRune({
    id: 'cyclonic',
    rare: false,
    tier: 'danger',
    fileSuffix: 'Cyclonic',
    popupId: 'CyclonicRune',
    name: { cn: '旋风', tw: '旋風', en: 'Cyclonic' },
    tileLines: { cn: ['降抗', '破甲'], tw: ['降抗', '破甲'], en: ['BREAK', 'DEF'] },
    inlineEffect: {
      cn: '被打中降元素抗（曝晒）+ 破护甲 + 叠凋零',
      tw: '被打中降元素抗（曝曬）+ 破護甲 + 疊凋零',
      en: 'Hits apply Exposure + Armour Break + Wither'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '打中你直接破坏护甲 + 降低元素抗性（曝晒）',
          tw: '打中你直接破壞護甲 + 降低元素抗性（曝曬）',
          en: 'Hits Break Armour & inflict Exposure'
        }
      },
      {
        tone: 'danger',
        text: {
          cn: '同时叠加凋零（全防御体系瞬间变脆）',
          tw: '同時疊加凋零（全防禦體系瞬間變脆）',
          en: 'Hits inflict Withered (all defences shredded)'
        }
      }
    ],
    recipeNote: {
      cn: '○ 常规凑数，叠满后承伤骤增',
      tw: '○ 常規湊數，疊滿後承傷驟增',
      en: '○ Routine recipes only — massive incoming damage spike'
    }
  }),
  mkRune({
    id: 'tempest',
    rare: false,
    tier: 'danger',
    fileSuffix: 'Tempest',
    popupId: 'TempestRune',
    name: { cn: '风暴', tw: '風暴', en: 'Tempest' },
    tileLines: { cn: ['免冰缓', '免感电'], tw: ['免冰緩', '免感電'], en: ['NO CHILL', 'NO SHK'] },
    inlineEffect: {
      cn: '怪不吃冰缓和感电，且怪全伤害都能冰电你',
      tw: '怪不吃冰緩和感電，且怪全傷害都能冰電你',
      en: 'Immune to Shock & Chill + all monster dmg Shocks/Chills'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '怪物无法被感电或冰缓（克制冰射/电系控场）',
          tw: '怪物無法被感電或冰緩（克制冰射/電系控場）',
          en: 'Monsters cannot be Shocked or Chilled'
        }
      },
      {
        tone: 'warn',
        text: {
          cn: '怪的所有伤害都会贡献至感电和冰缓幅度',
          tw: '怪的所有傷害都會貢獻至感電和冰緩幅度',
          en: 'All monster damage contributes to Shock & Chill'
        }
      }
    ],
    recipeNote: {
      cn: '○ 常规凑数，冰缓/感电体系 BD 优先绕开',
      tw: '○ 常規湊數，冰緩/感電體系 BD 優先繞開',
      en: '○ Routine recipes only — bricks Chill/Shock builds'
    }
  }),
  mkRune({
    id: 'celestial',
    rare: false,
    tier: 'danger',
    combatAlert: true,
    fileSuffix: 'Celestial',
    popupId: 'CelestialRune',
    name: { cn: '星界', tw: '星界', en: 'Celestial' },
    tileLines: { cn: ['死后', '爆炸'], tw: ['死後', '爆炸'], en: ['DEATH', 'BOOM'] },
    combatTag: { cn: '爆炸', tw: '爆炸', en: 'BOOM' },
    inlineEffect: {
      cn: '怪死后有概率触发火/冰/电大爆炸',
      tw: '怪死後有機率觸發火/冰/電大爆炸',
      en: 'Chance for Fire/Cold/Lightning explosion on death'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '怪物死后有概率在原地触发火 / 冰 / 电大爆炸',
          tw: '怪物死後有機率在原地觸發火 / 冰 / 電大爆炸',
          en: 'Chance on death to trigger Fire / Cold / Lightning explosions'
        }
      }
    ],
    recipeNote: {
      cn: '◆ 10D 与星界合金原料；打完立刻远离尸体',
      tw: '◆ 10D 與星界合金原料；打完立刻遠離屍體',
      en: '◆ Used in 10D & Celestial Alloy — dodge corpses!'
    }
  }),
  mkRune({
    id: 'toxic',
    rare: false,
    tier: 'danger',
    combatAlert: true,
    fileSuffix: 'Toxic',
    popupId: 'ToxicRune',
    name: { cn: '剧毒', tw: '劇毒', en: 'Toxic' },
    tileLines: { cn: ['死后', '毒球'], tw: ['死後', '毒球'], en: ['DEATH', 'POISON'] },
    combatTag: { cn: '毒球', tw: '毒球', en: 'POIS' },
    inlineEffect: {
      cn: '怪死后掉易爆毒球 + 怪所有伤害都能上毒',
      tw: '怪死後掉易爆毒球 + 怪所有傷害都能上毒',
      en: 'Volatile poison orb on death + all dmg poisons'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '怪物死后在原地生成会炸的中毒易爆球',
          tw: '怪物死後在原地生成會炸的中毒易爆球',
          en: 'Creates a volatile Poison orb on death'
        }
      },
      {
        tone: 'warn',
        text: {
          cn: '击中概率中毒 + 怪的所有伤害都能叠加中毒',
          tw: '擊中機率中毒 + 怪的所有傷害都能疊加中毒',
          en: 'Chance to Poison on hit + all damage contributes to Poison'
        }
      }
    ],
    recipeNote: {
      cn: '◆ 10D 原料；混沌抗不足时极易被毒球秒杀',
      tw: '◆ 10D 原料；混沌抗不足時極易被毒球秒殺',
      en: '◆ Used in 10D — lethal if Chaos Res is low'
    }
  }),
  mkRune({
    id: 'arcane',
    rare: false,
    tier: 'danger',
    combatAlert: true,
    fileSuffix: 'Arcane',
    popupId: 'ArcaneRune',
    name: { cn: '秘法', tw: '祕法', en: 'Arcane' },
    tileLines: { cn: ['破盾', '晕人'], tw: ['破盾', '暈人'], en: ['ES POP', 'STUN'] },
    combatTag: { cn: '破盾', tw: '破盾', en: 'STUN' },
    inlineEffect: {
      cn: '怪带额外护盾，打爆护盾瞬间把周围人震晕',
      tw: '怪帶額外護盾，打爆護盾瞬間把周圍人震暈',
      en: 'Extra ES + triggers Stun Nova when ES depletes'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '打爆它的能量护盾时会放出晕眩冲击波',
          tw: '打爆它的能量護盾時會放出暈眩衝擊波',
          en: 'Triggers a Stun Nova when Energy Shield is depleted'
        }
      },
      {
        tone: 'muted',
        text: {
          cn: '怪物获得额外能量护盾',
          tw: '怪物獲得額外能量護盾',
          en: 'Monsters gain extra Energy Shield'
        }
      }
    ],
    recipeNote: {
      cn: '○ 常规凑数，近中程刷怪容易被连续晕死',
      tw: '○ 常規湊數，近中程刷怪容易被連續暈死',
      en: '○ Routine recipes only — dangerous stun chain in melee'
    }
  }),
  mkRune({
    id: 'momentum',
    rare: false,
    tier: 'danger',
    fileSuffix: 'Momentum',
    popupId: 'MomentumRune',
    name: { cn: '动能', tw: '動能', en: 'Momentum' },
    tileLines: { cn: ['怪加速', '难减速'], tw: ['怪加速', '難減速'], en: ['FAST', 'UNSLOW'] },
    inlineEffect: {
      cn: '怪跑得飞快，且移速无法降到基础值以下',
      tw: '怪跑得飛快，且移速無法降到基礎值以下',
      en: 'Faster monsters + speed cannot be slowed below base'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '怪物移速降不到基础值以下（减速控不住）',
          tw: '怪物移速降不到基礎值以下（減速控不住）',
          en: 'Movement speed cannot be slowed below base'
        }
      },
      {
        tone: 'warn',
        text: {
          cn: '怪物移动速度大幅加快（极易贴脸）',
          tw: '怪物移動速度大幅加快（極易貼臉）',
          en: 'Increased Movement Speed'
        }
      }
    ],
    recipeNote: {
      cn: '○ 0 个 9 槽 / 0 个 10 槽需求，脆皮远程优先避开',
      tw: '○ 0 個 9 槽 / 0 個 10 槽需求，脆皮遠程優先避開',
      en: '○ Zero 9-slot or 10-slot recipes — skip for ranged builds'
    }
  }),
  mkRune({
    id: 'rage',
    rare: false,
    tier: 'danger',
    fileSuffix: 'Enrage',
    popupId: 'RageRune',
    name: { cn: '愤怒', tw: '憤怒', en: 'Rage' },
    tileLines: { cn: ['定时', '狂暴'], tw: ['定時', '狂暴'], en: ['TIMED', 'ENRAGE'] },
    inlineEffect: {
      cn: '怪隔几秒自动狂暴一次（伤害攻速暴涨）',
      tw: '怪隔幾秒自動狂暴一次（傷害攻速暴漲）',
      en: 'Monsters periodically Enrage (damage/speed spike)'
    },
    popupLines: [
      {
        tone: 'danger',
        text: {
          cn: '怪物每隔几秒自动狂暴（伤害和攻速暴涨）',
          tw: '怪物每隔幾秒自動狂暴（傷害和攻速暴漲）',
          en: 'Monsters periodically Enrage'
        }
      }
    ],
    recipeNote: {
      cn: '○ 常规凑数，配合其他增伤词容易秒人',
      tw: '○ 常規湊數，配合其他增傷詞容易秒人',
      en: '○ Routine recipes only — rippy when stacked with damage'
    }
  }),

  // ==================== 3. 蓝青 · 肉度 / 拖时间防线（7 枚） ====================
  mkRune({
    id: 'soul',
    rare: true,
    tier: 'tank',
    jackpot: true,
    fileSuffix: 'Soul',
    popupId: 'SoulRune',
    name: { cn: '灵魂', tw: '靈魂', en: 'Soul' },
    tileLines: { cn: ['死队友', '变超肉'], tw: ['死隊友', '變超肉'], en: ['UNION', 'TANKY'] },
    inlineEffect: {
      cn: '周围怪死得越多，剩下活着的怪变得越大越肉',
      tw: '周圍怪死得越多，剩下活著的怪變得越大越肉',
      en: 'Union of Souls (slain allies make survivors huge & tanky)'
    },
    popupLines: [
      {
        tone: 'tank',
        text: {
          cn: '聚魂：周围队友死得越多，活着的怪体型越大、血越厚',
          tw: '聚魂：周圍隊友死得越多，活著的怪體型越大、血越厚',
          en: 'Union of Souls: dying allies buff surviving monsters HP & size'
        }
      }
    ],
    recipeNote: {
      cn: '★ 大奖原料：魔镜 / 10D / 高价合金（输出够可留）',
      tw: '★ 大獎原料：魔鏡 / 10D / 高價合金（輸出夠可留）',
      en: '★ Top Recipe Staple: Mirror / 10D / High-tier Alloys'
    }
  }),
  mkRune({
    id: 'life',
    rare: true,
    tier: 'tank',
    jackpot: true,
    fileSuffix: 'Life',
    popupId: 'LifeRune',
    name: { cn: '生命', tw: '生命', en: 'Life' },
    tileLines: { cn: ['共享', '血条'], tw: ['共享', '血條'], en: ['SHARED', 'LIFE'] },
    inlineEffect: {
      cn: '怪物之间共享血量，需要一起压低血线',
      tw: '怪物之間共享血量，需要一起壓低血線',
      en: 'Monsters have Shared Life'
    },
    popupLines: [
      {
        tone: 'tank',
        text: {
          cn: '怪物之间共享血条（单体集火打不动，需群伤一起压）',
          tw: '怪物之間共享血條（單體集火打不動，需群傷一起壓）',
          en: 'Monsters share Life across the pack'
        }
      }
    ],
    recipeNote: {
      cn: '★ 大奖原料：发丝 / 10D',
      tw: '★ 大獎原料：髮絲 / 10D',
      en: '★ Top Recipe Staple: Lock / 10D'
    }
  }),
  mkRune({
    id: 'adaptive',
    rare: false,
    tier: 'tank',
    fileSuffix: 'Adaptive',
    popupId: 'AdaptiveRune',
    name: { cn: '适应', tw: '適應', en: 'Adaptive' },
    tileLines: { cn: ['挨打', '加抗性'], tw: ['挨打', '加抗性'], en: ['ADAPT', 'RESIST'] },
    inlineEffect: {
      cn: '一直用同种伤害打它，它会越来越耐打',
      tw: '一直用同種傷害打它，它會越來越耐打',
      en: 'Adaptation (gains resistance to repeated damage type)'
    },
    popupLines: [
      {
        tone: 'tank',
        text: {
          cn: '适应：高频纯单元素输出打久了会越打越刮痧',
          tw: '適應：高頻純單元素輸出打久了會越打越刮痧',
          en: 'Adaptation: builds damage reduction vs repeated damage type'
        }
      }
    ],
    recipeNote: {
      cn: '○ 常规凑数，纯单属性高频 BD 略拖节奏',
      tw: '○ 常規湊數，純單屬性高頻 BD 略拖節奏',
      en: '○ Routine recipes only — slows pure single-element DPS'
    }
  }),
  mkRune({
    id: 'prismatic',
    rare: false,
    tier: 'tank',
    jackpot: true,
    fileSuffix: 'Prismatic',
    popupId: 'PrismaticRune',
    name: { cn: '棱彩', tw: '稜彩', en: 'Prismatic' },
    tileLines: { cn: ['高全抗', '冰电燃'], tw: ['高全抗', '冰電燃'], en: ['ALL RES', 'AILMNT'] },
    inlineEffect: {
      cn: '怪全元素抗性提高，且全伤害都能冰缓/感电/点燃',
      tw: '怪全元素抗性提高，且全傷害都能冰緩/感電/點燃',
      en: '+All Ele Res + all monster dmg can Shock/Chill/Ignite'
    },
    popupLines: [
      {
        tone: 'tank',
        text: {
          cn: '怪物全元素抗性大幅提高',
          tw: '怪物全元素抗性大幅提高',
          en: 'Monsters gain All Elemental Resistances'
        }
      },
      {
        tone: 'warn',
        text: {
          cn: '怪的所有伤害都能对你造成感电 / 冰缓 / 点燃',
          tw: '怪的所有傷害都能對你造成感電 / 冰緩 / 點燃',
          en: 'All monster damage can Shock, Chill & Ignite'
        }
      }
    ],
    recipeNote: {
      cn: '★ 10D / 远古合金 / 全部 10 槽赐福原料',
      tw: '★ 10D / 遠古合金 / 全部 10 槽賜福原料',
      en: '★ Used in 10D / Ancient Alloy / All 10-slot Blessings'
    }
  }),
  mkRune({
    id: 'ward',
    rare: true,
    tier: 'tank',
    jackpot: true,
    fileSuffix: 'Ward',
    popupId: 'WardRune',
    name: { cn: '保护', tw: '保護', en: 'Ward' },
    tileLines: { cn: ['自带', '吸收盾'], tw: ['自帶', '吸收盾'], en: ['RUNIC', 'WARD'] },
    inlineEffect: {
      cn: '怪自带一层挡伤害的高额吸收盾（符文保护）',
      tw: '怪自帶一層擋傷害的高額吸收盾（符文保護）',
      en: 'Monsters have Runic Ward (absorbs initial hit)'
    },
    popupLines: [
      {
        tone: 'tank',
        text: {
          cn: '怪物自带高额吸收盾（符文保护，需先打穿这层盾）',
          tw: '怪物自帶高額吸收盾（符文保護，需先打穿這層盾）',
          en: 'Monsters have Runic Ward shield'
        }
      }
    ],
    recipeNote: {
      cn: '★ 发丝 / 高价合金 / 6 槽高频原料（16 条）',
      tw: '★ 髮絲 / 高價合金 / 6 槽高頻原料（16 條）',
      en: '★ Used in Lock / Alloys / 16 6-slot recipes'
    }
  }),
  mkRune({
    id: 'protective',
    rare: false,
    tier: 'tank',
    jackpot: true,
    fileSuffix: 'Protective',
    popupId: 'ProtectiveRune',
    name: { cn: '守护', tw: '守護', en: 'Protective' },
    tileLines: { cn: ['定时', '套护罩'], tw: ['定時', '套護罩'], en: ['TIMED', 'SHIELD'] },
    inlineEffect: {
      cn: '怪隔几秒自动给自己套一层防护罩',
      tw: '怪隔幾秒自動給自己套一層防護罩',
      en: 'Monsters periodically gain Verisium Shield'
    },
    popupLines: [
      {
        tone: 'tank',
        text: {
          cn: '怪物隔一会儿自动获得维里西姆防护罩',
          tw: '怪物隔一會兒自動獲得維里西姆防護罩',
          en: 'Periodically gains Verisium Shield'
        }
      }
    ],
    recipeNote: {
      cn: '★ 全部 5 个 10 槽赐福刚需',
      tw: '★ 全部 5 個 10 槽賜福剛需',
      en: '★ Required by all 5 10-slot Blessings'
    }
  }),
  mkRune({
    id: 'stone',
    rare: false,
    tier: 'tank',
    jackpot: true,
    fileSuffix: 'Stone',
    popupId: 'StoneRune',
    name: { cn: '岩石', tw: '岩石', en: 'Stone' },
    tileLines: { cn: ['高护甲', '关石牢'], tw: ['高護甲', '關石牢'], en: ['ARMOUR', 'PRISON'] },
    inlineEffect: {
      cn: '怪高护甲+难打晕，还会升起石圈把你困在原地',
      tw: '怪高護甲+難打暈，還會升起石圈把你困在原地',
      en: 'Armour + Stun Threshold + Earth Prison trap'
    },
    popupLines: [
      {
        tone: 'warn',
        text: {
          cn: '在脚下升起大地牢狱石圈把你困住',
          tw: '在腳下升起大地牢獄石圈把你困住',
          en: 'Casts Earth Prison to trap you'
        }
      },
      {
        tone: 'tank',
        text: {
          cn: '怪物护甲提高 + 晕眩门槛提高',
          tw: '怪物護甲提高 + 暈眩門檻提高',
          en: 'Extra Armour + increased Stun Threshold'
        }
      }
    ],
    recipeNote: {
      cn: '★ 魔镜原料',
      tw: '★ 魔鏡原料',
      en: '★ Used in Mirror of Kalandra recipe'
    }
  }),

  // ==================== 4. 低对比暗灰 · 基础增伤 & 场地技能（8 枚，主动降噪） ====================
  mkRune({
    id: 'fire',
    rare: false,
    tier: 'muted',
    fileSuffix: 'Fire',
    popupId: 'FireRune',
    name: { cn: '火焰', tw: '火焰', en: 'Fire' },
    tileLines: { cn: ['怪加', '火伤'], tw: ['怪加', '火傷'], en: ['EXTRA', 'FIRE'] },
    inlineEffect: {
      cn: '怪物获得额外火焰伤害',
      tw: '怪物獲得額外火焰傷害',
      en: 'Monsters gain Extra Fire Damage'
    },
    popupLines: [
      { tone: 'muted', text: { cn: '怪物攻击附加额外火焰伤害', tw: '怪物攻擊附加額外火焰傷害', en: 'Extra Fire Damage' } }
    ],
    recipeNote: {
      cn: '○ 基础元素符文随处可见，无需刻意关注',
      tw: '○ 基礎元素符文隨處可見，無需刻意關注',
      en: '○ Common base element rune'
    }
  }),
  mkRune({
    id: 'cold',
    rare: false,
    tier: 'muted',
    fileSuffix: 'Cold',
    popupId: 'ColdRune',
    name: { cn: '冰冷', tw: '冰冷', en: 'Cold' },
    tileLines: { cn: ['怪加', '冰伤'], tw: ['怪加', '冰傷'], en: ['EXTRA', 'COLD'] },
    inlineEffect: {
      cn: '怪物获得额外冰冷伤害',
      tw: '怪物獲得額外冰冷傷害',
      en: 'Monsters gain Extra Cold Damage'
    },
    popupLines: [
      { tone: 'muted', text: { cn: '怪物攻击附加额外冰冷伤害', tw: '怪物攻擊附加額外冰冷傷害', en: 'Extra Cold Damage' } }
    ],
    recipeNote: {
      cn: '○ 0 个 9 槽需求，基础元素凑数',
      tw: '○ 0 個 9 槽需求，基礎元素湊數',
      en: '○ Zero 9-slot recipes — common filler'
    }
  }),
  mkRune({
    id: 'lightning',
    rare: false,
    tier: 'muted',
    fileSuffix: 'Lightning',
    popupId: 'LightningRune',
    name: { cn: '闪电', tw: '閃電', en: 'Lightning' },
    tileLines: { cn: ['怪加', '电伤'], tw: ['怪加', '電傷'], en: ['EXTRA', 'LIGHT'] },
    inlineEffect: {
      cn: '怪物获得额外闪电伤害',
      tw: '怪物獲得額外閃電傷害',
      en: 'Monsters gain Extra Lightning Damage'
    },
    popupLines: [
      { tone: 'muted', text: { cn: '怪物攻击附加额外闪电伤害', tw: '怪物攻擊附加額外閃電傷害', en: 'Extra Lightning Damage' } }
    ],
    recipeNote: {
      cn: '○ 基础元素凑数，随处可见',
      tw: '○ 基礎元素湊數，隨處可見',
      en: '○ Common base element rune'
    }
  }),
  mkRune({
    id: 'gasp',
    rare: false,
    tier: 'muted',
    fileSuffix: 'Gasp',
    popupId: 'GaspRune',
    name: { cn: '火山', tw: '火山', en: 'Volcanic' },
    tileLines: { cn: ['怪铺', '火地板'], tw: ['怪鋪', '火地板'], en: ['BURN', 'GROUND'] },
    inlineEffect: {
      cn: '怪加火伤 + 全伤点燃 + 走过留燃烧地面',
      tw: '怪加火傷 + 全傷點燃 + 走過留燃燒地面',
      en: 'Extra Fire + all dmg Ignites + Burning Ground trail'
    },
    popupLines: [
      {
        tone: 'muted',
        text: {
          cn: '怪加额外火伤 + 所有伤害都能点燃',
          tw: '怪加額外火傷 + 所有傷害都能點燃',
          en: 'Extra Fire Damage + all damage can Ignite'
        }
      },
      {
        tone: 'muted',
        text: { cn: '怪走过会铺燃烧火地板', tw: '怪走過會鋪燃燒火地板', en: 'Leaves a Burning Ground trail' }
      }
    ],
    recipeNote: {
      cn: '○ 常规凑数，地板略挡视线',
      tw: '○ 常規湊數，地板略擋視線',
      en: '○ Routine recipes only'
    }
  }),
  mkRune({
    id: 'sky',
    rare: true,
    tier: 'muted',
    scope: 'remnant',
    fileSuffix: 'Sky',
    popupId: 'SkyRune',
    name: { cn: '天空', tw: '天空', en: 'Sky' },
    tileLines: { cn: ['地上', '龙卷风'], tw: ['地上', '龍捲風'], en: ['ELEM', 'TORNADO'] },
    inlineEffect: {
      cn: '场地刮起元素龙卷风（最水稀有，无大奖刚需）',
      tw: '場地刮起元素龍捲風（最水稀有，無大獎剛需）',
      en: 'Remnant channels elemental tornadoes (weakest Rare)'
    },
    popupLines: [
      {
        tone: 'muted',
        text: {
          cn: '场地技能：遗物持续放出元素龙卷风干扰走位',
          tw: '場地技能：遺物持續放出元素龍捲風干擾走位',
          en: 'Remnant channels Elemental Tornadoes'
        }
      }
    ],
    recipeNote: {
      cn: '○ 最水稀有符文：魔镜 / 发丝 / 10D / 10槽均不需要它！',
      tw: '○ 最水稀有符文：魔鏡 / 髮絲 / 10D / 10槽均不需要它！',
      en: '○ Weakest Rare: NOT used in Mirror, Lock, 10D, or 10-slot!'
    }
  }),
  mkRune({
    id: 'earth',
    rare: true,
    tier: 'muted',
    jackpot: true,
    scope: 'remnant',
    fileSuffix: 'Earth',
    popupId: 'EarthRune',
    name: { cn: '大地', tw: '大地', en: 'Earth' },
    tileLines: { cn: ['地上', '冒地刺'], tw: ['地上', '冒地刺'], en: ['EARTH', 'SPIRE'] },
    inlineEffect: {
      cn: '场地不断从地面冒出尖刺',
      tw: '場地不斷從地面冒出尖刺',
      en: 'Remnant channels Earth Spires'
    },
    popupLines: [
      {
        tone: 'muted',
        text: {
          cn: '场地技能：遗物持续在地面冒出大地尖刺',
          tw: '場地技能：遺物持續在地面冒出大地尖刺',
          en: 'Remnant channels Earth Spires'
        }
      }
    ],
    recipeNote: {
      cn: '◆ 魔镜原料（战斗仅地板尖刺，危险度低）',
      tw: '◆ 魔鏡原料（戰鬥僅地板尖刺，危險度低）',
      en: '◆ Used in Mirror recipe (low combat threat)'
    }
  }),
  mkRune({
    id: 'moon',
    rare: false,
    tier: 'muted',
    scope: 'remnant',
    fileSuffix: 'Moon',
    popupId: 'MoonRune',
    name: { cn: '月亮', tw: '月亮', en: 'Moon' },
    tileLines: { cn: ['天降', '光柱'], tw: ['天降', '光柱'], en: ['MOON', 'BEAMS'] },
    inlineEffect: {
      cn: '场地从天上降下月光光束扫射',
      tw: '場地從天上降下月光光束掃射',
      en: 'Remnant channels Moonbeams'
    },
    popupLines: [
      {
        tone: 'muted',
        text: {
          cn: '场地技能：遗物持续从天上降下映月光柱',
          tw: '場地技能：遺物持續從天上降下映月光柱',
          en: 'Remnant channels Moonbeams'
        }
      }
    ],
    recipeNote: {
      cn: '◆ 远古合金原料（8 槽占 6 条）',
      tw: '◆ 遠古合金原料（8 槽占 6 條）',
      en: '◆ Used in Ancient Alloy (6 8-slot recipes)'
    }
  }),
  mkRune({
    id: 'tidal',
    rare: false,
    tier: 'muted',
    scope: 'remnant',
    fileSuffix: 'Tidal',
    popupId: 'TidalRune',
    name: { cn: '浪潮', tw: '浪潮', en: 'Tidal' },
    tileLines: { cn: ['地上', '拍海浪'], tw: ['地上', '拍海浪'], en: ['TIDAL', 'WAVES'] },
    inlineEffect: {
      cn: '场地不断冲刷浪潮干扰走位',
      tw: '場地不斷沖刷浪潮干擾走位',
      en: 'Remnant channels Tidal Waves'
    },
    popupLines: [
      {
        tone: 'muted',
        text: {
          cn: '场地技能：遗物持续向四周冲刷海浪',
          tw: '場地技能：遺物持續向四周沖刷海浪',
          en: 'Remnant channels Tidal Waves'
        }
      }
    ],
    recipeNote: {
      cn: '○ 6/7/8/9 槽全表各仅出现 1 次，实用性最低',
      tw: '○ 6/7/8/9 槽全表各僅出現 1 次，實用性最低',
      en: '○ Lowest recipe demand across 6-9 slots'
    }
  })
]

export const EXPEDITION_RUNE_MAP = new Map<string, ExpeditionRuneDef>(EXPEDITION_RUNES.map((r) => [r.id, r]))

/** 岛屿专属特殊遗物 / Boss 特性速查表（按 worldareas.Id 索引，供未知海域传言增强使用）。 */
export const EXPEDITION_ISLAND_TRAITS: Record<string, TriText> = {
  MapUberBoss_JadeCitadel: { cn: '青玉首领·巅峰', tw: '翠玉頭目·巔峰', en: 'Jade Boss' },
  ExpeditionLogBook_Heath: { cn: '+1铭刻槽符文石阵', tw: '+1銘刻槽符文石陣', en: '+1 Slot Henge' },
  ExpeditionLogBook_Tundra: { cn: '瓦尔圣物', tw: '瓦爾聖物', en: 'Vaal Remnant' },
  ExpeditionSubArea_OlrothBoss: { cn: '欧罗什 Boss', tw: '歐羅什頭目', en: 'Olroth Boss' },
  ExpeditionSubArea_UhtredBoss: { cn: '乌特雷德 Boss', tw: '烏特雷德頭目', en: 'Uhtred Boss' },
  ExpeditionSubArea_VoranaBoss: { cn: '沃拉娜 Boss', tw: '沃拉娜頭目', en: 'Vorana Boss' },
  ExpeditionSubArea_MedvedBoss: { cn: '梅德韦 Boss', tw: '梅德偉頭目', en: 'Medved Boss' },
  ExpeditionLogBook_Wastes: { cn: '硫酸石笋·卡鲁图腾', tw: '硫酸石筍·卡魯圖騰', en: 'Sulphite & Karui Totem' },
  ExpeditionLogBook_Basin: { cn: '采油井(大范围爆炸)', tw: '採油井(大範圍爆炸)', en: 'Oil Rig (Big Blast)' },
  ExpeditionLogBook_Digsite: { cn: '挖掘场灯塔信标', tw: '挖掘場燈塔信標', en: 'Digsite Lighthouse' },
  ExpeditionLogBook_Prairie: { cn: '阿兹莫里魂灵陷阱', tw: '阿茲莫里魂靈陷阱', en: 'Azmeri Wisp Trap' },
  ExpeditionLogBook_Tropical: { cn: '卡鲁圣物', tw: '卡魯聖物', en: 'Karui Remnant' },
  ExpeditionLogBook_Peninsula: { cn: '吞噬者体节', tw: '吞噬者體節', en: 'Devourer Segment' },
  ExpeditionLogBook_Reef: { cn: '巨蛤遗物', tw: '巨蛤遺物', en: 'Reef Clam' },
  MapUniqueLake: { cn: '镜像水池', tw: '鏡像水池', en: 'Reflecting Mist' },
  MapUniqueCastaway: { cn: '高掉落海难', tw: '高掉落海難', en: 'Loot Island' },
  MapUniqueMerchant03_Raft: { cn: '免费传奇商人', tw: '免費傳奇商人', en: 'Free Unique Vendor' },
  MapUniqueUntaintedParadise: { cn: '海量经验', tw: '海量經驗', en: 'Massive XP' }
}

/** 探险纯原生增强配置（嵌入 AtlasMarksConfig.expedition）。 */
export interface ExpeditionMarksConfig {
  remnant: {
    enabled: boolean
    dangerStats: string[]
    warnStats: string[]
    rewardStats: string[]
    withLabel: boolean
  }
  stone: {
    /** 符形密典「未發現」亮金高亮（clientstrings.datc64）。 */
    highlightUndiscovered: boolean
    /** 33 枚石碑 & 密典符文贴图全覆盖两行大字 + 4 档强分色（RemnantRune*.dds & TomeRune*.dds）。 */
    runeTextTiles: boolean
    /** 方案 1：地上石碑悬停词条直接内联中文效果 + 4 档配色（expedition_relic_stat_descriptions.csd）。 */
    inlineRuneEffects: boolean
    /** 方案 2：符文二级弹窗危词标红 + 末尾大奖配方提示（keywordpopups.datc64）。 */
    enhanceRunePopups: boolean
    /** 方案 3：石碑/密典「词缀传递槽」亮青发光外框强化（RunePropagation*.dds）。 */
    highlightPropagation: boolean
    /** 方案 4：战斗中怪血条上方 6 枚易暴毙符文醒目红框预警（EnemyHealthBars/Runes/EnemyRune*.dds）。 */
    alertEnemyBarRunes: boolean
  }
  minimap: {
    boostIcons: boolean
    specialBeams: boolean
  }
  rumourShowTraits: boolean
}

const DEFAULT_DANGER = EXPEDITION_REMNANT_MODS.filter((m) => m.tier === 'danger' && m.defaultOn).map((m) => m.statId)
const DEFAULT_WARN = EXPEDITION_REMNANT_MODS.filter((m) => m.tier === 'warn' && m.defaultOn).map((m) => m.statId)
const DEFAULT_REWARD = EXPEDITION_REMNANT_MODS.filter((m) => m.tier === 'reward' && m.defaultOn).map((m) => m.statId)

export const DEFAULT_EXPEDITION_MARKS: ExpeditionMarksConfig = {
  remnant: {
    enabled: false,
    dangerStats: DEFAULT_DANGER,
    warnStats: DEFAULT_WARN,
    rewardStats: DEFAULT_REWARD,
    withLabel: true
  },
  stone: {
    highlightUndiscovered: false,
    runeTextTiles: false,
    inlineRuneEffects: false,
    enhanceRunePopups: false,
    highlightPropagation: false,
    alertEnemyBarRunes: false
  },
  minimap: {
    boostIcons: false,
    specialBeams: false
  },
  rumourShowTraits: false
}

/** 一键开启全套石碑符文清晰化方案。 */
export const EXPEDITION_STONE_ALL_ON: ExpeditionMarksConfig['stone'] = {
  highlightUndiscovered: true,
  runeTextTiles: true,
  inlineRuneEffects: true,
  enhanceRunePopups: true,
  highlightPropagation: true,
  alertEnemyBarRunes: true
}

const dedupeStrings = (list: unknown): string[] => {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter((x): x is string => typeof x === 'string' && x.length > 0))]
}

interface LegacyStoneFields {
  highlightRareRunes?: boolean
  missingRunes?: string[]
}

/** 补齐旧配置或缺字段（默认全部关闭，避免静默改变既有用户的补丁内容；旧版已开启符文角标则平滑迁移到新版大字套件）。 */
export function normalizeExpeditionMarks(raw: Partial<ExpeditionMarksConfig> | null | undefined): ExpeditionMarksConfig {
  const r = raw ?? {}
  const rem = r.remnant
  const st = r.stone as (Partial<ExpeditionMarksConfig['stone']> & LegacyStoneFields) | undefined
  const mm = r.minimap
  const hadLegacyRunes = !!(
    st?.highlightRareRunes ||
    (Array.isArray(st?.missingRunes) && st.missingRunes.length > 0)
  )
  const hasNewRuneField =
    st?.runeTextTiles !== undefined ||
    st?.inlineRuneEffects !== undefined ||
    st?.enhanceRunePopups !== undefined ||
    st?.highlightPropagation !== undefined ||
    st?.alertEnemyBarRunes !== undefined

  return {
    remnant: {
      enabled: !!rem?.enabled,
      dangerStats: rem?.dangerStats ? dedupeStrings(rem.dangerStats) : [...DEFAULT_EXPEDITION_MARKS.remnant.dangerStats],
      warnStats: rem?.warnStats ? dedupeStrings(rem.warnStats) : [...DEFAULT_EXPEDITION_MARKS.remnant.warnStats],
      rewardStats: rem?.rewardStats ? dedupeStrings(rem.rewardStats) : [...DEFAULT_EXPEDITION_MARKS.remnant.rewardStats],
      withLabel: rem?.withLabel ?? DEFAULT_EXPEDITION_MARKS.remnant.withLabel
    },
    stone: {
      highlightUndiscovered: !!st?.highlightUndiscovered,
      runeTextTiles: hasNewRuneField ? !!st?.runeTextTiles : hadLegacyRunes,
      inlineRuneEffects: hasNewRuneField ? !!st?.inlineRuneEffects : hadLegacyRunes,
      enhanceRunePopups: hasNewRuneField ? !!st?.enhanceRunePopups : hadLegacyRunes,
      highlightPropagation: hasNewRuneField ? !!st?.highlightPropagation : hadLegacyRunes,
      alertEnemyBarRunes: hasNewRuneField ? !!st?.alertEnemyBarRunes : false
    },
    minimap: {
      boostIcons: !!mm?.boostIcons,
      specialBeams: !!mm?.specialBeams
    },
    rumourShowTraits: !!r.rumourShowTraits
  }
}

/** 是否启用了任意探险石碑词缀高亮。 */
export function expeditionRemnantEnabled(cfg: ExpeditionMarksConfig): boolean {
  if (!cfg.remnant.enabled) return false
  return (
    cfg.remnant.dangerStats.length > 0 ||
    cfg.remnant.warnStats.length > 0 ||
    cfg.remnant.rewardStats.length > 0
  )
}

/** 是否启用了任意探险石碑符文贴图改写（33 枚全覆盖大字 / 传递槽发光 / 怪血条预警）。 */
export function expeditionRuneIconsEnabled(cfg: ExpeditionMarksConfig): boolean {
  return cfg.stone.runeTextTiles || cfg.stone.highlightPropagation || cfg.stone.alertEnemyBarRunes
}

/** 探险原生增强模块是否有任意改动需要写入游戏（不含仅附着于岛屿传言的 rumourShowTraits）。 */
export function expeditionMarksEnabled(cfg: ExpeditionMarksConfig): boolean {
  return (
    expeditionRemnantEnabled(cfg) ||
    cfg.stone.highlightUndiscovered ||
    cfg.stone.inlineRuneEffects ||
    cfg.stone.enhanceRunePopups ||
    expeditionRuneIconsEnabled(cfg) ||
    cfg.minimap.boostIcons ||
    cfg.minimap.specialBeams
  )
}

const sortedSig = (arr: readonly string[]): string => [...arr].sort().join(',')

/** 统计探险增强配置的未应用改动项数。 */
export function countExpeditionPendingChanges(
  cur: ExpeditionMarksConfig,
  prev: ExpeditionMarksConfig | null
): number {
  const base = prev ?? DEFAULT_EXPEDITION_MARKS
  let n = 0
  if (cur.remnant.enabled !== base.remnant.enabled) n++
  if (cur.remnant.enabled || base.remnant.enabled) {
    if (sortedSig(cur.remnant.dangerStats) !== sortedSig(base.remnant.dangerStats)) n++
    if (sortedSig(cur.remnant.warnStats) !== sortedSig(base.remnant.warnStats)) n++
    if (sortedSig(cur.remnant.rewardStats) !== sortedSig(base.remnant.rewardStats)) n++
    if (cur.remnant.withLabel !== base.remnant.withLabel) n++
  }
  if (cur.stone.highlightUndiscovered !== base.stone.highlightUndiscovered) n++
  if (cur.stone.runeTextTiles !== base.stone.runeTextTiles) n++
  if (cur.stone.inlineRuneEffects !== base.stone.inlineRuneEffects) n++
  if (cur.stone.enhanceRunePopups !== base.stone.enhanceRunePopups) n++
  if (cur.stone.highlightPropagation !== base.stone.highlightPropagation) n++
  if (cur.stone.alertEnemyBarRunes !== base.stone.alertEnemyBarRunes) n++
  if (cur.minimap.boostIcons !== base.minimap.boostIcons) n++
  if (cur.minimap.specialBeams !== base.minimap.specialBeams) n++
  if (cur.rumourShowTraits !== base.rumourShowTraits) n++
  return n
}

/** 获取岛屿特性短标签（客户端语言为英文取 en，否则取 tw；界面预览按 DisplayLang 取值）。 */
export function islandTraitText(areaId: string, lang: 'en' | 'tw' | 'cn'): string {
  const entry = EXPEDITION_ISLAND_TRAITS[areaId]
  return entry ? entry[lang] : ''
}
