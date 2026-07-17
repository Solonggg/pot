# PoE2 0.5 社区实战正则调研（2026-07-16）

为正则工具 v3 内置收藏与 token 移植提供依据。每条串必须有真实出处；组合串由有出处的片段按 poe2.re 格式拼装，入库前需游戏内实测。

## 版本结论

- 现行版本 **0.5.x「Return of the Ancients」**：0.5.0 上线 2026-05-29，最新补丁 0.5.4b（2026-07-02）。来源：aRPG Timeline、SteamDB。0.5.5 事件联盟预计 7 月底；官方确认无 0.6，1.0 定档 2026-12。
- **0.5 对正则的三个直接影响**（来源：VULKK 正则详解 2026-05-29、0.5 补丁说明）：
  1. 搜索框上限 50 → **250 字符**，旧攻略"拆段粘贴"过时；
  2. 换界石词缀池清洗：`Baron's, Beastly, Brambled, Doryani's, Enervating, Faridun's, Hallowed, of Nemeses, Perennial's, Rusted, Sacrificial` 11 组不再出现，**0.2–0.4 针对它们的正则全部失效**；
  3. 前后缀职责重排：前缀≈怪物输出，后缀≈玩家/怪物防御。
- **英文 token 移植基准**：开源生成器 [veiset/poe2.re](https://github.com/veiset/poe2.re)（2026-07-11 仍活跃，55 star），`public/generated/Generated.Waystone.min.json` / `Generated.Tablet.min.json` = 0.5 现行词缀的社区标准短正则。

## 换界石

### 属性行前缀（poe2.re WaystoneResult.ts，0.5 逐字验证）

| 属性行 | 前缀 token | ≥30% 示例 |
|---|---|---|
| Item Quantity | `m q.*` | `"m q.*([3-9].\|\d..)%"` |
| Item Rarity | `m rar.*` | `"m rar.*([3-9].\|\d..)%"` |
| Waystone Drop Chance | `p c.*` | `"p c.*(9.\|\d..)%"`（石板流推荐 ≥90） |
| Monster Pack Size | `k s.*` | `"k s.*([2-9].\|\d..)%"` |
| Magic Monsters | `c m.*` | |
| Rare Monsters | `e mo.*` | |
| Monster Rarity | `r rar.*` | |
| Monster Effectiveness | `r ef.*` | |

数字段范式（GenerateNumberRegex.ts）：≥42 → `(4[2-9]|[5-9].|\d..)`。

### 六词缀满词图（poe2.re 作者亲证，0.5 有效）

`"le: 0"` 匹配 `Revives available: 0`。游戏内正则按行独立匹配，**无法直接数词缀条数**，复活次数是唯一代理指标；7–8 词缀（腐化）无法与 6 区分（issue #210/#211，2026-07-10）。官方论坛变体 `"r.+e: 0"` 等价（论坛 3858429，2026-01 更新）。配套：等级 `"er 1[5-6]\)"`（T15–16）、`corr` / `!corr` / `delir`。

### 避雷短 token（poe2.re Generated.Waystone.min.json，0.5 全 32 词缀）

用法：`"!片段1|片段2|..."`（`!` 在引号内写一次）。

| 危险词缀 | token | 原因 |
|---|---|---|
| less Recovery Rate of Life and ES (of Smothering) | `less r` | 公认第一避雷 |
| Damage Penetrates Ele Res (Penetrating) | `trates` | 隐形减抗 |
| -% maximum Player Resistances (of Exposure) | `% ma` | 与穿透叠加致命 |
| deal % as Extra Fire/Cold/Light/Chaos | `a fire$` / `a cold$` / `s extra l` / `a chaos$` | 爆发 |
| crit chance/bonus (Destructive) | `ance$` | 暴击秒杀 |
| incr. Attack/Cast/Move Speed (Fleeting) | `k, c` | 快怪 |
| Temporal Chains (of Slowing) | `hains$` | 减速 |
| Enfeeble / Ele Weakness | `ble$` / `h el` | 诅咒 |
| less Cooldown Recovery (of Fatigue) | `s coo` | CD |
| reduced Flask Charges (of Drought) | `ced f` | 药剂 |
| Ignited/Chilled/Shocked Ground | `s of ig` / `f chi` / `s of sh` | 地面 |
| Break Armour / Bleed / Poison / Stun | `ealt$` / `ict b` / `son o` / `dup$` | 按 build 选用 |

典型组合（近战无回复）：`"!less r|trates|% ma|ance$|k, c|hains$"`

**弃用标注**：boostmatch 流传的 `!ele ref|!no regen|!less recov` 已过期——0.5 池中无"元素反射""无回复"词缀（逐条核对确认），且负向语法应为一个 `"!a|b|c"`。

## 石板（0.5 池 81 条，Generated.Tablet.min.json）

| 类型 | 核心词缀 | token | 市场热度（来源：IGGM/timesaver/mmoexp 0.5 指南） |
|---|---|---|---|
| Ritual（版本之王） | rerolling Favours 1–3 additional times | `allo` | 单缀约 17D |
| Ritual | Favours incr. chance to be Omens | `l fa` | 组合翻倍 |
| Breach | Unstable Breaches spawn additional Rares | `wh` | 好组合 10–30D |
| Breach | Quantity of Hiveblood / Wombgifts | `eb` / `ts f` | 自 farm 核心 |
| Delirium | Simulacrum Splinters stack | `tac` | 3 缀组合 7D+ |
| Delirium | MirrorShards / Fracturing Mirrors | `har` / `fra` | |
| 通用乘区 | Monsters incr. Effectiveness | `eness$` | 0.5 定价关键 |
| 通用 | incr. Rarity of Items in Map | `ms f` | |
| 通用 | incr. number of Rare Monsters | `f rare m` | |
| 通用 | Quantity of Waystones found | `es f` | |
| 通用 | 1–2 additional random Modifiers | `ndo` | |

组合示例：洗 Ritual `"allo|l fa"`；洗 Breach `"wh|eb"`；通用留板 `"eness$|ms f|f rare m|ndo"`。

## 商店/摊位练级串（0.5 现役 build 指南逐字引用）

1. **Maxroll LA Deadeye（0.5.4，2026-06-26）**：`"ts: S|\d+% i.+mov|d Ph|ds .+Da|ll P|k Sp"`（插槽|移速|物伤|附加伤|+投射等级|攻速）。
2. **mobalytics Ice Shot Deadeye（0.5）**：`"!Mace|Staff|Spear|Cross|Plate|Cuira|Robe|…" "s: (am|ri|be|bow)|movem|[edgl] to.att|[3-9]\d% to.*Bow Skill|[2-4]\d% to.*res|[5-9]\d to.*life|to.*(int|str)"`（排除非弓基底 且 收益项）。
3. **mobalytics Fubgun Deadeye（0.5）**：`"!cros|crud" "s: (am|ri|be|bow)|ovem|[egdl] to.at"`。
4. **mobalytics Plant Oracle Druid（0.5）**：`"y: (r|m)" "\d+% i.+mov|ph.*da|ell.*ge$|^\+.*l sp.*ls$|^\+.*al sp.*ls$|spiri|st spe|\d.+life" "s: (am|ri|be|wa|st|gl|boo|bod|he|fo)"`。
5. **poe2.re vendor 积木**：插槽 `ts: S`、品质 `y: \+`、移速 `\d+% i.+mov` / `(30|25)% i.+mov`、全抗 `resi`、单抗 `fi.+res`、+全技能 `^\+.*ills$`、+法术 `^\+.*all sp.*ls$`、+近战 `^\+.*ee skills$`、属性 `o (all a|str|d|int)`、生命 `\d.+m life`、装备类 `s: (boo|gl|he|...)`、高稀有度 `d rari`。

## 内置收藏推荐清单（12 条，按频率排序）

见 `doc/requirements/20260716-regex-v3.md` 收藏一节（两处保持同步，本文件为出处台账）。

## 不确定项

1. Reddit 原帖未直接取证（搜索通道未返回），热度佐证 = 多指南交叉引用 + poe2.re 仓库活跃度。
2. mobalytics/boostmatch/steam 页面抓取被拦截，原串经搜索摘要转引，已逐条标注来源。
3. Steam 指南流传的 `(?!ch)` 前瞻断言游戏内支持性存疑，poe2.re 全库刻意不用前瞻——**不收录**。
4. 巴哈姆特中文帖抓取失败，中文社区仅确认思路（金图只看后缀、IIR+IIQ 加总分档）与工具站（cnpoe.com/poe2、wqonline.com），无逐字原串。
5. 组合串（避雷组合、双收益、乘区组合等）片段均有出处但组合为拼装，入库前游戏内实测一次。
