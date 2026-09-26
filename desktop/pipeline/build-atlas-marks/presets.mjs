/**
 * 异界标记预设（Pot 维护的攻略数据，随版本更新）。
 * 碑牌预设取自社区「高价值石板词缀」表（B站 LMemory氿忆，2026-09-19），映射方法见 doc/research/game/tablet-presets.md；
 * 换界石预设取自游戏词缀本身（渎灵深渊类前缀），见 doc/requirements/20260926-atlas-game-marks.md。
 * 传言评级与国服译名见 doc/research/game/expedition-rumours.md（社区速查图，主观攻略数据，玩家可改）。
 * 每个赛季大版本按调研文档的方法复核一次。
 * author: wangjie
 */

/**
 * 数值下限：null = 任意数值都标记。键为 `${target}:${statId}`。
 * 下限按游戏内显示的数值写（同编年史）：「降低 / 减慢」类写显示出来的正数，表示「至少降低这么多」；「5% 几率」写 5。
 */
export const AFFIX_PRESETS = {
  // 换界石
  'waystone:map_abyss_overrun_extra_pits': 3,
  'waystone:map_abyss_overrun_no_monsters': null,
  'waystone:map_contains_abyss_boss': null,
  'waystone:map_abyss_no_reward_chance_+%': null,
  // 碑牌（以下均取自社区「高价值石板词缀」表，见 doc/research/game/tablet-presets.md）
  // 碑牌 · 通用：各碑牌表里门槛一致；组合条目（如「额外 1 阿兹莫里之灵 + 保险箱」）拆成各自的词缀分别标记
  'tablet:map_unique_monster_num_additional_modifiers': null,
  'tablet:map_map_item_drop_chance_+%': 36,
  'tablet:map_monster_potency_+%': 13,
  'tablet:map_number_of_magic_and_rare_packs_+%_and_rare_monster_modifiers_chance_%': 18,
  'tablet:map_number_of_rare_packs_+%': 32,
  'tablet:map_number_of_additional_mods': null,
  'tablet:map_pack_size_+%': 6,
  'tablet:map_item_drop_rarity_+%': 11,
  'tablet:map_spawn_extra_exiles': null,
  'tablet:map_spawn_extra_torment_spirits': null,
  'tablet:map_num_extra_strongboxes': null,
  // 碑牌 · 裂隙
  'tablet:map_unstable_breach_enrage_x_additional_rare_monsters': null,
  'tablet:map_breach_hiveblood_quantity_+%': 54,
  'tablet:map_breach_rare_monster_potency_+%': 18,
  'tablet:map_breach_wombgift_quantity_+%': 54,
  'tablet:map_breach_wombgift_additional_item_level_chance_%': 27,
  'tablet:map_chance_for_breaches_to_contain_boss_+%': 45,
  'tablet:map_breach_monster_quantity_+%': 14,
  // 碑牌 · 深渊
  'tablet:map_abyss_monster_spawn_amount_+%': 27,
  'tablet:map_abyss_num_additional_rare_monsters': null,
  'tablet:map_abyss_monster_potency_+%_per_chasm_closed': 11,
  'tablet:map_abyss_depths_chance_+%': 18,
  'tablet:map_num_extra_abysses': null,
  'tablet:map_abyss_no_reward_chance_+%': null,
  'tablet:map_chance_for_4_additional_abysses_%': 36,
  'tablet:map_abyss_monster_abyssal_modifier_chance_+%': 27,
  'tablet:map_abyss_ticket_chance_+%': 27,
  // 碑牌 · 仪式
  'tablet:map_ritual_tribute_+%': 27,
  'tablet:map_ritual_rewards_reroll_cost_+%_final': 27,
  'tablet:map_ritual_defer_reward_tribute_cost_+%': 27,
  'tablet:map_ritual_deferred_rewards_are_offered_again_+%_sooner': 36,
  'tablet:map_ritual_additional_reward_rerolls': null,
  'tablet:map_ritual_offered_rewards_from_rerolls_have_permyriad_chance_to_cost_no_tribute': 5,
  'tablet:map_ritual_magic_monsters_+%': 63,
  'tablet:map_ritual_rare_monsters_+%': 36,
  'tablet:map_ritual_omen_chance_+%': 63,
  // 碑牌 · 迷雾
  'tablet:map_delirium_splinter_stack_size_+%': 27,
  'tablet:map_affliction_secondary_wave_delay_seconds_+': 11,
  'tablet:map_affliction_secondary_wave_acceleration_+%': 27,
  'tablet:map_affliction_encounter_monster_depth_+%': 27,
  'tablet:map_affliction_pack_size_+%': 27,
  'tablet:map_delirium_doodads_+%_final': 27,
  'tablet:map_killing_rare_monsters_pauses_delirium_mirror_timer_for_x_seconds': 4,
  'tablet:map_affliction_encounter_boss_chance_+%': 27,
  'tablet:map_delirium_special_event_all_chance_+%': 23,
  // 碑牌 · 神庙
  'tablet:map_incursion_vaal_beacon_pack_size_+%': 27,
  'tablet:map_incursion_vaal_beacon_extra_packs_+': null,
  'tablet:map_incursion_vaal_beacon_extra_packs_chance_%': 54,
  'tablet:map_incursion_vaal_beacon_secondary_encounter_chance_+%': 45,
  'tablet:map_incursion_token_chance_+%': 9,
  'tablet:map_incursion_vaal_beacon_boss_added_to_area_chance_%': 23,
  'tablet:map_incursion_vaal_beacon_chest_rare_chance_+%': 54,
  // 碑牌 · 霸主（「额外 1 个保险箱」与通用词缀文案相同，两条都标）
  'tablet:map_map_boss_bonus_map_drop_chance_+%': 27,
  'tablet:map_boss_item_rarity_+%': 54,
  'tablet:map_boss_dropped_item_quantity_+%': 18,
  'tablet:maps_with_powerful_bosses_additional_spirit_+': null,
  'tablet:maps_with_powerful_bosses_additional_strongbox_+': null,
  // 碑牌 · 探险
  'tablet:map_expedition_explosion_area_of_effect_+%': 9,
  'tablet:expedition_monsters_logbook_chance_+%': 23,
  'tablet:map_expedition_elite_marker_count_+%': 23,
  'tablet:map_verisium_stack_size_+%': 23,
  'tablet:map_expedition_num_sentinels_+': null,
  'tablet:map_expedition_num_frozen_bosses_+': null,
  'tablet:map_expedition_number_of_magic_and_rare_packs_+%_and_rare_monster_modifiers_chance_%': 23,
  'tablet:map_expedition_num_vaal_relics_+': null,
  'tablet:map_expedition_remnants_pass_2_runic_modifiers_chance_%': 32,
  'tablet:map_expedition_twinned_elites_surpassing_chance_%': 36,
  'tablet:map_expedition_remnants_surpassing_chance_%': 36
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
