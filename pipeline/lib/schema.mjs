/**
 * game.db 单库 Schema v2（词缀 stat 去前缀归一存储 · 设计 §3）
 * 词库域 + 做装域全部表、索引、CHECK、WITHOUT ROWID、PRAGMA user_version=2。
 * build-lexicon 首次建库时执行 SCHEMA_SQL（含词库域）；build-craft 复用同库写做装域。
 *
 * v2：旧 stat 表（8054 行 = 前缀.核心hash，三语全文按前缀冗余）拆为 stat_base + stat_group_map，
 * 三语文本按核心 hash 只存一份；stat_tag 改挂 hash（tag 集跨前缀 100% 一致已实证）。
 * craft_mod.stat_id 等保持完整前缀 id 软引用不变（craft 域零改动）。
 *
 * 与设计 §3 DDL 的两处必要偏离（数据事实所迫，否则金标逐字节还原与 stat_base=4959 对账均不可达）：
 * 1. stat_base 主键增加 translated 0/1 维度——官方源同一 (hash, text_en) 同时存在
 *    "有译文"与"无译文(NULL)"两种变体（1171 组，分属不同前缀），而 SQLite WITHOUT ROWID
 *    主键列隐含 NOT NULL，PK (hash, text_en) 会把 4959 个 distinct(hash, 三语文本) 元组
 *    折叠为 3788 行并丢失 null 变体归属；加 translated 后行数恰为 4959。
 * 2. stat_group_map 增加 prefix 列——id 前缀与 group 字段是双射而非恒等
 *    （rune 前缀 523 行的 group 字段为 augment），仅存 group_id 无法同时还原
 *    原始 id 前缀与 group 字段两者。
 * author: wangjie
 */

export const SCHEMA_SQL = `
PRAGMA user_version = 2;

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

-- ============ 词库域（官方 trade2 数据） ============
CREATE TABLE stat_group (
  id      TEXT PRIMARY KEY,
  sort    INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

-- 词缀本体：三语只存一份（translated 维度见文件头注偏离 1）
CREATE TABLE stat_base (
  hash       TEXT NOT NULL,          -- 去前缀核心 id（stat_363924732 / pseudo_total_…）
  text_en    TEXT NOT NULL,
  text_cn    TEXT, text_tw TEXT,     -- translated=0 时恒为 NULL
  translated INTEGER NOT NULL CHECK (translated IN (0,1)),
  sort       INTEGER NOT NULL,       -- 首次出现的官方序（重组排序辅助）
  PRIMARY KEY (hash, text_en, translated)
) WITHOUT ROWID;

-- 前缀归属关系（皮包骨，保留全量成员保真；prefix 列见文件头注偏离 2）
CREATE TABLE stat_group_map (
  group_id   TEXT NOT NULL REFERENCES stat_group(id),
  prefix     TEXT NOT NULL,          -- 原始 id 前缀（仅 rune 前缀 ≠ group_id=augment）
  hash       TEXT NOT NULL,
  text_en    TEXT NOT NULL,
  translated INTEGER NOT NULL,
  sort       INTEGER NOT NULL,       -- 官方 stats 数组原始序（重组顺序的唯一依据）
  PRIMARY KEY (group_id, hash, text_en),
  FOREIGN KEY (hash, text_en, translated) REFERENCES stat_base(hash, text_en, translated)
) WITHOUT ROWID;
CREATE INDEX idx_sgm_hash ON stat_group_map(hash, text_en);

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

/** 做装域表名（build-craft 事务内先清空再重写，避免残留；子表在前 craft_class 殿后，FK 开启下删除不违约） */
export const CRAFT_TABLES = [
  'craft_mod', 'craft_essence', 'craft_socketable',
  'craft_family_label', 'craft_weight', 'craft_exclusion', 'craft_tag',
  'craft_class'
]
