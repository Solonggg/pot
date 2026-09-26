/**
 * 异界标记预设（Pot 维护的攻略数据，随版本更新）。
 * 碑牌预设的依据见 doc/research/game/tablet-presets.md（单条出现即值得标记、至少两类证据一致）；
 * 换界石预设取自游戏词缀本身（渎灵深渊类前缀），见 doc/requirements/20260926-atlas-game-marks.md。
 * 传言评级与国服译名见 doc/research/game/expedition-rumours.md（社区速查图，主观攻略数据，玩家可改）。
 * 每个赛季大版本按调研文档的方法复核一次。
 * author: wangjie
 */

/** 数值下限：null = 任意数值都标记。键为 `${target}:${statId}`。 */
export const AFFIX_PRESETS = {
  // 换界石
  'waystone:map_abyss_overrun_extra_pits': 3,
  'waystone:map_abyss_overrun_no_monsters': null,
  'waystone:map_contains_abyss_boss': null,
  'waystone:map_abyss_no_reward_chance_+%': null,
  // 碑牌 · 通用
  'tablet:map_number_of_additional_mods': null,
  // 碑牌 · 裂隙
  'tablet:map_breach_hiveblood_quantity_+%': 45,
  'tablet:map_breach_wombgift_quantity_+%': 58,
  // 碑牌 · 仪式
  'tablet:map_ritual_additional_reward_rerolls': null,
  'tablet:map_ritual_omen_chance_+%': 60,
  // 碑牌 · 神庙
  'tablet:map_incursion_token_chance_+%': null,
  // 碑牌 · 霸主
  'tablet:maps_with_powerful_bosses_additional_spirit_+': null
}

/** 岛屿传言：区域 Id → 社区评级 + 国服译名。 */
export const RUMOUR_PRESETS = {
  MapUberBoss_JadeCitadel: { grade: 'S+', alias: '青玉群岛' },
  ExpeditionLogBook_Heath: { grade: 'S+', alias: '天陨荒原' },
  ExpeditionLogBook_Tundra: { grade: 'A+', alias: '凛风悬崖' },
  ExpeditionSubArea_OlrothBoss: { grade: 'A', alias: '无名之岛' },
  ExpeditionSubArea_UhtredBoss: { grade: 'A', alias: '静谧神庙' },
  ExpeditionLogBook_Peninsula: { grade: 'A', alias: '乱石半岛' },
  ExpeditionLogBook_Wastes: { grade: 'A', alias: '焦灼小岛' },
  ExpeditionLogBook_Basin: { grade: 'A', alias: '死水盆地' },
  MapUniqueLake: { grade: 'A', alias: '千裂泽' },
  MapUniqueCastaway: { grade: 'A', alias: '颠沛领域' },
  ExpeditionLogBook_Atoll: { grade: 'B+', alias: '贫瘠环礁' },
  ExpeditionSubArea_VoranaBoss: { grade: 'B', alias: '恸哭悬崖' },
  ExpeditionSubArea_MedvedBoss: { grade: 'B', alias: '蔓生丛林' },
  ExpeditionLogBook_Digsite: { grade: 'B', alias: '掘尸遗迹' },
  ExpeditionLogBook_Tropical: { grade: 'B', alias: '笼葱海岛' },
  MapUniqueMerchant03_Raft: { grade: 'C', alias: '顿悟时刻' },
  MapUniqueUntaintedParadise: { grade: 'C', alias: '纯净乐园' },
  ExpeditionLogBook_Reef: { grade: 'D', alias: '褪色浅滩' },
  ExpeditionLogBook_Gully: { grade: 'D', alias: '脱落沟壑' },
  ExpeditionLogBook_Prairie: { grade: 'D', alias: '牧野荒原' }
}
