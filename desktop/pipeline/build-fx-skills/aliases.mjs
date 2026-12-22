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
  bow_shocking_arrow: 'Stormcaller Arrow', // icon=rangershockingarrow（風暴呼喚箭矢）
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
  crystal_bloom: 'Midnight Zenith',
  // 1.0.0 补齐：经实机 Bundles2 文件名与 game.db 图标名交叉核验的主动 / 精神 / 元技能
  fire_blazingcluster: 'Ember Fusillade', // icon=sorceressblazingcluster
  bow_poison_bloom: 'Vine Arrow', // fx/onact/vine_arrow_bow_01/shoot_01.pet
  bow_toxic_pustule: 'Toxic Growth', // domain_pustule_explosion_aoe_01.ao
  bow_trick_shot: 'Shockchain Arrow', // arc_beam.ao / lightning_aoe.ao
  chaos_ritualofpower: 'Profane Ritual', // icon=witchprofaneritual
  crossbow_ripwire_ballista: 'Artillery Ballista', // icon=mercripwireballista
  duelist_coatingdash: 'Bloodied Blade', // icon=duelistbloodychannelleddash
  duelist_quickdraw: 'Rending Dash', // icon=duelistdash
  elementalbow_escapeshot: 'Escape Shot', // freezing_blast.ao
  ranger_frostescape: 'Escape Shot', // icon=rangerfrostescapeshot
  holy_consecrate: 'Consecrate', // consecrate_nova.ao
  lightning_energyremnants: 'Mana Remnants', // icon=sorceressenergyremnants
  mantra_criticalbuff: 'Mantra of Destruction', // comboready_01.ao / criticalbuff
  minion_raging_spirit: 'Raging Spirits', // skull_flames.pet
  monk_chargeddash: 'Gathering Storm', // chargeweapon.epk / perfectrelease
  monk_chargedjab: 'Siphoning Strike', // jabshockbreak.epk / shockconversion
  monk_energyblades: 'Charged Staff', // charged_staff_buff.epk
  monk_freezingbackflip: 'Wave of Frost', // icon=monkfreezingbackflip
  monk_galestrike: 'Wind Blast', // icon=monkgalestrikeswing
  monk_iceambush: 'Frozen Locus', // icon=monkiceambush
  monk_lightningstrike: 'Falling Thunder', // icon=monklightningstrike
  monk_shockingassault: 'Tempest Flurry', // stafflightning / unarmedlightning
  monk_windpalm: 'Staggering Palm', // icon=monkwindpalm
  mortar_totem: 'Mortar Cannon', // arrow_down/up/impact.ao
  mount_rhoa: 'Rhoa Mount', // icon=rhoamountskillicon
  necromancer_offerings: 'Bone Offering', // bonearmor.ao / activeminion_bone.epk
  necromancer_spectre: 'Bind Spectre', // raisespectre_skin.epk
  poison_plague_bearer: 'Plague Bearer', // activate.epk
  quake_slam: 'Earthquake', // quakeslamshockwave.ao / quakespike_01.ao
  reservation_alchemistboon: "Alchemist's Boon", // lifeflask_spread.epk
  reservation_ammoretrieve: 'Shard Scavenger', // ammoretrieve_weapon.epk
  reservation_chargemastery: 'Charge Regulation', // icon=chargemasterydeath
  reservation_heraldagony: 'Herald of Plague', // icon=heraldofagonyskill
  reservation_lingering_mirage: 'Projected Mirage', // icon=lingeringmirageskill
  reservation_locustswarm: 'Ravenous Swarm', // locust_minion.pet
  reservation_scavengedplate: 'Scavenged Plating', // thornsplate.epk
  reservation_wardingsteel: 'Iron Ward', // icon=wardingsteel
  reservation_wildbeast: 'Savage Fury', // savagefury_audio.ao
  reservation_winddance: 'Wind Dancer', // winddance.epk
  scepter_temporalaura: 'Transience', // icon=temporalscepteraura
  sceptre_wrath: 'Fulmination', // icon=wrathauraweaponskill
  serles_masterwork: 'Runic Tempering', // icon=serlesmasterwork
  shield_igneous_shield: 'Magma Barrier', // igneous_charge.epk
  shield_parry: 'Parry', // parry_shield_glow.epk
  shield_shield_charge: 'Shield Charge', // shield_charge_glow.epk
  shield_waves: 'Resonating Shield', // shield_swipe / wave
  shock_plasmacharge: 'Plasma Blast', // plasmashock.epk
  spear_dash: 'Rake', // blood_stab.ao / dash_hit.ao
  spear_frenzystab: 'Cull The Weak', // culltheweakClone.epk
  spear_frost_whirl: 'Fangs of Frost', // fang_spikes.epk / fangs_explosion.ao
  spear_infusion: 'Elemental Surge', // infusion_cold/fire/lightning.epk
  spear_mine: 'Explosive Spear', // icon=huntressremoteminespear
  spear_overchargedspear: 'Storm Lance', // stormlance_detonateaudio.ao
  spear_perfectcombo: 'Primal Strikes', // weaponprepare / antlerstrail
  spear_serpentstrike: "Wind Serpent's Fury", // attachments/serpent.ao
  spear_tornadoes: 'Twister', // windtornado_01.pet
  staff_darkpact: 'Dark Pact', // darkpact_aoe.ao
  staff_feastofflesh: 'Feast of Flesh', // feast_of_flesh.epk
  undead_summon_skeletons: 'Skeletal Warrior', // skeletoncleric / skeleton summons
  wand_winterfusillade: 'Bloodmoon Crystals', // bloodmoon_target_marker.epk
  warcry_shielding: 'Fortifying Cry', // icon=warriorshieldingcry
  warrior_barricade: 'Shield Wall', // barricadewall.ao
  warrior_hammerfall: 'Hammer of the Gods', // hammerfall_impact.pet
  werewolf_frozenclaws: 'Shred', // icon=druidfrozenclaws
  werewolf_icebreaker: 'Lunar Assault', // clawslash_01_lunar.trl
  werewolf_wildleap: 'Pounce', // onact_pouncetrails.epk
  wyvern_electricspit: 'Oil Barrage', // icon=druidelectricspittle / oilspread.pet
  wyvern_wingcleave: 'Rend', // wingcleave_01.ao
  archon: 'Archon of Chayula', // epks/archon_chayula.epk
  blood_tendrils: 'Exsanguinate', // icon=bloodtendrils
  bone_raisingwave: 'Unearth', // corpseconsumption.epk / bonewave.pet
  bone_ringwall_02: 'Bone Cage', // bonering_spike_01.ao
  bone_spearvolley: 'Bonestorm' // bonespear_main.ao / bonespear_projectiles.ao
}

/**
 * 多级子目录 / 暗金专属技能目录 → 宝石英文名（全小写相对路径，经 PoE2 1.0 实机 Bundles2 核验）。
 * 覆盖：
 *   1) 暗金赋予技能（metadata/effects/microtransactions/misc/uniques/* 与 metadata/effects/misc/uniques/*，如燃焰漩渦 Blazing Vortex）；
 *   2) 升华专属技能（metadata/effects/spells/ascendancy_classes/<asc>/<skill>）；
 *   3) 辅助与血脉辅助特效（metadata/effects/spells/supports/<support>）；
 *   4) 诅咒光环子目录（metadata/effects/spells/curse_aura/<curse>）。
 */
export const EXTRA_FX_DIR_TO_GEM = {
  // ---- 暗金赋予技能（含 1.0 新增 燃焰漩渦 Blazing Vortex 双路径） ----
  'metadata/effects/microtransactions/misc/uniques/theflameofhope': 'Blazing Vortex',
  'metadata/effects/misc/uniques/weapons/twohandweapons/bow/theflameofhope': 'Blazing Vortex',
  'metadata/effects/microtransactions/misc/uniques/agnar': 'Fangs of Agnar',
  'metadata/effects/microtransactions/misc/uniques/anchordrop': 'Anchor Drop',
  'metadata/effects/microtransactions/misc/uniques/apronofemiran': 'Guillotine',
  'metadata/effects/microtransactions/misc/uniques/arctictomb': 'Arctic Tomb',
  'metadata/effects/microtransactions/misc/uniques/ashcaller': 'Spirit of Ngamahu',
  'metadata/effects/microtransactions/misc/uniques/atziriscontempt': 'Shattering Spite',
  'metadata/effects/microtransactions/misc/uniques/atzirisrule': 'Mirror of Refraction',
  'metadata/effects/microtransactions/misc/uniques/beetlebite': 'Beetle Swarm',
  'metadata/effects/microtransactions/misc/uniques/belmundsbane': 'Batwing Brume',
  'metadata/effects/microtransactions/misc/uniques/blueflamebracers': 'Frostflame',
  'metadata/effects/microtransactions/misc/uniques/candlemakerincinerate': 'Candlemakers Incinerate',
  'metadata/effects/microtransactions/misc/uniques/chokingmists': 'Crushing Fear',
  'metadata/effects/microtransactions/misc/uniques/coilofundoing': 'Coiling Bolts',
  'metadata/effects/microtransactions/misc/uniques/crimsonchrysalis': 'Sanguine Revelry',
  'metadata/effects/microtransactions/misc/uniques/darkreach': 'Untether',
  'metadata/effects/microtransactions/misc/uniques/depthcharge': 'Tasalios Charge',
  'metadata/effects/microtransactions/misc/uniques/ervigsruin': 'Fungal Terrain',
  'metadata/effects/microtransactions/misc/uniques/everlastinggaze': 'Blessing of Lunaris',
  'metadata/effects/microtransactions/misc/uniques/fidelio': 'Curtain Call',
  'metadata/effects/microtransactions/misc/uniques/flameeffigy': 'Burning Effigy',
  'metadata/effects/microtransactions/misc/uniques/flameoaksworn': 'Oaksworn Flame',
  'metadata/effects/microtransactions/misc/uniques/fluttermoth': 'Azmerian Swarms',
  'metadata/effects/microtransactions/misc/uniques/gloomform': 'Shadow Illusion',
  'metadata/effects/microtransactions/misc/uniques/handoftheclan': 'Cackling Companions',
  'metadata/effects/microtransactions/misc/uniques/handsofthelords': 'Chayulas Grasp',
  'metadata/effects/microtransactions/misc/uniques/himindrygr': 'Starborn Onslaught',
  'metadata/effects/microtransactions/misc/uniques/huskofdreams': 'Rite of Restoration',
  'metadata/effects/microtransactions/misc/uniques/idlehands': 'Idle Hands',
  'metadata/effects/microtransactions/misc/uniques/igniferis': 'Warmth',
  'metadata/effects/microtransactions/misc/uniques/infinitepursuit': 'Bonespear Field',
  'metadata/effects/microtransactions/misc/uniques/iterexsilium': 'Reflection',
  'metadata/effects/microtransactions/misc/uniques/kaomsroots': 'Mountains Wake',
  'metadata/effects/microtransactions/misc/uniques/keepersoblation': 'Tear Through Reality',
  'metadata/effects/microtransactions/misc/uniques/kulemaksbirth': 'Feast of Flesh',
  'metadata/effects/microtransactions/misc/uniques/lightningcoil': 'Valakos Charge',
  'metadata/effects/microtransactions/misc/uniques/liguriumtalisman': 'Self Sacrifice',
  'metadata/effects/microtransactions/misc/uniques/makoto': 'Perfect Draw',
  'metadata/effects/microtransactions/misc/uniques/murkmaw': 'Harbinger of Madness',
  'metadata/effects/microtransactions/misc/uniques/murkshaft': 'Bursting Fen Toad',
  'metadata/effects/microtransactions/misc/uniques/nightfall': 'Soaring Midnight',
  'metadata/effects/microtransactions/misc/uniques/nightscale': 'Sirens Scales',
  'metadata/effects/microtransactions/misc/uniques/orossacrifice': 'Infernal Step',
  'metadata/effects/microtransactions/misc/uniques/packleader': 'Azmerian Wolf',
  'metadata/effects/microtransactions/misc/uniques/powertread': 'Power Leylines',
  'metadata/effects/microtransactions/misc/uniques/radiantgrief': 'Radiance',
  'metadata/effects/microtransactions/misc/uniques/reachofnight': 'Feasting Blade',
  'metadata/effects/microtransactions/misc/uniques/rondeloffragility': 'Empower Medallion',
  'metadata/effects/microtransactions/misc/uniques/roostoftheravenking': 'Spiralling Conspiracy',
  'metadata/effects/microtransactions/misc/uniques/runeseeker': 'The Stars Answer',
  'metadata/effects/microtransactions/misc/uniques/screamcatcher': 'Eternal Screams',
  'metadata/effects/microtransactions/misc/uniques/serpentbearer': 'Serpent Bearer',
  'metadata/effects/microtransactions/misc/uniques/shadowillusion': 'Shadow Illusion',
  'metadata/effects/microtransactions/misc/uniques/shadowstep': 'Shadowstep',
  'metadata/effects/microtransactions/misc/uniques/shiversting': 'Arctic Cyclone',
  'metadata/effects/microtransactions/misc/uniques/siegebreaker': 'Bunkerbuster',
  'metadata/effects/microtransactions/misc/uniques/solerairadiance': 'Blazing Glare',
  'metadata/effects/microtransactions/misc/uniques/stoneward': 'Stone Ward',
  'metadata/effects/microtransactions/misc/uniques/stormcaster': 'Storm Caster',
  'metadata/effects/microtransactions/misc/uniques/theancientorder': 'Spirit Vessel',
  'metadata/effects/microtransactions/misc/uniques/theauspex': 'Mist Raven',
  'metadata/effects/microtransactions/misc/uniques/thedancingmirage': 'Dancing Mirages',
  'metadata/effects/microtransactions/misc/uniques/thefallenformation': 'Enduring Legacy',
  'metadata/effects/microtransactions/misc/uniques/theriver': 'Blood Sacrifice',
  'metadata/effects/microtransactions/misc/uniques/thewatcherinthedark': 'Lightless Stalker',
  'metadata/effects/microtransactions/misc/uniques/thunderstep': 'Thunderous Impact',
  'metadata/effects/microtransactions/misc/uniques/tidebreaker': 'Anchor Drop',
  'metadata/effects/microtransactions/misc/uniques/vesselofwrath': 'Molten Crash',
  'metadata/effects/microtransactions/misc/uniques/warpedhorizon': 'Siege of Sands',
  'metadata/effects/microtransactions/misc/uniques/windripper': 'Perfect Squall',
  'metadata/effects/misc/uniques/boots/shankgonne': 'Black Powder Blitz',
  'metadata/effects/misc/uniques/gloves/thunderfist': 'Crackling Palm',
  'metadata/effects/misc/uniques/helmets/thehollowmask': 'Wildwoods Gifts',
  'metadata/effects/misc/uniques/weapons/one_handed/maces/mjolner': 'Thundergods Wrath',
  'metadata/effects/misc/uniques/weapons/twohandweapons/bow/dealers_hand': 'Phantasmal Arrow',
  'metadata/effects/misc/uniques/weapons/twohandweapons/crossbow/the_grand_design': 'Requiem',
  'metadata/effects/misc/uniques/weapons/twohandweapons/staves/whisperingice': 'Icestorm',

  // ---- 升华专属技能（ascendancy_classes） ----
  'metadata/effects/spells/ascendancy_classes/acolyte': 'Into the Breach',
  'metadata/effects/spells/ascendancy_classes/acolyteofchayula/am_i_a_clone': 'Void Illusion',
  'metadata/effects/spells/ascendancy_classes/acolyteofchayula/chayula_clone_body_swap': 'Void Illusion',
  'metadata/effects/spells/ascendancy_classes/acolyteofchayula/heraldofchayula': 'Herald of Chayula',
  'metadata/effects/spells/ascendancy_classes/assassin/assassin_mark': 'Assassins Mark',
  'metadata/effects/spells/ascendancy_classes/bloodmage/dominate': 'Dominate',
  'metadata/effects/spells/ascendancy_classes/bloodmage/leechbearer': 'Blood Reservoir',
  'metadata/effects/spells/ascendancy_classes/chronomancer/sands_of_time': 'Suspend in Time',
  'metadata/effects/spells/ascendancy_classes/chronomancer/time_curse': 'Inevitable Agony',
  'metadata/effects/spells/ascendancy_classes/disciple_of_the_djinns/djinn_fire': 'Ruzhan, the Blazing Sword',
  'metadata/effects/spells/ascendancy_classes/disciple_of_the_djinns/djinn_sand': 'Kelari, the Tainted Sands',
  'metadata/effects/spells/ascendancy_classes/disciple_of_the_djinns/djinn_water': 'Navira, the Last Mirage',
  'metadata/effects/spells/ascendancy_classes/gemling/gembarrier': 'Virtuous Barrier',
  'metadata/effects/spells/ascendancy_classes/infernalist/hellhound': 'Summon Infernal Hound',
  'metadata/effects/spells/ascendancy_classes/infernalist/hellhound_explode': 'Summon Infernal Hound',
  'metadata/effects/spells/ascendancy_classes/infernalist/overheat': 'Pyromantic Pact',
  'metadata/effects/spells/ascendancy_classes/infernalist/pyromanticpact': 'Pyromantic Pact',
  'metadata/effects/spells/ascendancy_classes/infiltrator/chargedetonator': 'Conduit',
  'metadata/effects/spells/ascendancy_classes/infiltrator/maligarosperfection': 'Maligaros Extraction',
  'metadata/effects/spells/ascendancy_classes/infiltrator/releasedarts': 'Dart Traps',
  'metadata/effects/spells/ascendancy_classes/invoker/meditate': 'Meditate',
  'metadata/effects/spells/ascendancy_classes/invoker/unbound_avatar': 'Unbound Avatar',
  'metadata/effects/spells/ascendancy_classes/knight/chariotcharge': 'Liberators Chariot',
  'metadata/effects/spells/ascendancy_classes/knight/chariotchargeswordrain': 'Liberators Chariot',
  'metadata/effects/spells/ascendancy_classes/knight/honourboundblade': 'Honourbound Blade',
  'metadata/effects/spells/ascendancy_classes/knight/summonsquire': 'Summon Squire',
  'metadata/effects/spells/ascendancy_classes/martialartist/carriedspectralbell': 'Hollow Resonance',
  'metadata/effects/spells/ascendancy_classes/martialartist/mantraofillusions': 'Hollow Form',
  'metadata/effects/spells/ascendancy_classes/martialartist/spectralbell': 'Hollow Focus',
  'metadata/effects/spells/ascendancy_classes/oracle': 'Align Fate',
  'metadata/effects/spells/ascendancy_classes/primalist/head_hunt': 'Ritual Sacrifice',
  'metadata/effects/spells/ascendancy_classes/ritualist/blood_boil': 'Blood Boil',
  'metadata/effects/spells/ascendancy_classes/shaman/unleash_the_elements': 'Apocalypse',
  'metadata/effects/spells/ascendancy_classes/smith_of_kitava/animate_weapon': 'Manifest Weapon',
  'metadata/effects/spells/ascendancy_classes/smith_of_kitava/imbue_weapon': 'Temper Weapon',
  'metadata/effects/spells/ascendancy_classes/stormweaver': 'Elemental Storm',
  'metadata/effects/spells/ascendancy_classes/tactician/arrow_volley': 'Supporting Fire',
  'metadata/effects/spells/ascendancy_classes/temporalist': 'Time Snap',
  'metadata/effects/spells/ascendancy_classes/warbringer/encased_jade': 'Encase in Jade',
  'metadata/effects/spells/ascendancy_classes/warbringer/totem_defenders': 'Ancestral Spirits',
  'metadata/effects/spells/ascendancy_classes/witchhunter': 'Sorcery Ward',

  // ---- 辅助 & 1.0 血脉辅助技能特效（spells/supports/*） ----
  'metadata/effects/spells/supports/aftershock': 'Aftershock I',
  'metadata/effects/spells/supports/ancestral_call': 'Ancestral Call I',
  'metadata/effects/spells/supports/arcane_surge': 'Arcane Surge',
  'metadata/effects/spells/supports/armour_break': 'Armour Break II',
  'metadata/effects/spells/supports/armour_implosion': 'Armour Implosion',
  'metadata/effects/spells/supports/battershout': 'Battershout',
  'metadata/effects/spells/supports/blasphemy': 'Blasphemy',
  'metadata/effects/spells/supports/bone_shrapnel': 'Bone Shrapnel',
  'metadata/effects/spells/supports/burgeon': 'Burgeon I',
  'metadata/effects/spells/supports/called_shots': 'Called Shots',
  'metadata/effects/spells/supports/caltrops': 'Caltrops',
  'metadata/effects/spells/supports/cathasbrilliance': "Catha's Brilliance",
  'metadata/effects/spells/supports/challengersascent': 'Righteous Descent',
  'metadata/effects/spells/supports/charged_shots': 'Charged Shots I',
  'metadata/effects/spells/supports/cloud_of_vipers': 'Cloud Of Vipers',
  'metadata/effects/spells/supports/dangerous_resolve': 'Deadly Resolve',
  'metadata/effects/spells/supports/deatheater': 'Deatheater',
  'metadata/effects/spells/supports/doedresundoing': "Doedre's Undoing",
  'metadata/effects/spells/supports/elemental_discharge': 'Elemental Discharge',
  'metadata/effects/spells/supports/explosive_growth': 'Malignant Growth',
  'metadata/effects/spells/supports/fist_of_war': 'Fist of War I',
  'metadata/effects/spells/supports/galvanising_blades': 'Galvanising Blades I',
  'metadata/effects/spells/supports/haemocrystals': 'Haemocrystals',
  'metadata/effects/spells/supports/hideofhelbrym': "Helbrym's Hide",
  'metadata/effects/spells/supports/impale': 'Impale',
  'metadata/effects/spells/supports/impending_doom': 'Impending Doom',
  'metadata/effects/spells/supports/infernal_legion': 'Infernal Legion I',
  'metadata/effects/spells/supports/innervate': 'Innervate',
  'metadata/effects/spells/supports/last_gasp': 'Last Gasp',
  'metadata/effects/spells/supports/lifetap': 'Lifetap',
  'metadata/effects/spells/supports/living_lightning': 'Living Lightning I',
  'metadata/effects/spells/supports/mana_flare': 'Mana Flare',
  'metadata/effects/spells/supports/minion_instability': 'Minion Instability',
  'metadata/effects/spells/supports/momentum': 'Momentum',
  'metadata/effects/spells/supports/morrigans_refuge': "Mórrigan's Insight",
  'metadata/effects/spells/supports/mothers_ward': "Arbiter's Reach",
  'metadata/effects/spells/supports/poison_spores': 'Poison Spores',
  'metadata/effects/spells/supports/quench': 'Quench',
  'metadata/effects/spells/supports/quill_burst': 'Quill Burst',
  'metadata/effects/spells/supports/readier_stance': 'Overchannel',
  'metadata/effects/spells/supports/reprieve': 'Reprieve',
  'metadata/effects/spells/supports/scale_of_eonyr': "Eonyr's Thunder",
  'metadata/effects/spells/supports/seraphsheart': "Seraph's Heart",
  'metadata/effects/spells/supports/seviras_malice': "Sevira's Malice",
  'metadata/effects/spells/supports/seviras_wrath': "Greatwolf's Bane",
  'metadata/effects/spells/supports/shattered_fang': "Bhatair's Vengeance",
  'metadata/effects/spells/supports/shocking_rift': 'Electromagnetism',
  'metadata/effects/spells/supports/skitterbots': 'Skitterbots',
  'metadata/effects/spells/supports/spectral_arrows': 'Spectral Volley',
  'metadata/effects/spells/supports/stomping_ground': 'Stomping Ground',
  'metadata/effects/spells/supports/stunforged': 'Stunforged',
  'metadata/effects/spells/supports/syzygy': 'Syzygy',
  'metadata/effects/spells/supports/tangmazus_thurible': "Tangmazu's Thurible",
  'metadata/effects/spells/supports/unmoving': 'Dauntless',
  'metadata/effects/spells/supports/volatileshades': 'Volatile Shades',
  'metadata/effects/spells/supports/volatility': 'Volatility',

  // ---- 诅咒光环子目录（spells/curse_aura/*） ----
  'metadata/effects/spells/curse_aura/enfeeble': 'Enfeeble',
  'metadata/effects/spells/curse_aura/temporal_chains': 'Temporal Chains',
  'metadata/effects/spells/curse_aura/vulnerability': 'Vulnerability'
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
  // 光环与 1.0 热门大屏特效
  'banner',
  'blood_rage',
  'berserk',
  'fire_blazingcluster',
  'spear_overchargedspear',
  'spear_tornadoes',
  'bone_spearvolley',
  'monk_lightningstrike',
  'monk_energyblades',
  'monk_freezingbackflip',
  'werewolf_frozenclaws',
  'wyvern_electricspit',
  'theflameofhope'
])
