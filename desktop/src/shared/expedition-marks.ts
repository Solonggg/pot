/**
 * 探险（先祖秘藏 2.0 / 阿德尔的符文）纯原生游戏补丁共享数据与配置逻辑。
 *
 * 四项纯原生（零浮层、零读内存）提效能力：
 *   1. 石碑词缀防翻车与高收益高亮（expedition_relic_stat_descriptions.csd + special）；
 *   2. 石碑原生 33 枚符文贴图外框/角标（RemnantRune*.dds & TomeRune*.dds）+ 符形密典「未發現」亮金高亮（ClientStrings）；
 *   3. 探险日志小地图全量图标补全（minimapicons.datc64 + player.dds）+ 特殊遗物 3D 光柱（.ao）；
 *   4. 未知海域岛屿传言附带岛屿专属特殊遗物 / Boss 特性说明。
 *
 * 所有 statId、符文文件名与区域 ID 均经 PoE2 1.0 实机 Bundles2 核验。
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

/** PoE2 1.0 全部 33 枚可玩探险石碑符文定义（10 枚稀有 + 23 枚常规，文件名与 CSD statId 全量实机核验）。 */
export interface ExpeditionRuneDef {
  /** 规范 ID（小写，同 expedition_relic_stat_descriptions.csd 的 dummy_expedition_sentinel_<id>_rune）。 */
  id: string
  /** 是否属于 10 枚稀有符文（RemnantRareRune*）。 */
  rare: boolean
  /** 石碑贴图文件基准名（不含路径与扩展名，如 RemnantRareRuneTime / RemnantRuneEnrage）。 */
  remnantFile: string
  /** 符形密典贴图文件基准名（不含路径与扩展名，如 TomeRareRuneTime / TomeRuneEnrage）。 */
  tomeFile: string
  /** 石碑词缀 CSD statId。 */
  csdStatId: string
  /** 三语短名（石碑/Pot 网格展示）。 */
  name: TriText
}

const mkRune = (
  id: string,
  rare: boolean,
  fileSuffix: string,
  cn: string,
  tw: string,
  en: string
): ExpeditionRuneDef => ({
  id,
  rare,
  remnantFile: `${rare ? 'RemnantRareRune' : 'RemnantRune'}${fileSuffix}`,
  tomeFile: `${rare ? 'TomeRareRune' : 'TomeRune'}${fileSuffix}`,
  csdStatId: `dummy_expedition_sentinel_${id}_rune`,
  name: { cn, tw, en }
})

export const EXPEDITION_RUNES: readonly ExpeditionRuneDef[] = [
  // ---- 10 枚稀有符文（RemnantRareRune* / TomeRareRune*） ----
  mkRune('sky', true, 'Sky', '天空', '天空', 'Sky'),
  mkRune('earth', true, 'Earth', '大地', '大地', 'Earth'),
  mkRune('life', true, 'Life', '生命', '生命', 'Life'),
  mkRune('bond', true, 'Bond', '羁绊', '羈絆', 'Bond'),
  mkRune('ward', true, 'Ward', '保护', '保護', 'Ward'),
  mkRune('soul', true, 'Soul', '灵魂', '靈魂', 'Soul'),
  mkRune('death', true, 'Death', '死亡', '死亡', 'Death'),
  mkRune('oath', true, 'Oath', '效忠', '效忠', 'Oath'),
  mkRune('time', true, 'Time', '时间', '時間', 'Time'),
  mkRune('power', true, 'Power', '力量', '力量', 'Power'),
  // ---- 23 枚常规符文（RemnantRune* / TomeRune*） ----
  mkRune('fire', false, 'Fire', '火焰', '火焰', 'Fire'),
  mkRune('cold', false, 'Cold', '冰冷', '冰冷', 'Cold'),
  mkRune('lightning', false, 'Lightning', '闪电', '閃電', 'Lightning'),
  mkRune('tempest', false, 'Tempest', '风暴', '風暴', 'Tempest'),
  mkRune('momentum', false, 'Momentum', '动能', '動能', 'Momentum'),
  mkRune('bloodletting', false, 'Bloodletting', '放血', '放血', 'Bloodletting'),
  mkRune('stone', false, 'Stone', '岩石', '岩石', 'Stone'),
  mkRune('adaptive', false, 'Adaptive', '适应', '適應', 'Adaptive'),
  mkRune('arcane', false, 'Arcane', '秘法', '祕法', 'Arcane'),
  mkRune('toxic', false, 'Toxic', '剧毒', '劇毒', 'Toxic'),
  mkRune('electrocuting', false, 'Electrocuting', '电刑', '電刑', 'Electrocuting'),
  mkRune('protective', false, 'Protective', '守护', '守護', 'Protective'),
  mkRune('cyclonic', false, 'Cyclonic', '旋风', '旋風', 'Cyclonic'),
  mkRune('vision', false, 'Vision', '视界', '視界', 'Vision'),
  mkRune('tidal', false, 'Tidal', '浪潮', '浪潮', 'Tidal'),
  mkRune('rebirth', false, 'Rebirth', '重生', '重生', 'Rebirth'),
  mkRune('prismatic', false, 'Prismatic', '棱彩', '稜彩', 'Prismatic'),
  mkRune('gasp', false, 'Gasp', '火山', '火山', 'Volcanic'),
  mkRune('moon', false, 'Moon', '月亮', '月亮', 'Moon'),
  mkRune('celestial', false, 'Celestial', '星界', '星界', 'Celestial'),
  mkRune('opulent', false, 'Opulent', '奢华', '奢華', 'Opulent'),
  mkRune('rage', false, 'Enrage', '愤怒', '憤怒', 'Rage'),
  mkRune('wisdom', false, 'Wisdom', '智慧', '智慧', 'Wisdom')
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
    highlightUndiscovered: boolean
    highlightRareRunes: boolean
    missingRunes: string[]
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
    highlightRareRunes: false,
    missingRunes: []
  },
  minimap: {
    boostIcons: false,
    specialBeams: false
  },
  rumourShowTraits: false
}

const dedupeStrings = (list: unknown): string[] => {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter((x): x is string => typeof x === 'string' && x.length > 0))]
}

/** 补齐旧配置或缺字段（默认全部关闭，避免静默改变既有用户的补丁内容）。 */
export function normalizeExpeditionMarks(raw: Partial<ExpeditionMarksConfig> | null | undefined): ExpeditionMarksConfig {
  const r = raw ?? {}
  const rem = r.remnant
  const st = r.stone
  const mm = r.minimap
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
      highlightRareRunes: !!st?.highlightRareRunes,
      missingRunes: dedupeStrings(st?.missingRunes).filter((id) => EXPEDITION_RUNE_MAP.has(id))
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

/** 是否需要修改石碑 / 密典符文贴图（稀有金框或未收集红角标）。 */
export function expeditionRuneIconsEnabled(cfg: ExpeditionMarksConfig): boolean {
  return cfg.stone.highlightRareRunes || cfg.stone.missingRunes.length > 0
}

/** 探险原生增强模块是否有任意改动需要写入游戏（不含仅附着于岛屿传言的 rumourShowTraits）。 */
export function expeditionMarksEnabled(cfg: ExpeditionMarksConfig): boolean {
  return (
    expeditionRemnantEnabled(cfg) ||
    cfg.stone.highlightUndiscovered ||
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
  if (cur.stone.highlightRareRunes !== base.stone.highlightRareRunes) n++
  if (sortedSig(cur.stone.missingRunes) !== sortedSig(base.stone.missingRunes)) n++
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
