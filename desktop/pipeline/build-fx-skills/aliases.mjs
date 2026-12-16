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
  bow_gas_cloud_arrow: 'Gas Arrow', // 毒气云箭→毒气箭（生成易燃毒气云，desc 核对一致）
  bow_poison_burst: 'Poisonburst Arrow', // 毒爆箭
  tornado_shot_crystal: 'Tornado Shot', // 龙卷箭水晶变体
  // 十字弓（弹药 / 手雷内部名带 _ammo/_bolts 或改名，剥壳落空需别名）
  crossbow_armour_piercing: 'Armour Piercing Rounds', // 穿甲弹
  crossbow_incendiary: 'Incendiary Shot', // 燃烧弹（Crossbows，desc 一致）
  crossbow_permafrost: 'Permafrost Bolts', // 永霜弩矢（冰冻）
  crossbow_stormblast: 'Stormblast Bolts', // 风暴弩矢（闪电）
  crossbow_stungrenade: 'Flash Grenade', // 眩晕手雷→闪光手雷（致盲+震慑）
  crossbow_shock_grenade: 'Voltaic Grenade', // 闪电手雷（poe2db ActiveSkillsCode）
  crossbow_toxic_grenade: 'Gas Grenade', // 毒气手雷（poe2db ActiveSkillsCode）
  // 1.0.0 陷阱（traps_* → 对应 Trap 宝石，图标 shadow<x>trap 核对一致）
  traps_cluster: 'Cluster Trap',
  traps_concussive: 'Concussive Trap',
  traps_fire: 'Fire Trap',
  traps_freezing: 'Freezing Trap',
  traps_noxious: 'Poison Trap',
  traps_null: 'Null Trap',
  traps_paralysis: 'Electrocution Trap',
  traps_shrapnel: 'Shrapnel Trap',
  // 1.0.0 暗影刺客（图标 / 拼写偏差 / 内部名核对）
  shadow_darkwhispers: 'Whispers of the Damned', // icon=shadowdarkwhispers
  shadow_ethererealknives: 'Ethereal Knives', // 客户端目录拼写 etherereal，icon=shadowetherealknives
  shadow_machinations: 'Detonate', // icon=shadowmachinations
  shadow_perstilentvolley: 'Pestilent Volley', // 客户端目录拼写 perstilent，icon=shadowpestilentvolley
  shadow_cloakingdash: 'Shroud', // onact_cloakingshadow / charactershade（潜行幽影冲刺）
  reservation_partsscavenger: 'Scrap Collector', // icon=shadowpartsscavenger
  // 1.0.0 决斗者 / 剑系 / 战吼 / 羁绊（图标与内部 FX 文件名核对）
  duelist_bloodloss: 'Haemorrhage', // icon=duelistbloodlossslash
  duelist_chargedsword: 'Slicing Winds', // windblade_1h/2h.epk
  duelist_galvanicblades: 'Shock and Awe', // weaponlightning.pet / boltsattract
  duelist_gloriousprowess: "Gladiator's Prowess", // icon=duelistdualwildreadystanceglory
  duelist_intimidate_warcry: 'Intimidate', // icon=duelistinsultingcry
  warcry_insulting: 'Intimidate', // icon=duelistinsultingcry
  duelist_lacerate: 'Slicing Winds', // slicingwinds_slash_01.trl
  duelist_lightningassault: 'Charged Slash', // icon=duelistlightningassault
  duelist_lightningsurge: 'Blade Conduit', // lightningsurge_weapon.epk / shocknova
  duelist_openwounds: 'Skewer', // icon=duelistopenwound
  duelist_plungingblades: 'Blade Plunge', // icon=duelistplungingblade
  duelist_sandgrit: 'Sand Scour', // sandcone01.pet / coneslash
  duelist_swordslam: 'Worldcutter', // coating_blood / coating_sand / bloodfinalstage
  reservation_swordassault: 'Seething Metal', // liquifyblades.epk
  flame_link: 'Holyflame Link', // icon=flamelink
  chaos_blight: 'Soul Extraction', // icon=witchblight
  chariot_charge: 'Liberators Chariot', // icon=knightchariotchargeskill
  warrior_anvil: 'Molten Forge', // anvil.ao / anvil_slam.ao，icon=anviloffaithskill
  warrior_tramplingslam: 'Stampede', // stampede_01.pet
  // 长矛（猎人系，多数走剥壳+压扁，此处仅改名例外）
  spear_solarisspear: 'Spear of Solaris', // 烈日之矛
  // 法杖 / 权杖
  mace_perfect_strike: 'Perfect Strike', // 完美打击（单/双手锤，desc 一致）
  tornado_spell: 'Tornado', // 龙卷（Wind/Storm 法术）
  // 近战 / 物理
  ground_slam_new: 'Boneshatter',
  // 战吼（warrior 战吼特效目录 → 对应战吼宝石）
  warcry_ancestral: 'Ancestral Cry', // 先祖战吼
  warcry_infernal: 'Infernal Cry', // 炽焰战吼
  warcry_seismic: 'Seismic Cry', // 尖刺战吼
  // 变身（德鲁伊 / 狼人，宝石已上线故可配）
  druid_mountain_fury: 'Fury of the Mountain', // 山岳之怒（熊形态）
  werewolf_crossclaws: 'Cross Slash', // 双爪劈击（狼人，desc 一致）
  werewolf_lunarblessing: 'Lunar Blessing', // 月之赐福（狼人，desc 一致）
  // 武僧
  monk_bell: 'Tempest Bell', // 风暴钟（长杖钟，唯一钟类技能）
  // 召唤 / 亡灵
  raisezombie: 'Raise Zombie',
  necromancer_detonatedead: 'Detonate Dead',
  detonate_dead_v2: 'Detonate Dead',
  corpse_eruption: 'Detonate Dead', // 尸体爆裂→尸体爆破（引爆尸体，desc 一致）
  volatile_dead_chaos: 'Volatile Dead', // 挥发之骸（消耗尸体生成挥发核）
  bone_storm: 'Bonestorm',
  bonestorm: 'Bonestorm',
  // 光环 / 号令
  banner: 'Defiance Banner',
  berserk: 'Berserk',
  // 二轮裁定（原 uncertain，经宝石库词根唯一性 + desc 复核后收录）
  bow_electrocuting_rod: 'Electrocuting Arrow', // electrocut 词根全库唯一；箭矢落地成杆
  bow_lightning_rod_rain: 'Lightning Rod', // 目录含 lightning_rod 原词；rain 为其箭雨形态
  spear_whirlwind: 'Whirlwind Lance', // whirlwind 词根全库唯一
  spear_windstorm_lance: 'Storm Lance', // windstorm+lance → Storm Lance（风暴长矛）
  spear_extract_elements: 'Siphon Elements', // extract≈siphon，elements 收窄到唯一
  warcry_ferocious: 'Ferocious Roar', // ferocious 词根全库唯一（熊形态战吼）
  raise_specter: 'Bind Spectre', // PoE1 旧名遗留，PoE2 唯一幽魂技能
  raise_specter_02: 'Bind Spectre',
  druid_vines: 'Thrashing Vines', // 德鲁伊藤蔓法术（Vine Arrow 为猎手弓技，排除）
  druid_wolfhowl: 'Arctic Howl', // howl 词根全库唯一（狼形态冰霜战吼）
  druid_wolfcompanion: 'Wolf Pack', // desc "summon a pack of Wolf Companions"；单体远古狼为 Azmerian Wolf
  druid_bearslam: 'Maul', // 熊形态近战攻击，德系熊近战仅剩 Maul（Fury of the Mountain 已配 mountain_fury）
  // 客户端对象定义反查（MiscellaneousObjects/FrostWall/MidnightStar.ot 的 animated_object
  // 直指 crystal_bloom/CrystalBloom.ao；目录内 petalbuff/floatingpetals/rose 对应极地花瓣机制）
  crystal_bloom: 'Midnight Zenith'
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
