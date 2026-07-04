/**
 * game.db 单库 Schema（游戏静态数据 SQLite 化 · 设计 §3）
 * 词库域 + 做装域全部表、索引、CHECK、WITHOUT ROWID、PRAGMA user_version=1。
 * build-lexicon 首次建库时执行 SCHEMA_SQL（含词库域）；build-craft 复用同库写做装域。
 *
 * 与设计 §3 的一处必要偏离：stat 主键改 (id, text_en) 复合键——
 * 官方源同一 stat id 存在多条显示文本变体（"...in this Area"/"...in Map" 等），
 * 单列 id 主键会丢弃 79 条变体（8054→7975），破坏行数对账与 searchStats 结果稳定性。
 * craft_mod.stat_id 为软引用（按 id 关联，不建 FK 到变体），故复合主键不影响关联。
 * author: wangjie
 */

export const SCHEMA_SQL = `
PRAGMA user_version = 1;

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

-- ============ 词库域（官方 trade2 数据） ============
CREATE TABLE stat_group (
  id      TEXT PRIMARY KEY,
  sort    INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

-- 主键 (id, text_en)：同 stat id 多显示文本变体全保留（详见文件头注）
CREATE TABLE stat (
  id       TEXT NOT NULL,
  group_id TEXT NOT NULL REFERENCES stat_group(id),
  sort     INTEGER NOT NULL,
  text_en  TEXT NOT NULL, text_cn TEXT, text_tw TEXT,
  PRIMARY KEY (id, text_en)
);
CREATE INDEX idx_stat_group ON stat(group_id);

CREATE TABLE stat_tag (
  stat_id TEXT NOT NULL,
  tag     TEXT NOT NULL,
  PRIMARY KEY (stat_id, tag)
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

/** 做装域表名（build-craft 事务内先清空再重写，避免残留） */
export const CRAFT_TABLES = [
  'craft_class', 'craft_mod', 'craft_essence', 'craft_socketable',
  'craft_family_label', 'craft_weight', 'craft_exclusion', 'craft_tag'
]
