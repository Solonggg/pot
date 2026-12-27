/**
 * game.db 单库 Schema（PRAGMA user_version=7；现行逻辑结构 32 表 + 10 热点二级索引 · 见 doc/architecture/database/design.md）
 * 表定义源自 v4 一次性重建迁移的 NEW_SCHEMA（迁移脚本已随迁移完成删除，过程见
 * doc/archive/designs/20260714-game-db-redesign.md），现以本文件为真相源。
 *
 * 32 表 = 物品脊柱(9) + 词缀与做装(8) + 交易与查找(5) + 异界标记(3) + 热门Build(4) + 天赋树(2) + 单行(1)。
 * 数据管线的各 writer 复用本 schema：build-modifier 首建库执行 SCHEMA_SQL（全 32 表），
 * build-craft/build-items/build-fx-skills/build-atlas-marks/build-passive-tree/build-builds 复用同库 UPSERT 各自域表。
 *
 * 跨 writer 物品脊柱收敛：item.id 由 pipeline/lib/item-id.mjs 的 itemId(kind,name) 确定性 hash 派生，
 * 各 writer 独立算 id 后 INSERT OR IGNORE INTO item——任一 writer / datasync 单域跑都能独立 UPSERT
 * 自己那片脊柱，无需全局重建。
 *
 * v3→v4：词库域 stat_group/stat_base/stat_tag/item → modifier_stat_group/modifier_stat/modifier_tag/trade_item；
 * 做装域 craft_* → modifier/modifier_family/modifier_weight/modifier_exclusion +
 * item_currency_effect（essence+socketable 合并）；新增 item 脊柱 9 表。详见设计 §5。
 *
 * 运行时 modifier.stats 重建：固定块序 [pseudo,explicit,implicit,fractured,crafted,enchant,rune,
 * desecrated,sanctum,skill] 逐前缀 WHERE in_<prefix>=1 ORDER BY sort，id=前缀.hash，rune→augment。
 * author: wangjie
 */

/** 当前数据库 Schema 版本号（PRAGMA user_version），PC/iOS 均据此做热更新兼容性门控。 */
export const SCHEMA_VERSION = 8

// 库头：PRAGMA。meta 单行表在 SINGLE_DDL。
const HEAD_DDL = `
PRAGMA user_version = ${SCHEMA_VERSION};
`

/**
 * 物品脊柱域（9 表）。item_class 为全库物品分类主数据（v5 下沉 is_coarse / craftable / trade_category /
 * bone_part / rare_cap / cls_slug，消除双端 11 处硬编码）；item 为规范物品脊柱（跨来源 name_en 归并，
 * id 稳定 hash）；item_ref 消灭 name_en 软连接；1:1 detail 子表 tt_* 存 tooltip JSON 快照。
 * 各 writer 建库时随 SCHEMA_SQL 创建一次，datasync 单域同步不 DROP（被跨域 FK 引用）。
 */
const ITEM_DDL = `
CREATE TABLE item_class (
  code TEXT PRIMARY KEY, group_code TEXT NOT NULL, sort INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  search_key TEXT,
  is_coarse INTEGER NOT NULL DEFAULT 0,
  craftable INTEGER NOT NULL DEFAULT 1,
  trade_category TEXT,
  bone_part TEXT,
  rare_cap INTEGER,
  cls_slug TEXT
) WITHOUT ROWID;

CREATE TABLE item (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('base','unique','currency','gem','socketable')),
  class_code TEXT NOT NULL REFERENCES item_class(code),
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  base_type_en TEXT, base_type_cn TEXT, base_type_tw TEXT,
  icon TEXT, sort INTEGER NOT NULL,
  -- trade2 官方镜像列（原 currency 表并入；datasync 词库域按「清列→回灌」对账维护）：
  -- market_id=官方交易 API 通货标识；market_sort=官方通货排序；market_image=官方 CDN 图标相对路径；
  -- market_name_cn/tw=trade2 官方译名（与 poe2db 系 name_cn/tw 是两套并存的官方译名体系，不可互相覆盖）
  market_id TEXT,
  market_sort INTEGER,
  market_name_cn TEXT, market_name_tw TEXT,
  market_image TEXT,
  -- 搜索串：三语名、繁简互转写法与拼音首字母，「|」连接（pipeline/lib/search-key.mjs 生成，只供搜索不显示）
  search_key TEXT,
  UNIQUE (kind, name_en)
);

CREATE TABLE item_ref (
  source TEXT NOT NULL, ext_key TEXT NOT NULL,
  item_id INTEGER NOT NULL REFERENCES item(id),
  PRIMARY KEY (source, ext_key)
) WITHOUT ROWID;

-- 修正 4（设计 §9.7）：detail 表原样保留 poe2db 目录维度（slug/cls/grp/icon），物品库 ItemsView
-- 按 cls 分组、slug 作键、grp 分暗金。item_base_detail 覆盖全部 poe2db 目录物品（base+通货，含旧
-- item_detail grp='currency' 行），通货行 tt_* 可空，读侧 JOIN item_currency_detail 取单源 tt。
CREATE TABLE item_base_detail (
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  slug TEXT NOT NULL, cls TEXT NOT NULL, grp TEXT NOT NULL, icon TEXT,
  tt_en TEXT, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_unique_detail (
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  grp TEXT NOT NULL, base_en TEXT, base_cn TEXT, base_tw TEXT, icon TEXT,
  tt_en TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_gem_detail (
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  attr TEXT NOT NULL DEFAULT 'none', gem_kind TEXT NOT NULL DEFAULT 'active',
  color TEXT, hover_bg TEXT,
  tt_en TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_currency_detail (
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  stack_max INTEGER, variant TEXT,
  tt_en TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT,
  category_en TEXT, category_cn TEXT, category_tw TEXT
);
CREATE TABLE item_currency_effect (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES item(id),
  class_code TEXT NOT NULL REFERENCES item_class(code),
  kind TEXT NOT NULL CHECK (kind IN ('essence','socketable')),
  gen TEXT CHECK (gen IN ('prefix','suffix')),
  is_perfect INTEGER NOT NULL DEFAULT 0, removes INTEGER NOT NULL DEFAULT 0,
  stat_id TEXT, text_en TEXT NOT NULL, text_cn TEXT, text_tw TEXT,
  search_key TEXT
);

CREATE TABLE item_skill_effect (
  dir TEXT PRIMARY KEY,
  item_id INTEGER REFERENCES item(id),
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  common INTEGER NOT NULL DEFAULT 0, icon TEXT
) WITHOUT ROWID;
`

/** 词缀 stat 目录域（modifier_stat_group / modifier_stat）——modifier writer 拥有，datasync modifier 域 DROP 重建。 */
const STAT_DDL = `
CREATE TABLE modifier_stat_group (
  id TEXT PRIMARY KEY, sort INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE modifier_stat (
  hash TEXT NOT NULL, text_en TEXT NOT NULL,
  translated INTEGER NOT NULL CHECK (translated IN (0,1)),
  text_cn TEXT, text_tw TEXT, sort INTEGER NOT NULL,
  in_pseudo INTEGER NOT NULL DEFAULT 0, in_explicit INTEGER NOT NULL DEFAULT 0,
  in_implicit INTEGER NOT NULL DEFAULT 0, in_fractured INTEGER NOT NULL DEFAULT 0,
  in_crafted INTEGER NOT NULL DEFAULT 0, in_enchant INTEGER NOT NULL DEFAULT 0,
  in_rune INTEGER NOT NULL DEFAULT 0, in_desecrated INTEGER NOT NULL DEFAULT 0,
  in_sanctum INTEGER NOT NULL DEFAULT 0, in_skill INTEGER NOT NULL DEFAULT 0,
  search_key TEXT,
  PRIMARY KEY (hash, text_en, translated)
) WITHOUT ROWID;
`

/**
 * modifier_tag（trade2 stat_tag + poe2db craft tag 合并，source 区分）——两 writer 共写、
 * 各自只清自己 source 的行（datasync 不整表 DROP，避免丢另一 source）。故独立于 STAT_DDL/CRAFT_DDL。
 * poe2db 侧由 craft-scrape 聚合词缀页逐条 fossil_no 产出（v5：原社区快照 source='community' 换源退役）。
 */
const MODIFIER_TAG_DDL = `
CREATE TABLE modifier_tag (
  kind TEXT NOT NULL CHECK (kind IN ('stat','family')),
  key TEXT NOT NULL, tag TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('trade2','poe2db')),
  PRIMARY KEY (kind, key, tag, source)
) WITHOUT ROWID;
`

/** 做装 solver 域（modifier_family / modifier / modifier_exclusion / modifier_weight）——craft writer 拥有。 */
const CRAFT_SOLVER_DDL = `
CREATE TABLE modifier_family (
  family TEXT PRIMARY KEY, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

-- 词缀池：poe2db 类别页上的池名与三语标题（normal/desecrated/corrupted 之外的池只进词缀库，不接做装模拟）
CREATE TABLE modifier_pool (
  pool TEXT PRIMARY KEY, sort INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE modifier (
  id INTEGER PRIMARY KEY,
  class_code TEXT NOT NULL REFERENCES item_class(code),
  -- 池名见 modifier_pool；normal/desecrated/corrupted 三池参与做装模拟
  pool TEXT NOT NULL,
  gen TEXT NOT NULL CHECK (gen IN ('prefix','suffix','implicit')),
  family TEXT NOT NULL REFERENCES modifier_family(family),
  name TEXT NOT NULL, tier INTEGER NOT NULL, ilvl INTEGER NOT NULL, weight INTEGER NOT NULL,
  stat_scope TEXT, stat_hash TEXT,
  text_en TEXT NOT NULL, text_cn TEXT, text_tw TEXT,
  search_key TEXT,
  -- 1：数值是固定值（上下限相同的范围，poe2db 直接写成数字，如「+3 to Level of all Minion Skills」）
  fixed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE modifier_exclusion (
  group_no INTEGER NOT NULL, tmpl_key TEXT NOT NULL,
  PRIMARY KEY (group_no, tmpl_key)
) WITHOUT ROWID;

CREATE TABLE modifier_weight (
  base TEXT NOT NULL, gen TEXT NOT NULL, tmpl_key TEXT NOT NULL,
  tier INTEGER NOT NULL, weight INTEGER NOT NULL,
  PRIMARY KEY (base, gen, tmpl_key, tier)
) WITHOUT ROWID;
`

/**
 * 交易 / 市场查找域——modifier writer 拥有，datasync 词库域 DROP 重建（item 脊柱例外：只清 market_* 列回灌）。
 * v5 物品中心化：原 currency 表并入 item（market_* 列）；原 currency_alias 拆为 item.market_name_cn/tw
 * （在库物品的 trade2 官方译名）+ item_term（无宿主物品的泛称/站点名字典）；
 * 通货游戏内表述由 item_currency_detail.tt JSON 的 mod 行派生（原 currency_effect 表删除）。
 * trade_item = trade2 items 端点镜像（类型/基底名录，喂搜索建议），保留独立表。
 */
const TRADE_DDL = `
CREATE TABLE trade_item (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL, is_unique INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL,
  type_en TEXT NOT NULL, type_cn TEXT, type_tw TEXT,
  name_en TEXT, name_cn TEXT, name_tw TEXT
);
CREATE TABLE item_term (
  term_en TEXT PRIMARY KEY, term_cn TEXT, term_tw TEXT,
  -- local=本地词典（泛称/习惯译名，如 Catalyst=催化剂）；poe2scout=物价站差异名（如 Abyss Precursor Tablet）
  source TEXT NOT NULL CHECK (source IN ('local', 'poe2scout'))
) WITHOUT ROWID;
CREATE TABLE market_filter (
  group_id TEXT NOT NULL, id TEXT NOT NULL, sort INTEGER NOT NULL,
  name_en TEXT, name_cn TEXT, name_tw TEXT,
  PRIMARY KEY (group_id, id)
) WITHOUT ROWID;
CREATE TABLE market_filter_option (
  group_id TEXT NOT NULL, filter_id TEXT NOT NULL, option_id TEXT, sort INTEGER NOT NULL,
  name_en TEXT, name_cn TEXT, name_tw TEXT,
  FOREIGN KEY (group_id, filter_id) REFERENCES market_filter(group_id, id)
);
CREATE TABLE league (
  id TEXT PRIMARY KEY, realm TEXT NOT NULL, sort INTEGER NOT NULL, text TEXT NOT NULL
) WITHOUT ROWID;
`

/**
 * 异界标记域（build-atlas-marks 从解包的游戏文件生成，重建时复用，禁止内联复制）。
 * atlas_mark_affix：可标记词缀池，按 对象（waystone/tablet）+ 标记用 stat 聚合各阶；preset/preset_min 为 Pot 预设。
 * range_min/range_max 为 stat 原始值；value_handlers 为描述规则里作用在该 stat 上的数值处理器原文（空格分隔，如 negate、
 * divide_by_one_hundred），value_scale 由它换算为「原始值 ÷ 显示值」（negate 为 -1、divide_by_one_hundred 为 100、
 * milliseconds_to_seconds 为 1000）；界面显示与 preset_min 均用显示值。
 * expedition_rumour：探险日志岛屿传言 ↔ 地图（以区域 Id 为键），grade/alias_cn 为社区评级与国服译名。
 * atlas_map：异界地图页可标记的地图（以区域 Id 为键），三语地图名与游戏表内顺序。收异界生成池（endgamemaplocations）里的
 * 普通地图、异界塔、传奇地图和隐藏地图；藏身处、商人营地、任务区域、城塞、玩法枢纽和探险日志岛屿不收。
 */
export const ATLAS_MARKS_DDL = `
CREATE TABLE atlas_mark_affix (
  target TEXT NOT NULL CHECK(target IN ('waystone','tablet')),
  stat_id TEXT NOT NULL,
  kinds TEXT NOT NULL,
  gen TEXT NOT NULL CHECK(gen IN ('prefix','suffix')),
  mod_ids TEXT NOT NULL,
  range_min INTEGER, range_max INTEGER,
  value_handlers TEXT NOT NULL DEFAULT '',
  value_scale INTEGER NOT NULL DEFAULT 1,
  text_en TEXT NOT NULL, text_tw TEXT NOT NULL, text_cn TEXT NOT NULL,
  preset INTEGER NOT NULL DEFAULT 0, preset_min INTEGER,
  sort INTEGER NOT NULL,
  PRIMARY KEY (target, stat_id)
) WITHOUT ROWID;
CREATE TABLE expedition_rumour (
  area_id TEXT PRIMARY KEY,
  rumour_en TEXT NOT NULL, rumour_tw TEXT NOT NULL, rumour_cn TEXT NOT NULL,
  map_en TEXT NOT NULL, map_tw TEXT NOT NULL, map_cn TEXT NOT NULL,
  alias_cn TEXT NOT NULL, grade TEXT NOT NULL, sort INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE atlas_map (
  area_id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL, name_tw TEXT NOT NULL, name_cn TEXT NOT NULL,
  sort INTEGER NOT NULL
) WITHOUT ROWID;
`

/** 异界标记域表名（build-atlas-marks 先 DROP 再重建）。 */
export const ATLAS_MARKS_TABLES = ['atlas_mark_affix', 'expedition_rumour', 'atlas_map']

/**
 * 异界导航域（PoE2 1.0 征服者招募兵种 + 玩家藏身处奖励三语词典，build-atlas-nav 从游戏文件生成）。
 * conquerors_troop：全部征服者兵种（含普通 / 老兵 / 精英三档、阵营、战力、标签、三语 search_key 与 PoE2DB 详情）。
 * conquerors_recruit：异界招募据点行索引（0..111）→ 兵种行号 + 金币招募费，对应运行时 AtlasPanelNode 招募索引。
 * hideout_reward：玩家藏身处奖励（1,290 行：id、三语显示名、是否稀缺 Scarce、默认高价值分档 t0/t1、search_key）。
 */
export const ATLAS_NAV_DDL = `
CREATE TABLE conquerors_troop (
  row_idx INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  faction_id TEXT NOT NULL,
  faction_en TEXT NOT NULL,
  faction_tw TEXT NOT NULL,
  faction_cn TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_tw TEXT NOT NULL,
  name_cn TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('basic','veteran','elite')),
  power INTEGER NOT NULL,
  tags_json TEXT NOT NULL,
  search_key TEXT NOT NULL,
  detail_json TEXT
) WITHOUT ROWID;

CREATE TABLE conquerors_recruit (
  row_idx INTEGER PRIMARY KEY,
  troop_row INTEGER NOT NULL REFERENCES conquerors_troop(row_idx),
  cost INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE hideout_reward (
  row_idx INTEGER PRIMARY KEY,
  id TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_tw TEXT NOT NULL,
  name_cn TEXT NOT NULL,
  scarce INTEGER NOT NULL DEFAULT 0 CHECK (scarce IN (0, 1)),
  default_tier TEXT CHECK (default_tier IN ('t0', 't1')),
  search_key TEXT NOT NULL
) WITHOUT ROWID;
`

/** 异界导航域表名（子表在前，FK 开启下先 DROP 再重建）。 */
export const ATLAS_NAV_TABLES = ['conquerors_recruit', 'conquerors_troop', 'hideout_reward']

/**
 * 热门 Build 域（Schema v6 新增 4 表；build-builds 从源码数据构建，支持 Standard 常驻原型 + Season 赛季验证双轨与开荒/后期双阶段）。
 * build_archetype：跨赛季复用的流派原型母版（机制、避坑地图词缀、过滤器底材提示）。
 * build_entry：具体 Standard / Season 条目（归属原型、衔接方式、四维评级、poe.ninja 天梯统计、本季 Patch Delta）。
 * build_stage：单 BD 的多阶段配置（leveling / starter / endgame_budget / endgame_bis），技能组强引用 item(id)。
 * build_slot_item：阶段装备槽位，暗金强引用 item(id) 对接实时物价，黄装引用 item_class(code) + craft_targets_json 对接模拟做装。
 */
export const BUILDS_DDL = `
CREATE TABLE build_archetype (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_cn TEXT NOT NULL,
  name_tw TEXT NOT NULL,
  class_code TEXT NOT NULL,
  ascendancy_en TEXT NOT NULL,
  ascendancy_cn TEXT NOT NULL,
  ascendancy_tw TEXT NOT NULL,
  main_skill_id INTEGER REFERENCES item(id),
  playstyle_tags TEXT NOT NULL,
  damage_types TEXT NOT NULL,
  defence_layers TEXT NOT NULL,
  summary_en TEXT NOT NULL,
  summary_cn TEXT NOT NULL,
  summary_tw TEXT NOT NULL,
  mechanics_json TEXT NOT NULL,
  avoid_map_mods_json TEXT NOT NULL,
  filter_hints_json TEXT NOT NULL,
  introduced_version TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  search_key TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE build_entry (
  id TEXT PRIMARY KEY,
  archetype_id TEXT NOT NULL REFERENCES build_archetype(id) ON DELETE CASCADE,
  track TEXT NOT NULL CHECK (track IN ('standard', 'season')),
  league_id TEXT,
  game_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'needs_update', 'archived')),
  stage_scope TEXT NOT NULL CHECK (stage_scope IN ('starter', 'endgame', 'both')),
  transition_type TEXT NOT NULL CHECK (transition_type IN ('direct', 'pivot', 'endgame_only')),
  title_en TEXT,
  title_cn TEXT,
  title_tw TEXT,
  main_skill_id INTEGER REFERENCES item(id),
  ratings_json TEXT NOT NULL,
  ninja_stats_json TEXT,
  patch_delta_json TEXT,
  transition_note_en TEXT,
  transition_note_cn TEXT,
  transition_note_tw TEXT,
  pob_code TEXT,
  ingame_build_json TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  search_key TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE build_stage (
  id TEXT PRIMARY KEY,
  build_id TEXT NOT NULL REFERENCES build_entry(id) ON DELETE CASCADE,
  stage_key TEXT NOT NULL CHECK (stage_key IN ('leveling', 'starter', 'endgame_budget', 'endgame_bis')),
  sort INTEGER NOT NULL DEFAULT 0,
  title_en TEXT NOT NULL,
  title_cn TEXT NOT NULL,
  title_tw TEXT NOT NULL,
  level_range TEXT NOT NULL,
  ascendancy_order_json TEXT NOT NULL,
  keystones_json TEXT NOT NULL,
  skill_groups_json TEXT NOT NULL,
  regex_preset_json TEXT,
  passive_nodes_json TEXT,
  ascendancy_nodes_json TEXT,
  passive_meta_json TEXT,
  notes_en TEXT NOT NULL,
  notes_cn TEXT NOT NULL,
  notes_tw TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE build_slot_item (
  id TEXT PRIMARY KEY,
  stage_id TEXT NOT NULL REFERENCES build_stage(id) ON DELETE CASCADE,
  sort INTEGER NOT NULL DEFAULT 0,
  slot TEXT NOT NULL CHECK (slot IN ('weapon1','offhand','weapon2','offhand2','helm','body','gloves','boots','amulet','ring1','ring2','belt','jewel','flask')),
  item_kind TEXT NOT NULL CHECK (item_kind IN ('unique', 'rare_craft')),
  item_id INTEGER REFERENCES item(id),
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  base_code TEXT REFERENCES item_class(code),
  armour_cat TEXT,
  item_level INTEGER,
  craft_targets_json TEXT,
  note_en TEXT,
  note_cn TEXT,
  note_tw TEXT
) WITHOUT ROWID;
`

/** 热门 Build 域表名（子表在前、父表殿后，FK 开启下先 DROP 再重建不违约）。 */
export const BUILDS_TABLES = ['build_slot_item', 'build_stage', 'build_entry', 'build_archetype']

/**
 * 官方天赋树域（Schema v7 新增 2 表，v8 补齐官方节点图标、Mastery 簇心纹章与弧形轨道圆心坐标）。
 * passive_node：全树 5,400+ 节点（含主树、27 升华子图、Mastery 簇心纹章、基石/核心大点/珠宝孔、三语名称/词条、960 项涂油配方、官方图标键）。
 * passive_edge：去重无向拓扑边（a < b，不含 mastery 装饰边），弯曲轨道连线自带官方精确圆心 (arc_cx, arc_cy)。
 */
export const PASSIVE_TREE_DDL = `
CREATE TABLE passive_node (
  skill INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('small','notable','keystone','jewel','class_start','asc_start','asc_small','asc_notable','mastery')),
  ascendancy_id TEXT,
  ascendancy_name TEXT,
  x REAL NOT NULL,
  y REAL NOT NULL,
  icon TEXT,
  is_blighted INTEGER NOT NULL DEFAULT 0,
  linked_skills_json TEXT,
  name_en TEXT NOT NULL,
  name_cn TEXT NOT NULL,
  name_tw TEXT NOT NULL,
  stats_en TEXT NOT NULL,
  stats_cn TEXT NOT NULL,
  stats_tw TEXT NOT NULL,
  recipe_json TEXT,
  search_key TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE passive_edge (
  a INTEGER NOT NULL REFERENCES passive_node(skill),
  b INTEGER NOT NULL REFERENCES passive_node(skill),
  arc_cx REAL,
  arc_cy REAL,
  PRIMARY KEY (a, b)
) WITHOUT ROWID;
`

/** 天赋树域表名（子表在前，FK 开启下先 DROP 再重建）。 */
export const PASSIVE_TREE_TABLES = ['passive_edge', 'passive_node']

/** 单行域（meta）。 */
const SINGLE_DDL = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`

/** 查询热路径二级索引（消除 Desktop/iOS 对 modifier / item_ref / item_currency_effect / modifier_tag / build_* 的全表扫描）。 */
export const INDEX_DDL = `
CREATE INDEX IF NOT EXISTS idx_item_ref_item_id ON item_ref(item_id, source);
CREATE INDEX IF NOT EXISTS idx_modifier_class_pool ON modifier(class_code, pool);
CREATE INDEX IF NOT EXISTS idx_modifier_stat_hash ON modifier(stat_hash);
CREATE INDEX IF NOT EXISTS idx_currency_effect_class ON item_currency_effect(class_code);
CREATE INDEX IF NOT EXISTS idx_modifier_tag_source ON modifier_tag(source, kind, key);
CREATE INDEX IF NOT EXISTS idx_build_entry_track ON build_entry(track, sort);
CREATE INDEX IF NOT EXISTS idx_build_stage_build ON build_stage(build_id, sort);
CREATE INDEX IF NOT EXISTS idx_build_slot_stage ON build_slot_item(stage_id, sort);
CREATE INDEX IF NOT EXISTS idx_passive_node_asc ON passive_node(ascendancy_id);
CREATE INDEX IF NOT EXISTS idx_passive_node_kind ON passive_node(kind);
`

/**
 * 词库域 DDL（datasync modifier 域先 DROP MODIFIER_TABLES 再重建这些表用）：stat 目录 + 交易/通货查找。
 * modifier_tag 与 item 脊柱不在此（跨 source/跨域共享，datasync 不整表 DROP）。与 SCHEMA_SQL 同一字符串来源，零漂移。
 */
export const MODIFIER_DDL = STAT_DDL + TRADE_DDL

/** 单库 Schema v8 全量 DDL（库头 + 物品脊柱 + stat + tag + solver + trade + 异界 + 异界导航 + 热门Build + 天赋树 + 单行 + 二级索引）。build-modifier 首建库执行。 */
export const SCHEMA_SQL =
  HEAD_DDL + ITEM_DDL + STAT_DDL + MODIFIER_TAG_DDL + CRAFT_SOLVER_DDL + TRADE_DDL + ATLAS_MARKS_DDL + ATLAS_NAV_DDL + BUILDS_DDL + PASSIVE_TREE_DDL + SINGLE_DDL + INDEX_DDL

/**
 * 词库域表名（datasync modifier 同步先 DROP 再重建；子表在前、父表殿后，FK 开启下删除不违约）。
 * 不含 modifier_tag（source 区分，只删 trade2 行）与 item 脊柱（跨域 FK 引用，不 DROP）。
 */
export const MODIFIER_TABLES = [
  'market_filter_option', 'market_filter', 'modifier_stat', 'modifier_stat_group',
  'trade_item', 'item_term', 'league'
]

/**
 * stat 前缀固定块序（官方 stats 数组连续块顺序，已实证 sort 区间互不交叠）。
 * 前缀 → 组 label 映射除 rune→augment 外恒等。
 */
export const STAT_PREFIX_ORDER = [
  'pseudo', 'explicit', 'implicit', 'fractured', 'crafted',
  'enchant', 'rune', 'desecrated', 'sanctum', 'skill'
]
/** 前缀 → 组 id（仅 rune→augment，其余恒等） */
export const PREFIX_GROUP = { rune: 'augment' }
const IN_COL = (p) => 'in_' + p

/**
 * v4 stat 有序流 SQL：按固定块序逐前缀 UNION ALL，每段 WHERE in_<prefix>=1 ORDER BY sort。
 * 表名 modifier_stat（原 stat_base）。输出列：id(前缀.hash)、group_id、text_en、text_tw、text_cn、hash、translated。
 * @returns {string} 完整 SELECT SQL
 */
export function statStreamSql() {
  const parts = STAT_PREFIX_ORDER.map((p, i) => {
    const gid = PREFIX_GROUP[p] ?? p
    return `SELECT ${i} AS block_no, sort,
      '${p}' || '.' || hash AS id, '${gid}' AS group_id,
      text_en, text_tw, text_cn, hash, translated
    FROM modifier_stat WHERE ${IN_COL(p)} = 1`
  })
  return parts.join('\nUNION ALL\n') + '\nORDER BY block_no, sort'
}

/**
 * 做装域 writer 清空表名（build-craft 事务内先清空再重写，避免残留）。
 * 均为 craft writer 独占且无跨域 FK 被引用的表；子表在前、父表殿后（modifier→modifier_family），FK 开启下删除不违约。
 * item_class（跨域共享）与 modifier_tag（source 区分）不在此，由 writeCraftDb 内以 INSERT OR IGNORE /
 * DELETE WHERE source='poe2db' 单独处理。做装通货机制参数（原 currency_craft 表）已代码化为
 * craft-solver catalog/omens 常量，不再入库。
 */
export const CRAFT_TABLES = [
  'modifier', 'item_currency_effect',
  'modifier_exclusion', 'modifier_weight', 'modifier_family', 'modifier_pool'
]
