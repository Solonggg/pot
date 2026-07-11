/**
 * 技能特效数据管线（poe2db 三语宝石库 + sidecar 目录匹配）。
 *
 * 流程：
 *   1) 抓三语列表页（Skill_Gems）→ slug 集合 + 三语显示名 + 颜色 + 小图标；
 *   2) 抓每个 slug 的三语详情页，解析首个 GemPopup → GemTooltip；
 *   3) sidecar list 枚举 metadata/effects/spells/ 下 667 个玩家技能目录
 *      （排除 monsters_effects / ground_effects*）；
 *   4) 匹配：norm(目录) 直接命中 norm(slug|三语名) → PREFIXES 前缀剥离
 *      → aliases.mjs 别名 → game.db 兜底；
 *   5) 产出：
 *        resources/fx-skills.json       —— 目录 → 宝石（含 gemId/icon/color/三语名）
 *        resources/fx-gem-details.json  —— gemId → 三语 tooltip
 *        pipeline/build-fx-skills/report.json —— 匹配率 / 解析成功率 / 体积 / 失败清单
 *
 * 用法：
 *   node pipeline/build-fx-skills/index.mjs [Bundles2 目录]
 *   （默认读 POT_BUNDLES2 或本机 Steam 路径；抓取结果缓存到 cache/，重跑免流量）
 *
 * author: wangjie
 */
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DIR_TO_GEM, COMMON_DIRS } from './aliases.mjs'
import { fetchText, pool } from './http.mjs'
import { parseGemList } from './parse-list.mjs'
import { parseGemTooltip } from './parse-detail.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, 'resources/game.db')
const OUT_SKILLS = resolve(ROOT, 'resources/fx-skills.json')
const OUT_DETAILS = resolve(ROOT, 'resources/fx-gem-details.json')
const REPORT = resolve(ROOT, 'pipeline/build-fx-skills/report.json')
const SIDECAR = resolve(ROOT, 'resources/bin/pot-bundle.exe')

const LANGS = ['us', 'cn', 'tw']
const LIST_URL = (lang) => `https://poe2db.tw/${lang}/Skill_Gems`
const DETAIL_URL = (lang, raw) => `https://poe2db.tw/${lang}/${raw}`

const DEFAULT_BUNDLES2 =
  process.env.POT_BUNDLES2 || 'F:/Steam/steamapps/common/Path of Exile 2/Bundles2'
const bundles2 = process.argv[2] || DEFAULT_BUNDLES2

/** 规范化：小写 + 非字母数字→下划线 + 去首尾下划线。 */
const norm = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

/** 压扁：在 norm 基础上再去掉所有下划线（coldsnap↔cold_snap、icestorm↔ice_storm 这类差异归一）。 */
const flat = (s) => norm(s).replace(/_/g, '')

/** 常见特效元素 / 类型 / 武器前缀（剥离后再试匹配宝石名）。 */
const PREFIXES = [
  'bow_',
  'crossbow_', // 十字弓：crossbow_incendiary→Incendiary Shot 等
  'cold_',
  'chaos_',
  'fire_',
  'lightning_',
  'shock_', // 电系：shock_lightningbolt→Lightning Bolt
  'physical_',
  'melee_',
  'spell_',
  'spear_', // 长矛：spear_glaciallance→Glacial Lance 等（猎人系）
  'wand_', // 法杖：wand_wither→Wither、wand_power_siphon→Power Siphon
  'blood_', // 血系变体：blood_reap→Reap
  'bone_',
  'berserk_'
]

/** 职业 / 升华前缀（特效目录常带施法职业名，剥离后再匹配）。 */
const CLASS_PREFIXES = [
  'assassin_',
  'necromancer_',
  'huntress_',
  'ranger_',
  'witch_',
  'monk_',
  'warrior_',
  'mercenary_',
  'sorceress_',
  'druid_',
  'templar_',
  'gemling_',
  'chronomancer_',
  'infernalist_',
  'bloodmage_',
  'deadeye_',
  'pathfinder_',
  'titan_',
  'warbringer_',
  'stormweaver_',
  'acolyte_',
  'invoker_',
  'tactician_',
  'witchhunter_',
  'amazon_',
  'lich_',
  'smith_',
  'ritualist_',
  'wyvern_' // 翼龙变身：wyvern_wingblast→Wing Blast、wyvern_flamebreath→Flame Breath
]

/** 变体后缀（recolor / 序号 / 版本，剥离后再匹配同名宝石）。 */
const SUFFIXES = [
  /_0?\d+$/,
  /_new$/,
  /_v\d+$/,
  /_basic$/,
  /_alt$/,
  /_variant$/,
  /_purple$/,
  /_mercury$/,
  /_cast$/
]

/** 由目录规范名衍生一组候选键（原名 + 各种剥壳组合），供索引查证。 */
function dirVariants(n) {
  const set = new Set([n])
  const addStrips = (v) => {
    for (const p of PREFIXES) if (v.startsWith(p)) set.add(v.slice(p.length))
    for (const c of CLASS_PREFIXES) if (v.startsWith(c)) set.add(v.slice(c.length))
  }
  addStrips(n)
  // 先剥后缀，再对结果剥前缀
  for (const v of [...set]) {
    for (const s of SUFFIXES) {
      const r = v.replace(s, '')
      if (r && r !== v) {
        set.add(r)
        addStrips(r)
      }
    }
  }
  return [...set]
}

/** 调 sidecar list，返回 files 数组。 */
function sidecarList(filter) {
  const out = execFileSync(SIDECAR, ['list', bundles2, '--filter', filter], {
    maxBuffer: 1024 * 1024 * 1024,
    encoding: 'utf8'
  })
  const line = out.trim().split(/\r?\n/).filter(Boolean).pop()
  const parsed = JSON.parse(line)
  if (!parsed.ok) throw new Error('sidecar list 失败: ' + JSON.stringify(parsed))
  return parsed.files
}

const sizeKB = (p) => (statSync(p).size / 1024).toFixed(1) + ' KB'

async function main() {
  console.log('== pot 技能特效数据管线（poe2db 三语） ==')
  for (const [label, p] of [
    ['sidecar', SIDECAR],
    ['game.db', GAME_DB],
    ['Bundles2', bundles2]
  ]) {
    if (!existsSync(p)) {
      console.error(`❌ ${label} 不存在:`, p)
      process.exit(1)
    }
  }

  // 1) 三语列表页
  console.log('抓取三语列表页 …')
  const listHtml = {}
  let listCacheHits = 0
  for (const lang of LANGS) {
    const { text, cached } = await fetchText(LIST_URL(lang))
    listHtml[lang === 'us' ? 'us' : lang] = text
    if (cached) listCacheHits++
  }
  const gems = parseGemList({ us: listHtml.us, cn: listHtml.cn, tw: listHtml.tw })
  console.log(`宝石总数: ${gems.length}（列表页缓存命中 ${listCacheHits}/3）`)

  // 2) 三语详情页 → GemTooltip
  console.log(`抓取详情页并解析 tooltip（${gems.length} 宝石 × 3 语言）…`)
  const details = {}
  const parseFail = [] // {id, lang}
  let detailCacheHits = 0
  let detailFetches = 0

  const attr = (html, key) =>
    html.match(new RegExp(`<td>${key}</td><td>([^<]+)</td>`))?.[1]?.trim()

  await pool(gems, async (g) => {
    const per = {}
    for (const lang of LANGS) {
      const { text, cached } = await fetchText(DETAIL_URL(lang, g.raw))
      cached ? detailCacheHits++ : detailFetches++
      if (lang === 'us') {
        // 详情页属性表：ActiveSkillsCode（如 lightning_arrow）与 Id（如 LightningArrow）
        // 是最贴近特效目录命名的键，供匹配用。
        g.code = attr(text, 'ActiveSkillsCode')
        g.skillId = attr(text, 'Id')
      }
      const tt = parseGemTooltip(text)
      if (!tt) {
        parseFail.push({ id: g.id, lang })
        continue
      }
      per[lang] = tt
    }
    if (!per.us) return // 英文解析失败：无法建 details，跳过（名称仍走列表刷新）
    const hoverBg = per.us.hoverBg || per.cn?.hoverBg || per.tw?.hoverBg
    const strip = (tt) => {
      if (!tt) return undefined
      const o = { name: tt.name, lines: tt.lines }
      if (tt.headTag) o.headTag = tt.headTag
      return o
    }
    const entry = {
      icon: g.icon,
      color: g.color,
      en: strip(per.us)
    }
    if (hoverBg) entry.hoverBg = hoverBg
    if (per.cn) entry.cn = strip(per.cn)
    if (per.tw) entry.tw = strip(per.tw)
    details[g.id] = entry
  })
  console.log(
    `详情页：缓存命中 ${detailCacheHits} / 新抓 ${detailFetches}；解析失败 ${parseFail.length} 次`
  )

  // poe2db 宝石索引：norm(slug|Id|ActiveSkillsCode) 与 norm(三语名) → gem。
  // slug/code/id 类键优先级高于显示名（显示名可能短且撞车，如 "Snap"）。
  const gemByCode = new Map()
  const gemByName = new Map()
  // 压扁索引（去下划线后再比对）：code 类与显示名分开，且 code 类优先。
  const gemByCodeFlat = new Map()
  const gemByNameFlat = new Map()
  const addCode = (k, g) => {
    const n = norm(k)
    if (n && !gemByCode.has(n)) gemByCode.set(n, g)
    const f = flat(k)
    if (f && !gemByCodeFlat.has(f)) gemByCodeFlat.set(f, g)
  }
  const addName = (k, g) => {
    const n = norm(k)
    if (n && !gemByName.has(n)) gemByName.set(n, g)
    const f = flat(k)
    if (f && !gemByNameFlat.has(f)) gemByNameFlat.set(f, g)
  }
  for (const g of gems) {
    if (!g.nameEn) continue // 无名宝石不作匹配目标（补不了名）
    addCode(g.id, g)
    if (g.code) addCode(g.code, g)
    if (g.skillId) addCode(g.skillId, g)
    for (const nm of [g.nameEn, g.nameTw, g.nameCn]) if (nm) addName(nm, g)
  }
  const findGem = (key) => gemByCode.get(key) || gemByName.get(key)
  // 压扁查证：code 类优先于显示名，避免短显示名撞车。
  const findGemFlat = (key) => gemByCodeFlat.get(flat(key)) || gemByNameFlat.get(flat(key))

  // game.db 兜底索引
  const db = new DatabaseSync(GAME_DB, { readOnly: true })
  const dbGems = db
    .prepare(
      "SELECT type_en, type_cn, type_tw FROM item WHERE category='gem' AND type_en IS NOT NULL"
    )
    .all()
  db.close()
  const dbByNorm = new Map()
  for (const g of dbGems) dbByNorm.set(norm(g.type_en), g)

  // 3) sidecar 目录集合
  console.log('列举 spells 目录 …')
  const files = sidecarList('metadata/effects/spells/')
  const dirSet = new Set()
  for (const f of files) {
    const m = f.path.match(/^metadata\/effects\/spells\/([^/]+)\//)
    if (!m) continue
    const d = m[1]
    if (d === 'monsters_effects') continue
    if (d.startsWith('ground_effects')) continue
    dirSet.add(d)
  }
  const dirs = [...dirSet].sort()
  console.log(`spells 玩家技能目录: ${dirs.length}（总文件 ${files.length}）`)

  // 4) 匹配
  function matchDir(dir) {
    const n = norm(dir)
    // 直接命中 poe2db（slug / code / id / 三语名）
    if (findGem(n)) return { gem: findGem(n), via: 'direct' }
    // 剥壳变体（元素/类型/职业前缀 + 变体后缀）
    for (const v of dirVariants(n)) {
      if (v === n) continue
      const hit = findGem(v)
      if (hit) return { gem: hit, via: 'strip' }
    }
    // 别名表
    if (DIR_TO_GEM[n]) {
      const hit = findGem(norm(DIR_TO_GEM[n]))
      if (hit) return { gem: hit, via: 'alias' }
      const dbHit = dbByNorm.get(norm(DIR_TO_GEM[n]))
      if (dbHit) return { db: dbHit, via: 'alias' }
    }
    // 压扁匹配（最松一层，放在别名之后：去下划线后比对原名及各剥壳变体，
    // 命中 icestorm↔ice_storm、glaciallance↔glacial_lance 这类差异）。
    for (const v of dirVariants(n)) {
      const hit = findGemFlat(v)
      if (hit) return { gem: hit, via: 'flat' }
    }
    // game.db 兜底
    const dbHit = dbByNorm.get(n)
    if (dbHit) return { db: dbHit, via: 'gamedb' }
    return null
  }

  const skills = []
  const unmatched = []
  const via = { direct: 0, strip: 0, alias: 0, flat: 0, gamedb: 0 }
  for (const dir of dirs) {
    const common = COMMON_DIRS.has(norm(dir))
    const hit = matchDir(dir)
    const base = { dir: `metadata/effects/spells/${dir}` }
    if (hit && hit.gem) {
      via[hit.via]++
      const g = hit.gem
      skills.push({
        ...base,
        nameEn: g.nameEn || dir,
        nameTw: g.nameTw || undefined,
        nameCn: g.nameCn || undefined,
        common,
        gemId: g.id,
        icon: g.icon,
        color: g.color
      })
    } else if (hit && hit.db) {
      via[hit.via]++
      skills.push({
        ...base,
        nameEn: hit.db.type_en,
        nameTw: hit.db.type_tw || undefined,
        nameCn: hit.db.type_cn || undefined,
        common
      })
    } else {
      unmatched.push(dir)
      skills.push({ ...base, nameEn: dir, common })
    }
  }
  skills.sort((a, b) => a.dir.localeCompare(b.dir))

  // 5) 写出
  writeFileSync(OUT_SKILLS, JSON.stringify(skills, null, 2) + '\n')
  writeFileSync(OUT_DETAILS, JSON.stringify(details, null, 2) + '\n')

  const matched = dirs.length - unmatched.length
  const detailTotal = gems.length * LANGS.length
  const detailOk = detailTotal - parseFail.length
  const report = {
    builtAt: new Date().toISOString(),
    bundles2,
    gems: {
      total: gems.length,
      withDetails: Object.keys(details).length,
      tooltipParse: {
        total: detailTotal,
        ok: detailOk,
        rate: `${((detailOk / detailTotal) * 100).toFixed(1)}%`,
        failCount: parseFail.length,
        failSample: parseFail.slice(0, 20)
      }
    },
    dirs: {
      total: dirs.length,
      matched,
      matchRate: `${((matched / dirs.length) * 100).toFixed(1)}%`,
      // 注：spells/ 目录含大量非玩家宝石特效（怪物 / Boss / 光环 / 基础攻击 / UI），
      // 天然无法匹配到宝石，故按目录算的匹配率偏低属正常；宝石覆盖率更能反映补全程度。
      gemsCovered: new Set(skills.filter((s) => s.gemId).map((s) => s.gemId)).size,
      gemsTotal: gems.length,
      via,
      commonCount: skills.filter((s) => s.common).length,
      unmatchedCount: unmatched.length,
      unmatchedSample: unmatched.slice(0, 60)
    },
    output: {
      'fx-skills.json': sizeKB(OUT_SKILLS),
      'fx-gem-details.json': sizeKB(OUT_DETAILS)
    }
  }
  writeFileSync(REPORT, JSON.stringify(report, null, 2) + '\n')

  console.log('---- 统计 ----')
  console.log(`宝石: ${gems.length}（含 details ${report.gems.withDetails}）`)
  console.log(
    `tooltip 解析成功率: ${report.gems.tooltipParse.rate}（${detailOk}/${detailTotal}，失败 ${parseFail.length}）`
  )
  console.log(`目录: ${dirs.length}，匹配 ${matched}，匹配率 ${report.dirs.matchRate}`)
  console.log(
    `  direct ${via.direct} / strip ${via.strip} / alias ${via.alias} / flat ${via.flat} / gamedb ${via.gamedb}`
  )
  console.log(`常用标注: ${report.dirs.commonCount}，未匹配: ${unmatched.length}`)
  console.log(`产出: ${OUT_SKILLS} (${report.output['fx-skills.json']})`)
  console.log(`产出: ${OUT_DETAILS} (${report.output['fx-gem-details.json']})`)
  console.log(`报告: ${REPORT}`)
}

main().catch((e) => {
  console.error('❌ 管线失败:', e)
  process.exit(1)
})
