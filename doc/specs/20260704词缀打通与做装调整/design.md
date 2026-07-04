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

- `loadGameData`：`stat_group_map JOIN stat_base（+ hash 聚合 tags）ORDER BY map.sort` 重组 lexicon.stats 行 `[group_id || '.' || hash, group_id, en, tw, cn, tags]`——**与改造前 8054 行逐字节一致**（金标验收），全部消费方（searchStats / mods.ts / overlay / 市场 AffixBuilder）零改动。
- **校准打通**：renderer 侧 override 应用逻辑改按 `(去前缀 hash, textEn)` 匹配——同一词缀校准一次，explicit/fractured/crafted 等全部前缀变体同时生效。既有用户 override 文件（完整 statId 键）零迁移：应用时剥前缀即可；同 hash 多条冲突取 updatedAt 最新。LexiconView 保存格式不变。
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
3. **§3 overrideKey 改在 shared 层剥前缀**（原定仅改 renderer 应用层）：LexiconView 直接以 overrideKey 查表，仅改应用层会造成视图态不一致；shared 收敛使全链路（应用/显示/main 存储去重）自洽，存储格式不变。
4. **§4 闭式验收 ≈400 修正**：单位成本下最优策略利用双槽并行 q≈200，单槽几何路线 q=400（1/p 语义所指）；单测拆为"单槽几何=400"与"全局最优≤400"两条断言。
5. `--from-json` 需显式带快照路径（assets JSON 已删）；顺带修复 CRAFT_TABLES 清空顺序在 FK 开启下的既有 bug。
