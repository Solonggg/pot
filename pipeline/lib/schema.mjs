/**
 * game.db 单库 Schema v3（词缀 stat 归属布尔字段化 · 设计 §9）
 * 词库域 + 做装域全部表、索引、CHECK、WITHOUT ROWID、PRAGMA user_version=3。
 * build-modifier 首次建库时执行 SCHEMA_SQL（含词库域）；build-craft 复用同库写做装域。
 *
 * v2→v3：前缀归属不再按行存（旧 stat_group_map 8054 行删除），改为 stat_base 上的
 * 10 个 in_<prefix> 布尔列。同一 (hash,text_en,translated) 词缀被多前缀归属时合并为一行，
 * 命中的前缀各置对应 in_* = 1。三语文本仍按核心 hash 只存一份（4959 行）；
 * stat_tag 挂 hash（跨前缀一致已实证）。craft_mod.stat_id 等保持完整前缀 id 软引用不变。
 *
 * 运行时 modifier.stats 重建：固定块序 [pseudo,explicit,implicit,fractured,crafted,enchant,
 * rune,desecrated,sanctum,skill] 逐前缀 WHERE in_<prefix>=1 ORDER BY sort，id=前缀.hash，
 * 组 label 经 rune→augment 映射（其余恒等）。7 个策展序组（implicit/fractured/crafted/
 * enchant/rune/desecrated/sanctum）组内排列由官方策展序变为首次出现序（sort）——
 * 只影响搜索建议同分并列项顺序，无语义（设计 §9 已定案偏离，见验收核验脚本）。
 *
 * 与设计 §9 DDL 一致的必要维度：stat_base 主键含 translated 0/1——官方源同一 (hash,text_en)
 * 同时存在"有译文"与"无译文(NULL)"两种变体，PK (hash,text_en) 会丢行；加 translated 后行数恰 4959。
 * author: wangjie
 */

// 库头（PRAGMA + 跨域共享 meta 表）。运行时 modifier 域重建不触 meta（做装/异界域共用）。
const HEAD_DDL = `
PRAGMA user_version = 3;

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`

/**
 * 词库域 DDL（官方 trade2 数据 11 张表，不含共享 meta）。
 * 单独导出供运行时应用内同步（datasync modifier 域）先 DROP 再重建这些表用——
 * 与 SCHEMA_SQL 同一字符串来源，零漂移。
 */
export const MODIFIER_DDL = `
-- ============ 词库域（官方 trade2 数据） ============
CREATE TABLE stat_group (
  id      TEXT PRIMARY KEY,
  sort    INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

-- 词缀本体：三语只存一份；前缀归属为布尔列（v3，见文件头注）。
-- translated 维度：同一 (hash,text_en) 存在有译文/无译文两种变体，入主键保 4959 行不丢。
CREATE TABLE stat_base (
  hash       TEXT NOT NULL,          -- 去前缀核心 id（stat_363924732 / pseudo_total_…）
  text_en    TEXT NOT NULL,
  translated INTEGER NOT NULL CHECK (translated IN (0,1)),
  text_cn    TEXT, text_tw TEXT,     -- translated=0 时恒为 NULL
  sort       INTEGER NOT NULL,       -- 首次出现的官方序（组内重建序）
  in_pseudo     INTEGER NOT NULL DEFAULT 0,   -- 伪属性
  in_explicit   INTEGER NOT NULL DEFAULT 0,   -- 随机词缀
  in_implicit   INTEGER NOT NULL DEFAULT 0,   -- 固定词缀
  in_fractured  INTEGER NOT NULL DEFAULT 0,   -- 可破裂
  in_crafted    INTEGER NOT NULL DEFAULT 0,   -- 可工艺
  in_enchant    INTEGER NOT NULL DEFAULT 0,   -- 附魔
  in_rune       INTEGER NOT NULL DEFAULT 0,   -- 符文（组 label=augment）
  in_desecrated INTEGER NOT NULL DEFAULT 0,
  in_sanctum    INTEGER NOT NULL DEFAULT 0,
  in_skill      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hash, text_en, translated)
) WITHOUT ROWID;

-- stat_tag 改挂核心 hash（跨前缀一致已实证）
CREATE TABLE stat_tag (
  hash TEXT NOT NULL,
  tag  TEXT NOT NULL,
  PRIMARY KEY (hash, tag)
) WITHOUT ROWID;
CREATE INDEX idx_stat_tag_tag ON stat_tag(tag);

CREATE TABLE item (
  id        INTEGER PRIMARY KEY,
  category  TEXT NOT NULL,
  is_unique INTEGER NOT NULL DEFAULT 0,
  sort      INTEGER NOT NULL,
  type_en   TEXT NOT NULL, type_cn TEXT, type_tw TEXT,
  name_en   TEXT, name_cn TEXT, name_tw TEXT
);
CREATE INDEX idx_item_category ON item(category);

CREATE TABLE currency (
  id      TEXT PRIMARY KEY,
  sort    INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  image   TEXT
) WITHOUT ROWID;

CREATE TABLE currency_alias (
  name_en TEXT PRIMARY KEY,
  name_cn TEXT, name_tw TEXT,
  source  TEXT NOT NULL
) WITHOUT ROWID;

-- 通货游戏内表述（poe2db/poe2wiki 官方 tooltip 原文，三语）
-- 来源：pipeline/build-craft/data/craft-currency 六文件的 poe2db_effect_en/cn/tw；无 effect 的条目不入表
CREATE TABLE currency_effect (
  name_en   TEXT PRIMARY KEY,
  effect_en TEXT,
  effect_cn TEXT,
  effect_tw TEXT,
  source    TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE filter (
  group_id TEXT NOT NULL,
  id       TEXT NOT NULL,
  sort     INTEGER NOT NULL,
  name_en  TEXT, name_cn TEXT, name_tw TEXT,
  PRIMARY KEY (group_id, id)
) WITHOUT ROWID;

CREATE TABLE filter_option (
  group_id  TEXT NOT NULL,
  filter_id TEXT NOT NULL,
  option_id TEXT,
  sort      INTEGER NOT NULL,
  name_en   TEXT, name_cn TEXT, name_tw TEXT,
  FOREIGN KEY (group_id, filter_id) REFERENCES filter(group_id, id)
);
CREATE INDEX idx_filter_option ON filter_option(group_id, filter_id);

CREATE TABLE league (
  id    TEXT PRIMARY KEY,
  realm TEXT NOT NULL,
  sort  INTEGER NOT NULL,
  text  TEXT NOT NULL
) WITHOUT ROWID;
`

// 做装域 DDL（poe2db + 社区数据）。
const CRAFT_DDL = `
-- ============ 做装域（poe2db + 社区数据） ============
CREATE TABLE craft_class (
  code       TEXT PRIMARY KEY,
  group_code TEXT NOT NULL,
  sort       INTEGER NOT NULL,
  name_en    TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE craft_mod (
  id         INTEGER PRIMARY KEY,
  class_code TEXT NOT NULL REFERENCES craft_class(code),
  pool       TEXT NOT NULL CHECK (pool IN ('normal','desecrated','corrupted')),
  gen        TEXT NOT NULL CHECK (gen IN ('prefix','suffix','implicit')),
  family     TEXT NOT NULL,
  name       TEXT NOT NULL,
  tier       INTEGER NOT NULL,
  ilvl       INTEGER NOT NULL,
  weight     INTEGER NOT NULL,
  stat_id    TEXT,
  text_en    TEXT NOT NULL,
  text_cn    TEXT, text_tw TEXT
);
CREATE INDEX idx_craft_mod_class ON craft_mod(class_code, pool, gen);
CREATE INDEX idx_craft_mod_family ON craft_mod(class_code, family);

CREATE TABLE craft_essence (
  id          INTEGER PRIMARY KEY,
  class_code  TEXT NOT NULL REFERENCES craft_class(code),
  gen         TEXT NOT NULL CHECK (gen IN ('prefix','suffix')),
  name_en     TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  is_perfect  INTEGER NOT NULL DEFAULT 0,
  removes     INTEGER NOT NULL DEFAULT 0,
  stat_id     TEXT,
  text_en     TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);
CREATE INDEX idx_craft_essence ON craft_essence(class_code);

CREATE TABLE craft_socketable (
  id         INTEGER PRIMARY KEY,
  class_code TEXT NOT NULL REFERENCES craft_class(code),
  name_en    TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  stat_id    TEXT,
  text_en    TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);
CREATE INDEX idx_craft_socketable ON craft_socketable(class_code);

CREATE TABLE craft_family_label (
  family  TEXT PRIMARY KEY,
  name_cn TEXT NOT NULL, name_tw TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE craft_weight (
  base     TEXT NOT NULL,
  gen      TEXT NOT NULL,
  tmpl_key TEXT NOT NULL,
  tier     INTEGER NOT NULL,
  weight   INTEGER NOT NULL,
  PRIMARY KEY (base, gen, tmpl_key, tier)
) WITHOUT ROWID;

CREATE TABLE craft_exclusion (
  group_no INTEGER NOT NULL,
  tmpl_key TEXT NOT NULL,
  PRIMARY KEY (group_no, tmpl_key)
) WITHOUT ROWID;
CREATE INDEX idx_excl_key ON craft_exclusion(tmpl_key);

CREATE TABLE craft_tag (
  kind TEXT NOT NULL CHECK (kind IN ('stat','family')),
  key  TEXT NOT NULL,
  tag  TEXT NOT NULL,
  PRIMARY KEY (kind, key, tag)
) WITHOUT ROWID;
`

/**
 * 单库 Schema v3 全量 DDL（库头 + 词库域 + 做装域）。build-modifier 首建库执行；
 * 由 HEAD_DDL + MODIFIER_DDL + CRAFT_DDL 拼接，与拆分前逐字符一致（零漂移）。
 */
export const SCHEMA_SQL = HEAD_DDL + MODIFIER_DDL + CRAFT_DDL

/** 词库域表名（运行时同步先 DROP 再重建；子表在前、父表殿后，FK 开启下删除不违约）。 */
export const MODIFIER_TABLES = [
  'filter_option', 'filter', 'stat_tag', 'stat_base', 'stat_group',
  'item', 'currency', 'currency_alias', 'currency_effect', 'league'
]

/**
 * stat 前缀固定块序（官方 stats 数组连续块顺序，已实证 sort 区间互不交叠）。
 * 前缀 → 组 label 映射除 rune→augment 外恒等。v3 重建 modifier.stats 与管线 en→id/模板
 * 关联流均按此块序逐前缀 WHERE in_<prefix>=1 ORDER BY sort 拼接，三方一致。
 */
export const STAT_PREFIX_ORDER = [
  'pseudo', 'explicit', 'implicit', 'fractured', 'crafted',
  'enchant', 'rune', 'desecrated', 'sanctum', 'skill'
]
/** 前缀 → 组 id（仅 rune→augment，其余恒等） */
export const PREFIX_GROUP = { rune: 'augment' }
const IN_COL = (p) => 'in_' + p

/**
 * v3 stat 有序流 SQL：按固定块序逐前缀 UNION ALL，每段 WHERE in_<prefix>=1 ORDER BY sort。
 * 输出列：id(前缀.hash)、group_id、text_en、text_tw、text_cn、hash、translated。
 * blockNo 保证块间顺序（pseudo=0…skill=9），块内 ORDER BY sort。
 * @returns {string} 完整 SELECT SQL
 */
export function statStreamSql() {
  const parts = STAT_PREFIX_ORDER.map((p, i) => {
    const gid = PREFIX_GROUP[p] ?? p
    return `SELECT ${i} AS block_no, sort,
      '${p}' || '.' || hash AS id, '${gid}' AS group_id,
      text_en, text_tw, text_cn, hash, translated
    FROM stat_base WHERE ${IN_COL(p)} = 1`
  })
  return parts.join('\nUNION ALL\n') + '\nORDER BY block_no, sort'
}

/** 做装域表名（build-craft 事务内先清空再重写，避免残留；子表在前 craft_class 殿后，FK 开启下删除不违约） */
export const CRAFT_TABLES = [
  'craft_mod', 'craft_essence', 'craft_socketable',
  'craft_family_label', 'craft_weight', 'craft_exclusion', 'craft_tag',
  'craft_class'
]
