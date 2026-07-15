# 游戏数据 SQLite 化设计

> 归档状态：Schema v1 方案，已被 `doc/architecture/database/design.md` 的 Schema v4 替代。

日期：2026-07-04　设计：wangjie

## 1. 需求与约束

1. 所有游戏静态数据（词库、做装词缀、社区权重/互斥/标签）在本地以 **en/cn/tw 三语**持久化；运行时不再做模板翻译（现 `translateCraftText` 移入构建管线，构建期预翻译落库）。
2. 存储介质统一为**单个 SQLite 文件 `resources/game.db`**，替代现有 5 个 renderer JSON + 2 个 resources JSON 副本；消除双副本一致性问题（check-data-consistency 现状即为此打补丁）。
3. App UI 文案（按钮/标题等）**不入库**，维持 `src/renderer/src/i18n/` 现状。
4. 表设计要求：主表+扩展表分离；多级分类用**独立分类字段**（不做 JSON 塞列）；建必要索引。
5. 运行时环境硬约束：**Electron 33 main = Node 20.18，无 `node:sqlite`**（需 22.5+）。
6. 遵循 KISS：不引入原生编译依赖，不升级 Electron，不改 shared 求解器纯函数分层。

### 范围外（明确不动）

- `src/shared/craft-data/*.json`（orbs/essences/omens/bones/runes/special）：这是**通货机制规则**（可用性/效果语义），与算法代码强耦合、被 Web Worker 纯参数链消费，且 `currencyNames` 已含 cn/tw。入库会破坏 solver 无 I/O 分层，收益为零。其三语名会经 `currency_alias` 表**冗余一份进库**供显示层统一查询，但规则本体留在代码侧。
- 用户数据（favorites/settings/overrides…）：维持 userData JSON 原子读写。
- `resources/terms.json`、`patches.json`：非本次范围。

## 2. 驱动与数据流选型

| 方案 | 结论 |
| --- | --- |
| node:sqlite (main) | ✗ Electron 33 无此模块 |
| better-sqlite3 | ✗ 原生依赖，win/mac 双平台 rebuild 复杂度，项目既有原则是避免 |
| **sql.js（WASM，选定）** | ✓ 纯 JS+WASM 零构建风险；只读一次性 bulk load 场景性能完全够 |

- **管线（写侧）**：继续用开发机 `node:sqlite`（build-modifier 已在用），写 `resources/game.db`。
- **应用（读侧）**：main 进程启动即发起 `ensureGameData(): Promise<GameData>`（memoize 单例）：sql.js 读 `resources/game.db` → 全量组装 `GameData` 内存结构 → `db.close()` 释放。
  - renderer：`main.tsx` 引导序 `await window.api.gameData()` → `initGameData(payload)` → **动态 import App 再挂载**（解决 App.tsx/store.ts 模块顶层就消费 modifier.leagues 的时序问题）。
  - overlay（main 内）：改用同一 `ensureGameData()`，删除 `readFileSync(resources/modifier.json)`。
- `sql-wasm.wasm` 随 `resources/` 分发（electron-builder 已有 `resources/**` + asarUnpack，零打包配置改动）；main 以 `wasmBinary: readFileSync(...)` 初始化，不走网络。
- 纯读逻辑放 `src/shared/gamedb/`（输入 db 字节 + SQL 实例，输出 GameData），Electron 相关的文件定位放 main；vitest 与 main 复用同一读取器。

## 3. 数据库 Schema

设计原则：三语一律 `*_en / *_cn / *_tw` 同表三列（en 必填，cn/tw 可空=无译文，运行时回退 en）；分类层级各占独立列；多值属性拆扩展表；纯查找表用 `WITHOUT ROWID`。

```sql
PRAGMA user_version = 1;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
-- keys: modifier_version / modifier_built_at / craft_version / craft_built_at / schema_note

-- ============ 词库域（官方 trade2 数据） ============
CREATE TABLE stat_group (        -- 词缀属性组（分类级1）
  id      TEXT PRIMARY KEY,      -- pseudo/explicit/implicit/…
  sort    INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE stat (              -- 词缀模板主表
  id       TEXT PRIMARY KEY,     -- 官方 stat id
  group_id TEXT NOT NULL REFERENCES stat_group(id),
  sort     INTEGER NOT NULL,     -- 官方原始顺序（现 stats 数组序，searchStats 结果稳定性依赖）
  text_en  TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);
CREATE INDEX idx_stat_group ON stat(group_id);

CREATE TABLE stat_tag (          -- 扩展表：词缀多值标签（分类级2，如 cold/resistance）
  stat_id TEXT NOT NULL REFERENCES stat(id),
  tag     TEXT NOT NULL,
  PRIMARY KEY (stat_id, tag)
) WITHOUT ROWID;
CREATE INDEX idx_stat_tag_tag ON stat_tag(tag);

CREATE TABLE item (              -- 物品主表（基底与传奇同表）
  id        INTEGER PRIMARY KEY,
  category  TEXT NOT NULL,       -- 分类级1：官方类目 accessory/armour/…
  is_unique INTEGER NOT NULL DEFAULT 0,  -- 分类级2：0=基底 1=传奇
  sort      INTEGER NOT NULL,
  type_en   TEXT NOT NULL, type_cn TEXT, type_tw TEXT,   -- 基底类型名
  name_en   TEXT, name_cn TEXT, name_tw TEXT             -- 传奇名（基底为 NULL）
);
CREATE INDEX idx_item_category ON item(category);

CREATE TABLE currency (          -- 官方 static 通货主表
  id      TEXT PRIMARY KEY,      -- 官方 trade id（wisdom…）
  sort    INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  image   TEXT
) WITHOUT ROWID;

CREATE TABLE currency_alias (    -- 扩展表：英文名→三语（合并 modifier 通货 + craft-data currencyNames + 手工补充）
  name_en TEXT PRIMARY KEY,
  name_cn TEXT, name_tw TEXT,
  source  TEXT NOT NULL          -- modifier / craft-data / manual（冲突优先级 manual > craft-data > modifier）
) WITHOUT ROWID;

CREATE TABLE filter (            -- 交易筛选器主表
  group_id TEXT NOT NULL,        -- 分类级1：type_filters/…
  id       TEXT NOT NULL,
  sort     INTEGER NOT NULL,
  name_en  TEXT, name_cn TEXT, name_tw TEXT,
  PRIMARY KEY (group_id, id)
) WITHOUT ROWID;

CREATE TABLE filter_option (     -- 扩展表：筛选器选项
  group_id  TEXT NOT NULL,
  filter_id TEXT NOT NULL,
  option_id TEXT,                -- 可空（Any）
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
CREATE TABLE craft_class (       -- 基底类别主表
  code       TEXT PRIMARY KEY,   -- 'Wand' / 'Waystone Low' / …
  group_code TEXT NOT NULL,      -- 分类级1：weapon1h/weapon2h/offhand/armour/accessory/jewel/flask/map
  sort       INTEGER NOT NULL,   -- 组内展示序（现 CRAFT_GROUPS.codes 顺序）
  name_en    TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE craft_mod (         -- 词缀主表：normal/desecrated/corrupted 三池统一
  id         INTEGER PRIMARY KEY,
  class_code TEXT NOT NULL REFERENCES craft_class(code),  -- 分类级2：基底
  pool       TEXT NOT NULL CHECK (pool IN ('normal','desecrated','corrupted')),  -- 分类级3：词缀池
  gen        TEXT NOT NULL CHECK (gen IN ('prefix','suffix','implicit')),        -- 分类级4：生成位（corrupted=implicit）
  family     TEXT NOT NULL,      -- 分类级5：互斥家族
  name       TEXT NOT NULL,
  tier       INTEGER NOT NULL,
  ilvl       INTEGER NOT NULL,
  weight     INTEGER NOT NULL,
  stat_id    TEXT REFERENCES stat(id),      -- 可空
  text_en    TEXT NOT NULL,
  text_cn    TEXT, text_tw TEXT             -- ★ 构建期预翻译（模板拼接），不可译=NULL→运行时回退 en
);
CREATE INDEX idx_craft_mod_class ON craft_mod(class_code, pool, gen);
CREATE INDEX idx_craft_mod_family ON craft_mod(class_code, family);

CREATE TABLE craft_essence (     -- 扩展表：精华保证词缀（字段异构，独立成表）
  id          INTEGER PRIMARY KEY,
  class_code  TEXT NOT NULL REFERENCES craft_class(code),
  gen         TEXT NOT NULL CHECK (gen IN ('prefix','suffix')),
  name_en     TEXT NOT NULL, name_cn TEXT, name_tw TEXT,   -- 精华名三语（管线经 currency_alias 解析）
  is_perfect  INTEGER NOT NULL DEFAULT 0,
  removes     INTEGER NOT NULL DEFAULT 0,
  stat_id     TEXT REFERENCES stat(id),
  text_en     TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);
CREATE INDEX idx_craft_essence ON craft_essence(class_code);

CREATE TABLE craft_socketable ( -- 扩展表：符文/魂晶镶嵌
  id         INTEGER PRIMARY KEY,
  class_code TEXT NOT NULL REFERENCES craft_class(code),
  name_en    TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  stat_id    TEXT REFERENCES stat(id),
  text_en    TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);
CREATE INDEX idx_craft_socketable ON craft_socketable(class_code);

CREATE TABLE craft_family_label (-- 扩展表：家族标题人工覆盖（现 FAMILY_LABEL_OVERRIDE 常量入库）
  family  TEXT PRIMARY KEY,
  name_cn TEXT NOT NULL, name_tw TEXT NOT NULL
) WITHOUT ROWID;

-- ---- 社区数据（craft-weights / exclusions / tags 三 JSON 入库） ----
CREATE TABLE craft_weight (
  base     TEXT NOT NULL,        -- 'BOOTS (INT)' 等社区基底名
  gen      TEXT NOT NULL,
  tmpl_key TEXT NOT NULL,        -- normWeightKey 归一化模板
  tier     INTEGER NOT NULL,
  weight   INTEGER NOT NULL,
  PRIMARY KEY (base, gen, tmpl_key, tier)
) WITHOUT ROWID;

CREATE TABLE craft_exclusion (
  group_no INTEGER NOT NULL,     -- 互斥组编号（源数组下标）
  tmpl_key TEXT NOT NULL,        -- normExclKey 归一化模板
  PRIMARY KEY (group_no, tmpl_key)
) WITHOUT ROWID;
CREATE INDEX idx_excl_key ON craft_exclusion(tmpl_key);

CREATE TABLE craft_tag (
  kind TEXT NOT NULL CHECK (kind IN ('stat','family')),
  key  TEXT NOT NULL,            -- stat: trade hash；family: family 名
  tag  TEXT NOT NULL,
  PRIMARY KEY (kind, key, tag)
) WITHOUT ROWID;
```

## 4. 管线改造

- **build-modifier**：删除现三路输出（assets/modifier.json、resources/modifier.json、旧 schema modifier.db、terms.json 保留原逻辑不动）。改为：建/重建 `resources/game.db` 词库域表并写入；`currency_alias` 在此合并三来源（manual 优先级最高）。
- **build-craft**：打开 game.db，事务内清空并重写做装域表。**预翻译**：把 renderer 现有分桶版 `translateCraftText`（含 templateStartRegex/fillTemplate/stripLocal）移植为 `pipeline/lib/translate-stats.mjs`，模板源改为查 game.db `stat` 表；对全部 craft_mod/essence/socketable 的 text_en 产出 text_cn/text_tw（不可译=NULL）。`FAMILY_LABEL_OVERRIDE` 常量迁移至 build-craft，写入 `craft_family_label`。report.json 增加翻译覆盖率统计。
- **check-data-consistency.mjs**：双副本 MD5 校验失去对象，改为 game.db 健康检查：表存在且行数>0、外键完好（PRAGMA foreign_key_check）、craft_mod 三语覆盖率阈值（cn 覆盖 ≥95%，低于即失败——当前实测运行时可译率高于此）。
- npm scripts 不变（pipeline:modifier / pipeline:craft / check:data）。执行顺序约定：modifier 先于 craft（craft 预翻译依赖 stat 表）。

## 5. 运行时改造

### 5.1 shared 读取器（新增 `src/shared/gamedb/`）

- `types.ts`：`GameData = { modifier: {...现 modifier 六区块同形状}, craft: {...}, meta: {...} }`。modifier 区块**保持现有紧凑行形状**（stats 行 `[id, group, en, tw, cn, tags]`、items 8 列行），从表数据重组——`searchStats`、`mods.ts`、`items.ts`、overlay 全部零改动。
- `load.ts`：`loadGameData(db: SqlJsDatabase): GameData` 纯函数；craft 区块组装为 `CraftClass[]`（CraftMod 增加 `textCn/textTw` 字段）+ weights/exclusions/tags/familyLabels/currencyAlias 各 Map/Record。

### 5.2 main 进程

- 新增 `src/main/gamedata/index.ts`：`ensureGameData()` memoize 单例；app 启动即触发（不阻塞窗口创建）；IPC `game:data` 返回 GameData（@shared/ipc 增加常量）。
- overlay `loadModStats()` 改为 `await ensureGameData()` 取 stats/leagues，删除 readFileSync。

### 5.3 renderer

- `main.tsx` 改引导序：`const data = await window.api.gameData(); initGameData(data); const { bootstrap } = await import('./bootstrap'); bootstrap()`——App 及其 import 链（store.ts 顶层 LATEST_LEAGUE 等）在数据就绪后才求值。
- `modifier/data.ts`：`export let modifier` + `initModifier(data)`；`itemRows` 同步改 init 内赋值（ESM live binding，消费方 import 语句零改动）。
- `modifier/craft.ts`：模块顶层派生（craftClasses/craftClassByCode/statById/curIdx…）全部移入 `initCraft(data)`；**删除 translateCraftText 及分桶索引**；`modText(m, lang)` 改签名为取 `m.textCn/m.textTw` 回退 en（改 CraftSimView 两处调用点）；`familyTitle` 改为 override 表（来自 db）→ statId 查表 → `mods[0].textCn/tw` 三级回退，纯查表零计算；`currencyName` 改查 db 来的 alias 表（craft.ts 里 EXTRA_CUR_MANUAL 常量与 `import { currencyNames } from '@shared/craft-data'` 删除，数据已在管线合并入库）。
- 删除 `src/renderer/src/assets/` 5 个 JSON 与相关 import。

### 5.4 打包与分发

- `resources/game.db` + `resources/sql-wasm.wasm`（npm postinstall 或管线从 node_modules/sql.js/dist 拷贝，进 git 由管线产物管理策略与现 JSON 一致）。electron-builder.yml 无需改动。
- 删除 `resources/modifier.json`、`resources/craft.json`、旧 `resources/modifier.db`。

## 6. 测试设计

1. **金标等价（管线侧，防翻译回归）**：脚本对全部 craft 文本行 × {cn,tw}，断言 db 预翻译 == 旧运行时 `translateCraftText` 输出（旧实现内联在测试里），0 差异。
2. **读取器单测**：sql.js 载入 resources/game.db → GameData 形状断言（六区块行数>0、StatRow 六元组、CraftMod 含 textCn/textTw、Waystone 类目存在且 mod 池非空）。
3. **一致性单测**：`currencyName`/`weightFor`/`tagFor`/`targetsConflict`/`familyTitle`/`groupByMod` 在新数据源下输出与旧 JSON 实现一致（抽样金标：从旧 JSON 预生成断言快照）。
4. **既有测试迁移**：~12 个直接 import `@/assets/*.json` 的测试改用 `test/helpers/game-data.ts`（进程内 memoize 加载 game.db 并 init）；全量 vitest 通过。
5. typecheck 通过；`npm run dev` 手工冒烟（词缀库地图类目、模拟做装、市场搜索、overlay 查价路径代码审查）。

## 7. 风险与回滚

- sql.js 首次引入：锁定版本；wasm 加载失败要有清晰报错（main 日志）而非白屏——renderer 引导处对 IPC 失败给出可见错误文案。
- 渲染首帧比现在晚 ~100ms（等 IPC）：可接受；数据就绪前显示空壳由引导序天然保证不发生（不渲染 App）。
- 回滚：git revert 单提交粒度；旧 JSON 在 git 历史可恢复。
