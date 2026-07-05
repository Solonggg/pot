/**
 * 技能目录 → 宝石内部名 别名表（手工维护）。
 *
 * 背景：spells/ 下的目录名有大量前缀（bow_/cold_/chaos_/fire_/lightning_ 等）与
 * 拼写差异（frostbolt vs frost_bolt、icenova vs ice_nova），无法与 game.db 的 items 表
 * 宝石英文名（type_en）自动对齐。本表补齐「常用技能」的映射，键为规范化目录名
 * （小写、非字母数字→下划线），值为 game.db 中的宝石 type_en（需完全一致）。
 *
 * 只需登记「auto 匹配落空、但确实是玩家技能」的目录；能自动匹配的不用写。
 * 别名值最终由 index.mjs 用同一 normalize 去 game.db 里查证，写错会在报告里显示未命中。
 *
 * author: wangjie
 */

/** key: 规范化目录名；value: game.db 宝石 type_en。 */
export const DIR_TO_GEM = {
  // 火
  fire_fireball: 'Fireball',
  fire_firestorm: 'Firestorm',
  fire_flame_wall: 'Flame Wall',
  fire_incinerate: 'Incinerate',
  fire_rolling_magma: 'Rolling Magma',
  fire_solar_orb: 'Solar Orb',
  fire_flame_blast: 'Flameblast',
  // 冰
  cold_frostbolt_basic: 'Frostbolt',
  cold_frost_bolt: 'Frostbolt',
  cold_frostbomb: 'Frost Bomb',
  cold_frostwall: 'Frost Wall',
  cold_icenova: 'Ice Nova',
  cold_comet: 'Comet',
  cold_eye_of_winter: 'Eye of Winter',
  cold_freezing_shard: 'Ice Shards',
  cold_herald_of_ice: 'Herald of Ice',
  // 电
  lightning_arc: 'Arc',
  lightning_spark: 'Spark',
  lightning_orb: 'Orb of Storms',
  lightning_orb_of_storms: 'Orb of Storms',
  lightning_balllightning: 'Ball Lightning',
  bow_lightning_arrow: 'Lightning Arrow',
  bow_shocking_arrow: 'Galvanic Shards',
  // 混沌
  chaos_contagion: 'Contagion',
  chaos_essencedrain: 'Essence Drain',
  chaos_hexblast: 'Hexblast',
  chaos_dark_effigy: 'Dark Effigy',
  // 弓
  bow_ice_shot: 'Ice Shot',
  bow_tornado_shot: 'Tornado Shot',
  bow_rain_of_arrows: 'Rain of Arrows',
  bow_detonating_arrow: 'Detonating Arrow',
  bow_barrage: 'Barrage',
  bow_snipe: 'Snipe',
  // 近战 / 物理
  ground_slam_new: 'Boneshatter',
  // 召唤 / 亡灵
  raisezombie: 'Raise Zombie',
  necromancer_detonatedead: 'Detonate Dead',
  detonate_dead_v2: 'Detonate Dead',
  bone_storm: 'Bonestorm',
  bonestorm: 'Bonestorm',
  // 光环 / 号令
  banner: 'Defiance Banner',
  berserk: 'Berserk'
}

/**
 * 常用技能标注（common=true）：按 PoE2 0.5 主流 build 手工判断。
 * 值为规范化目录名（与 spells/ 目录一致；不必都在 DIR_TO_GEM 里，能自动匹配的直接写目录名）。
 * 覆盖闪电箭 / 冰霜彗星 / 电球 / 烈焰墙 / 骸骨风暴 / 旋风斩等主流技能。
 */
export const COMMON_DIRS = new Set([
  // 火
  'fireball',
  'fire_fireball',
  'firestorm',
  'fire_firestorm',
  'flame_wall',
  'fire_flame_wall',
  'fire_incinerate',
  'fire_rolling_magma',
  'fire_solar_orb',
  'flame_dash',
  // 冰
  'cold_frostbolt_basic',
  'cold_frost_bolt',
  'frost_bomb',
  'cold_frostbomb',
  'cold_icenova',
  'cold_comet',
  'cold_eye_of_winter',
  'ice_spear',
  'ice_crash',
  'ice_storm',
  'bow_ice_shot',
  // 电
  'arc',
  'lightning_arc',
  'lightning_spark',
  'lightning_orb',
  'lightning_orb_of_storms',
  'lightning_balllightning',
  'bow_lightning_arrow',
  'shock_nova',
  // 混沌
  'chaos_contagion',
  'contagion',
  'chaos_essencedrain',
  'chaos_hexblast',
  'chaos_soulrend',
  // 弓
  'bow_tornado_shot',
  'bow_rain_of_arrows',
  'bow_detonating_arrow',
  'barrage',
  'bow_barrage',
  'bow_snipe',
  // 近战
  'cyclone',
  'cleave_new',
  'glacial_cascade',
  'ground_slam_new',
  'leapslam',
  // 召唤 / 亡灵
  'raisezombie',
  'raise_skeleton_02',
  'undead_summon_skeletons',
  'bone_golem',
  'bonestorm',
  'necromancer_detonatedead',
  // 光环
  'banner',
  'blood_rage',
  'berserk'
])
