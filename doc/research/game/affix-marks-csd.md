# 换界石与碑牌词缀的描述规则

作者：wangjie

日期：2026-09-26

快照：Forbidden Rites 赛季，Steam 客户端。解包方法见[游戏文件目录地图](game-files-layout.md)。

## 结论

1. **游戏里显示的词缀文字，是把实际数值代入 stat 的规则行生成的，不是一段固定文字。**
   - 数据库和第三方站点里的「地圖有(1—2)個額外變動詞綴」写的是取值范围；具体某件物品上只会显示一个数，比如「地圖有2個額外變動詞綴」。
   - 所以标记不能拿文字去匹配数字，要按 stat 改规则行。
2. **同一个 stat 按数值分成多条规则，数值为 1 时常常没有数字。** 例如换界石的深渊数：
   ```
   1 map_abyss_overrun_extra_pits
   lang "Traditional Chinese"
   2
       1   "區域中含有額外一道[ContainsAbyss|深淵]"
       2|# "區域中含有額外{0}道[ContainsAbyss|深淵]" canonical_line
   ```
   - 规则头是数值区间：`1` 表示等于 1，`2|#` 表示 ≥2，`#` 表示任意，`#|-1` 表示 ≤-1（通常是「減少」一类的反向文案）。
   - 规则按顺序匹配，取第一条命中的。
   - 标记时要改该段落里全部正数规则；反向规则（`#|-1` 这类，带 `negate`）不改。
3. **数值下限的做法。** 在原规则前插入一条 `N|#` 的着色规则，并把规则计数加一。数值 ≥N 时命中新规则并变色，低于 N 时落到原规则保持原样。
   - N 落在原规则区间内部时（例如原规则 `2|#`，N=3），只插入 `3|#` 一条即可。
   - N=1 且原规则里有 `1` 这条无数字文案时，要把 `1` 这条一起改色。
4. **一个词缀可能有多个 stat**，其中只有部分会单独显示成一行。例如：
   - 换界石 `MapAbyssalAdditionalPits` = 深渊数 + 两条隐藏的收益 stat；
   - `MapPlayerMaxResists` = 数量加成 + 最大抗性。
   - 预设要写明标记的是哪一个 stat。自定义添加时，默认取「在该物品的描述文件里有可见规则」的 stat。
5. **换界石和碑牌使用不同的描述文件，可以分开标记。**
   - include 链：`stat_descriptions.csd` ← `map_stat_descriptions.csd` ← `tablet_stat_descriptions.csd`。
   - 同一个 stat 可以在链上多个文件里各定义一份。例如深渊数：总表写「區域中含有額外{0}道深淵」，碑牌文件写「地圖內含有額外{0}道深淵」。
   - 碑牌文件里没有单独定义的 stat（如 `map_unique_monster_num_additional_modifiers`「傳奇怪物會擁有{0}個額外的詞綴」）会回退到总表。标记碑牌时，要把这一块复制进碑牌文件再改，写法与原 T1 标记的覆盖文件相同，这样换界石不受影响。
   - 物品到描述文件的对应不在 `.it` 里声明（`metadata/items/maps/abstractmap.it` 只有 `description_text`），由引擎按物品类别决定。这一点靠上面的 include 链与规则文字推断，**需要进游戏实测**。
6. **游戏词缀 Id 和数据库 `modifier.family` 不一致。**
   - 碑牌词缀在游戏里带 `Tower` 前缀，比如数据库的 `MapAdditionalModifier` 在游戏里是 `TowerMapAdditionalModifier`；有的还改了名，比如 `MapAdditionalSpirit` → `TowerMapBossAdditionalSpirit`。
   - 标记列表与匹配都应直接以游戏 `mods` → `stats` → csd 为准，不依赖数据库的 family。
7. **csd 自带简中和英文段落**，所以列表里的词缀三语文本可以直接取自游戏，不需要再翻译。

## 预设词缀对应的 stat

| 对象 | 游戏词缀 Id | 标记的 stat | 定义所在文件 |
|---|---|---|---|
| 换界石 | MapAbyssalAdditionalPits / MapAbyssalOverrun | `map_abyss_overrun_extra_pits` | 总表、碑牌各一份 |
| 碑牌 | TowerMapAdditionalModifier | `map_number_of_additional_mods` | 总表、碑牌各一份 |
| 碑牌 | TowerMapBossAdditionalSpirit | `maps_with_powerful_bosses_additional_spirit_+` | 总表、碑牌各一份 |
| 碑牌 | TowerRitualAdditionalReroll | `map_ritual_additional_reward_rerolls` | 总表、碑牌各一份 |
| 碑牌 | TowerIncursionTokenChance | `map_incursion_token_chance_+%` | 仅碑牌 |
| 碑牌 | TowerBreachHivebloodQuantity | `map_breach_hiveblood_quantity_+%` | 仅碑牌 |
| 碑牌 | TowerMapAdditionalUniqueMonsterModifier | `map_unique_monster_num_additional_modifiers` | 仅总表（需复制进碑牌文件） |

## 复核方法

1. 解包 `data/`。
2. 读 `mods.datc64`：偏移 0 是 Id；偏移 30、46、62、78 是 Stat1–4 外键，指向 `stats.datc64`，其偏移 0 是 stat Id。
3. 在 csd 链里找首行 stat 列表包含该 stat 的 `description` 块，看 `lang "Traditional Chinese"` 段的规则。
