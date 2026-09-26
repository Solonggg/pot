# 碑牌高价值词缀预设调研

作者：wangjie

日期：2026-09-26

版本：0.5.5（Forbidden Rites，2026-09-04 上线，最新补丁 0.5.5c）。游戏数据快照见[游戏文件目录地图](game-files-layout.md)，证据文件在 `evidence/tablet-affixes-20260926/tablet-pool.json`。

## 结论

- 每种碑牌能洗出哪些词缀、取值范围多少、游戏里怎么显示，直接从游戏文件读出，并与 poe2db 交叉核对一致。
- 「值不值钱」用三类独立证据判断：
  1. poe2lens 交易站挂单探针（2026-09-25）；
  2. 当前版本（0.5.5）的攻略文章；
  3. 游戏规则本身（例如数值范围、补丁削弱）。
- **预设标准**（2026-09-27 起）：以社区「高价值石板词缀」表为准，表中每条都映射到官方词缀进预设，见下文「预设」。下面三类证据保留作复核参考。
- 通用词缀在 8 种碑牌上共用 `tablet_stat_descriptions.csd` 里的同一个描述块，只能设一个统一的数值门槛，不能按碑牌类型区分。

## 游戏数据：词缀池

读取方法：
- `mods.datc64` 中 `Domain = 34`（Tower）的词缀；生成类型 1 为前缀、2 为后缀；类型 3 是固有效果或传奇碑牌专用，不会自然洗出。
- 偏移 158 为出现标签，偏移 677 为出现权重。权重大于 0 的标签决定词缀出现在哪种碑牌上。社区 schema 从数值列起整体偏移 16 字节，已按实测修正。
- 碑牌基底标签：Breach `tower_augment_breach`、Abyss `abyss`、Ritual `ritual`、Delirium `delirium`、Temple `incursion`、Overseer `map_boss`、Irradiated `generic`、Expedition `expedition`。

| 碑牌 | 专属词缀 | 备注 |
|---|---:|---|
| 通用（所有碑牌） | 24 | 另有 `TowerRareAdditionalModChance` 权重为 0，不会出现；poe2db 把「额外 X」与「X 几率」成对合并，所以只有 19 族 |
| 裂痕碑牌（裂隙） | 7 | |
| 深淵碑牌（深渊） | 9 | |
| 祭祀碑牌（仪式） | 9 | |
| 譫妄碑牌（迷雾） | 9 | |
| 神廟碑牌（神庙） | 7 | poe2db 把两条「额外怪物群落」合为 1 族 |
| 總督碑牌（霸主） | 8 | |
| 輻照碑牌（辐照） | 0 | 只有通用词缀 |
| 探險碑牌（探险） | 13 | |

部分新机制词缀（裂隙 5 条、探险 10 条、迷雾 2 条）在 csd 里没有简中段，只有繁中和英文，界面上需要用繁转简补齐简中文本。

## 证据来源

| 代号 | 来源 | 日期 |
|---|---|---|
| L | poe2lens `js/high_value_affixes/data.json`：交易站挂单价下限（剩余次数 ≥10），不是成交价 | 2026-09-25 |
| D | poe2db 各碑牌页 | 2026-09-26 |
| A1 / A2 | aoeah：0.5.5 仪式、探险攻略 | 09-07 / 09-08 |
| A3 / A4 | aoeah：0.5 深渊、迷雾攻略 | 06-03 / 06-08 |
| K | akrpg 碑牌指南 | 0.5，07-03 |
| T1 | timesaver 裂隙攻略 | 0.5.4，08-09 |
| T2 | timesaver：0.5.5 灵体保险箱削弱 | 0.5.5 |
| Mo | mobalytics 瓦尔水晶攻略（仅搜索摘要） | 版本不明 |
| I1 / I2 | iggm：0.5.5 裂隙、深渊攻略 | 09-23 / 09-12 |
| X1 / X2 | mmoexp：0.5.5 灵体保险箱、探险攻略 | 09-11 前后 |
| M | maxroll 0.5.5 补丁摘要 | 09-04 |

Reddit 与官方论坛无法直接抓取，未作为证据。poe.ninja 不按碑牌词缀定价。

## 预设（2026-09-27 改用社区表）

来源：腾讯文档「高价值石板词缀」页（B站 LMemory氿忆，国际服与国服均统计于 2026-09-19），原始数据见 `evidence/tablet-affixes-20260926/community-sheet-20260919.tsv`。表里每一条都进预设，数值门槛取表里的「N+」。上一版按三类证据筛出的 7 条建议预设已被本表覆盖。

映射规则：
- 表里的写法是玩家简称，逐条对应到词缀池里的官方词缀（`atlas_mark_affix`，按 stat 标记）。
- 组合条目拆成各自的词缀分别标记，例如「额外 1 阿兹莫里之灵 + 保险箱」同时标记「地图包含 # 个额外的阿兹莫里之灵」和「地图包含一个额外的保险箱」；「额外 1 / 2 个词缀」「额外重置 1 / 2 / 3 次」这类只差数值的条目合成一条，不设下限。
- 通用词缀在各碑牌表里门槛一致（引路石 36、怪物效能 13、怪物稀有度 18、稀有怪物数量 32、怪物群规模 6、物品稀有度 11），统一设一个门槛。
- 霸主的「额外 N 个阿兹莫里之灵」「额外 1 个保险箱」与通用词缀文案相同，霸主专属和通用的两条都标记。
- 门槛一律按游戏内显示的数值写（与编年史一致）：「降低 / 减慢」类写显示出来的正数，表示「至少降低这么多」；「几率不消耗贡品」写 5（游戏文件原始值是 500，描述规则除以 100 显示）。换算由词缀表的 `value_scale` 完成。

| 碑牌 | 表中写法 → 官方词缀（stat） | 门槛 |
|---|---|---|
| 通用 | 传奇怪物额外 1 个词缀 → `map_unique_monster_num_additional_modifiers` | 任意 |
| 通用 | 引路石 36+ → `map_map_item_drop_chance_+%` | 36 |
| 通用 | 怪物效能 13+ → `map_monster_potency_+%` | 13 |
| 通用 | 怪物稀有度 18+ → `map_number_of_magic_and_rare_packs_+%_and_rare_monster_modifiers_chance_%` | 18 |
| 通用 | 稀有怪物数量 32+ → `map_number_of_rare_packs_+%` | 32 |
| 通用 | 地图额外 1 / 2 个词缀 → `map_number_of_additional_mods` | 任意 |
| 通用 | 地图怪物群规模 6+ → `map_pack_size_+%` | 6 |
| 通用 | 地图内获取稀有度提高 11+ → `map_item_drop_rarity_+%` | 11 |
| 通用 | 额外 1 个盗贼 → `map_spawn_extra_exiles` | 任意 |
| 通用 | 额外 1 阿兹莫里之灵 + 保险箱 → `map_spawn_extra_torment_spirits` + `map_num_extra_strongboxes` | 任意 |
| 裂隙 | 裂隙生成 1 / 2 个额外稀有怪物 → `map_unstable_breach_enrage_x_additional_rare_monsters` | 任意 |
| 裂隙 | 虫巢之血 54+ → `map_breach_hiveblood_quantity_+%` | 54 |
| 裂隙 | 裂隙稀有怪物效能 18+ → `map_breach_rare_monster_potency_+%` | 18 |
| 裂隙 | 孕育赠礼掉落 54+ → `map_breach_wombgift_quantity_+%` | 54 |
| 裂隙 | 孕育赠礼升级 27+ → `map_breach_wombgift_additional_item_level_chance_%` | 27 |
| 裂隙 | 包含元帅 45+ → `map_chance_for_breaches_to_contain_boss_+%` | 45 |
| 裂隙 | 裂隙中怪物群规模 14+ → `map_breach_monster_quantity_+%` | 14 |
| 深渊 | 深渊生成怪物数量 27+ → `map_abyss_monster_spawn_amount_+%` | 27 |
| 深渊 | 深渊额外生成 2 / 3 个稀有怪物 → `map_abyss_num_additional_rare_monsters` | 任意 |
| 深渊 | 闭坑，效能提高 11+ → `map_abyss_monster_potency_+%_per_chasm_closed` | 11 |
| 深渊 | 绝望深渊几率 18+ → `map_abyss_depths_chance_+%` | 18 |
| 深渊 | 地图包含 1 个额外深渊 → `map_num_extra_abysses` | 任意 |
| 深渊 | 巨坑双倍奖励 → `map_abyss_no_reward_chance_+%` | 任意 |
| 深渊 | 额外包含 4 个深渊 36+ → `map_chance_for_4_additional_abysses_%` | 36 |
| 深渊 | 带有深渊词缀 27+ → `map_abyss_monster_abyssal_modifier_chance_+%` | 27 |
| 深渊 | 深渊掉落渎灵通货 27+ → `map_abyss_ticket_chance_+%` | 27 |
| 深渊 | 深渊额外 1 个盗贼 → 通用 `map_spawn_extra_exiles` | 任意 |
| 仪式 | 贡品提高 27+ → `map_ritual_tribute_+%` | 27 |
| 仪式 | 重置恩典 27+ → `map_ritual_rewards_reroll_cost_+%_final`（负值） | 27 |
| 仪式 | 延时恩典 27+ → `map_ritual_defer_reward_tribute_cost_+%`（负值） | 27 |
| 仪式 | 恩典重现 36+ → `map_ritual_deferred_rewards_are_offered_again_+%_sooner` | 36 |
| 仪式 | 额外重置 1 / 2 / 3 次 → `map_ritual_additional_reward_rerolls` | 任意 |
| 仪式 | 几率不消耗 5%+ → `map_ritual_offered_rewards_from_rerolls_have_permyriad_chance_to_cost_no_tribute` | 5 |
| 仪式 | 再生几率为魔法 63+ → `map_ritual_magic_monsters_+%` | 63 |
| 仪式 | 再生为稀有 36+ → `map_ritual_rare_monsters_+%` | 36 |
| 仪式 | 恩典为预兆 63+ → `map_ritual_omen_chance_+%` | 63 |
| 迷雾 | 碎片堆叠数量提高 27+ → `map_delirium_splinter_stack_size_+%` | 27 |
| 迷雾 | 消散前额外持续 11+ → `map_affliction_secondary_wave_delay_seconds_+` | 11 |
| 迷雾 | 消散速度 27+ → `map_affliction_secondary_wave_acceleration_+%`（负值） | 27 |
| 迷雾 | 玩家亢奋 27+ → `map_affliction_encounter_monster_depth_+%` | 27 |
| 迷雾 | 迷雾怪物怪物群提高 27+ → `map_affliction_pack_size_+%` | 27 |
| 迷雾 | 生成的破溃之镜 27+ → `map_delirium_doodads_+%_final` | 27 |
| 迷雾 | 暂停 4 秒+ → `map_killing_rare_monsters_pauses_delirium_mirror_timer_for_x_seconds` | 4 |
| 迷雾 | 传奇首领几率 27+ → `map_affliction_encounter_boss_chance_+%` | 27 |
| 迷雾 | 破溃之镜碎片提高 23+ → `map_delirium_special_event_all_chance_+%` | 23 |
| 神庙 | 灯塔附近怪物群 27+ → `map_incursion_vaal_beacon_pack_size_+%` | 27 |
| 神庙 | 灯塔附近额外 1 个怪物群 → `map_incursion_vaal_beacon_extra_packs_+` | 任意 |
| 神庙 | 灯塔附近 54+ 几率出现额外怪物群 → `map_incursion_vaal_beacon_extra_packs_chance_%` | 54 |
| 神庙 | 灯塔 45+ 几率额外召唤怪物 → `map_incursion_vaal_beacon_secondary_encounter_chance_+%` | 45 |
| 神庙 | 额外水晶 9%+ → `map_incursion_token_chance_+%` | 9 |
| 神庙 | 23% 概率增加额外灯塔传奇怪物 → `map_incursion_vaal_beacon_boss_added_to_area_chance_%` | 23 |
| 神庙 | 灯塔宝箱 54%+ → `map_incursion_vaal_beacon_chest_rare_chance_+%` | 54 |
| 神庙 | 额外传奇怪 23%+ 传奇额外词 → 上一条 + 通用传奇怪物额外词缀 | — |
| 霸主 | 地图首领引路石 27+ → `map_map_boss_bonus_map_drop_chance_+%` | 27 |
| 霸主 | 首领稀有度 54+ → `map_boss_item_rarity_+%` | 54 |
| 霸主 | 地图首领物品数量 18+ → `map_boss_dropped_item_quantity_+%` | 18 |
| 霸主 | 地图额外 1 / 2 / 3 个阿兹莫里之灵 → `maps_with_powerful_bosses_additional_spirit_+` + 通用灵体 | 任意 |
| 霸主 | 额外 1 个保险箱 → `maps_with_powerful_bosses_additional_strongbox_+` + 通用保险箱 | 任意 |
| 霸主 | 首领 27+ 地图 36 引路石等组合 → 拆成各自的词缀 | — |
| 探险 | 爆炸范围 9% → `map_expedition_explosion_area_of_effect_+%` | 9 |
| 探险 | 符文怪物掉落日志 23% → `expedition_monsters_logbook_chance_+%` | 23 |
| 探险 | 符文怪物标记数量 23% → `map_expedition_elite_marker_count_+%` | 23 |
| 探险 | 维金掉落数量 23% → `map_verisium_stack_size_+%` | 23 |
| 探险 | 额外 1 / 2 个维金哨兵 → `map_expedition_num_sentinels_+` | 任意 |
| 探险 | 额外 1 / 2 个冰封首领 → `map_expedition_num_frozen_bosses_+` | 任意 |
| 探险 | 先祖密藏怪物稀有度 23% → `map_expedition_number_of_magic_and_rare_packs_+%_and_rare_monster_modifiers_chance_%` | 23 |
| 探险 | 额外 1—2 个瓦尔遗物 → `map_expedition_num_vaal_relics_+` | 任意 |
| 探险 | 残片添加额外词缀 32+ → `map_expedition_remnants_pass_2_runic_modifiers_chance_%` | 32 |
| 探险 | 溢出几率复制符文怪物 36+ → `map_expedition_twinned_elites_surpassing_chance_%` | 36 |
| 探险 | 溢出几率额外残片 36+ → `map_expedition_remnants_surpassing_chance_%` | 36 |
| 探险 | 双溢出、溢出残片 + 额外 2 词等组合 → 拆成各自的词缀 | — |

辐照只有通用词缀。

## 已知异常与限制

- L 里有明显异常值，例如裂隙「经验 + 金币 >100d」、探险 >24d，很可能是挂单操纵或样本不足，没有采用。
- 深渊组合价格统一为「>2.0d」，更像挂单地板价，不能说明词缀本身的溢价。
- 仪式「额外重置 3 次」的价格，K（0.5）约 20d，A1（0.5.5）约 8—9d，以新版为准。
- 价格随赛季变化，预设以「是否值钱」为准，不在界面展示价格。每个赛季大版本需要按本文方法复核一次。
