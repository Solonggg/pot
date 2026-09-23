/**
 * 异界策略数据构建管线：snapshot 词缀全表 + 手工推荐配置（recommend.mjs）
 *   → shared/data/game.db 的 atlas_payload 表（单行 key='data'，json 存整个 AtlasStrategyData）。
 * 用法：
 *   node pipeline/build-atlas-strategies/index.mjs             # 默认：从 snapshot JSON 构建（推荐）
 *   node pipeline/build-atlas-strategies/index.mjs --fetch     # 联网抓 poe2db（页面结构变动报错即止，保留占位）
 *
 * statId 回填：
 *   1) 石板词缀 snapshot.trade_id（形如 explicit.stat_XXX）与词库 stat id 同形，直接采用；
 *   2) trade_id 为 null 或圣物内联词缀，用 game.db modifier_stat 做 en 文本 → statId 精确 + 规整化匹配
 *      （去 (min-max) / 数值 / +、去括号后缀 → # 占位后比对）。
 * atlas_payload 单行整体存取：AtlasStrategyData 深嵌套且被 loadGameData 一次性装入，拆表无查询收益。
 * 产物随应用打包，用户侧零处理。
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION, SOURCE_NOTE, MECHANICS } from './recommend.mjs'
import { ATLAS_PAYLOAD_DDL } from '../lib/schema.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SNAPSHOT = resolve(ROOT, 'pipeline/build-atlas-strategies/snapshot/tablet_mods_bilingual.json')
const GAME_DB = resolve(ROOT, '../shared/data/game.db')

const FETCH = process.argv.includes('--fetch')

if (FETCH) {
  // 联网抓取模式：0.5.x 页面结构与选择器在本仓未固化，未实现即报错即止（与管线原则一致，不产残缺数据）。
  console.error('❌ --fetch 模式未实现：poe2db 0.5.x 页面选择器未固化。请用默认 snapshot 模式，或先更新抓取脚本。')
  process.exit(1)
}

console.log('== pot 异界策略数据构建（从 snapshot）==')

if (!existsSync(SNAPSHOT)) {
  console.error(`❌ 找不到快照 ${SNAPSHOT}`)
  process.exit(1)
}
if (!existsSync(GAME_DB)) {
  console.error(`❌ 找不到 ${GAME_DB}；请先运行 pipeline:modifier`)
  process.exit(1)
}

const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8'))

// ---- game.db modifier_stat：en 文本 → statId（explicit 优先）索引，供回填兜底 ----
const db = new DatabaseSync(GAME_DB, { readOnly: true })
/** 规整化词缀英文文本：去数值区间/数值/正负号/括号后缀，压空白 → 便于稳定匹配 */
function normalize(text) {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)/g, '#') // (10-15) / (min-max) → #
    .replace(/[+\-]?\d+(?:\.\d+)?/g, '#') // 裸数值 → #
    .replace(/#\s*%|\bx#/g, '#') // #% → #（%位归一），x# 归一
    .replace(/#+/g, '#')
    .replace(/[^\w#]+/g, ' ')
    .trim()
}
// 逐前缀构建 normalized(text_en) → statId 索引（explicit 覆盖优先，其后 implicit/enchant 兜底）
const normToStat = new Map()
for (const prefix of ['explicit', 'sanctum', 'implicit', 'enchant', 'rune', 'crafted']) {
  const rows = db.prepare(`SELECT hash, text_en FROM modifier_stat WHERE in_${prefix} = 1`).all()
  for (const r of rows) {
    const key = normalize(String(r.text_en))
    if (!key) continue
    const id = `${prefix}.${r.hash}`
    if (!normToStat.has(key)) normToStat.set(key, id)
  }
}

/** en 文本 → statId：先词库精确规整化匹配，未命中返回 null */
function matchStatId(en) {
  return normToStat.get(normalize(en)) ?? null
}

let totalAffix = 0
let totalWithStat = 0

/** snapshot 一条 mod → StrategyAffix（trade_id 优先，null 走 game.db 回填） */
function toAffix(mod, sharedGroups) {
  const statId = mod.trade_id ?? matchStatId(mod.stat)
  totalAffix++
  if (statId) totalWithStat++
  return {
    en: mod.stat,
    tw: mod.tw ?? null,
    statId,
    gen: mod.gen === 'prefix' ? 'prefix' : 'suffix',
    // 通用前缀（Quantity/Rarity/Pack Size 等共享组）标 shared；机制后缀为专属
    shared: sharedGroups.has(mod.group)
  }
}

/** 通用共享前缀组集合（所有石板共有的 Tower* 前缀组，来自调研「通用石板前缀」） */
function sharedPrefixGroups(mods) {
  // 通用前缀：出现在多个机制里的前缀组（如 MapDroppedItemRarityIncrease/MapPackSizeIncrease…）
  return new Set(
    mods.filter((m) => m.gen === 'prefix' && /^Map|^Tower(Monster|Rare|Magic|Pack|Dropped|Experience)/.test(m.group)).map((m) => m.group)
  )
}

/** preset.affixes（稳定片段）→ 命中的 affixPool en 全文；未命中记警告 */
function resolvePreset(fragments, pool, warns, mechKey, presetKey) {
  const resolved = []
  for (const frag of fragments) {
    const nf = normalize(frag)
    const hit = pool.find((a) => normalize(a.en).includes(nf))
    if (hit) resolved.push(hit.en)
    else warns.push(`[${mechKey}/${presetKey}] 预设词缀片段未命中池：「${frag}」`)
  }
  return resolved
}

const warns = []
const mechanics = []

/**
 * 快照与 game.db 石板词缀（做装管线从 poe2db 抓取）对比，游戏更新后提示快照该改哪里：
 * 词缀族新增/删除按 family 判定；同族同名且去掉数值后文本相同、数值不同的记为数值变化。
 * 快照措辞与 poe2db 不同的条目（如 "an additional" 与 "1 additional"）无法判定，不报。
 */
// poe2db 文本末尾可能粘着内部属性名（如 "...in Mapexpedition elite pack size +% [20]"），去掉
const plain = (t) => (t ?? '').replace(/—/g, '-').replace(/(in Map)[a-z][a-z ]*\+%? \[\d+\]$/, '$1').trim()
/** 区间统一成小在前（快照里 reduced 类区间常写成 (30-20)） */
const ordered = (t) => t.replace(/\((\d+)-(\d+)\)/g, (_, x, y) => `(${Math.min(x, y)}-${Math.max(x, y)})`)
function snapshotDrift(mechKey, mods) {
  const rows = db.prepare("SELECT family, name, text_en FROM modifier WHERE class_code = ? AND pool = 'normal'").all(`${mechKey} Tablet`)
  if (!rows.length) return []
  const out = []
  const snapFamilies = new Set(mods.map((m) => m.group))
  const dbFamilies = new Set(rows.map((r) => r.family))
  for (const f of dbFamilies) if (!snapFamilies.has(f)) out.push(`新增 ${f}：${rows.filter((r) => r.family === f).map((r) => plain(r.text_en)).join(' / ')}`)
  for (const m of mods) if (!dbFamilies.has(m.group)) out.push(`已删除 ${m.group}：${m.stat}`)
  for (const m of mods) {
    const r = rows.find((x) => x.family === m.group && x.name === m.name)
    if (r && ordered(plain(r.text_en)) !== ordered(m.stat) && normalize(plain(r.text_en)) === normalize(m.stat)) out.push(`数值变化 ${m.name}：${m.stat} → ${plain(r.text_en)}`)
  }
  return out.map((s) => `[${mechKey}] 快照与 poe2db 不一致，${s}`)
}

for (const cfg of MECHANICS) {
  let affixPool = []

  if (cfg.snapshotKey) {
    const mods = snapshot[cfg.snapshotKey]
    if (!mods || !mods.length) {
      console.error(`❌ 快照缺机制 ${cfg.snapshotKey}（${cfg.key}）`)
      process.exit(1)
    }
    const shared = sharedPrefixGroups(mods)
    affixPool = mods.map((m) => toAffix(m, shared))
    warns.push(...snapshotDrift(cfg.snapshotKey, mods))
  } else if (cfg.inlineAffixes) {
    // 圣物内联词缀：走 game.db 文本回填
    affixPool = cfg.inlineAffixes.map((a) => {
      const statId = matchStatId(a.en)
      totalAffix++
      if (statId) totalWithStat++
      return { en: a.en, tw: a.tw ?? null, statId, gen: a.gen, shared: false }
    })
  }

  const presets = (cfg.presets ?? []).map((p) => ({
    key: p.key,
    name: p.name,
    affixes: affixPool.length ? resolvePreset(p.affixes, affixPool, warns, cfg.key, p.key) : [],
    rationale: p.rationale
  }))

  const mech = {
    key: cfg.key,
    nameEn: cfg.nameEn,
    name: cfg.name,
    overview: cfg.overview,
    affixPool,
    presets,
    passives: cfg.passives ?? []
  }
  if (cfg.baseType) mech.baseType = cfg.baseType
  if (cfg.kind) mech.kind = cfg.kind
  if (cfg.guide) mech.guide = cfg.guide
  if (cfg.notes) mech.notes = cfg.notes
  mechanics.push(mech)

  const withStat = affixPool.filter((a) => a.statId).length
  const pct = affixPool.length ? ((withStat / affixPool.length) * 100).toFixed(1) : '—'
  console.log(
    `  ${cfg.key.padEnd(12)} 词缀 ${String(affixPool.length).padStart(2)} | statId ${String(withStat).padStart(2)} (${pct}%) | 预设 ${presets.length} | 天赋 ${(cfg.passives ?? []).length}${cfg.guide ? ` | 攻略卡 ${cfg.guide.length}` : ''}`
  )
}

db.close()

const data = { version: VERSION, sourceNote: SOURCE_NOTE, mechanics }

// ---- 写 game.db atlas_payload（单行整体存 AtlasStrategyData）----
const outDb = new DatabaseSync(GAME_DB)
try {
  outDb.exec('BEGIN')
  outDb.exec('DROP TABLE IF EXISTS atlas_payload')
  outDb.exec(ATLAS_PAYLOAD_DDL)
  outDb.prepare("INSERT INTO atlas_payload (key, json) VALUES ('data', ?)").run(JSON.stringify(data))
  outDb.exec('COMMIT')
} finally {
  outDb.close()
}

const overallPct = totalAffix ? ((totalWithStat / totalAffix) * 100).toFixed(1) : '0'
console.log(`\n合计：${mechanics.length} 机制，词缀 ${totalAffix}，回填 statId ${totalWithStat}（${overallPct}%）`)
if (warns.length) {
  console.log(`\n⚠️ ${warns.length} 条提示（预设词缀未命中池 / 快照与 poe2db 不一致）：`)
  for (const w of warns) console.log('   ' + w)
}
console.log(`\n✓ 写入 ${GAME_DB}#atlas_payload（1 行）`)
