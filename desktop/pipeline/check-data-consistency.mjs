/**
 * game.db 健康检查（Schema v7、32 表 + 10 热点二级索引；PRAGMA user_version=7；设计见 doc/architecture/database/design.md）
 * 表清单/结构以 pipeline/lib/schema.mjs 为准，采用结构不变量 + 基线相对跌幅门控（baseline-counts.json）。
 * 校验项：
 *   1. user_version=6、8 个热点二级索引、30 张表存在且行数相对基线无异常跌幅；modifier_stat 各 in_* 列非空且无孤立行；
 *   2. PRAGMA foreign_key_check 干净（无外键违规，覆盖 item 脊柱 + item_ref + 各 detail 子表 + modifier 域）；
 *   3. modifier.text_cn 覆盖率阈值（低于即失败，退出码 1）；
 *   4. 物品域详情表（item_skill_effect/item_gem_detail/item_currency_detail/item_unique_detail/
 *      item_base_detail）行数达阈值，tt_en 列抽样 JSON.parse 通过；
 *      item_gem_detail.attr/gem_kind 值域、item_base_detail.grp 值域、item_base_detail 通货单源
 *      JOIN 无断链（经 item_id/name_en 双路径，同 gamefiles 读侧 §9.7 修正 4）、item_unique_detail.grp
 *      四分组齐全 + 图标覆盖率；镶嵌物都带类别（item_currency_detail.category_en）；
 *   5. 异界标记：换界石与 8 类碑牌词缀池非空、预设齐全、岛屿传言 20 条且评级合法。
 * 任一失败以非零码中断（打包前 check:data）。
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SCHEMA_VERSION } from './lib/schema.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// POT_CHECK_DATA_DB：仅供本地/里程碑 C 验证对 /tmp/game-new.db 等参照库跑通此脚本，默认恒为仓库库。
const DB_PATH = process.env.POT_CHECK_DATA_DB || join(ROOT, '../shared/data/game.db')
const BASELINE_PATH = join(ROOT, '../shared/data/baseline-counts.json')
const ACCEPT_BASELINE = process.argv.includes('--accept-baseline')

// 现行 32 表（物品域 9 / 词缀与做装域 8 / 交易与查找域 5 / 异界标记 3 / 热门Build 4 / 天赋树 2 / 单行 1），existence+非空核心校验。
const EXPECTED_TABLES = [
  'item_class', 'item', 'item_ref', 'item_base_detail', 'item_unique_detail', 'item_gem_detail',
  'item_currency_detail', 'item_currency_effect', 'item_skill_effect',
  'modifier_stat_group', 'modifier_stat', 'modifier_family', 'modifier', 'modifier_tag',
  'modifier_exclusion', 'modifier_weight', 'modifier_pool',
  'trade_item', 'item_term',
  'market_filter', 'market_filter_option', 'league', 'atlas_mark_affix', 'expedition_rumour', 'atlas_map',
  'conquerors_troop', 'conquerors_recruit', 'hideout_reward',
  'build_archetype', 'build_entry', 'build_stage', 'build_slot_item',
  'passive_node', 'passive_edge',
  'meta'
]
const REQUIRED_INDEXES = [
  'idx_item_ref_item_id',
  'idx_modifier_class_pool',
  'idx_modifier_stat_hash',
  'idx_currency_effect_class',
  'idx_modifier_tag_source',
  'idx_build_entry_track',
  'idx_build_stage_build',
  'idx_build_slot_stage',
  'idx_passive_node_asc',
  'idx_passive_node_kind'
]
const STAT_IN_COLS = [
  'in_pseudo', 'in_explicit', 'in_implicit', 'in_fractured', 'in_crafted',
  'in_enchant', 'in_rune', 'in_desecrated', 'in_sanctum', 'in_skill'
]
// 单表相对基线最大允许下降比例（10%）：防止新版本爬取失败/DOM 改版静默产出残库；增长与小幅重构直接放行并打印差异。
const MAX_DROP_RATIO = 0.10
// 赛季与 meta 等极小表允许正常增减（如赛季数从 6 变 4），仅要求 > 0。
const SMALL_VOLATILE_TABLES = new Set(['league', 'meta', 'modifier_stat_group', 'modifier_pool', 'item_term', 'expedition_rumour'])
// modifier.text_cn 覆盖率下限（%），原 craft_mod 同阈值迁移（留余量容忍新版本少量未译新词）。
const CN_COVERAGE_MIN = 98
// 内容体量硬下限（保底防空库）
const MIN_COUNTS = {
  item_skill_effect: 600, item_currency_detail: 674, item_base_detail: 1960,
  item_unique_detail: 400, item_gem_detail: 900, modifier_stat: 4000,
  passive_node: 5000, passive_edge: 5000
}

let failed = false
const fail = (msg) => { console.error(`[check-data] ✗ ${msg}`); failed = true }

if (!existsSync(DB_PATH)) {
  console.error(`[check-data] ✗ 找不到 ${DB_PATH}；请先运行 pipeline:modifier 与 pipeline:craft`)
  process.exit(1)
}

const db = new DatabaseSync(DB_PATH, { readOnly: true })
const baseline = existsSync(BASELINE_PATH) ? JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) : null
const currentCounts = {}

// 0. schema 版本与二级索引校验
const userVersion = db.prepare('PRAGMA user_version').get().user_version
if (userVersion === SCHEMA_VERSION) console.log(`[check-data] ✓ user_version = ${userVersion}`)
else fail(`user_version = ${userVersion}，预期 ${SCHEMA_VERSION}`)

const existingIndexes = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map((r) => r.name)
)
for (const idx of REQUIRED_INDEXES) {
  if (existingIndexes.has(idx)) console.log(`[check-data] ✓ 索引 ${idx}`)
  else fail(`缺少二级索引：${idx}（请运行 migrate-v5.mjs 或重建库）`)
}

// 1. 表存在 + 行数下限 + 相对基线骤降门禁（取代易碎的精确行数锁）
const existing = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
)
for (const t of EXPECTED_TABLES) {
  if (!existing.has(t)) { fail(`表缺失：${t}`); continue }
  const c = db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c
  currentCounts[t] = c
  const min = MIN_COUNTS[t]
  const base = baseline?.tables?.[t]
  const deltaStr = base !== undefined && base !== c ? `（较基线 ${c - base > 0 ? '+' : ''}${c - base}）` : ''
  if (c <= 0) {
    fail(`表 ${t} 行数为 0`)
  } else if (min !== undefined && c < min) {
    fail(`表 ${t} 行数 ${c} 低于保底阈值 ${min}`)
  } else if (!ACCEPT_BASELINE && base !== undefined && !SMALL_VOLATILE_TABLES.has(t) && c < Math.floor(base * (1 - MAX_DROP_RATIO))) {
    fail(`表 ${t} 行数 ${c} 较基线 ${base} 骤降超过 ${Math.round(MAX_DROP_RATIO * 100)}%（疑似抓取异常；如确认游戏精简请带 --accept-baseline 更新基线）`)
  } else {
    console.log(`[check-data] ✓ ${t}: ${c} 行${deltaStr}`)
  }
}

// 1.5 各 in_<prefix> 布尔列结构不变量：每组非空，且每行至少归属 1 组（sum >= rowCount）
if (existing.has('modifier_stat')) {
  let inSum = 0
  for (const col of STAT_IN_COLS) {
    const v = db.prepare(`SELECT SUM(${col}) s FROM modifier_stat`).get().s ?? 0
    inSum += v
    if (v > 0) console.log(`[check-data] ✓ modifier_stat.${col} 求和 ${v}`)
    else fail(`modifier_stat.${col} 求和为 0`)
  }
  const statCount = currentCounts.modifier_stat ?? 0
  const orphanStats = db
    .prepare(`SELECT COUNT(*) n FROM modifier_stat WHERE (${STAT_IN_COLS.join(' + ')}) = 0`)
    .get().n
  if (orphanStats === 0 && inSum >= statCount) {
    console.log(`[check-data] ✓ 全部 in_* 求和 ${inSum} ≥ ${statCount}，无孤立 stat 行`)
  } else {
    fail(`modifier_stat 归属异常：in_* 求和 ${inSum}，孤立行 ${orphanStats}`)
  }
}

// 1.6 Schema v5 item_class 元数据列与 meta 版本键校验
if (existing.has('item_class')) {
  const cols = new Set(db.prepare('PRAGMA table_info(item_class)').all().map((r) => r.name))
  for (const c of ['is_coarse', 'craftable', 'trade_category', 'bone_part', 'rare_cap', 'cls_slug']) {
    if (!cols.has(c)) fail(`item_class 缺少 v5 元数据列：${c}`)
  }
  const craftableCount = db.prepare('SELECT COUNT(*) n FROM item_class WHERE is_coarse = 0 AND craftable = 1').get().n
  const tradeCatCount = db.prepare('SELECT COUNT(*) n FROM item_class WHERE trade_category IS NOT NULL').get().n
  if (craftableCount >= 40 && tradeCatCount >= 25) {
    console.log(`[check-data] ✓ item_class v5 元数据：可打造 ${craftableCount} 类 / 市集映射 ${tradeCatCount} 类`)
  } else {
    fail(`item_class v5 元数据异常：craftable=${craftableCount}, trade_category=${tradeCatCount}`)
  }
}
if (existing.has('meta')) {
  const m = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]))
  for (const k of ['game_version', 'data_rev', 'schema_version']) {
    if (!m[k]) fail(`meta 缺少必要版本键：${k}`)
  }
  if (m.game_version && m.data_rev) {
    console.log(`[check-data] ✓ meta 版本标识：game_version=${m.game_version} · data_rev=${m.data_rev}`)
  }
}

// 2. 外键完好（覆盖 item 脊柱 + item_ref + 各 detail 子表 + modifier 域全部声明 FK）
const fkViolations = db.prepare('PRAGMA foreign_key_check').all()
if (fkViolations.length === 0) console.log('[check-data] ✓ foreign_key_check 干净')
else {
  fail(`foreign_key_check 发现 ${fkViolations.length} 处违规`)
  for (const v of fkViolations.slice(0, 10)) console.error(`    ${JSON.stringify(v)}`)
}

// 3. modifier.text_cn 覆盖率（原 craft_mod 同列迁移）
if (existing.has('modifier')) {
  const row = db.prepare('SELECT COUNT(*) t, SUM(text_cn IS NOT NULL) cn FROM modifier').get()
  const pct = row.t ? (row.cn / row.t) * 100 : 0
  const pctStr = pct.toFixed(2)
  if (pct >= CN_COVERAGE_MIN) console.log(`[check-data] ✓ modifier.text_cn 覆盖率 ${pctStr}% (${row.cn}/${row.t}) ≥ ${CN_COVERAGE_MIN}%`)
  else fail(`modifier.text_cn 覆盖率 ${pctStr}% (${row.cn}/${row.t}) 低于阈值 ${CN_COVERAGE_MIN}%`)
}

// 4. 详情表 JSON 列抽样（tt_en 可解析）：item_gem_detail/item_currency_detail/item_unique_detail
//    tt_en 恒非 NULL（NOT NULL 列）；item_base_detail 因通货单源约定可空，见 4.4 独立抽样。
const JSON_SAMPLE_TABLES = [
  { name: 'item_gem_detail', col: 'tt_en' },
  { name: 'item_currency_detail', col: 'tt_en' },
  { name: 'item_unique_detail', col: 'tt_en' }
]
for (const t of JSON_SAMPLE_TABLES) {
  if (!existing.has(t.name)) continue
  const sample = db.prepare(`SELECT ${t.col} j FROM ${t.name} LIMIT 1`).get()
  if (!sample) { fail(`${t.name} 无行，无法抽样 ${t.col}`); continue }
  try {
    JSON.parse(sample.j)
    console.log(`[check-data] ✓ ${t.name}.${t.col} 抽样 JSON.parse 通过`)
  } catch (e) {
    fail(`${t.name}.${t.col} 抽样 JSON.parse 失败：${e.message}`)
  }
}

// 4.1 item_gem_detail.attr 值域校验（技能库属性分类）：非空且 ∈ {str,dex,int,spirit,none}。
if (existing.has('item_gem_detail')) {
  const bad = db
    .prepare("SELECT COUNT(*) n FROM item_gem_detail WHERE attr IS NULL OR attr NOT IN ('str','dex','int','spirit','none')")
    .get().n
  if (bad === 0) console.log('[check-data] ✓ item_gem_detail.attr 全部合法（str/dex/int/spirit/none）')
  else fail(`item_gem_detail.attr 非法值 ${bad} 行（应 ∈ str/dex/int/spirit/none 且非空）`)
}

// 4.2 item_gem_detail.gem_kind 值域校验（辅助/血脉/元技能宝石入库，原 fx_gem_detail.kind 改名）：
//     非空且 ∈ {active,support,lineage,meta}，且 support/lineage/meta 行数各达阈值。
const SUPPORT_MIN = 384
const LINEAGE_MIN = 60
const META_MIN = 23
if (existing.has('item_gem_detail')) {
  const bad = db
    .prepare("SELECT COUNT(*) n FROM item_gem_detail WHERE gem_kind IS NULL OR gem_kind NOT IN ('active','support','lineage','meta')")
    .get().n
  if (bad === 0) console.log('[check-data] ✓ item_gem_detail.gem_kind 全部合法（active/support/lineage/meta）')
  else fail(`item_gem_detail.gem_kind 非法值 ${bad} 行（应 ∈ active/support/lineage/meta 且非空）`)
  const sup = db.prepare("SELECT COUNT(*) n FROM item_gem_detail WHERE gem_kind='support'").get().n
  if (sup >= SUPPORT_MIN) console.log(`[check-data] ✓ item_gem_detail 辅助宝石 ${sup} 行 ≥ ${SUPPORT_MIN}`)
  else fail(`item_gem_detail 辅助宝石行数 ${sup} 低于阈值 ${SUPPORT_MIN}`)
  const lin = db.prepare("SELECT COUNT(*) n FROM item_gem_detail WHERE gem_kind='lineage'").get().n
  if (lin >= LINEAGE_MIN) console.log(`[check-data] ✓ item_gem_detail 血脉宝石 ${lin} 行 ≥ ${LINEAGE_MIN}`)
  else fail(`item_gem_detail 血脉宝石行数 ${lin} 低于阈值 ${LINEAGE_MIN}`)
  const met = db.prepare("SELECT COUNT(*) n FROM item_gem_detail WHERE gem_kind='meta'").get().n
  if (met >= META_MIN) console.log(`[check-data] ✓ item_gem_detail 元技能宝石 ${met} 行 ≥ ${META_MIN}`)
  else fail(`item_gem_detail 元技能宝石行数 ${met} 低于阈值 ${META_MIN}`)
}

// 4.3 item_base_detail.grp 值域校验（归档设计 §9.7 修正 4 原样保留）：非空且 ∈ 九个 group。
const ITEM_GROUPS = ['weapon', 'offhand', 'armour', 'jewellery', 'flask', 'jewel', 'currency', 'map', 'other']
if (existing.has('item_base_detail')) {
  const inList = ITEM_GROUPS.map((g) => `'${g}'`).join(',')
  const bad = db
    .prepare(`SELECT COUNT(*) n FROM item_base_detail WHERE grp IS NULL OR grp NOT IN (${inList})`)
    .get().n
  if (bad === 0) console.log(`[check-data] ✓ item_base_detail.grp 全部合法（${ITEM_GROUPS.join('/')}）`)
  else fail(`item_base_detail.grp 非法值 ${bad} 行（应 ∈ ${ITEM_GROUPS.join('/')} 且非空）`)
}

// 4.4 item_base_detail 通货详情单源统一校验（归档设计 §9.7 修正 4，同 gamefiles 读侧 JOIN 语义）：
//   - slug 列非空（React key/Map 键）；
//   - tt_en 允许 NULL（通货单源/跨域重名行置空走单源），但置空行必须能按「本物品若自身即 currency 则直连，
//     否则按 name_en 找同名 currency 物品」在 item_currency_detail 命中（断链数 = 0，否则读侧仍无详情）；
//   - tt_en 非 NULL 抽样 JSON.parse 通过。
if (existing.has('item_base_detail') && existing.has('item_currency_detail')) {
  const slugNull = db.prepare('SELECT COUNT(*) n FROM item_base_detail WHERE slug IS NULL').get().n
  if (slugNull === 0) console.log('[check-data] ✓ item_base_detail.slug 全部非空')
  else fail(`item_base_detail.slug 为空 ${slugNull} 行`)

  const broken = db
    .prepare(
      `SELECT COUNT(*) n FROM item_base_detail b
       JOIN item i ON i.id = b.item_id
       LEFT JOIN item ci ON ci.name_en = i.name_en AND ci.kind = 'currency'
       LEFT JOIN item_currency_detail c ON c.item_id = ci.id
       WHERE b.tt_en IS NULL AND c.tt_en IS NULL`
    )
    .get().n
  if (broken === 0) console.log('[check-data] ✓ item_base_detail 通货单源 JOIN 无断链（tt_en 置空行均命中 item_currency_detail）')
  else fail(`item_base_detail 通货单源 JOIN 断链 ${broken} 行（tt_en 置空但无对应通货物品详情）`)

  // 有中文详情的通货必须有中文名（物品页通货名取 item.name_cn/tw）
  const noName = db
    .prepare(
      `SELECT COUNT(*) n FROM item_currency_detail c JOIN item i ON i.id = c.item_id
       WHERE (c.tt_cn IS NOT NULL AND i.name_cn IS NULL) OR (c.tt_tw IS NOT NULL AND i.name_tw IS NULL)`
    )
    .get().n
  if (noName === 0) console.log('[check-data] ✓ 有中文详情的通货均有中文名')
  else fail(`有中文详情但缺中文名的通货 ${noName} 行`)

  // 底材与宝石同理（过滤器页等按 item.name_cn/tw 显示名称）
  for (const t of ['item_base_detail', 'item_gem_detail']) {
    const miss = db
      .prepare(
        `SELECT COUNT(*) n FROM ${t} d JOIN item i ON i.id = d.item_id
         WHERE (d.tt_cn IS NOT NULL AND i.name_cn IS NULL) OR (d.tt_tw IS NOT NULL AND i.name_tw IS NULL)`
      )
      .get().n
    if (miss === 0) console.log(`[check-data] ✓ ${t} 有中文详情的物品均有中文名`)
    else fail(`${t} 有中文详情但缺中文名的物品 ${miss} 行`)
  }

  const blanked = db.prepare('SELECT COUNT(*) n FROM item_base_detail WHERE tt_en IS NULL').get().n
  console.log(`[check-data] · item_base_detail 通货单源置空 ${blanked} 行（读侧 JOIN item_currency_detail 取全量详情）`)

  const sample = db.prepare('SELECT tt_en j FROM item_base_detail WHERE tt_en IS NOT NULL LIMIT 1').get()
  if (sample) {
    try {
      JSON.parse(sample.j)
      console.log('[check-data] ✓ item_base_detail.tt_en 抽样 JSON.parse 通过（非 NULL 行）')
    } catch (e) {
      fail(`item_base_detail.tt_en 抽样 JSON.parse 失败：${e.message}`)
    }
  } else fail('item_base_detail 无 tt_en 非 NULL 行（疑似全部被置空，异常）')
} else if (existing.has('item_base_detail')) {
  fail('item_base_detail 存在但 item_currency_detail 缺失，无法校验通货单源 JOIN')
}

// 4.4 镶嵌物类别：item_currency_effect 里每个镶嵌物都要在 item_currency_detail 带 category_en
//     （poe2db 详情页类别行，做装托盘按它分组）。
if (existing.has('item_currency_effect') && existing.has('item_currency_detail')) {
  const miss = db
    .prepare(
      `SELECT COUNT(DISTINCT e.item_id) n FROM item_currency_effect e
       LEFT JOIN item_currency_detail d ON d.item_id = e.item_id
       WHERE e.kind = 'socketable' AND d.category_en IS NULL`
    )
    .get().n
  if (miss === 0) console.log('[check-data] ✓ 镶嵌物都带类别（item_currency_detail.category_en）')
  else fail(`${miss} 个镶嵌物缺类别（item_currency_detail.category_en 为空）`)
}

// 4.4 词缀池：modifier 里每个池都要在 modifier_pool 有三语标题（词缀页段名）
if (existing.has('modifier') && existing.has('modifier_pool')) {
  const miss = db.prepare('SELECT DISTINCT pool FROM modifier WHERE pool NOT IN (SELECT pool FROM modifier_pool)').all().map((r) => r.pool)
  if (miss.length === 0) console.log('[check-data] ✓ modifier 的词缀池都有 modifier_pool 标题')
  else fail(`modifier_pool 缺少池：${miss.join('、')}`)
}

// 4.4 固定值词缀：各阶只写一个数的词缀要打上 fixed（如项链「+3 to Level of all Minion Skills」），带 (a—b) 范围的不能打
if (existing.has('modifier')) {
  const { n, ranged, minion } = db
    .prepare(
      `SELECT COUNT(*) n, SUM(text_en LIKE '%—%') ranged,
         SUM(class_code = 'Amulet' AND stat_hash = 'stat_2162097452') minion FROM modifier WHERE fixed = 1`
    )
    .get()
  if (n > 0 && !ranged && minion > 0) console.log(`[check-data] ✓ 固定值词缀 ${n} 行（modifier.fixed）`)
  else fail(`modifier.fixed 标记异常：共 ${n} 行，带范围 ${ranged ?? 0} 行，项链召唤生物技能等级 ${minion ?? 0} 行`)
}

// 4.4 搜索串：item / modifier / item_currency_effect / item_class / modifier_stat / build_archetype / build_entry / conquerors_troop / hideout_reward 每行都要有 search_key（两端搜索框只查这一列）
for (const t of ['item', 'modifier', 'item_currency_effect', 'item_class', 'modifier_stat', 'build_archetype', 'build_entry', 'conquerors_troop', 'hideout_reward']) {
  if (!existing.has(t)) continue
  const miss = db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE search_key IS NULL OR search_key = ''`).get().n
  if (miss === 0) console.log(`[check-data] ✓ ${t}.search_key 全部非空`)
  else fail(`${t}.search_key 为空 ${miss} 行（跑 pipeline/lib/search-key.mjs 的 fillSearchKeys）`)
}

// 4.5 item_unique_detail.grp 值域 + 图标覆盖（归档设计 §9.7 修正 4 原样保留）：
//   - grp 非空且 ∈ {weapon,armour,other,cultivated}，且四值齐全（栽培分组必须落库）；
//   - icon 覆盖率 ≥ 95%。
const UNIQUE_GRPS = ['weapon', 'armour', 'other', 'cultivated']
const UNIQUE_ICON_MIN = 95
if (existing.has('item_unique_detail')) {
  const inList = UNIQUE_GRPS.map((g) => `'${g}'`).join(',')
  const bad = db
    .prepare(`SELECT COUNT(*) n FROM item_unique_detail WHERE grp IS NULL OR grp NOT IN (${inList})`)
    .get().n
  if (bad === 0) console.log(`[check-data] ✓ item_unique_detail.grp 全部合法（${UNIQUE_GRPS.join('/')}）`)
  else fail(`item_unique_detail.grp 非法值 ${bad} 行（应 ∈ ${UNIQUE_GRPS.join('/')} 且非空）`)
  const present = new Set(db.prepare('SELECT DISTINCT grp FROM item_unique_detail').all().map((r) => r.grp))
  for (const g of UNIQUE_GRPS) {
    if (present.has(g)) console.log(`[check-data] ✓ item_unique_detail 分组 ${g} 存在`)
    else fail(`item_unique_detail 缺分组：${g}`)
  }
  const row = db.prepare('SELECT COUNT(*) t, SUM(icon IS NOT NULL) c FROM item_unique_detail').get()
  const pct = row.t ? (row.c / row.t) * 100 : 0
  if (pct >= UNIQUE_ICON_MIN) console.log(`[check-data] ✓ item_unique_detail 图标覆盖率 ${pct.toFixed(1)}% (${row.c}/${row.t}) ≥ ${UNIQUE_ICON_MIN}%`)
  else fail(`item_unique_detail 图标覆盖率 ${pct.toFixed(1)}% (${row.c}/${row.t}) 低于阈值 ${UNIQUE_ICON_MIN}%`)
}

// 4.6 item_base_detail 详情补抓效果：原「详情零行」重灾分类——
//   Relics / Trial_Coins / Vault_Keys 的 tt_en 非 NULL 行（非通货单源）中 lines 为空占比 < 30%。
const HEAVY_ITEM_CLASSES = ['Relics', 'Trial_Coins', 'Vault_Keys']
const HEAVY_ZERO_MAX = 30
if (existing.has('item_base_detail')) {
  for (const cls of HEAVY_ITEM_CLASSES) {
    const row = db
      .prepare(
        `SELECT COUNT(*) t,
                SUM(CASE WHEN json_array_length(json_extract(tt_en,'$.lines'))=0 THEN 1 ELSE 0 END) z
         FROM item_base_detail WHERE cls=? AND tt_en IS NOT NULL`
      )
      .get(cls)
    if (!row.t) {
      console.log(`[check-data] · item_base_detail ${cls}：无自带详情行（全通货单源或空分类），跳过零行占比校验`)
      continue
    }
    const pct = (row.z / row.t) * 100
    if (pct < HEAVY_ZERO_MAX) console.log(`[check-data] ✓ item_base_detail ${cls} 零行占比 ${pct.toFixed(1)}% (${row.z}/${row.t}) < ${HEAVY_ZERO_MAX}%`)
    else fail(`item_base_detail ${cls} 零行占比 ${pct.toFixed(1)}% (${row.z}/${row.t}) ≥ ${HEAVY_ZERO_MAX}%（详情补抓未生效？）`)
  }
}

// 5.（已移除）做装通货机制参数已代码化为 craft-solver catalog/omens 常量，不再入库校验。

// 5.1 译名词典不得覆盖官方译名：trade2 已给出繁中名的物品，item_term 里不应再有它
if (existing.has('item_term')) {
  const shadow = db
    .prepare('SELECT t.term_en e FROM item_term t WHERE EXISTS (SELECT 1 FROM item i WHERE i.name_en = t.term_en AND i.market_name_tw IS NOT NULL)')
    .all()
  if (shadow.length === 0) console.log('[check-data] ✓ item_term 无覆盖官方译名的词条')
  else fail(`item_term 有 ${shadow.length} 条覆盖官方译名：${shadow.slice(0, 5).map((r) => r.e).join('、')}…`)
}

// 6. 异界标记（build-atlas-marks 生成）：换界石与 8 类碑牌词缀池非空、预设齐全、传言评级合法
if (existing.has('atlas_mark_affix') && existing.has('expedition_rumour')) {
  const byTarget = Object.fromEntries(
    db.prepare('SELECT target, COUNT(*) n FROM atlas_mark_affix GROUP BY target').all().map((r) => [r.target, r.n])
  )
  for (const t of ['waystone', 'tablet']) {
    if ((byTarget[t] ?? 0) > 0) console.log(`[check-data] ✓ 异界标记 ${t} 词缀 ${byTarget[t]} 条`)
    else fail(`异界标记 ${t} 词缀池为空；请运行 node pipeline/build-atlas-marks/index.mjs`)
  }
  const kinds = new Set(
    db.prepare("SELECT kinds FROM atlas_mark_affix WHERE target='tablet'").all().flatMap((r) => r.kinds.split(','))
  )
  for (const k of ['common', 'breach', 'abyss', 'ritual', 'delirium', 'temple', 'overseer', 'expedition']) {
    if (!kinds.has(k)) fail(`异界标记缺碑牌类别：${k}`)
  }
  const presets = db.prepare('SELECT COUNT(*) n FROM atlas_mark_affix WHERE preset = 1').get().n
  if (presets > 0) console.log(`[check-data] ✓ 异界标记预设 ${presets} 条`)
  else fail('异界标记没有预设')
  const badGrade = db
    .prepare("SELECT area_id FROM expedition_rumour WHERE grade NOT IN ('S+','S','A+','A','B+','B','C','D')")
    .all()
  if (badGrade.length) fail(`岛屿传言评级非法：${badGrade.map((r) => r.area_id).join(', ')}`)
}
if (existing.has('atlas_map')) {
  const maps = db.prepare('SELECT COUNT(*) n FROM atlas_map').get().n
  const blank = db.prepare("SELECT area_id FROM atlas_map WHERE name_en = '' OR name_tw = '' OR name_cn = ''").all()
  if (blank.length) fail(`异界地图缺名称：${blank.map((r) => r.area_id).join(', ')}`)
  if (maps >= 80) console.log(`[check-data] ✓ 异界地图 ${maps} 张`)
  else fail(`异界地图只有 ${maps} 张（应约 90 张）；请运行 node pipeline/build-atlas-marks/index.mjs`)
}

// 6.5 异界导航（PoE2 1.0 征服者招募兵种 + 玩家藏身处奖励）
if (existing.has('conquerors_troop') && existing.has('conquerors_recruit') && existing.has('hideout_reward')) {
  const troops = db.prepare('SELECT COUNT(*) n FROM conquerors_troop').get().n
  const recruits = db.prepare('SELECT COUNT(*) n FROM conquerors_recruit').get().n
  const portraits = new Set()
  if (!db.prepare('PRAGMA table_info(conquerors_troop)').all().some((c) => c.name === 'detail_json')) {
    fail('缺少兵种详情列，请运行 node pipeline/build-atlas-nav/index.mjs --details-only')
  } else {
    for (const { id, detail_json } of db.prepare('SELECT id, detail_json FROM conquerors_troop').all()) {
      const detail = JSON.parse(detail_json)
      if (!detail?.life || !detail.damage || !['cn', 'tw', 'en'].every((lang) => {
        const text = detail.text?.[lang]
        return text?.name && text.faction && text.tags && Array.isArray(text.traits) && Array.isArray(text.resistances)
      })) fail(`兵种详情缺失 ${id}`)
      const path = detail?.portrait
      if (!/^hover-art\/troop-[\w-]+\.webp$/.test(path) || !existsSync(join(ROOT, '../shared/assets', path))) {
        fail(`兵种头像缺失 ${id}`)
      }
      portraits.add(path)
    }
    console.log(`[check-data] ✓ 兵种三语资料 ${troops} 条，头像 ${portraits.size} 张`)
  }
  const rewards = db.prepare('SELECT COUNT(*) n FROM hideout_reward').get().n
  const t0 = db.prepare("SELECT COUNT(*) n FROM hideout_reward WHERE default_tier = 't0'").get().n
  if (troops >= 100 && recruits >= 80 && rewards >= 1000 && t0 >= 5) {
    console.log(`[check-data] ✓ 异界导航目录：兵种 ${troops} / 招募行 ${recruits} / 藏身处奖励 ${rewards}（T0 ${t0}）`)
  } else {
    fail(`异界导航目录行数不足：troops=${troops}, recruits=${recruits}, rewards=${rewards}, t0=${t0}`)
  }
}

// 7. 热门 Build 域（Schema v8）：1.0 起按季收录（1.0 期间 Standard 为空，2.0 起将上季沉淀进 Standard）、阶段齐全、JSON 可解析、暗金与黄装目标无断链
if (existing.has('build_archetype') && existing.has('build_entry') && existing.has('build_stage') && existing.has('build_slot_item')) {
  const tracks = Object.fromEntries(
    db.prepare('SELECT track, COUNT(*) n FROM build_entry GROUP BY track').all().map((r) => [r.track, r.n])
  )
  const seasonCount = tracks.season ?? 0
  const standardCount = tracks.standard ?? 0
  if (seasonCount >= 12) {
    console.log(`[check-data] ✓ 热门 Build 目录校验通过：Season ${seasonCount} 条 / Standard ${standardCount} 条`)
  } else {
    fail(`热门 Build 当季数量不足：Season=${seasonCount}, Standard=${standardCount}（Season 应 ≥ 12）`)
  }
  const stageKeys = new Set(db.prepare('SELECT DISTINCT stage_key FROM build_stage').all().map((r) => r.stage_key))
  for (const k of ['starter', 'endgame_budget', 'endgame_bis']) {
    if (!stageKeys.has(k)) fail(`热门 Build 缺少阶段类型：${k}`)
  }
  const badUnique = db.prepare("SELECT COUNT(*) n FROM build_slot_item WHERE item_kind='unique' AND item_id IS NULL").get().n
  if (badUnique === 0) console.log('[check-data] ✓ build_slot_item 全部暗金槽均强引用 item.id')
  else fail(`build_slot_item 有 ${badUnique} 个暗金槽缺 item_id`)

  const badRare = db.prepare("SELECT COUNT(*) n FROM build_slot_item WHERE item_kind='rare_craft' AND (base_code IS NULL OR craft_targets_json IS NULL)").get().n
  if (badRare === 0) console.log('[check-data] ✓ build_slot_item 全部黄装槽均带 base_code 与做装目标')
  else fail(`build_slot_item 有 ${badRare} 个黄装槽缺 base_code 或 craft_targets_json`)

  let badJson = 0
  for (const row of db.prepare('SELECT id, skill_groups_json, ascendancy_order_json, keystones_json FROM build_stage').all()) {
    try {
      const sgs = JSON.parse(row.skill_groups_json)
      JSON.parse(row.ascendancy_order_json)
      JSON.parse(row.keystones_json)
      if (!Array.isArray(sgs) || sgs.length === 0) badJson++
    } catch { badJson++ }
  }
  for (const row of db.prepare("SELECT id, craft_targets_json FROM build_slot_item WHERE item_kind='rare_craft'").all()) {
    try {
      const targets = JSON.parse(row.craft_targets_json)
      if (!Array.isArray(targets) || targets.length === 0) badJson++
    } catch { badJson++ }
  }
  if (badJson === 0) console.log('[check-data] ✓ build_stage / build_slot_item 结构化 JSON 全部合法')
  else fail(`热门 Build 存在 ${badJson} 条非法或空 JSON 载荷`)
}

const metaSnap = existing.has('meta')
  ? Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]))
  : {}

db.close()

if (failed) { console.error('[check-data] 数据健康检查未通过'); process.exit(1) }

if (ACCEPT_BASELINE) {
  const nextBaseline = {
    updatedAt: new Date().toISOString(),
    gameVersion: metaSnap.game_version ?? '',
    dataRev: metaSnap.data_rev ?? '',
    schemaVersion: userVersion,
    tables: currentCounts
  }
  writeFileSync(BASELINE_PATH, JSON.stringify(nextBaseline, null, 2) + '\n')
  console.log(`[check-data] ✓ 已更新基线快照：${BASELINE_PATH}`)
}

console.log('[check-data] game.db 数据健康检查通过')
