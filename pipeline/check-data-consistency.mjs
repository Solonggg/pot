/**
 * game.db 健康检查（游戏数据 SQLite 化 · 设计 §4；v3 归属布尔字段化 · 设计 §9）——替代旧双副本 MD5 校验。
 * 校验项：
 *   0. PRAGMA user_version = 3（Schema v3 归属布尔字段化）；
 *   1. 全部预期表存在且行数 > 0；stat_base=4959 精确对账；各 in_* 列求和对齐组行数（合计 8054）；
 *   2. PRAGMA foreign_key_check 干净（无外键违规）；
 *   3. craft_mod text_cn 覆盖率阈值（低于即失败，退出码 1）；
 *   4. 游戏内容五表（fx_skill/fx_gem_detail/currency_detail/unique_detail/atlas_payload）
 *      存在且行数达阈值，tt_en/json 列抽样 JSON.parse 通过；
 *   5. 异界策略（atlas_payload 单行）8 机制齐全、词缀池非空、statId 回填率 ≥ 60%；
 *   6. 天赋树/异界树（tree_payload 两行）JSON 可解析、passive nodes ≥ 4100 且 classes=12、
 *      atlas nodes ≥ 459、两树全部节点均有数值 x/y、图集清单齐（含 skills/skills-disabled/
 *      mastery-effect-active）、passive iconPath 覆盖 ≥ 4500；官网权威合并字段（passive）：
 *      mastery masteryEffect 覆盖 ≥ 300、带 offsetX/offsetY 升华 ≥ 20（官网实测 25）、unused 升华 ≥ 2、mco 节点 ≥ 10。
 * 任一失败以非零码中断（打包前 check:data）。
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DB_PATH = join(ROOT, 'resources/game.db')

const EXPECTED_TABLES = [
  'meta', 'stat_group', 'stat_base', 'stat_tag', 'item', 'currency', 'currency_alias', 'currency_effect',
  'filter', 'filter_option', 'league',
  'craft_class', 'craft_mod', 'craft_essence', 'craft_socketable',
  'craft_family_label', 'craft_weight', 'craft_exclusion', 'craft_tag'
]
// Schema v3 归属布尔字段化精确对账（设计 §9 验收）：
// stat_base = distinct(hash, text_en, translated) = 4959；各 in_<prefix> 列求和 = 组行数（合计 8054）。
const EXACT_COUNTS = { stat_base: 4959 }
// 各前缀归属布尔列求和须对齐组行数（旧 stat_group_map 各组 8054 行透视而来）
const IN_COL_COUNTS = {
  in_pseudo: 36, in_explicit: 3075, in_implicit: 182, in_fractured: 1173, in_crafted: 1019,
  in_enchant: 999, in_rune: 523, in_desecrated: 753, in_sanctum: 164, in_skill: 130
}
const EXPECTED_USER_VERSION = 3
// craft_mod text_cn 覆盖率下限（%）。
// 设计 §21：预翻译小数正则修复（Leech 系）+ 手工补充表（reduced Attribute Requirements）
// 后，真实可译率由 93.04% 升至 97.43%；第二批手工表（poe2db 三语页对齐补录 50 模板）
// 后升至 99.92%（7370/7376，仅剩 6 行 poe2db cn/tw 页亦未翻译的原始 stat key 文本）。
// 阈值按新覆盖率上调、留 1% 余量取 98（既拦截真实翻译回归，又容忍单次抓取的少量新增缺口）。
const CN_COVERAGE_MIN = 98

let failed = false
const fail = (msg) => { console.error(`[check-data] ✗ ${msg}`); failed = true }

if (!existsSync(DB_PATH)) {
  console.error(`[check-data] ✗ 找不到 ${DB_PATH}；请先运行 pipeline:lexicon 与 pipeline:craft`)
  process.exit(1)
}

const db = new DatabaseSync(DB_PATH, { readOnly: true })

// 0. Schema 版本
const uv = db.prepare('PRAGMA user_version').get().user_version
if (uv === EXPECTED_USER_VERSION) console.log(`[check-data] ✓ user_version = ${uv}`)
else fail(`user_version = ${uv}，预期 ${EXPECTED_USER_VERSION}`)

// 1. 表存在且行数 > 0；stat_base 精确对账（in_* 求和见 1.5）
const existing = new Set(
  db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
)
for (const t of EXPECTED_TABLES) {
  if (!existing.has(t)) { fail(`表缺失：${t}`); continue }
  const c = db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c
  const exact = EXACT_COUNTS[t]
  if (exact !== undefined) {
    if (c === exact) console.log(`[check-data] ✓ ${t}: ${c} 行（精确对账）`)
    else fail(`表 ${t} 行数 ${c}，预期 ${exact}`)
  } else if (c > 0) console.log(`[check-data] ✓ ${t}: ${c} 行`)
  else fail(`表 ${t} 行数为 0`)
}

// 1.5 各 in_<prefix> 布尔列求和对齐组行数（合计须 = 8054）
if (existing.has('stat_base')) {
  let inSum = 0
  for (const [col, exp] of Object.entries(IN_COL_COUNTS)) {
    const v = db.prepare(`SELECT SUM(${col}) s FROM stat_base`).get().s ?? 0
    inSum += v
    if (v === exp) console.log(`[check-data] ✓ stat_base.${col} 求和 ${v}（组行数对齐）`)
    else fail(`stat_base.${col} 求和 ${v}，预期 ${exp}`)
  }
  if (inSum === 8054) console.log(`[check-data] ✓ 全部 in_* 求和 ${inSum}（旧 stat 全量 8054 对齐）`)
  else fail(`全部 in_* 求和 ${inSum}，预期 8054`)
}

// 2. 外键完好
const fkViolations = db.prepare('PRAGMA foreign_key_check').all()
if (fkViolations.length === 0) console.log('[check-data] ✓ foreign_key_check 干净')
else {
  fail(`foreign_key_check 发现 ${fkViolations.length} 处违规`)
  for (const v of fkViolations.slice(0, 10)) console.error(`    ${JSON.stringify(v)}`)
}

// 3. craft_mod text_cn 覆盖率
if (existing.has('craft_mod')) {
  const row = db.prepare('SELECT COUNT(*) t, SUM(text_cn IS NOT NULL) cn FROM craft_mod').get()
  const pct = row.t ? (row.cn / row.t) * 100 : 0
  const pctStr = pct.toFixed(2)
  if (pct >= CN_COVERAGE_MIN) console.log(`[check-data] ✓ craft_mod text_cn 覆盖率 ${pctStr}% (${row.cn}/${row.t}) ≥ ${CN_COVERAGE_MIN}%`)
  else fail(`craft_mod text_cn 覆盖率 ${pctStr}% (${row.cn}/${row.t}) 低于阈值 ${CN_COVERAGE_MIN}%`)
}

// 4. 游戏内容详情五表（fx-skills / fx-gem-details / currency-details / unique-details / atlas 迁入 game.db）：
//    存在且行数达阈值；tt_en/json 列抽一行 JSON.parse 校验（结构可解析）。
const DETAIL_TABLES = [
  { name: 'fx_skill', min: 600, jsonCol: null },
  { name: 'fx_gem_detail', min: 500, jsonCol: 'tt_en' }, // 主动+精神 ~407 + 辅助 ~557 → 约 960 行，阈值留余量
  { name: 'currency_detail', min: 674, jsonCol: 'tt_en' }, // 多分类列表页并集（含未切割/血脉宝石）产出 749 行，阈值留 10% 余量
  // unique_detail：poe2db Unique_item 四卡 slug 并集。栽培卡 48 件与武器/护甲/其他三卡完全重叠（0 新 slug），
  // 故四卡去重后 = 445 件（页面「/493」把 48 栽培重复计一次）。表按 name_en 主键，全量 = 445 行，
  // 非 493。阈值取 493×0.8=394 与旧 400 中较大者 400（留抓取残缺容错）。
  { name: 'unique_detail', min: 400, jsonCol: 'tt_en' },
  { name: 'item_detail', min: 1960, jsonCol: null }, // 物品域各分类页并集，实测 2450 行，阈值 = 8 折向下取整；tt_en 可 NULL（通货单源），抽样/JOIN 校验见 4.4
  { name: 'atlas_payload', exact: 1, jsonCol: 'json' }
]
for (const t of DETAIL_TABLES) {
  if (!existing.has(t.name)) { fail(`表缺失：${t.name}（请运行 pipeline:atlas 与 build-fx-skills）`); continue }
  const c = db.prepare(`SELECT COUNT(*) c FROM ${t.name}`).get().c
  if (t.exact !== undefined) {
    if (c === t.exact) console.log(`[check-data] ✓ ${t.name}: ${c} 行（精确对账）`)
    else { fail(`表 ${t.name} 行数 ${c}，预期 ${t.exact}`); continue }
  } else if (c >= t.min) console.log(`[check-data] ✓ ${t.name}: ${c} 行 ≥ ${t.min}`)
  else { fail(`表 ${t.name} 行数 ${c} 低于阈值 ${t.min}`); continue }
  // JSON 列抽查：取一行解析，失败即坏数据
  if (t.jsonCol) {
    const sample = db.prepare(`SELECT ${t.jsonCol} j FROM ${t.name} LIMIT 1`).get()
    try {
      JSON.parse(sample.j)
      console.log(`[check-data] ✓ ${t.name}.${t.jsonCol} 抽样 JSON.parse 通过`)
    } catch (e) {
      fail(`${t.name}.${t.jsonCol} 抽样 JSON.parse 失败：${e.message}`)
    }
  }
}

// 4.1 fx_gem_detail.attr 值域校验（技能库属性分类）：非空且 ∈ {str,dex,int,spirit,none}。
if (existing.has('fx_gem_detail')) {
  const cols = db.prepare('PRAGMA table_info(fx_gem_detail)').all()
  if (!cols.some((c) => c.name === 'attr')) {
    fail('fx_gem_detail 缺 attr 列（请重跑 build-fx-skills 管线）')
  } else {
    const bad = db
      .prepare("SELECT COUNT(*) n FROM fx_gem_detail WHERE attr IS NULL OR attr NOT IN ('str','dex','int','spirit','none')")
      .get().n
    if (bad === 0) console.log('[check-data] ✓ fx_gem_detail.attr 全部合法（str/dex/int/spirit/none）')
    else fail(`fx_gem_detail.attr 非法值 ${bad} 行（应 ∈ str/dex/int/spirit/none 且非空）`)
  }
}

// 4.2 fx_gem_detail.kind 值域校验（辅助/血脉/元技能宝石入库）：非空且 ∈ {active,support,lineage,meta}，且 support/lineage/meta 行数各达阈值。
//     poe2db Support_Gems 页把血脉辅助宝石（Lineage_Supports）混排在普通辅助中，管线据 Lineage_Supports 页剥离为 kind='lineage'；
//     Skill_Gems 页把元技能宝石（Meta_Skill_Gem，触发/图腾载体等）混排在普通主动中，管线据 Meta_Skill_Gem 页剥离为 kind='meta'。
//     阈值 = 各类真实行数的 8 折（防抓取残缺入库）；SUPPORT_MIN 对应剥离后普通辅助（实测 480×0.8），
//     LINEAGE_MIN 对应血脉宝石（实测 76×0.8），META_MIN 对应元技能宝石（实测 29×0.8）。
const SUPPORT_MIN = 384
const LINEAGE_MIN = 60
const META_MIN = 23
if (existing.has('fx_gem_detail')) {
  const cols = db.prepare('PRAGMA table_info(fx_gem_detail)').all()
  if (!cols.some((c) => c.name === 'kind')) {
    fail('fx_gem_detail 缺 kind 列（请重跑 build-fx-skills 管线）')
  } else {
    const bad = db
      .prepare("SELECT COUNT(*) n FROM fx_gem_detail WHERE kind IS NULL OR kind NOT IN ('active','support','lineage','meta')")
      .get().n
    if (bad === 0) console.log('[check-data] ✓ fx_gem_detail.kind 全部合法（active/support/lineage/meta）')
    else fail(`fx_gem_detail.kind 非法值 ${bad} 行（应 ∈ active/support/lineage/meta 且非空）`)
    const sup = db.prepare("SELECT COUNT(*) n FROM fx_gem_detail WHERE kind='support'").get().n
    if (sup >= SUPPORT_MIN) console.log(`[check-data] ✓ fx_gem_detail 辅助宝石 ${sup} 行 ≥ ${SUPPORT_MIN}`)
    else fail(`fx_gem_detail 辅助宝石行数 ${sup} 低于阈值 ${SUPPORT_MIN}`)
    const lin = db.prepare("SELECT COUNT(*) n FROM fx_gem_detail WHERE kind='lineage'").get().n
    if (lin >= LINEAGE_MIN) console.log(`[check-data] ✓ fx_gem_detail 血脉宝石 ${lin} 行 ≥ ${LINEAGE_MIN}`)
    else fail(`fx_gem_detail 血脉宝石行数 ${lin} 低于阈值 ${LINEAGE_MIN}`)
    const met = db.prepare("SELECT COUNT(*) n FROM fx_gem_detail WHERE kind='meta'").get().n
    if (met >= META_MIN) console.log(`[check-data] ✓ fx_gem_detail 元技能宝石 ${met} 行 ≥ ${META_MIN}`)
    else fail(`fx_gem_detail 元技能宝石行数 ${met} 低于阈值 ${META_MIN}`)
  }
}

// 4.3 item_detail.grp 值域校验（物品域 UI 大类分组）：非空且 ∈ 九个 group。
const ITEM_GROUPS = ['weapon', 'offhand', 'armour', 'jewellery', 'flask', 'jewel', 'currency', 'map', 'other']
if (existing.has('item_detail')) {
  const inList = ITEM_GROUPS.map((g) => `'${g}'`).join(',')
  const bad = db
    .prepare(`SELECT COUNT(*) n FROM item_detail WHERE grp IS NULL OR grp NOT IN (${inList})`)
    .get().n
  if (bad === 0) console.log(`[check-data] ✓ item_detail.grp 全部合法（${ITEM_GROUPS.join('/')}）`)
  else fail(`item_detail.grp 非法值 ${bad} 行（应 ∈ ${ITEM_GROUPS.join('/')} 且非空）`)
}

// 4.4 item_detail 通货详情单源统一校验（数据修复批次 1）：
//   - name_en 列非空（供与 currency_detail JOIN）；
//   - tt_en 允许 NULL（通货重名行置空走单源），但 tt_en IS NULL 的行必须能按 name_en 在 currency_detail 命中
//     （LEFT JOIN 断链数 = 0，否则读侧 COALESCE 后仍无详情）；
//   - tt_en 非 NULL 抽样 JSON.parse 通过（替代原 DETAIL_TABLES 通用抽样，避开可能命中的 NULL 行）。
if (existing.has('item_detail') && existing.has('currency_detail')) {
  const nameNull = db.prepare('SELECT COUNT(*) n FROM item_detail WHERE name_en IS NULL').get().n
  if (nameNull === 0) console.log('[check-data] ✓ item_detail.name_en 全部非空')
  else fail(`item_detail.name_en 为空 ${nameNull} 行（应始终写入英文名供单源 JOIN）`)

  const broken = db
    .prepare(
      `SELECT COUNT(*) n FROM item_detail i
       LEFT JOIN currency_detail c ON c.name_en = i.name_en
       WHERE i.tt_en IS NULL AND c.tt_en IS NULL`
    )
    .get().n
  if (broken === 0) console.log('[check-data] ✓ item_detail 通货单源 JOIN 无断链（tt_en 置空行均命中 currency_detail）')
  else fail(`item_detail 通货单源 JOIN 断链 ${broken} 行（tt_en 置空但 currency_detail 无对应 name_en）`)

  const blanked = db.prepare('SELECT COUNT(*) n FROM item_detail WHERE tt_en IS NULL').get().n
  console.log(`[check-data] · item_detail 通货单源置空 ${blanked} 行（读侧 JOIN currency_detail 取全量详情）`)

  const sample = db.prepare('SELECT tt_en j FROM item_detail WHERE tt_en IS NOT NULL LIMIT 1').get()
  if (sample) {
    try {
      JSON.parse(sample.j)
      console.log('[check-data] ✓ item_detail.tt_en 抽样 JSON.parse 通过（非 NULL 行）')
    } catch (e) {
      fail(`item_detail.tt_en 抽样 JSON.parse 失败：${e.message}`)
    }
  } else fail('item_detail 无 tt_en 非 NULL 行（疑似全部被置空，异常）')
} else if (existing.has('item_detail')) {
  fail('item_detail 存在但 currency_detail 缺失，无法校验通货单源 JOIN（请先跑 build-fx-skills 管线）')
}

// 4.5 unique_detail.grp 值域 + 图标覆盖（数据修复批次 2）：
//   - grp 非空且 ∈ {weapon,armour,other,cultivated}，且四值齐全（栽培分组必须落库）；
//   - icon 覆盖率 ≥ 95%（poe2db 列表页每件传奇都带图标 CDN，个别下载失败容忍）。
const UNIQUE_GRPS = ['weapon', 'armour', 'other', 'cultivated']
const UNIQUE_ICON_MIN = 95
if (existing.has('unique_detail')) {
  const ucols = db.prepare('PRAGMA table_info(unique_detail)').all().map((c) => c.name)
  if (!ucols.includes('grp')) {
    fail('unique_detail 缺 grp 列（请重跑 build-fx-skills 管线）')
  } else {
    const inList = UNIQUE_GRPS.map((g) => `'${g}'`).join(',')
    const bad = db
      .prepare(`SELECT COUNT(*) n FROM unique_detail WHERE grp IS NULL OR grp NOT IN (${inList})`)
      .get().n
    if (bad === 0) console.log(`[check-data] ✓ unique_detail.grp 全部合法（${UNIQUE_GRPS.join('/')}）`)
    else fail(`unique_detail.grp 非法值 ${bad} 行（应 ∈ ${UNIQUE_GRPS.join('/')} 且非空）`)
    // 四分组齐全
    const present = new Set(db.prepare('SELECT DISTINCT grp FROM unique_detail').all().map((r) => r.grp))
    for (const g of UNIQUE_GRPS) {
      if (present.has(g)) console.log(`[check-data] ✓ unique_detail 分组 ${g} 存在`)
      else fail(`unique_detail 缺分组：${g}`)
    }
  }
  if (!ucols.includes('icon')) {
    fail('unique_detail 缺 icon 列（请重跑 build-fx-skills 管线）')
  } else {
    const row = db.prepare('SELECT COUNT(*) t, SUM(icon IS NOT NULL) c FROM unique_detail').get()
    const pct = row.t ? (row.c / row.t) * 100 : 0
    if (pct >= UNIQUE_ICON_MIN) console.log(`[check-data] ✓ unique_detail 图标覆盖率 ${pct.toFixed(1)}% (${row.c}/${row.t}) ≥ ${UNIQUE_ICON_MIN}%`)
    else fail(`unique_detail 图标覆盖率 ${pct.toFixed(1)}% (${row.c}/${row.t}) 低于阈值 ${UNIQUE_ICON_MIN}%`)
  }
}

// 4.6 item_detail 详情补抓效果（数据修复批次 2）：原「详情零行」重灾分类——
//   Relics / Trial_Coins / Vault_Keys 的 tt_en 非 NULL 行（非通货单源）中 lines 为空占比 < 30%。
//   poe2db 这些物品的正文（flavour/hint/mod）在逐详情页 popup 里，管线已逐个补抓；补抓后应显著改善。
const HEAVY_ITEM_CLASSES = ['Relics', 'Trial_Coins', 'Vault_Keys']
const HEAVY_ZERO_MAX = 30
if (existing.has('item_detail')) {
  for (const cls of HEAVY_ITEM_CLASSES) {
    const row = db
      .prepare(
        `SELECT COUNT(*) t,
                SUM(CASE WHEN json_array_length(json_extract(tt_en,'$.lines'))=0 THEN 1 ELSE 0 END) z
         FROM item_detail WHERE cls=? AND tt_en IS NOT NULL`
      )
      .get(cls)
    if (!row.t) {
      console.log(`[check-data] · item_detail ${cls}：无自带详情行（全通货单源或空分类），跳过零行占比校验`)
      continue
    }
    const pct = (row.z / row.t) * 100
    if (pct < HEAVY_ZERO_MAX) console.log(`[check-data] ✓ item_detail ${cls} 零行占比 ${pct.toFixed(1)}% (${row.z}/${row.t}) < ${HEAVY_ZERO_MAX}%`)
    else fail(`item_detail ${cls} 零行占比 ${pct.toFixed(1)}% (${row.z}/${row.t}) ≥ ${HEAVY_ZERO_MAX}%（详情补抓未生效？）`)
  }
}

// 5. 异界策略数据（game.db atlas_payload 单行）：8 机制齐全、有碑牌机制词缀非空、statId 回填率
const EXPECTED_MECHANICS = ['breach', 'abyss', 'ritual', 'delirium', 'chaos-trial', 'expedition', 'temple', 'sekhema']
// 无石板/无词缀机制（走攻略卡）
const GUIDE_ONLY = new Set(['chaos-trial'])
if (!existing.has('atlas_payload')) {
  fail('找不到 atlas_payload 表；请先运行 node pipeline/build-atlas-strategies/index.mjs')
} else {
  const payloadRow = db.prepare("SELECT json FROM atlas_payload WHERE key='data'").get()
  const atlas = payloadRow ? JSON.parse(payloadRow.json) : { mechanics: [] }
  const keys = new Set((atlas.mechanics ?? []).map((m) => m.key))
  for (const k of EXPECTED_MECHANICS) {
    if (keys.has(k)) console.log(`[check-data] ✓ 异界机制 ${k} 存在`)
    else fail(`异界策略缺机制：${k}`)
  }
  let totalAffix = 0
  let totalStat = 0
  for (const m of atlas.mechanics ?? []) {
    totalAffix += m.affixPool.length
    totalStat += m.affixPool.filter((a) => a.statId).length
    // 有石板/圣物的机制（非攻略卡）词缀池须非空
    if (!GUIDE_ONLY.has(m.key) && m.affixPool.length === 0) fail(`机制 ${m.key} 词缀池为空`)
    // 有词缀就该有 statId 回填（避免全 null 的坏数据）
    if (m.affixPool.length > 0 && m.affixPool.every((a) => !a.statId)) fail(`机制 ${m.key} 全部词缀 statId 为空`)
  }
  const pct = totalAffix ? (totalStat / totalAffix) * 100 : 0
  const ATLAS_STAT_MIN = 60 // 设计验收：statId 回填率 ≥ 60%
  if (pct >= ATLAS_STAT_MIN) console.log(`[check-data] ✓ 异界词缀 statId 回填率 ${pct.toFixed(1)}% (${totalStat}/${totalAffix}) ≥ ${ATLAS_STAT_MIN}%`)
  else fail(`异界词缀 statId 回填率 ${pct.toFixed(1)}% (${totalStat}/${totalAffix}) 低于阈值 ${ATLAS_STAT_MIN}%`)
}

// 6. 天赋树 / 异界树数据（game.db tree_payload 两行）：
//    exact 2 行 + json 可解析；深检 passive nodes ≥ 4100（5153 的 8 折）、atlas nodes ≥ 459（574 的 8 折）、
//    passive classes 长度 12、两树全部节点均有数值 x/y。
const TREE_PASSIVE_NODES_MIN = 4100
const TREE_ATLAS_NODES_MIN = 459
const TREE_PASSIVE_CLASSES = 12
if (!existing.has('tree_payload')) {
  fail('找不到 tree_payload 表；请先运行 npm run pipeline:trees')
} else {
  const cnt = db.prepare('SELECT COUNT(*) c FROM tree_payload').get().c
  if (cnt === 2) console.log('[check-data] ✓ tree_payload: 2 行（精确对账）')
  else fail(`tree_payload 行数 ${cnt}，预期 2`)

  const rows = db.prepare('SELECT tree, json FROM tree_payload').all()
  const byTree = {}
  for (const r of rows) {
    try {
      byTree[r.tree] = JSON.parse(r.json)
      console.log(`[check-data] ✓ tree_payload[${r.tree}] JSON.parse 通过`)
    } catch (e) {
      fail(`tree_payload[${r.tree}] JSON.parse 失败：${e.message}`)
    }
  }

  // 全部节点均有数值 x/y（预计算坐标缺失即坏数据）
  const checkXY = (tree, payload) => {
    if (!payload || !payload.nodes) return fail(`tree_payload[${tree}] 缺 nodes`)
    let bad = 0
    for (const id in payload.nodes) {
      const n = payload.nodes[id]
      if (typeof n.x !== 'number' || !Number.isFinite(n.x) || typeof n.y !== 'number' || !Number.isFinite(n.y)) bad++
    }
    if (bad === 0) console.log(`[check-data] ✓ tree_payload[${tree}] 全部节点均有数值 x/y`)
    else fail(`tree_payload[${tree}] ${bad} 个节点缺数值 x/y`)
  }

  // 官网渲染图集清单（还原官网观感所需）：连线 / 节点框 / 技能亮暗态 / 专精特效 / 群组底图 均须在册。
  const REQUIRED_SPRITES = [
    'background', 'group-background', 'frame', 'line',
    'skills', 'skills-disabled', 'mastery-effect-active'
  ]
  const checkSprites = (tree, payload) => {
    const sa = payload?.spriteAssets || {}
    const miss = REQUIRED_SPRITES.filter((k) => !sa[k] || !sa[k].json || !sa[k].image)
    if (miss.length === 0) console.log(`[check-data] ✓ tree_payload[${tree}] 图集清单齐（含 skills/skills-disabled/mastery-effect-active）`)
    else fail(`tree_payload[${tree}] 图集清单缺：${miss.join(', ')}`)
  }
  // passive 图标图集键（iconPath）覆盖率：normal/notable/keystone 应绝大多数命中（mastery/atlas 树除外）。
  const TREE_PASSIVE_ICONPATH_MIN = 4500
  const checkIconPath = (tree, payload) => {
    let withPath = 0
    for (const id in payload.nodes) if (payload.nodes[id].iconPath) withPath++
    if (withPath >= TREE_PASSIVE_ICONPATH_MIN) console.log(`[check-data] ✓ tree_payload[${tree}] iconPath 覆盖 ${withPath} ≥ ${TREE_PASSIVE_ICONPATH_MIN}`)
    else fail(`tree_payload[${tree}] iconPath 覆盖 ${withPath} 低于阈值 ${TREE_PASSIVE_ICONPATH_MIN}`)
  }
  // 官网权威合并（passive）：mastery 专精特效贴图 / mco 多选选项节点 / 升华平移锚点 / 废弃升华。
  // 阈值取官网实测值的保守下限：masteryEffect 368、mco 15、unused 14（下限 2）。
  // 升华 offset：官网 internal-api 仅现役 8 职业（Witch/Ranger/Warrior/Sorceress/Huntress/Mercenary/
  //   Monk/Druid）带升华子树，共 25 条（含 Witch3b、含 name===null 的 Ranger2/Druid3，官方均带 offset）；
  //   4 个 PoE1 遗留职业（Marauder/Duelist/Shadow/Templar）在官网为空壳、无升华，故 poe2db 那 12 条
  //   [DNT-UNUSED] 升华无官方 offset（正确不计）。实测 25，阈值取 20 留余量。
  const TREE_MASTERY_EFFECT_MIN = 300
  const TREE_MCO_MIN = 10
  const TREE_ASC_OFFSET_MIN = 20
  const TREE_ASC_UNUSED_MIN = 2
  const checkOfficialMerge = (payload) => {
    let masteryEffect = 0
    let mco = 0
    for (const id in payload.nodes) {
      const n = payload.nodes[id]
      if (n.masteryEffect) masteryEffect++
      if (n.mco) mco++
    }
    let ascOffset = 0
    let ascUnused = 0
    for (const cl of payload.classes || []) {
      for (const a of cl.ascendancies || []) {
        if (typeof a.offsetX === 'number' && typeof a.offsetY === 'number') ascOffset++
        if (a.unused) ascUnused++
      }
    }
    if (masteryEffect >= TREE_MASTERY_EFFECT_MIN) console.log(`[check-data] ✓ tree_payload[passive] mastery masteryEffect 覆盖 ${masteryEffect} ≥ ${TREE_MASTERY_EFFECT_MIN}`)
    else fail(`tree_payload[passive] mastery masteryEffect 覆盖 ${masteryEffect} 低于阈值 ${TREE_MASTERY_EFFECT_MIN}（官网合并失败？）`)
    if (mco >= TREE_MCO_MIN) console.log(`[check-data] ✓ tree_payload[passive] mco 节点 ${mco} ≥ ${TREE_MCO_MIN}`)
    else fail(`tree_payload[passive] mco 节点 ${mco} 低于阈值 ${TREE_MCO_MIN}`)
    if (ascOffset >= TREE_ASC_OFFSET_MIN) console.log(`[check-data] ✓ tree_payload[passive] 带 offsetX/offsetY 升华 ${ascOffset} ≥ ${TREE_ASC_OFFSET_MIN}`)
    else fail(`tree_payload[passive] 带 offsetX/offsetY 升华 ${ascOffset} 低于阈值 ${TREE_ASC_OFFSET_MIN}`)
    if (ascUnused >= TREE_ASC_UNUSED_MIN) console.log(`[check-data] ✓ tree_payload[passive] unused 升华 ${ascUnused} ≥ ${TREE_ASC_UNUSED_MIN}`)
    else fail(`tree_payload[passive] unused 升华 ${ascUnused} 低于阈值 ${TREE_ASC_UNUSED_MIN}`)
  }

  const passiveP = byTree.passive
  if (passiveP) {
    const pn = Object.keys(passiveP.nodes || {}).length
    if (pn >= TREE_PASSIVE_NODES_MIN) console.log(`[check-data] ✓ tree_payload[passive] ${pn} 节点 ≥ ${TREE_PASSIVE_NODES_MIN}`)
    else fail(`tree_payload[passive] 节点 ${pn} 低于阈值 ${TREE_PASSIVE_NODES_MIN}`)
    const pc = (passiveP.classes || []).length
    if (pc === TREE_PASSIVE_CLASSES) console.log(`[check-data] ✓ tree_payload[passive] classes 长度 ${pc}`)
    else fail(`tree_payload[passive] classes 长度 ${pc}，预期 ${TREE_PASSIVE_CLASSES}`)
    checkXY('passive', passiveP)
    checkSprites('passive', passiveP)
    checkIconPath('passive', passiveP)
    checkOfficialMerge(passiveP)
  } else fail('tree_payload 缺 passive 行')

  const atlasP = byTree.atlas
  if (atlasP) {
    const an = Object.keys(atlasP.nodes || {}).length
    if (an >= TREE_ATLAS_NODES_MIN) console.log(`[check-data] ✓ tree_payload[atlas] ${an} 节点 ≥ ${TREE_ATLAS_NODES_MIN}`)
    else fail(`tree_payload[atlas] 节点 ${an} 低于阈值 ${TREE_ATLAS_NODES_MIN}`)
    checkXY('atlas', atlasP)
    checkSprites('atlas', atlasP)
  } else fail('tree_payload 缺 atlas 行')
}

db.close()

if (failed) { console.error('[check-data] 数据健康检查未通过'); process.exit(1) }
console.log('[check-data] game.db 数据健康检查通过')
