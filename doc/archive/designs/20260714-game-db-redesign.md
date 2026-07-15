# game.db 以物品为中心的重设计（历史定稿与修正记录）

> 归档状态：方案已经完成落地并继续修正为当前 Schema v4；本文保留早期 23 表设想、评审和迁移依据，现行结构见 `doc/architecture/database/design.md`。
> 作者：wangjie
> 日期：2026-07-14
> 范围：resources/game.db 全库 schema 重组（26 表 → 23 表），四条数据管线写入端、读侧（src/main/gamedata、src/shared/gamedb、datasync、check:data）随迁。本次只改 schema 与数据组织，不新增视图功能。

## 1. 背景与诊断

现状 26 表按「数据来源 × 消费视图」纵切（trade2 / poe2db 详情 / poe2db craft / 社区快照 / 游戏文件），导致：

- **同一个「物品」有 6 个互不相认的主键**：`item.type_en`（trade2）、`item_detail.slug`（poe2db）、`unique_detail.name_en`、`currency.id`（trade2）、`currency_detail.name_en`、`fx_gem_detail.gem_id`。全库仅 4 条真实 FK，跨域靠 `name_en` 字符串软连接（含「通货重名行 tt_en 置 NULL、读侧 JOIN 取单源」等补丁约定）。
- **同一个「词缀」有 3 种表示**：`stat_base.hash`（trade2，无 T 阶无权重）、`craft_mod`（poe2db，family×tier×ilvl×weight）、`craft_weight.tmpl_key`（社区快照归一化模板文本），靠 `stat_id 去前缀`、`tmpl_key 文本归一化`两套脆弱约定对齐。
- 悬空无约束，只能靠 check:data 事后抽查。

重设计买的不是表数（26→23），是**约束与单源**：物品一个 id、词缀一条硬连接链路、悬空可校验。

## 2. 设计原则与三处构想修正（评审已确认）

1. **词缀挂「物品类别 × 池」，不挂物品**。同名词缀在不同 class 上数值范围不同（poe2db 原始数据即按 class 出行）；只有社区权重细到具体 base。
2. **交易站 stat 与 poe2db mod 语义同源但粒度不同，物理上「一张目录 + 一张细化」，不强行合一**。实测依据见 §4。
3. **league / filter / filter_option / atlas_payload / meta 与物品无关，不强行入体系**，原样保留。

合并判据：**同粒度 + 同键空间才合并**，不按「都姓 modifier」合并。

## 3. 已拍板的决策记录

| 决策点 | 结论 |
|---|---|
| item.id | 自造 INTEGER，管线生成、重建可复现（hash(kind, name_en) 派生），UNIQUE(kind, name_en) 兜底 |
| craft_essence + craft_socketable | 合并为一张 `item_currency_effect`（kind 区分 essence/socketable） |
| modifier_weight 对齐 | 原样改名，**不加 item FK**（实测 base 是 53 个权重原型标签非物品名，见 §9.5） |
| craft_currency 归属 | **不物品化**，改名 `currency_craft` 保留 id 主键 + 全 204 行 + nullable item_id 软连接（solver 单一事实源，41 行为机制条目，见 §9.5） |
| trade/通货查找表 | trade2 `item`(→`trade_item`)/`currency`/`currency_alias`/`currency_effect` **不并入 item 脊柱**，保留为查找域表（同 solver 领域原则，见 §9.6 修正 3） |
| stat_tag + craft_tag | 合并为 `modifier_tag`（source 区分 trade2/community） |
| craft_family_label | 升格为 `modifier_family` 全量维度表（497 行，name_cn/tw 可空） |
| modifier_exclusion | 保留独立小表，不折入 tag（省表不省复杂度） |
| craft_mod.stat_id | 拆两列 `stat_scope` + `stat_hash`，JOIN 直连 `modifier_stat.hash` |
| stat_base 粒度 | 保持 (hash, text_en, translated) 复合粒度，不拆 hash 主键（归属标志随文本行变化，见 §4.3） |
| fx_skill.color | 无损上移 `item_gem_detail`（139 关联宝石零冲突；spirit 系与 attr 不对应，必须存列不能推导） |
| 命名 | `item_currency_effect`（用户指定，不用 item_grant_effect）；`item_skill_effect`（原 fx_skill）；`modifier_stat`（原 stat_base） |
| tooltip | 仍存 JSON 快照列（渲染缓存非关系数据，拆行属过度设计） |

## 4. 关键实测依据（2026-07-14，modifier poe2-2026-06-12 / craft poe2-craft-2026-07-04）

1. **craft_mod → stat 是 N:1 且 100% 命中**：627 个去重 stat_id 全部命中 `stat_base.hash`（去前缀后），一 stat 对多 mod 行；仅 23 个 stat 跨 family。→ 不需要中间映射表，modifier 两列直连即可。前缀分布：explicit 6012 / sanctum 226 / enchant 20 / implicit 10 / pseudo 15，null 1093。
2. **stat 目录 ⊃ 可打造词缀**：trade 侧 in_explicit=3075，craft_mod 仅引用 627；差集为暗金专属、珠宝等可搜索不可打造词缀，另有 pseudo(36)/sanctum(164)/skill(130)。→ 目录与细化不可互相吞并。
3. **stat 无法拆出 hash 干净主键**：4959 行 / 3721 去重 hash，1232 个 hash 多文本变体，其中 **1169 个 hash 的归属标志随文本行不同**。(hash, text, translated) 是交易目录天然粒度。
4. **两套 stat tag 同键空间**：craft_tag(kind='stat') 的 bare 数字键加 `stat_` 前缀后 479/572 命中 stat_base.hash；词表不同（trade: ailment/attack 语义标签；社区: cold/elemental + 模板标签）。93 个未命中键保留原值进 check:data 白名单。
5. **fx_skill**：667 行中 486 行（73%）无关联宝石（环境/怪物特效，item_id 为 NULL）；139 个关联宝石 color 零冲突，无宝石行 color 全 NULL → color 上移无损。

## 5. 目标模型（23 表）

### 5.1 物品域（9 表）

```sql
-- 分类脊柱：现 craft_class 升格为全库物品分类主数据
CREATE TABLE item_class (
  code       TEXT PRIMARY KEY,          -- 'claw' / 'body_armour' / 'ring' ...
  group_code TEXT NOT NULL,             -- 大类 weapon/armour/jewellery/flask/gem/currency/map ...
  sort       INTEGER NOT NULL,
  name_en    TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

-- 物品脊柱：规范物品，全集 = trade2 items ∪ poe2db 详情 ∪ 通货 ∪ 宝石 ∪ 镶嵌物
CREATE TABLE item (
  id           INTEGER PRIMARY KEY,     -- 自造稳定 id：hash(kind, name_en) 派生，重建可复现
  kind         TEXT NOT NULL CHECK (kind IN ('base','unique','currency','gem')),  -- 四种（§10.1，符文=currency）
  class_code   TEXT NOT NULL REFERENCES item_class(code),
  name_en      TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  base_type_en TEXT, base_type_cn TEXT, base_type_tw TEXT,  -- unique 的基底名；base 类=自身
  icon         TEXT,
  sort         INTEGER NOT NULL,
  UNIQUE (kind, name_en)
);

-- ★ 核心新增：来源映射表，消灭 name_en 软连接
CREATE TABLE item_ref (
  source  TEXT NOT NULL,                -- 'trade2' / 'trade2-currency' / 'poe2db' / 'gamefile' / 'fx'
  ext_key TEXT NOT NULL,                -- type_en / currency id / slug / gem_id / dir ...
  item_id INTEGER NOT NULL REFERENCES item(id),
  PRIMARY KEY (source, ext_key)
) WITHOUT ROWID;
-- 管线写入期做实体对齐（name_en 归一 + 人工别名兜底表），check:data 校验 0 悬空；读侧不再猜名字。

-- （现 currency_alias 不并入 item：它是 name_en→cn/tw 查找字典含非物品键，见 §9.6 修正 3，保留为查找域表）

-- 1:1 子表（Class Table Inheritance），tt_* 为 tooltip JSON 快照列
-- 修正 4：保留 poe2db 目录维度 slug/cls/grp/icon（物品库 ItemsView 按 cls 分组、slug 作键、grp 分暗金），
-- 内容数据无损入库。item_base_detail 覆盖全部 poe2db 目录物品（base+通货），通货行 tt_* 可空经 item_currency_detail 补。
CREATE TABLE item_base_detail (          -- 现 item_detail（+item_id FK；slug/cls/grp/icon 原样保留）
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  slug    TEXT NOT NULL,                 -- poe2db href 末段（ItemsView React key / Map 键）
  cls     TEXT NOT NULL,                 -- poe2db 分类 slug（Body_Armours / Essence / Omen…，ItemsView 分组）
  grp     TEXT NOT NULL,                 -- poe2db 大类分组
  icon    TEXT,
  tt_en   TEXT, tt_cn TEXT, tt_tw TEXT   -- 通货单源行 tt_* 可空，读侧 JOIN item_currency_detail 取
);
CREATE TABLE item_unique_detail (        -- 现 unique_detail（+item_id FK；grp/base_*/icon 原样保留）
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  grp     TEXT NOT NULL,                 -- weapon/armour/other/cultivated（栽培覆盖，ItemsView 暗金分组）
  base_en TEXT, base_cn TEXT, base_tw TEXT,
  icon    TEXT,
  tt_en   TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_gem_detail (           -- 现 fx_gem_detail + fx_skill.color 上移
  item_id  INTEGER PRIMARY KEY REFERENCES item(id),
  attr     TEXT NOT NULL DEFAULT 'none', -- str/dex/int/spirit/none
  gem_kind TEXT NOT NULL DEFAULT 'active', -- active/support/lineage/meta
  color    TEXT,                         -- red/green/blue；spirit 系与 attr 不对应，独立存列
  hover_bg TEXT,
  tt_en    TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_currency_detail (      -- 现 currency_detail（poe2db 通货详情，供物品详情视图）
  item_id   INTEGER PRIMARY KEY REFERENCES item(id),
  stack_max INTEGER,
  variant   TEXT,                        -- 'gem'（血脉辅助宝石头框走宝石条）
  tt_en     TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT
);
-- 注：currency_effect（通货用途三语，GameData.craft.currencyEffects）不并入此表，保留为查找域表（§9.6 修正 3）
-- （现 craft_currency 不在物品域：它是 solver 单一事实源，行粒度≠物品粒度，见 §5.2 currency_craft）

-- 现 craft_essence(884) + craft_socketable(4065) 合并：物品 × 装备类别 → 授予词缀效果
CREATE TABLE item_currency_effect (
  id         INTEGER PRIMARY KEY,
  item_id    INTEGER NOT NULL REFERENCES item(id),   -- 精髓/符文/魂核先成为 item
  class_code TEXT NOT NULL REFERENCES item_class(code),
  kind       TEXT NOT NULL CHECK (kind IN ('essence','socketable')),
  gen        TEXT CHECK (gen IN ('prefix','suffix')), -- socketable 为 NULL
  is_perfect INTEGER NOT NULL DEFAULT 0,              -- essence 专用
  removes    INTEGER NOT NULL DEFAULT 0,              -- essence 专用
  stat_id    TEXT,
  text_en    TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);

-- 现 fx_skill：特效目录，部分关联宝石（667 行中 486 行无宝石，为环境/怪物特效）
CREATE TABLE item_skill_effect (
  dir     TEXT PRIMARY KEY,              -- 游戏文件内特效目录（天然键）
  item_id INTEGER REFERENCES item(id),   -- 关联宝石物品，可 NULL
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  common  INTEGER NOT NULL DEFAULT 0,
  icon    TEXT
) WITHOUT ROWID;
```

### 5.2 词缀与做装 solver 域（8 表）

定位：`modifier_stat` 是词缀**全集目录**（每行 = 交易站给词缀定义的一个编码×文本，含不可打造的暗金/珠宝词缀与 pseudo/sanctum/skill）；`modifier` 是全集中**可打造子集**的 T 阶 × class 展开，经 `stat_hash` 硬连接指回目录。

```sql
CREATE TABLE modifier_stat_group (       -- 现 stat_group，原样改名
  id      TEXT PRIMARY KEY,
  sort    INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE modifier_stat (             -- 现 stat_base，原样改名；粒度不变（见 §4.3）
  hash       TEXT NOT NULL,
  text_en    TEXT NOT NULL,
  translated INTEGER NOT NULL CHECK (translated IN (0,1)),
  text_cn    TEXT, text_tw TEXT,
  sort       INTEGER NOT NULL,
  in_pseudo INTEGER NOT NULL DEFAULT 0, in_explicit INTEGER NOT NULL DEFAULT 0,
  in_implicit INTEGER NOT NULL DEFAULT 0, in_fractured INTEGER NOT NULL DEFAULT 0,
  in_crafted INTEGER NOT NULL DEFAULT 0, in_enchant INTEGER NOT NULL DEFAULT 0,
  in_rune INTEGER NOT NULL DEFAULT 0, in_desecrated INTEGER NOT NULL DEFAULT 0,
  in_sanctum INTEGER NOT NULL DEFAULT 0, in_skill INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hash, text_en, translated)
) WITHOUT ROWID;

CREATE TABLE modifier_family (           -- 现 craft_family_label 升格全量维度（497 行）
  family  TEXT PRIMARY KEY,
  name_cn TEXT, name_tw TEXT             -- 共性池 18 行有值，其余 NULL 按需补
) WITHOUT ROWID;

CREATE TABLE modifier (                  -- 现 craft_mod：可打造词缀 T 阶展开
  id         INTEGER PRIMARY KEY,
  class_code TEXT NOT NULL REFERENCES item_class(code),
  pool       TEXT NOT NULL CHECK (pool IN ('normal','desecrated','corrupted')),
  gen        TEXT NOT NULL CHECK (gen IN ('prefix','suffix','implicit')),
  family     TEXT NOT NULL REFERENCES modifier_family(family),
  name       TEXT NOT NULL,
  tier       INTEGER NOT NULL,
  ilvl       INTEGER NOT NULL,
  weight     INTEGER NOT NULL,
  stat_scope TEXT,                       -- explicit/sanctum/enchant/implicit/pseudo（原 stat_id 前缀）
  stat_hash  TEXT,                       -- 逻辑引用 modifier_stat.hash（hash 非唯一，check:data 验存在性）
  text_en    TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);

CREATE TABLE modifier_tag (              -- 现 stat_tag(5467, trade2) + craft_tag(4338, 社区) 合并
  kind   TEXT NOT NULL CHECK (kind IN ('stat','family')),
  key    TEXT NOT NULL,                  -- kind=stat 时统一为 stat_base.hash 同款格式（bare 数字加 stat_ 前缀）
  tag    TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('trade2','community')),
  PRIMARY KEY (kind, key, tag, source)
) WITHOUT ROWID;
-- 社区侧 93 个加前缀后仍未命中目录的键保留原值，进 check:data 白名单。

CREATE TABLE modifier_exclusion (        -- 现 craft_exclusion，原样改名（社区快照）
  group_no INTEGER NOT NULL,
  tmpl_key TEXT NOT NULL,
  PRIMARY KEY (group_no, tmpl_key)
) WITHOUT ROWID;

CREATE TABLE modifier_weight (           -- 现 craft_weight（社区快照，不可再生，原始列原样保留）
  base         TEXT NOT NULL,            -- 原文保留
  gen          TEXT NOT NULL,
  tmpl_key     TEXT NOT NULL,
  tier         INTEGER NOT NULL,
  weight       INTEGER NOT NULL,
  PRIMARY KEY (base, gen, tmpl_key, tier)
) WITHOUT ROWID;
-- base 是 53 个权重原型标签（'BODY ARMOUR (DEX)'/'CHAOS STAFF'/'RING'），编码 class+属性/元素变体，
-- 非物品名（实测对齐 item 仅 2.6% 且全为 RING 巧合），故不加 item FK；base→class 由 solver 现有逻辑映射。

-- 现 craft_currency：solver 单一事实源（initCraftCurrencies 消费全 204 行派生 CHAOS_FLOORS/OMEN，
-- omens.ts 硬校验特定行存在）。204 行中 41 行为机制条目（'(mechanic overview)'/'(tier)'）非物品，
-- 故保留自身 id(TEXT) 主键与全部行，不做 item_id PK 强物品化；增 nullable item_id 软连接供物品视图反查。
CREATE TABLE currency_craft (
  id            TEXT PRIMARY KEY,          -- 原 craft_currency.id，solver 引用键，不变
  item_id       INTEGER REFERENCES item(id),  -- ★ nullable：能对上通货物品的挂上（163 行），机制条目为 NULL
  name_en       TEXT NOT NULL,
  name_cn       TEXT, name_tw TEXT,
  category      TEXT NOT NULL,
  subtype       TEXT,
  deterministic INTEGER,
  rarity_pre    TEXT,
  slot          TEXT,
  min_mod_level INTEGER,
  direction     TEXT,
  since_version TEXT,
  confidence    TEXT
) WITHOUT ROWID;
```

### 5.3 交易 / 通货查找域（7 表，原样保留，仅 trade2 `item`→`trade_item` 改名避与脊柱冲突）

trade/通货域的扁平查找字典，有 trade 专属维度（粗类 category、trade 排序、官方 CDN 图标、非物品键），与 solver 领域表同构——保持领域粒度、不并入 item 脊柱（§9.6 修正 3）。item 脊柱经 item_ref 桥接同一物品身份。

- `trade_item`（现 trade2 `item` 表改名）——trade2 搜索列表：category(10 粗类)/type_en/name_en/三语/is_unique/sort。喂 `GameData.modifier.items`。
- `currency`——trade2 通货列表：id/name_en/三语/image(官方 CDN)/sort。喂 `GameData.modifier.currencies` + `currencyImages`。
- `currency_alias`——name_en→cn/tw 显示别名字典（含 modifier 回灌的非物品键）。喂 `GameData.craft.currencyAlias`。
- `currency_effect`——name_en→游戏内用途三语。喂 `GameData.craft.currencyEffects`。
- `league / filter / filter_option`——纯 trade2 API 镜像。

item 脊柱经 `item_ref(source='trade2-item', ext_key=type_en)` 等桥接这些表的物品身份；trade_item/currency 的物品同时进 item 脊柱（供 detail/modifier 挂接），但扁平搜索/查找维度留在本域表。

### 5.4 单行（2 表，原样不动）

`atlas_payload / meta`。meta 增加各域数据版本键随迁移更新。

### 5.5 硬连接链路总览

```
四来源 ext_key ─→ item_ref ─→ item ←─ item_*_detail（base/unique/gem/currency）
                                item ←─ item_currency_effect.item_id
                                item ←─ item_skill_effect.item_id (nullable)
                                item ←─ currency_craft.item_id (nullable，163 行挂通货物品)
item.class_code ─→ item_class ←─ modifier.class_code / item_currency_effect.class_code
modifier_weight.base ⇢ 权重原型标签（非物品，solver 逻辑映射到 class，不入表 FK）
modifier.stat_hash ⇢ modifier_stat.hash（逻辑引用，hash 非唯一）
modifier.family ─→ modifier_family
modifier_tag.key(kind=stat) ⇢ modifier_stat.hash（93 键白名单）
modifier_exclusion.tmpl_key / modifier_weight.tmpl_key ⇢ 归一化模板文本（社区约定，维持现状）
```

## 6. 现表 → 新表 迁移映射

| 现表（行数） | 去向 |
|---|---|
| craft_class (58) | item_class（升格全库主数据） |
| item (3815, trade2) | 物品身份进 item 脊柱（kind=base/unique/gem/currency）+ item_ref；扁平搜索表改名 `trade_item` 保留（见下） |
| item_detail (2450) | item_base_detail + item_ref('poe2db')；重名 NULL 补丁行约定消亡 |
| unique_detail (445) | item(kind=unique) + item_unique_detail |
| currency (748) | 通货身份进 item 脊柱 + item_ref('trade2-currency')；扁平列表表保留（见下） |
| currency_detail (749) | item_currency_detail（poe2db 详情，去 effect_*） |
| currency_effect (181) | 保留为查找域表（§9.6 修正 3），喂 currencyEffects |
| currency_alias (808) | 保留为查找域表（§9.6 修正 3），喂 currencyAlias |
| item (3815, trade2 搜索) | 改名 trade_item 保留（§9.6 修正 3），喂 modifier.items |
| currency (748, trade2) | 保留（§9.6 修正 3），喂 modifier.currencies + currencyImages |
| craft_currency (204) | currency_craft（保留 id 主键 + 全 204 行 + nullable item_id 软连接；solver 单一事实源） |
| fx_gem_detail (963) | item(kind=gem) + item_gem_detail + item_ref('gamefile') |
| fx_skill (667) | item_skill_effect（color 上移 item_gem_detail） |
| craft_essence (884) + craft_socketable (4065) | item_currency_effect（对应精髓/符文/魂核 item 均为 kind=currency） |
| craft_mod (7376) | modifier（stat_id 拆 stat_scope + stat_hash） |
| craft_family_label (18) | modifier_family（全量 497 行，18 行带标签） |
| craft_tag (4338) + stat_tag (5467) | modifier_tag（source 区分，键格式统一） |
| craft_exclusion (102) | modifier_exclusion（改名） |
| craft_weight (7745) | modifier_weight（原样改名，base 为原型标签不加 item FK） |
| stat_group (11) / stat_base (4959) | modifier_stat_group / modifier_stat（改名） |
| league / filter / filter_option / atlas_payload / meta | 原样 |

## 7. 实施计划（三阶段，每阶段独立可验收、可回滚）

**阶段 0（前置）**：备份现库；按既有纪律导出社区快照 `{weights,tags,exclusions}` 单 JSON。

**阶段 1 · 立物品脊柱**：新增 item / item_ref / 各 detail 子表 / currency_craft / item_currency_effect / item_skill_effect；trade_item/currency/currency_alias/currency_effect 保留为查找域表；四条管线写入端做实体对齐（name_en 归一 + 人工别名兜底表）；旧表暂留双写。
→ 验收：check:data 校验 item_ref 悬空=0；行数对账（3815/2450/445/749/963/667/884+4065 全覆盖）；typecheck + vitest 基线全绿。

**阶段 2 · 立词缀脊柱**：craft_mod→modifier（stat 拆列）、家族维度、tag 合并、stat_* 改名；读侧（词缀工坊 / 做装 / 市场）切 item_id / 新表名。
→ 验收：typecheck + vitest 全绿；**craft-mdp 真实量级价格对拍逐位一致**（warstaff states=16412 / transitions / V0 不变，evalMs < 180s）；93 个 tag 白名单键清单落 check:data。

**阶段 3 · 删旧表收口**：modifier_weight 迁移（先备份）；删除旧表与读侧 name_en 软连接代码；datasync 域、meta 版本键、check:data 全部跟改；VACUUM。
→ 验收：全库 grep 旧表名零残留（含 game.db 字节级）；check:data 通过；POT_SHOT 各视图截图核对。

## 8. 风险与代价

- **工程量大头在实体对齐，不在建表**：trade2 type_en 与 poe2db slug 无官方对照，预估数百行需别名兜底 + 人工确认清单。这是全方案最贵的部分。
- **社区快照不可再生**：modifier_weight/exclusion/tag（社区侧）原始列必须原样保留，FK 只做增量标注；一次有损转换即永久丢数据。
- **四条管线 + 读侧 + datasync + check:data 全动**，规模大于 lexicon→modifier 改名手术；按阶段推进、每阶段过验收再进下一阶段。
- solve.ts 对价格/池结构极敏感：阶段 2 的对拍必须带真实量级价格表（见 CLAUDE.md 易踩的坑）。

## 9. 对齐地基探查结论（2026-07-14 实测，决定方案可行性）

### 9.1 跨来源物品身份对齐率（norm = 小写去非字母数字后比对 name_en）

| 方向 | 命中率 | 漏的性质 |
|---|---|---|
| trade2 base → poe2db item_detail | 99.6%（漏 7） | Wombgift/Logbook/Breachstone 等特殊物，poe2db 未收录 |
| trade2 unique(name_en) → unique_detail | 94.1%（漏 45） | poe2db 未收录的暗金 |
| unique_detail → trade2 unique | 99.8%（漏 1） | The Master's Reach |
| trade2 gem → fx_gem_detail | 90.5%（漏 86） | 其中 45 为 Uncut/Level 未切割宝石（合理差集） |
| trade2 currency → currency_detail | 89.7%（漏 77） | 其中 23 为 Reliquary Key/Wombgift/Verisium（合理差集） |

**结论：对齐成立。** 绝大多数「漏」是合理来源差集（某物品只在一个来源出现），不是对齐失败。

### 9.2 item_ref 语义澄清（据探查修订）

`item` 全集 = 各来源 name_en 归一后的**并集**，非「全来源交集」。每个 item 挂它实际出现过的来源；一个只在 trade2 出现的暗金（poe2db 未收录），其 item 行只有一条 `item_ref('trade2-currency')`——这是正常状态，非缺陷。check:data 校验 `item_ref` 无悬空（每个 ext_key 指向存在的 item），**不**要求每个 item 具备全部来源。

### 9.3 trade2 item 表对 unique 的建模（关键，影响 item_ref 写入）

trade2 `item` 表 `is_unique=1` 的行是「一行两名」：`type_en` = 基底名（"Gold Ring"），`name_en` = 暗金名（"Andvarius"）。写入时：
- unique item 的对齐键取 `name_en`（暗金名），落 `item(kind='unique', name_en=暗金名, base_type_en=type_en)`。
- 同一基底名（如 "Two-Stone Ring"）被多个暗金复用，基底本身另有 `item(kind='base')` 行；两者经 `base_type_en` 文本关联（非 FK）。

### 9.4 三套并存分类命名（item_class 需人工映射表）

| 来源 | 形态样例 | 数量 |
|---|---|---|
| craft_class.code（现，显示名） | "Body Armour" / "One Hand Sword" / "Warstaff" | 58 |
| poe2db item_detail.cls（复数下划线） | "Body_Armours" / "One_Hand_Swords" / "Quarterstaves" | 48 |
| trade2 item.category（粗类） | "armour" / "weapon" / "accessory" | ~10 |

三者无法自动推导（"Quarterstaves"→"Warstaff"、"Foci"→"Focus"、"Traps"→"TrapTool"），需人工映射表 `POE2DB_CLS_TO_CLASS`（~48 条）。`item_class` 以 craft_class 58 装备类为主键基准（词缀挂此），**新增** Currency/Gem/Charm/Map Fragment/Vault Key/Jewel 等粗类覆盖非装备物品（craft_class 不含这些）。poe2db 的 currency 子类（Augment/Essence/Omen/Catalysts/Splinter/Stackable_Currency）归 kind='currency'，class_code 走新增粗类，不进 58 装备类。

### 9.5 solver 领域表不物品化（里程碑 A 实测推翻的两处假设）

原设计把 craft_weight/craft_currency 强物品化，里程碑 A 参照实现暴露两处错误，均已在 §5 修正：

1. **craft_weight.base 是权重原型标签，非物品名**：53 个 distinct 值全为 `BODY ARMOUR (DEX)` / `BODY ARMOUR (STR/INT)` / `CHAOS STAFF` / `FIRE WAND` / `RING` 形态，编码 class + 属性(STR/DEX/INT)/元素(Chaos/Fire/Ice/Lightning/Physical) 变体。对齐 item 命中率仅 2.6%（且全为 `RING` 巧合）。故 `modifier_weight` 原样改名，不加 item FK；base→class 由 solver 现有逻辑映射。
2. **craft_currency 是 solver 单一事实源，行粒度 ≠ 物品粒度**：`initCraftCurrencies(rows)` 消费全部 204 行派生 CHAOS_FLOORS/EXALT_FLOORS/OMEN 常量，`omens.ts` 硬校验特定行存在（缺则抛错）。204 行中 41 行为机制条目（`Catalyst (mechanic overview)` / `Essence (tier structure)` / `Well of Souls (Reveal ritual)`），非通货物品。若强制 item_id 主键则丢行、solver 崩、craft-mdp 对拍必挂。故保留独立表 id(TEXT) 主键 + 全 204 行 + nullable item_id 软连接。

**原则**：solver 领域表（currency_craft / modifier_weight / modifier_exclusion / community 侧 modifier_tag）保持领域主键与行结构，与物品/词缀的连接是**增量 nullable 软连接**，不是主键级归并。物品化只作用于真正的物品身份数据（item + detail + modifier + stat）。

### 9.6 修正 3：trade/通货查找表保留不物品化（等价性 oracle 驱动）

里程碑 A 后建等价性对拍 `pipeline/build-item-graph/equiv-check.mjs`（复刻 load.ts 从旧库/新库各组装 GameData 深度对比），确立里程碑 C 验收标尺：**loadGameData(新库) 逐位等于 loadGameData(旧库)**。结果：

- **全 MATCH（零风险切换）**：modifier.statGroups(10)/stats(8054)/filters(56)/leagues(4)；craft.classes(58)/weights/exclusions(39)/tags.byStat(572)/byFamily(700)/familyLabels(18)/craftCurrencies(204)；atlas/meta。含最敏感 8054 行 stats（modifier_tag source='trade2' 过滤重建正确）与 essence/socketable 经 item_currency_effect 反查无损。→ **solver / 词缀工坊 / 交易 stat 搜索从 schema 变更零风险**。
- **缺口全集中在 trade2 物品/通货查找维度**：modifier.items 缺 trade2 粗类 category(10 值)/原始 sort；modifier.currencies/currencyImages 的官方 CDN 图标被 poe2db webp 覆盖 + 顺序错位；currencyAlias 缺 53 键 / currencyEffects 缺 20 键（强绑 item 后机制条目/无 detail 通货丢失）。

**决策（用户拍板）**：这 4 张表本质是 trade/通货域扁平查找字典，与 solver 领域表同构——**保留为查找域表，不并入 item 脊柱**。5 个缺口块随之逐位还原、零风险、零重建逻辑。item 脊柱 + item_ref 仍统一物品身份。代价：表数不降（~26），但重构价值本在 item_ref 脊柱把 detail 层 name_en 软连接升级为真实 item.id FK + item_class 给 modifier 真实 class FK + modifier 目录/细化，非减表。

**表结构调整**：删 item_alias（currency_alias 承担）；item_currency_detail 去 effect_*（currency_effect 承担）；trade2 `item` 改名 `trade_item` 避与脊柱 `item` 冲突；currency/currency_alias/currency_effect 原样保留。

### 9.7 修正 4：detail 表保留 poe2db 目录维度（里程碑 C 读侧核验驱动）

里程碑 C 读侧核验发现 equiv-check **只对拍 GameData（modifier/craft/atlas/meta），从未覆盖 detail 视图读侧**。物品库 `ItemsView` 消费：
- `readItemDetails` 按 poe2db `cls`（base 41 slug + 通货 7 子类 Augment/Essence/Omen/Catalysts/Splinter/Stackable_Currency/Incubators）分组、`slug` 作 React key/Map 键；
- `readUniqueEntries` 按 `grp`（weapon/armour/other/**cultivated**，栽培 48 个）分组。

原 §5 把 item_base_detail/item_unique_detail 极简为仅 tt_*，**丢了 cls/slug/grp/icon** → 通货 7 子类塌缩为 class_code='Currency'、暗金 cultivated 分组消失、slug 键丢失，物品库视图静默损坏（非崩溃，数据缺失，回归难察）。

**决策（方案 A，同修正 1/2/3 原则 + 项目「内容数据无损入 game.db」纪律）**：detail 表**原样保留 poe2db 目录列**（item_base_detail: slug/cls/grp/icon 覆盖全部 poe2db 目录物品含通货；item_unique_detail: grp/base_*/icon），仅加 item_id FK。item_base_detail↔item_currency_detail 经 item_id JOIN 取通货单源 tt（替代旧 name_en JOIN，语义不变）。GameData 不受影响（equiv 仍全 MATCH），新增 detail-equiv 核验 readItemDetails/readUniqueEntries 重建。

**教训**：等价性 oracle 必须覆盖**所有**读侧消费面（GameData + detail 视图 + 物价 + 特效），不能只对拍 GameData。里程碑 C 补 detail-equiv 核验。

## 10. 执行策略修订：库内重组先行验证，再回填上游

设计 §7 三阶段的**目标**不变，但落地手法调整为「参照实现先行」，降低风险：

1. **里程碑 A · 库内重组参照实现**（新增 `pipeline/build-item-graph/`，一次性从现有 game.db 读旧表 → 按映射表+对齐逻辑写新 schema 到临时库）。产出：新表 DDL、三张人工映射表（`POE2DB_CLS_TO_CLASS` / name_en 对齐 / 别名兜底）、对齐报告（人工确认清单）。验收：新库行数对账 + item_ref 零悬空 + 各硬连接链路零悬空。此步零触碰上游抓取管线、零网络、可反复重跑。
2. **里程碑 B · 回填上游管线**：里程碑 A 验证过的映射表与 schema 接入 build-modifier/build-craft/build-items/build-fx-skills 写入端，新库由正规管线产出（替代库内重组脚本）。
3. **里程碑 C · 切读侧 + 删旧表**：src/main/gamedata、src/shared/gamedb、datasync、check:data、各视图切新表名/新 JOIN；删旧表；VACUUM。对应 §7 阶段 2+3 验收（typecheck/vitest/craft-mdp 对拍/POT_SHOT）。

理由：现有 game.db 已含全部数据，库内重组是验证 23 表新 schema + 三张映射正确性的最低风险路径；一旦参照库验收通过，回填上游与切读侧即为机械对照工作。库内重组脚本本身不作最终交付（上游管线重跑会覆盖），仅作参照实现与映射孵化器。

### 10.1 item.kind 微调（探查驱动，2026-07-14）

实测 craft_essence 去重 95 个 name_en 全部命中 currency 表、craft_socketable 去重 287 个命中 281（currency_detail 287）——**精髓/符文/魂核本就是通货物品**。故：

- `item.kind` 由五种收敛为**四种** `base / unique / currency / gem`，去掉 socketable（符文/魂核是 kind='currency' 的 item，非独立种类）。
- `item_currency_effect.kind` 仍保留 `essence / socketable` 区分效果类型，其 `item_id` 干净指向已存在的 currency item（对齐率 ~100%，FK 成立）。
- craft_socketable 4065 行 = 287 个符文物品 × 各装备类效果行；对齐后 287 个符文进 item(kind=currency)，4065 行效果进 item_currency_effect。

### 10.2 各 kind 的对齐键、来源并集与 class_code 归属

| kind | 来源并集（ext_key） | 对齐键 | class_code |
|---|---|---|---|
| base | trade2 item(is_unique=0,非 currency/gem 的 type_en) ∪ poe2db item_detail(grp≠currency 的 slug) | name_en 显示名 | poe2db cls→craft_class（`POE2DB_CLS_TO_CLASS`）；泛类 Jewels/Relics/Tablet/Waystones 按 name 匹配 craft_class code；trade2 独有 base 按 category 粗映射 |
| unique | trade2 item(is_unique=1 的 name_en) ∪ unique_detail(name_en) | name_en 暗金名 | 取其 base_type 对应 base 的 class_code；缺则 unique_detail.grp 粗类 |
| gem | trade2 item(category=gem 的 type_en) ∪ fx_gem_detail(gem_id 去下划线) | name_en 显示名 | 粗类 'Gem' |
| currency | trade2 item(category=currency 的 type_en) ∪ trade2 currency(id) ∪ currency_detail(name_en) ∪ poe2db item_detail(grp=currency 的 slug) | name_en 显示名 | 粗类 'Currency' |

`item_class` = craft_class 58 装备类 + 新增粗类（Gem / Currency / Charm / Map Fragment / Vault Key / Jewel 泛 等，group_code 对应）。未分配 class_code 的物品记入对齐报告，迭代补映射。
