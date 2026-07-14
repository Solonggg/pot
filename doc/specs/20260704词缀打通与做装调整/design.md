# 词缀数据打通与模拟做装调整 · 设计

日期：2026-07-04　设计：wangjie
四项需求同批设计；§4 待求解器链路盘点后补充。

## 1. 词缀库去掉"按属性组"页签

- `ModsView.tsx`：删除 `mode` 状态与顶部页签栏，组件体直接渲染 `<ModsCraftBrowser/>`；随之删除 group 模式全部 JSX 与派生（countByGroup / searchHits / groupRows / tags / rows / pickGroup / rowText / query 状态）。
- 仅被 group 模式使用的 i18n 键删除（cn/tw/en 三份同步）；`searchStats` 在其他视图（市场/图鉴/正则）仍用，match.ts 不动。
- 验收：词缀库页签栏消失、直接进入按基底浏览；typecheck 无未使用符号告警残留。

## 2. 词缀库按"独立词缀"分组（修家族误并）

事实：poe2db 的 family 是**互斥组**不是词缀身份。如 Body Armour 的 `BaseLocalDefences` 家族含 +#护甲 / +#闪避 / +#能护 / 双防组合等多条独立词缀，`ModsCraftBrowser` 用 `groupByFamily` 把它们并成一块。`groupByMod`（modKey：statId 优先、无 statId 用去数值英文模板）已在 CraftSimView 修过同类 bug。

- `ModsCraftBrowser.tsx`：前后缀列表 `groupByFamily` → `groupByMod`；FamilyBlock 标题继续用 `familyTitle(f.mods, lang)`（组内首条三语已入库）。组排序沿用 groupByMod 的最优 ilvl 降序、组内 tier 升序。
- `groupByFamily` 若再无消费方，从 craft.ts 删除导出。
- 验收：用户举例的 5 条词缀（增加#%全域护甲闪避能护 / 增加#%最大能护 / 增加#%闪避和能护 / #闪避值 / 增加#%闪避值）在词缀库各自成组；Body Armour 防御家族拆分为独立词缀块。

## 3. 词缀 stat 去前缀归一存储（打通词缀库/词库工作台/市场词缀）

### 事实（已实证）

- stat 8054 行的 id = `前缀.核心hash`，前缀与 stat_group 一一对应（explicit 3075 / fractured 1173 / crafted 1019 / enchant 999 / desecrated 753 / rune 523 / implicit 182 / sanctum 164 / skill 130 / pseudo 36）。
- 去前缀后唯一核心 hash **3721** 个；含官方同 id 多文本变体后 distinct(hash, 三语文本) = **4959** 元组（现每组冗余一份 → 8054 份全文）。
- **tag 集跨前缀 100% 一致**；文本不一致只发生在同组内多文本变体（"…in this Area"/"…in Map"），与前缀无关。
- 词库工作台校准 override 键 = 完整 statId + textEn（overrides.ts:19）——现状校准 explicit 变体不会作用于 fractured 同词缀。

### Schema v2（`PRAGMA user_version = 2`）

```sql
CREATE TABLE stat_base (          -- 词缀本体：三语只存一份
  hash    TEXT NOT NULL,          -- 去前缀核心 id（stat_363924732 / pseudo_total_…）
  text_en TEXT NOT NULL,
  text_cn TEXT, text_tw TEXT,
  sort    INTEGER NOT NULL,       -- 首次出现的官方序（重组排序辅助）
  PRIMARY KEY (hash, text_en)
) WITHOUT ROWID;

CREATE TABLE stat_group_map (     -- 前缀归属关系（皮包骨，保留全量成员保真）
  group_id TEXT NOT NULL REFERENCES stat_group(id),
  hash     TEXT NOT NULL,
  text_en  TEXT NOT NULL,
  sort     INTEGER NOT NULL,      -- 官方 stats 数组原始序（重组顺序的唯一依据）
  PRIMARY KEY (group_id, hash, text_en),
  FOREIGN KEY (hash, text_en) REFERENCES stat_base(hash, text_en)
) WITHOUT ROWID;
CREATE INDEX idx_sgm_hash ON stat_group_map(hash, text_en);

-- stat_tag 改挂核心 hash（跨前缀一致已实证）
CREATE TABLE stat_tag (
  hash TEXT NOT NULL,
  tag  TEXT NOT NULL,
  PRIMARY KEY (hash, tag)
) WITHOUT ROWID;
CREATE INDEX idx_stat_tag_tag ON stat_tag(tag);

-- 旧 stat 表删除
```

`craft_mod.stat_id` 等保持**完整前缀 id 软引用**不变（craft 域零改动）。

### 加载器与运行时

- `loadGameData`：`stat_group_map JOIN stat_base（+ hash 聚合 tags）ORDER BY map.sort` 重组 modifier.stats 行 `[group_id || '.' || hash, group_id, en, tw, cn, tags]`——**与改造前 8054 行逐字节一致**（金标验收），全部消费方（searchStats / mods.ts / overlay / 市场 AffixBuilder）零改动。
- **校准打通**：renderer 侧 override 应用逻辑改按 `(去前缀 hash, textEn)` 匹配——同一词缀校准一次，explicit/fractured/crafted 等全部前缀变体同时生效。既有用户 override 文件（完整 statId 键）零迁移：应用时剥前缀即可；同 hash 多条冲突取 updatedAt 最新。ModifierWorkbenchView 保存格式不变。
- 管线：`write-db.mjs` 写入前做拆分归一；`translate-stats.mjs` 模板源查询改新表；check-data 表清单与阈值同步（stat_base=4959、stat_group_map=8054 对账）。

### 验收

1. 金标：改造前后重组 stats 行数组逐字节 0 差异（对照改造前 game.db 或其导出）。
2. 对账：stat_base=4959、stat_group_map=8054、stat_tag 去重后行数如实报告。
3. 单测：override 跨前缀生效（对 explicit.stat_X 校准 → fractured.stat_X 行同步变化）；既有全量测试通过。

## 4. 模拟做装暂停价值估算，按成功概率优先

### 事实（已盘点）

- MDP 求解目标是最小期望成本 V(s)：不传 `costOf` 时即为**期望操作次数**（`unitCostOf`，solve.ts:53）；传 `costOf` 时按真实通货价计价。
- 慢的根源：真实价格诱导"0.01E 混沌洗"病态策略 → 数万状态巨型 SCC → 块内消元 fill-in 爆炸（solve.ts:384 注释，实测 6T1 曾 24 分钟）。**单位成本模式本身单轮亚秒级**（现两阶段 warm-start 的第一阶段）。
- "成功概率"在模型中的对应量：几何重试下期望次数 = 1/p，**最小化期望操作次数即成功概率优先**；每步 `forwardProb`（前进概率）已在 UI 展示且与价格无关。
- 价格链路：CraftSimView 拉 poe2scout 价格表 → Worker Request 携带 `prices` → worker 内组 `costOf`（0 价钳 0.01E）；UI 仅 Top-N 标题的 `formatPrice(expectedTotal, divine)` 依赖价格。

### 方案（KISS：断价格接线，不删求解能力）

1. **Worker**（mdp.worker.ts + 协议类型）：Request 删除 `prices` 字段；worker 调 `solveMdp` 不传 `costOf`（单位成本模式）→ 两阶段退化为单阶段，病态 SCC 不再出现。`extractTopPlans` 不变，`q`/`expectedTotal` 语义变为期望操作次数（升序=成功概率优先）。
2. **CraftSimView**：删除为求解拉价格/汇率的代码（prices.meta/list 若仅此用途）；Top-N 标题的 `formatPrice(expectedTotal, divine)` 改为"期望 {n} 次操作"（i18n 新键，n 保留 1 位小数）；每步通货组合（`actionTitle`，材料清单非价格）与前进概率展示不变。
3. **求解器不动**：`opts.costOf` 参数、两阶段 warm-start、SCC/GS 优化全部保留（后续价值估算重启即恢复接线）；相关 costOf 测试（闭式对拍/warstaff-real）保留。
4. i18n：新增期望次数键；价格相关 craftsim 键若无消费方则删。

### 验收

1. 单测：worker 协议无 prices 下求解返回 Top-N 且 `expectedTotal` 等于期望次数语义（闭式用例：p=1/400 单目标 → ≈400）；既有 mdp 测试全过。
2. 实测对比：设计文档记载的复杂用例（6 目标全 T1）在单位成本模式下求解时间（预期秒级，贴数字）。
3. UI 无价格残留：grep formatPrice/divine 在 CraftSimView 求解展示路径无引用。

## 5. 词缀库块标题去重（groupByMod 后 family 级标题重复）

事实：改用 `groupByMod` 后，一个互斥组（family）被拆成多条独立词缀块。原 `familyTitle(mods,lang)` 取 family 级标题：
- 对**有 family override** 的家族（craft_family_label 共 18 条，如 `FlaskRecoverySpeed`→「恢复/持续时间」），override 命中时**所有拆出块显示同一名**（重复）。实测 LifeFlask 前缀 `FlaskRecoverySpeed` 拆 2 块（增加#%恢复率 / #%恢复量立即恢复）被 familyTitle 并显示成 2 个「恢复/持续时间」。
- 对无 override 的 statId 家族，familyTitle 走 statById 回查，恰好能区分，但仍不如逐词缀文本直观。

方案（craft.ts 纯函数）：
- 新增 `modTemplate(s)`：把数值区间 `(a–b)`、单值、正负、小数归一为占位符 `#`，合并相邻 `#`，保留文字结构（前导 `+` 保留）。
- 新增 `groupTitle(mods,lang)`：优先 `modTemplate(modText(mods[0],lang))`（组内首条三语文本模板化）；模板化为空则回退 `familyTitle`。
- `ModsCraftBrowser.FamilyBlock` 标题由 `familyTitle` 改 `groupTitle`。

验收：game.db 实测 Body Armour `DefencesPercent` 6 块模板化标题（EN/CN/TW 均 6/6 去重）——增加#%护甲值 / 增加#%闪避值 / 增加#%能量护盾 / 增加#%护甲值和闪避 / 增加#%护甲值和能量护盾 / 增加#%闪避和能量护盾。单测覆盖 modTemplate 归一、DefencesPercent 三语去重、override 拆分（LifeFlask FlaskRecoverySpeed：familyTitle 重复→groupTitle 区分）、空文本回退。

## 6. 词缀库前后缀列 ilvl 过滤输入框

需求：做装浏览时按当前物品等级快速筛可出的 tier。前/后缀两列各一个 ilvl 输入框，独立控制该列所有块：只显示 `mod.ilvl ≤ 输入值` 的 tier 行；某块行全被过滤则整块隐藏。默认空=不过滤。仅前端交互，不动数据层。

方案（仅 `ModsCraftBrowser.tsx` + `mods.css`）：
- `ModsCraftBrowser`：新增 `prefixIlvl`/`suffixIlvl` 两个受控字符串 state；`parseIlvl(raw)` 纯函数解析（空串/非法/负数→null 不过滤，否则 `Math.floor` 非负整数）。切换基底类别（`pickCode`）时重置两列输入。
- `FamilyBlock` 增 `maxIlvl` 入参：`null` 不过滤；否则 `mods.filter(m=>m.ilvl<=maxIlvl)`，过滤后空则 `return null`（整块隐藏），块头 tierCount 用过滤后行数。
- 输入框放在各列表头 `.craft-col-bar`（`<h5>` 与 `<input type=number min=0>` 同行）；i18n 新键 `mods.ilvlFilter`（三语均「ilvl ≤」）。

交互与边界：空值不过滤显示全部；非法（`abc`）/负值（`-5`）经 parseIlvl 回退 null 即不过滤；ilvl=0 时 Body Armour 无 ilvl≤0 词条→该列全部块隐藏；两列互不影响。单测（ModsCraftBrowser.test.tsx）覆盖块标题去重、前缀过滤保留低阶隐藏高阶、两列独立、非法/负值不过滤、ilvl=0 全隐藏、切换基底重置。

## 7. 实施偏离记录（金标/实测逼出的设计修正）

1. **§3 stat_base 主键增加 `translated` 0/1 维度**：同 (hash, text_en) 存在有译文/无译文两种变体 1171 组，设计 PK 会丢行破坏金标；加此维度后行数恰为 4959（与 §3 事实行口径一致）。
2. **§3 stat_group_map 增加 `prefix` 列**：rune 前缀 523 行的 group 是 augment（前缀↔组是双射非恒等），设计的 `group_id||'.'||hash` 还原公式对这些行会出错，改为存前缀列。
3. **§3 overrideKey 改在 shared 层剥前缀**（原定仅改 renderer 应用层）：ModifierWorkbenchView 直接以 overrideKey 查表，仅改应用层会造成视图态不一致；shared 收敛使全链路（应用/显示/main 存储去重）自洽，存储格式不变。
4. **§4 闭式验收 ≈400 修正**：单位成本下最优策略利用双槽并行 q≈200，单槽几何路线 q=400（1/p 语义所指）；单测拆为"单槽几何=400"与"全局最优≤400"两条断言。
5. `--from-json` 需显式带快照路径（assets JSON 已删）；顺带修复 CRAFT_TABLES 清空顺序在 FK 开启下的既有 bug。

## 8. 做装方案通货图标 + 游戏内表述 tip

### 事实

- 图标：game.db `currency` 表 748 条带官方 `image`（web.poecdn.com 相对路径）；`pot-icon://` 协议（main/icons）已提供离线缓存，renderer 有 `iconSrc(url)` 工具。
- 游戏内表述：`shared/craft-data` 六文件含 `poe2db_effect_en/tw/cn`（poe2wiki/poe2db 核对的官方 tooltip 原文），177/212 条三语齐全；官方 trade static 无描述字段，此为唯一本地来源。
- 方案步骤渲染点：CraftSimView `actionTitle`（mdpCostItems → "通货×n" 纯文本，:222/:380）。

### 方案

**数据层**（游戏数据入库三语的既定原则）：
- 新表 `currency_effect(name_en TEXT PRIMARY KEY, effect_en, effect_cn, effect_tw, source TEXT) WITHOUT ROWID`；管线从 craft-data 六文件 `poe2db_effect_*` 汇入（无 effect 的条目跳过）。
- GameData 增加 `currencyEffects`（name_en→三语）与 `currencyImages`（name_en→image 路径，来自 currency 表）；loader 组装，craft.ts init 建索引。

**匹配链**（`currencyMeta(nameEn)`）：图标精确匹配 name_en，miss 则不显示图标（优雅降级）；effect 精确匹配，miss 再按归一化基名（去 Lesser/Greater/Perfect 前缀与括号注记）二次匹配。以**发射域覆盖率报告**定归一化规则：遍历全部 craft_class 枚举 mdpCostItems 可能产出的通货名全集，报告 icon/effect 命中率并贴数字。

**UI**（CraftSimView + craftsim css）：
- 方案步骤行改为逐 cost item 渲染：`图标 + 当前语言通货名 ×n` 的 chip；hover（图标或名字）显示自定义 tooltip：通货名 + 游戏内表述（当前语言，en 回退）；无 effect 数据则只显示名字放大行。
- tooltip 为纯 CSS/轻量组件（absolute 定位、上方弹出、防溢出），不用原生 title；图标经 `iconSrc('https://web.poecdn.com' + image)` 走 pot-icon 缓存。
- 范围：Top-N 方案步骤行与方案内 essence/T 阶提示中的通货名；求解器与 worker 不动。

### 验收

1. 发射域覆盖率报告（icon / effect 命中率，贴数字与 miss 清单）。
2. 单测：currencyMeta 匹配链（精确/归一化回退/miss 降级）；loader 新字段形状；步骤 chip 组件渲染（三语 tooltip 内容、无图标降级）。
3. typecheck + 全量测试通过；check:data 含 currency_effect 行数>0。

## 9. stat 归属布尔字段化（Schema v3：破裂/工艺等不再按行存归属）

### 背景与现状核对（回应"到底落地了没有"）

- **已打通**：词缀库 / 词库工作台 / 市场词缀运行时均消费 game.db 单源重组的同一份 modifier.stats；文本三语在 stat_base 只存一份（4959 行）——v2 已落地。
- **未彻底**：前缀归属仍按行存（stat_group_map 8054 行）。用户要求：可破裂/可工艺/是否固定等应为**词缀本体的布尔字段**，不做行级重复。

### 事实（已实证）

- 官方 stats 数组中 10 个前缀是**连续块**（sort 区间互不交叠），块顺序固定：pseudo→explicit→implicit→fractured→crafted→enchant→rune→desecrated→sanctum→skill。
- 7 个组（implicit/fractured/crafted/enchant/rune/desecrated/sanctum）组内序 ≠ 首次出现序，且非文本/哈希字母序（官方策展序，无规则可推）。
- `searchStats` 按自身评分稳定排序——组内底层序仅影响同分建议的并列顺序，无语义。
- 前缀→组 label 映射除 rune→augment 外恒等。

### Schema v3（`user_version = 3`）

```sql
CREATE TABLE stat_base (
  hash TEXT NOT NULL, text_en TEXT NOT NULL, translated INTEGER NOT NULL,
  text_cn TEXT, text_tw TEXT,
  sort INTEGER NOT NULL,            -- 首次出现官方序（组内重建序）
  in_pseudo INTEGER NOT NULL DEFAULT 0,   -- 伪属性
  in_explicit INTEGER NOT NULL DEFAULT 0, -- 随机词缀
  in_implicit INTEGER NOT NULL DEFAULT 0, -- 固定词缀
  in_fractured INTEGER NOT NULL DEFAULT 0,-- 可破裂
  in_crafted INTEGER NOT NULL DEFAULT 0,  -- 可工艺
  in_enchant INTEGER NOT NULL DEFAULT 0,  -- 附魔
  in_rune INTEGER NOT NULL DEFAULT 0,     -- 符文(组label=augment)
  in_desecrated INTEGER NOT NULL DEFAULT 0,
  in_sanctum INTEGER NOT NULL DEFAULT 0,
  in_skill INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hash, text_en, translated)
) WITHOUT ROWID;
-- stat_group_map 删除
```

- 重建规则：按固定块序遍历 10 前缀 → `WHERE in_<prefix>=1 ORDER BY sort` → id = `前缀.hash`（组 label 经 rune→augment 映射）。
- **验收口径变化（明确偏离金标）**：每组成员集合与三语文本 0 差异；7 个策展序组的组内排列改为首次出现序——影响仅限搜索建议同分并列项顺序，如实记录不隐瞒。
- 管线 write-db 由归属行透视为布尔列；loader 重建适配；check-data 对账改 stat_base=4959 + 各 in_* 列求和对齐组行数（36/3075/182/1173/1019/999/523/753/164/130）。

## 10. craft_class 类目名与 poe2db 对齐

事实：类目三语名来自管线手写 CLASS_LABELS，用户指出 Warstaff 现存「长棍/長棍」而 poe2db 为「节杖/節杖」，其余需全量核对。

- 以 poe2db 为准全量审计 45 个 craft_class 的 cn/tw 名（poe2db.tw /cn/ 与 /tw/ 对应类目页标题；网络不可达的条目列明"未核实"不瞎改）。
- 修正管线 CLASS_LABELS → 重建 game.db；产出「代码 | 旧名 | poe2db 名 | 是否修正」审计表入 report。
- 验收：Warstaff=节杖/節杖；审计表全量列出；词缀库/做装左栏显示随 db 更新。

## 11. 基底分类组排序与标签调整

需求（用户指定顺序）：单手武器 → 副手 → 双手武器 → 防具 → 饰品 → 珠宝 → 药剂 → 换界石·碑牌。

- 管线 CRAFT_GROUPS 数组重排（offhand 提到 weapon2h 前），craft_class 表随重建更新；运行时组展示顺序若另有常量同步。
- i18n 组标签对齐用户措辞：armour「护甲」→「防具」，map →「换界石·碑牌」，weapon1h/weapon2h 确认为「单手武器/双手武器」（cn/tw/en 三份同步，tw 用对应繁体，en 语义翻译）。
- 影响面：模拟做装与词缀库左栏共用该分组。验收：两处左栏顺序与标签与需求一致。

## 12. 词库工作台按词缀本体去重展示（归属显示为徽标）

### 事实

- ModifierWorkbenchView 逐行渲染展开后的 modifier.stats（8054 行）：同一词缀按前缀组重复出现 2~10 次（随机属性/破裂/固定属性…是组名，typeFilter 下拉）；校准已按 (hash, textEn) 跨前缀生效（§3/§9），但界面仍按行重复展示与重复统计。
- 市场 AffixBuilder / 正则工具 / 图鉴 searchStats 消费展开行，交易查询需要具体前缀 id（如 fractured.stat_X 是真实搜索场景）——展开行是市场链路的必要形态。

### 方案（纯 renderer 视图层，数据层/市场链路零改动）

- 新增派生工具 `dedupeStats(rows)`（modifier 模块纯函数）：按 (去前缀 hash, text_en) 聚合展开行 → `{ hash, row(代表行，取首个归属), groups: string[](按固定块序) }`，顺序按首次出现。约 4959 条。
- ModifierWorkbenchView 改消费去重条目：每词缀一行，行内归属渲染为徽标组（复用 groupLabel 三语：随机属性/破裂/工艺/固定…）；typeFilter 语义改为"包含该归属"；missing/covered/calibrated/conflict 统计与分页按去重后口径。
- 校准读写：CalibrationRow 的 statId 用代表行完整 id（保存格式不变）；应用/删除已按 hash 语义跨前缀生效，无需改动。
- 市场兼容：searchStats / AffixBuilder / RegexTool / overlay 不动；用既有测试回归确认输出形状与行为不变。

### 验收

1. 工作台条目数从 8054 降至去重数（如实报告，应≈4959）；每行显示归属徽标；组筛选、四页签统计、分页在去重口径下正确。
2. 校准一行 → 该词缀全部前缀变体状态同步（calibrated 页签与 classifyRow 一致）；删除同理。
3. 市场/正则/图鉴相关既有测试全绿（searchStats 行为零变化）；typecheck + 全量测试通过。

## 13. 修复 tier 按互斥家族错编（法杖/盾/陷阱等抽查错误的根因）

### 事实（已实证）

- build-craft 的 tier 推导 = "同 family 按 ilvl 降序编号"，而 family 是互斥组、内含多条独立词缀。实测 Shield `BaseLocalDefences`：纯 +护甲 被编 T1/T2/T5/T8/T11/T14，护甲+闪避 混编 T3/T6/T9…——**所有多词缀家族全部串号**（用户抽查的法杖/盾/陷阱错误即此）。
- 连带缺陷：craft-weights 社区权重是按词缀自身 T 阶的数组（w[tier-1] 索引），串号导致 weightFor 取错档位。
- ilvl 来自 poe2db Level 字段原样透传，本身无误；"等级不正确"观感来自 tier 串号后的排列。

### 方案

- tier 推导改为按**独立词缀**（modKey 同款语义：statId 优先，无 statId 用去数值英文模板归一）在 (class_code, pool, gen) 内分组，组内按 ilvl 降序（同 ilvl 按数值区间上界降序）编 T1..Tn。
- 实现位置：build-craft 写库路径统一重算（scrape 流与 --from-json 快照流都走同一推导，快照携带的旧 tier 一律丢弃重算）；重建 game.db。
- 验收：
  1. 结构断言：全库每个 (class,pool,gen,modKey) 组内 tier 连续 1..n 且 ilvl 非增；
  2. Shield BaseLocalDefences 纯护甲词缀恢复 T1..T8 连续、混合词缀各自 T1..Tn；
  3. tier 之外字段（文本/ilvl/weight/statId）全库 0 漂移；受影响行数按类目统计如实报告；
  4. weightFor 对齐抽查：某多词缀家族词缀修复前后 w[tier-1] 命中变化说明；
  5. 依赖 tier 的既有测试（craft-sim/mdp real-item-cases 目标选 T1 等）逐个核对语义，仅在语义确实修正处更新断言并说明。

## 14. 词缀库交互三项（搜索/等级区间/T阶折叠）

1. **模糊搜索（cn/tw/en）**：ModsCraftBrowser 顶部搜索框，在当前基底内过滤词缀块——匹配对象为块标题与组内词缀三语文本（复用 normalizeForMatch 归一：大小写/全半角）；空=不过滤；与 ilvl 过滤叠加生效。
2. **ilvl 区间**：现有"ilvl ≤"升级为 min/max 两输入框（任一可空；min>max 时视为无效不过滤该项）；前后缀两列独立；切基底重置。
3. **T 阶默认折叠**：块默认只显示标题行（标题 + tier 数 + ilvl 范围概要）；点击块头展开/收起单块；列头提供"全部展开/收起"一键切换（状态随基底切换重置为折叠）。

验收：三语搜索各命中一例（如 搜"抗性"/"抗性"繁体/"resistance"）；区间过滤边界（仅min/仅max/min>max/空）；折叠默认态、单块展开、一键展开收起；与搜索/过滤组合时块隐藏逻辑正确；RTL 单测覆盖。

## 15. 词库工作台下拉框视觉

全部分类/全部标签下拉（Select 组件）增加明确的下拉视觉：右侧 caret 图标（CSS 三角/chevron）、边框与 hover/focus 态，与输入框风格区分；不改交互逻辑。验收：视觉断言（类名/结构）+ 现有筛选行为回归。

## 16. 词库工作台分页增强

分页组件支持：首页/末页按钮、页码跳转输入（回车或按钮确认，越界钳制到 [1, 总页数]）；保留现有上一页/下一页。组件若为工作台内联实现则抽为可复用小组件的判断交给实现（KISS：仅工作台用就地增强即可）。验收：首/末/跳转/越界钳制 RTL 单测。

## 17. 通货 tip 仿游戏内样式 + 精髓显示具体保证词缀

### 事实

- 现 tip 为纯黑框两行文本（截图确认）；精髓只显示 essences.json 的档位通用表述（"升级成稀有且必定新增 1 条词缀"），未显示该基底下的具体保证词缀。
- 数据已齐：craft_essence 按 (class_code, gen, essenceName) 存具体保证词缀三语（如 完美磨砺精髓@某武器 = 获得等同于伤害(15—20)%的额外物理伤害）；运行时 EssenceMod 已带 textCn/textTw；CraftSimView 持有当前基底 code。

### 方案（仅 CraftSimView + craftsim.css + 少量 craft.ts 查询函数）

1. **仿游戏内 tooltip 样式**（PoE2 物品 tip 视觉）：
   - 面板：近黑底（rgba(0,0,0,.94)）、细金边（#3d3325）、小圆角、最大宽度约 320px；
   - 头部：名称居中、通货金（#aa9e82）、头部条深底带上下描边；
   - 分隔线：金系渐变细线；
   - 表述正文：灰白（#c8c8c8）居中多行；
   - 精髓保证词缀行：魔法蓝（#8888ff），前带「前缀/后缀」小标；
   - 保留现有定位/防溢出逻辑，仅重构内容结构与样式。
2. **精髓具体词缀**：craft.ts 新增查询 `essenceModsFor(classCode, essenceNameEn): EssenceMod[]`（按当前基底与精髓名过滤）；CurrencyChip 增可选 classCode 入参，命中精髓时 tip 在通用表述下追加保证词缀行（当前语言，en 回退；同名前后缀两条都列）。
3. 通用表述仍来自 currency_effect；无 effect 且非精髓时 tip 仅名称头部。

### 验收

1. 截图场景复验：完美磨砺精髓 tip 显示头部名称 + 通用表述 + 「前缀 获得等同于伤害(15—20)%的额外物理伤害」具体词缀（随基底变化）；
2. RTL 单测：精髓 chip 追加保证词缀行（三语切换）、非精髓 chip 结构不变、无 effect 降级；
3. 样式结构断言（头部/分隔线/词缀行类名）；typecheck + 全量测试通过。

## 18. 截图反馈五项（做装词缀标题/精髓对齐/tip宽度/分组序/词缀库三语T阶）

1. **做装可选词缀标题不显示数值范围**：现无 statId 的复合词缀标题回退首条文本带具体区间（如"增加(75—79)%物理伤害+(175—200)命中值"）。改用与词缀库一致的 `groupTitle`（modTemplate 归一为 #）。具体数值已有 T 阶按钮与悬停 tip 承载，不采用"按所选 T 阶显示数值"变体（保持标题稳定、与词缀库一致）。
2. **T 阶 tip 精髓行水平对齐**：`cs2-tip-row` 内文本与精髓 chip 基线/间距未对齐（截图）；CSS flex 对齐修复（align-items:center、chip 不换行错位）。
3. **方案通货 tip 加宽**：max-width 320px → 420px，减少换行。
4. **词缀库分组排序与模拟做装一致**：两视图同源 CRAFT_GROUPS（craft_class 表派生），DB 序已正确；补跨视图一致性 RTL 断言（两处渲染组序一致且=需求序）；若实测确有分叉则修复分叉点。
5. **词缀库 T 阶详情三语**：craft-text 行改 `modText(m, lang)`（textCn/textTw 回退 textEn）；数据已构建期预翻译入库，**无需新增存储**。英文原文保留在悬停 title 或不保留（KISS：不保留）。

验收：做装前缀列表复合词缀标题为 # 模板（截图用例：增加#%物理伤害+#命中值）；精髓行对齐视觉断言（结构/类名）+ 截图场景复核；tip 宽度类断言；两视图组序一致断言；词缀库展开 T 阶行 cn/tw/en 随语言切换（RTL 三语断言）；typecheck + 全量测试过基线。

## 19. 工作台徽标分层 + ID 列去前缀显示 + 词缀库分类交互重构

1. **工作台归属/标签徽标分行**：现归属徽标（随机属性/破裂/亵渎…）与词缀标签（冰冷/伤害/法术…）同行混排难辨（截图）。改为 ID 单元格内两行：第一行归属徽标（沿用金色系 type-tag），第二行词缀标签（灰色系,视觉弱化、区分明显）；无标签则不渲染第二行。
2. **ID 列显示去前缀 hash**：显示 `stat_3587953142`（stripStatPrefix），完整代表行 id 仅内部用于校准保存/删除与查询（存储格式不变、市场链路不变）。含 `|` 复合 id 同样仅剥前缀。
3. **词缀库分类交互重构**：删除左侧 aside 分组列表与未选中时的卡片网格（双重分类冗余），改为与模拟做装一致的**顶部横排分组选择器**（组名 + 组内基底按钮，样式参照 cs2 分组条，选中态高亮）；默认选中首个可用基底（进页即有内容）；下方前后缀两列、搜索框、ilvl 区间、折叠交互全部保留。整体宽度利用率提高（原左栏空间让给词缀列表）。

验收：工作台归属与标签两行分色渲染（RTL 结构断言）；ID 列文本无 explicit. 等前缀且校准保存/删除回归全绿；词缀库无 aside/卡片网格、顶部分组条顺序=需求序、默认选中首基底、既有搜索/区间/折叠/三语用例全绿；typecheck + 全量测试过基线。

## 20. 做装词缀权重显示修正（数据正确，显示语义错）

### 事实（已实证）

- game.db 每 T 阶权重与 poe2db 逐阶一致（法杖火伤 T1..T8 = 50/100/200/300/400/500/500/500；社区 craft_weight 同）——数据无误。
- CraftSimView:297 卡片权重只取 `mods[0]`（T1 单阶）的权重当"词缀权重"展示（火伤显示 50、魔力显示 1000），语义错误。poe2db 家族行的大数（12750）是整个互斥组合计，单词缀正确口径 = 各 T 阶权重之和（火伤@82 = 2550）。

### 方案

1. **卡片权重 = 当前物品等级下可掉 T 阶权重之和**：`Σ_{m.ilvl ≤ 选中ilvl} (weightFor(base,gen,m.textEn,m.tier) ?? m.weight)`；随物品等级选择联动；无可掉阶显示 0。`weighted=false` 类目维持"不显示数字"的既有约定（2026-07-02）。
2. **T 阶 tip 增加权重列**（对齐 poe2db 弹窗）：每行显示该阶 `weightFor ?? m.weight`；列头 i18n 新键（权重，三语）；weighted=false 类目该列整体不渲染。
3. 词缀库 T 阶行已逐阶显示 m.weight（正确口径），不动。

### 验收

法杖前缀"增加#%火焰伤害"@ilvl82 卡片显示 2550、@ilvl30 显示 1900（=400+500+500+500）；"#最大魔力"@82 显示 11000；tip 权重列逐阶与 poe2db 一致（50/100/…/500）；weighted=false 类目卡片与 tip 权重均不显示；RTL 断言 + typecheck + 全量测试过基线。

## 21. 底材徽标改文案+词缀标签上卡片；预翻译小数失配修复+手工补充表

### 事实（已实证）

- 做装词缀卡"底材词缀"徽标文案冗长；卡片未显示词缀标签（冰冷/闪电/伤害…，craft_tag 数据已入库，tagFor 可查）。
- 纯英文词缀两类根因（非显示 bug）：
  a) **预翻译数值正则不认小数**：valuePattern `\d+(?:[–—-]\d+)?` 无 `\.`，`Leeches (9—9.9)%…` 失配——modifier 实有模板"以#%物理伤害偷取生命"（管线 bug，Leech 系 ~84 行）；
  b) **官方词表缺口**：`#% reduced Attribute Requirements`（120+ 行）modifier 无源模板（游戏内文案=属性需求降低 #%）。

### 方案

1. **UI**：i18n"底材词缀"改"底材"（三语同步：底材/底材/Base）；卡片名称行下增词缀标签 chips（tagFor(statId,family) → tagLabel 三语，未映射 tag 原文弱化显示或隐藏——实测 tag 值域后决定，报告选择）。
2. **管线修复**：translate-stats.mjs valuePattern 支持小数 `\d+(?:\.\d+)?(?:[–—-]\d+(?:\.\d+)?)?`；核对 fillTemplate/分桶不受影响。
3. **手工补充表**：pipeline 新增 MANUAL_MOD_TRANSLATIONS（模板级：en 模板 → cn/tw），预翻译 miss 后按归一化模板查表回填；首批收录 reduced Attribute Requirements（属性需求降低 #%/屬性需求降低 #%）及本轮排查发现的其他高频缺口（如有），注明来源 poe2db。
4. 重建 game.db；check-data 覆盖率阈值按新覆盖率上调（报告新数字）。
5. **手工补充表第二批（2026-07-04 补录）**：对首批后剩余全部 49 个未翻译模板（169 行），抓取 poe2db us/cn/tw 三语基底页按池块+数组下标对齐（Level/DropChance/GenType 逐行校验）取官方文案，收录 50 模板/209 行——含珠宝/遗物拆基底（§25）后新增的 3 个 Time-Lost Small/Notable Passive 组合模板（另附带补上 essence 1 行 + socketable 10 行同模板文本），全部通过金标回环校验（回填结果与 poe2db 原串逐字节相同）；两处已核实的源数据修正内联注明（繁体 Marked for Death 多一数值槽写死「1隻」、繁体 Unstable Breaches 尾部多一 `]` 判瑕疵去除）。未收录 2 模板/6 行：换界石 desecrated 池纯原始 stat key 文本，poe2db cn/tw 页亦未翻译，无官方文案可核实。覆盖率（拆基底后基数 7376 行）97.09%→99.92%（7370/7376），check-data 阈值 96→98。

### 验收

Warstaff 后缀 Leech 系与 reduced Attribute Requirements 行 text_cn 非空且文案正确；全库 text_cn 覆盖率新数字（应 >93.04%，报告提升量）；其余字段 0 漂移；卡片显示"底材"+标签 chips（RTL 三语断言）；typecheck + 全量测试过基线。

## 22. 基底分类结构与命名对齐 poe2db Modifiers 索引页

### 事实

- 权威源确立：https://poe2db.tw/cn/Modifiers 与 /tw/Modifiers 索引页含完整官方分类（行分组）与本地化类名——推翻 §10"poe2db 标题不可靠"的结论（当时查的是详情页 title）。
- 与现分组的关键差异：换界石官方名"引路石"；碑牌系为"石板"（裂隙/先祖秘藏/惊悸迷雾/驱灵仪式/能量辐照/霸主/深渊/神庙石板）；陷阱归双手武器；腰带独立成组；手套/鞋子/护甲/头盔各自成组（属性变体在组内）；副手=箭袋/盾牌/轻盾/法器；药剂含咒符；珠宝/遗物按具体基底分列。

### 方案

1. 抓取 /cn/Modifiers 与 /tw/Modifiers 索引页，按链接 slug ↔ 我方 class code 对齐，重写管线分组表（group_code/sort）与 CLASS_LABELS（cn/tw 用官方名，en 用 slug 语义名）；组集合以 poe2db 行为准（约 14 组），i18n 组名键三语重整。
2. 粒度限制（本批不拆池）：珠宝/遗物我方为聚合类目，先整类挂入对应组（珠宝/遗物组内单按钮）；按基底拆分需管线重抓与池差异核实，列后续任务。
3. 我方有而索引无明确归属的类目（如护身符/圣物），归最近组并在报告注明。换界石三档命名=官方基名+现档位后缀（引路石·低阶/中阶/高阶）。
4. 重建 game.db；两视图（词缀库/模拟做装）分组自动随 craft_class 更新；组序断言测试同步。
5. 网络不可达时：如实报告并终止该项，不凭截图猜测 slug 映射。

### 验收

分组行结构/组内顺序/类名与索引页一致（贴对照表：组 | poe2db 类名 | 我方 code | 处理）；引路石/石板系命名落库；两视图渲染断言更新；除 craft_class 与关联 i18n 外 0 漂移；typecheck + 全量测试过基线。

## 23. 权重显示规则修订 + 标签点击过滤

1. **权重显示（推翻 §20 求和方案，用户定案）**：同词缀全部 T 阶权重相同 → 显示该权重值；T 阶间权重不同 → 卡片不显示数字。T 阶 tip 的逐阶权重列保留（差异信息在此查看）。weighted=false 类目约定不变。§20 相关卡片测试重写。
2. **标签点击过滤**：卡片 tag chip 可点击——点击将该 tag 加入过滤集合（可多选，AND 语义：词缀须含全部选中 tag）；前后缀两列同时过滤；列表上方显示激活的过滤 chips（点击移除/一键清空）；切基底重置。chips hover/选中态样式区分可点击性。

验收：火伤（50~500 各阶不同）卡片无数字、#最大魔力（全阶 1000）显示 1000；点击"火焰"标签两列只余含 fire 词缀、再点"伤害"取交集、移除恢复；RTL 断言；typecheck + 全量测试过基线。

## 24. T阶tip列宽 + 底材按钮/标签的统一风格tip

1. **列宽**：`.cs2-aff-tip.has-w` 四列 grid 中"等级↔权重"间隔过宽（截图），收紧列宽/对齐（等级列左对齐紧凑、权重列右对齐紧随其后），数值范围列仍占剩余。
2. **底材按钮交互**：`.cs2-have-btn` 增加 hover 态（可感知交互）；悬停显示 tip 文案"设为底材自带词缀"（i18n 新键三语：设为底材自带词缀/設為底材自帶詞綴/Mark as the base item's own mod）。
3. **tip 风格统一**：底材按钮与 tag chip 的悬停提示统一用 app 通用 tip 样式（.cs2-tip 深色面板 hover 浮层模式，非原生 title、非游戏风格金框）；tag chip 现用原生 title（CraftSimView:350）替换之，文案沿用 craftsim.tagFilterHint。抽出可复用的小 tip 结构/类避免三处复制。

验收：列宽视觉收紧（结构断言列模板值）；底材按钮 hover 有样式变化且 tip 文案三语正确；tag chip 无原生 title、悬停浮层同款样式；既有测试全绿；typecheck + 全量测试过基线。

## 25. 珠宝/遗物按具体基底拆分（§22 后续任务落地）

### 事实

- poe2db /cn/Modifiers 与 /tw/Modifiers 索引页：珠宝行含 8 个具体基底、遗物行含 7 个具体基底分列（推翻 §22 步骤 2"本批不拆池"的粒度限制）。三语对照（组内顺序 = 索引页链接顺序）：

  珠宝 8 基底

  | slug | class code | cn | tw |
  | --- | --- | --- | --- |
  | Ruby | Ruby | 红玉 | 紅寶石 |
  | Emerald | Emerald | 翡翠 | 綠寶石 |
  | Sapphire | Sapphire | 蓝玉 | 藍寶石 |
  | Diamond | Diamond | 宝钻 | 鑽石 |
  | Time-Lost_Ruby | Time-Lost Ruby | 失落的红玉 | 時迭紅寶石 |
  | Time-Lost_Emerald | Time-Lost Emerald | 失落的翡翠 | 時迭綠寶石 |
  | Time-Lost_Sapphire | Time-Lost Sapphire | 失落的蓝玉 | 時迭藍寶石 |
  | Time-Lost_Diamond | Time-Lost Diamond | 失落的宝钻 | 時迭鑽石 |

  遗物 7 基底

  | slug | class code | cn | tw |
  | --- | --- | --- | --- |
  | Urn_Relic | Urn Relic | 壶瓮遗物 | 古甕聖物 |
  | Amphora_Relic | Amphora Relic | 土罐遗物 | 陶罐聖物 |
  | Vase_Relic | Vase Relic | 花瓶遗物 | 器皿聖物 |
  | Seal_Relic | Seal Relic | 封印遗物 | 草紙聖物 |
  | Coffer_Relic | Coffer Relic | 匣柜遗物 | 寶箱聖物 |
  | Tapestry_Relic | Tapestry Relic | 挂毯遗物 | 聖經聖物 |
  | Incense_Relic | Incense Relic | 熏香遗物 | 香爐聖物 |

- 各基底共享同一 ItemClassesCode（珠宝=Jewel、遗物=SanctumSpecialRelic），但词缀池不同：失落系珠宝与普通珠宝池差异大，遗物 7 基底池需重抓核实。简繁名差异大是 poe2db 官方如实呈现，沿用项目方针"简繁不一致处如实保留"。

### 方案

1. BASES 补 7 个遗物 slug（珠宝 8 slug 已在，删除聚合的 Relics）；CLS_OVERRIDE 补 15 条 slug→class code，做页面级拆分（同换界石三档/碑牌八种先例，各基底池互不聚合）。
2. CLASS_LABELS/CRAFT_GROUPS 补 15 基底官方三语名：jewel 组 codes 由 [Jewel] 改为 8 珠宝 code、relic 组由 [SanctumSpecialRelic] 改为 7 遗物 code（组内序 = 索引页顺序）。
3. cost.ts 珠宝骨料判定由 `baseCode === 'Jewel'` 改集合 BONE_JEWEL（8 珠宝 code），boneFor 与 lichOk 同步；遗物类不加集合走默认分支（遗物无亵渎池，实际不可达）。
4. 聚合类目 Jewel/SanctumSpecialRelic 退场；重建 game.db，两视图分组随 craft_class 自动更新。

### 验收

重建 game.db 后 craft_class 45→58；既有类目 0 漂移；solver 真实用例与两视图（词缀库/模拟做装）分组断言更新；check:data + typecheck + 全量测试过基线（translator.test.ts 3 失败为 Windows 预存）。
## 26. 防具属性变体平铺进分类条 + 基底选择区折叠

### 事实

- poe2db 索引把防具族按属性变体分列（手套/鞋子/头盔 6 变体、护甲 7 含 str_dex_int、盾牌 3：str/str_dex/str_int；轻盾/法器无变体）；我方现为"选基底→再选属性类别"两步（CraftSimView CATEGORIES + pickCategoryFirst），词缀库无变体维度。
- 变体机制已存在：filterModsByCategory 按防御词缀过滤、weightsBaseFor(code, category) 选社区权重基底——只是交互藏在第二步。

### 方案

1. **变体平铺**（两视图同构）：防具族基底按钮按变体展开，每变体一枚（label=基底名·变体短名：力/敏/智/力敏/力智/敏智/全属，tw 同构，en STR/DEX/INT 组合）；点击=同时定 code+category，删除单独属性类别选择步骤与 pickCategoryFirst 空态。变体集合静态对齐 poe2db（护甲含 str_dex_int——weightsBaseFor 对该变体返回值让实现先实测 craft_weight 表 base 值域再定，无则按 weighted=false 处理并报告）。
2. **共享下沉**：CATEGORIES 定义与 filterModsByCategory 从 CraftSimView 下沉 craft.ts 导出；词缀库 ModsCraftBrowser 同样按变体过滤防御词缀（其余类目行为不变）。
3. **基底区折叠**：两视图分类条支持手动折叠/展开——折叠态显示摘要行（当前选中变体名，做装含物等）+ 展开按钮；状态组件内存续（做装沿用 persisted）；不自动折叠（改选频繁时可预期性优先）。
4. i18n：变体短名与折叠/展开键三语。

### 验收

分类条渲染变体按钮（手套 6/护甲 7/盾牌 3，序同 poe2db）；点手套·智 直接出智慧系词缀池且权重基底=GLOVES (INT)；两步选择流程与空态删除；词缀库同构变体过滤；折叠态摘要行/展开还原（两视图）；RTL 断言 + 既有用例迁移；typecheck + 全量测试过基线。

## 27. 变体按钮去基底名前缀 + 短名纯文本（2026-07-05 修订：撤销三色着色）

- 规则：**组内仅一个基底类的组**（手套/鞋子/护甲/头盔——组名已表意）变体按钮去掉基底名前缀，只显示变体短名（力/敏/智/力敏/力智/敏智/力敏智）；**多基底同组**（副手的盾牌）保留"盾牌·"前缀避免与箭袋/轻盾/法器歧义。
- ~~着色：力=红、敏=绿、智=蓝逐字着色~~ **已撤销**（2026-07-05 实测评审）：
  - 辨识任务由字形完成——中文单字「力/敏/智」及组合两两可辨，en 的 STR/DEX/INT 同理，颜色不承担辨识功能；
  - 无领域惯例支撑——游戏内与 poe2db 的属性标识均为纯文本，不同于稀有度四色（tooltip 肌肉记忆）；
  - 成本实测——4 排 × 7 按钮的饱和红绿蓝小字是全应用唯一破坏金色纪律处，且选中金底需维护第二套提亮色、两视图重复；
  - 降饱和折中不可取——融入金调后区分度消失，颜色失去存在意义。
- 短名纯文本随按钮色（常态 `--fg-2`、hover `--fg`、选中 `--gold-bright`），保留 600 字重与常规字号；`variantShortLabel(category, lang)` 返回纯字符串（cn/tw 连写、en 以「/」分隔）。
- 两视图同构。

验收：手套行按钮=力/敏/智/力敏/力智/敏智（无"手套·"），护甲行含力敏智；副手行=箭袋/盾牌·力/盾牌·力敏/盾牌·力智/轻盾/法器；短名为纯文本（RTL 断言无逐字 span）；typecheck + 全量测试过基线。

## 28. 实时物价改造：全局联盟/4小时后台同步/三语物品名

### 事实（已盘点）

- PricesView 自维护 league 状态与页内下拉，不消费全局 store.league；物品名仅显示 poe2scout 英文原文（Text/Name）；缓存纯内存 10 分钟 TTL，仅用户交互触发拉取，无落盘。
- poe2scout API：Leagues（Value/IsCurrent/DivinePrice）、Categories（通货 16 类+暗金 7 类）、ByCategory 行情（Page=1 固定 250 条）；无三语。
- main 无定时任务基础设施；userData 持久化有 readJson/writeJsonAtomic 惯例；设置项加字段改三处（shared/auth.ts + service DEFAULTS + SettingsView）。
- 三语可匹配源：game.db currency_alias(name_en→cn/tw)、item 表（name_en 暗金名 / type_en 基底名 → 三语）。

### 方案

1. **联盟统一**：PricesView 删自身 league 状态与页内下拉，消费全局 store.league；与 poe2scout Leagues.Value 精确匹配，未命中回退 IsCurrent 联盟并显示提示。DivinePrice 换算随所选联盟 meta。
2. **后台同步（main 新增 prices/sync.ts）**：
   - 持久化 `userData/prices-cache.json`（writeJsonAtomic）：{ version, league, syncedAt, meta, data: { "kind|category": items[] } }——始终保留最新一份全量。
   - 全量同步 = 当前全局联盟（settings.defaultLeague）下全部 kind×category（约 23 请求，串行 + 类间小延迟限流友好，单飞防并发）。
   - 调度：app ready 读 syncedAt——缺失或距今 >4h → 立即后台异步同步；常驻 30min tick 检查 elapsed ≥ 4h 触发下一轮（间隔下限 4h）。设置 `autoSyncPrices: boolean`（默认 true）关闭则不调度。
   - 全局联盟变更时对新联盟立即触发一次后台同步。
   - renderer 读取链：pricesList 优先返回持久缓存（含 syncedAt 供 UI 显示"上次同步时间"）；缓存缺该分类时按需拉网络一次并并入缓存（首次/新分类兜底）。PricesView 增手动"立即同步"按钮（走同一单飞）。
3. **三语物品名**：
   - 匹配链（renderer 纯查表）：en 名 → currency_alias → item.name_en（暗金）/item.type_en（基底）→ miss 回退 en；暗金 baseType 同链翻译；搜索框按"显示名 + en"双匹配（normalizeForMatch）。
   - **缺口入库**：实施时扫描 poe2scout 全量条目名产出 miss 清单；能从 game.db 既有表对齐的自动并入 currency_alias（source='poe2scout-map'）；真无源条目经 poe2db/官方名核实后入管线手工表，拿不准列"未收录清单"不编造；重建 game.db 报告命中率（改造前/后）。
4. 设置 UI：SettingsView 加"后台自动同步物价"开关（三语文案）。

### 验收

页内联盟下拉消失、随左上角全局联盟联动；冷启动无缓存/超 4h 自动后台同步且 UI 可见上次同步时间；关自动同步后不再调度、手动同步可用；缓存落盘重启即读；三语名命中率报告（改造前 0%）与 miss 清单；名称/搜索随语言切换；RTL+main 单测；typecheck + 全量测试过基线。

## 29. T阶 tip 表格化对齐

### 事实

§24 把行内列宽改 auto 后，因每个 .cs2-tip-row 是独立 grid 容器，auto 列宽逐行独立计算 → 跨行列不对齐（截图：等级/权重挤连、表头与数据错位）。

### 方案

- tip 容器整体成为单一 grid 表格：`.cs2-aff-tip` 设 `display:grid; grid-template-columns: max-content max-content max-content minmax(0,1fr)`；`.cs2-tip-row { display: contents }`——全部行共享列轨道，天然对齐；标题行 `grid-column: 1 / -1` 占满。
- 对齐规则：T 阶列（文字）左对齐；等级/权重（纯数字）右对齐；数值范围（文字）左对齐；表头与数据同规则；列间距用容器 column-gap（8px 级）。
- 无权重列（weighted=false）时列模板对应三列版本（沿用 has-w class 切换）。

验收：截图场景四列跨行严格对齐、数字列右齐文字列左齐；表头与数据对位；有/无权重两形态；RTL 断言容器 display/列模板与行 contents；既有 tip 用例全绿；typecheck + 全量测试过基线。

## 30. 游戏路径设置与客户端识别

### 事实

设置页原无游戏安装目录设置，后续汉化补丁（改客户端文本资源）/ 特效屏蔽（改客户端配置）均需先定位游戏安装目录。PoE2 有两种分发：Steam 版（AppID 2694490）与官方独立客户端（Grinding Gear Games）。AppSettings 经 `{...DEFAULTS, ...readJson}` 合并，新增字段对旧 settings.json 自动向后兼容。

### 方案

- **类型（src/shared/auth.ts）**：`GameClientKind = 'steam' | 'standalone' | 'unknown'`；`GamePathCandidate { path; client; exeFound }`；`AppSettings` 增 `gamePath: string`（''=未设置）、`gameClient: GameClientKind`。service.ts DEFAULTS 补 `gamePath:'', gameClient:'unknown'`。
- **探测（src/main/game/detect.ts，纯解析函数与 I/O 分离）**，仅 win32 有效（darwin/linux 返回空数组）：
  - Steam：读注册表 `HKCU\Software\Valve\Steam` 的 `SteamPath` → 解析 `<SteamPath>/steamapps/libraryfolders.vdf` 取全部库根（含 SteamPath 自身）→ 每库找 `steamapps/appmanifest_2694490.acf` → 解析 `installdir` → 拼 `<lib>/steamapps/common/<installdir>`，目录存在即候选 `{client:'steam'}`。
  - 官方独立：注册表 `HKCU\Software\GrindingGearGames\Path of Exile 2` 的 `InstallLocation`（沿用 PoE1 惯例键）+ 默认目录 `%ProgramFiles(x86)%` / `%ProgramFiles%\Grinding Gear Games\Path of Exile 2`，目录存在即候选 `{client:'standalone'}`。
  - 每候选校验 `PathOfExile.exe` 是否存在 → `exeFound`；候选按归一化路径去重（Steam 优先）。
  - 导出纯函数：`parseLibraryFoldersVdf`、`parseAcfInstallDir`、`parseRegValue`、`classifyPathByHeuristic`（路径含 `steamapps` 段 → steam，否则 standalone，供手输/浏览分类用）、`buildCandidateForPath`。
- **IPC（src/shared/ipc.ts + preload + src/main/game/index.ts）**：`gameDetectPath: 'game:detect-path'` 调 detectGamePaths；`gameBrowsePath: 'game:browse-path'` 用 `dialog.showOpenDialog({properties:['openDirectory']})`，取消返回 null，选中经 buildCandidateForPath 组装返回。
- **UI（SettingsView.tsx 新卡「游戏客户端」，放实时物价卡后 + settings.css）**：路径 input（本地态，失焦按启发式分类保存）+「浏览…」+「自动识别」（0 候选提示手动选择；1 个直接保存；多候选保存首个并列出全部供点选）；状态行客户端徽标 + PathOfExile.exe 校验（✓/黄色 --warn）+ 当前路径（等宽、省略号截断）。样式复用现有 token（金色纪律，不引入新色）。i18n 三语补 `settings.game.*`。
- **单测（test/main/game/detect.test.ts）**：仅测纯函数（vdf 多库+转义反斜杠、acf installdir、reg 输出、启发式分类正反例/大小写/正反斜杠），不测注册表 I/O。

### 验收

typecheck 过；全量测试除既有 3 个 translator Windows 路径失败外全绿（含新增 13 个 detect 用例）；旧 settings.json 无 gamePath/gameClient 时合并出默认值不报错；为汉化补丁 / 特效屏蔽提供 `AppSettings.gamePath` 定位基础。
