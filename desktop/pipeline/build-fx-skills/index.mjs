/**
 * 技能特效数据管线（poe2db 三语宝石库 + sidecar 目录匹配）。
 *
 * 流程：
 *   1) 抓三语列表页（Skill_Gems + Support_Gems）→ slug 集合 + 三语显示名 + 颜色 + 小图标；
 *      主动/精神宝石 kind='active'，辅助宝石 kind='support'（颜色即属性档）；
 *   2) 抓每个 slug 的三语详情页，解析首个 GemPopup → GemTooltip；
 *   3) sidecar list 枚举 metadata/effects/spells/ 下 667 个玩家技能目录
 *      （排除 monsters_effects / ground_effects*）；仅主动/精神宝石参与目录匹配，
 *      辅助宝石无特效目录不入匹配；
 *   4) 匹配：norm(目录) 直接命中 norm(slug|三语名) → PREFIXES 前缀剥离
 *      → aliases.mjs 别名 → game.db 兜底；
 *   5) 素材本地化：下载全部唯一 icon / hoverBg 到 shared/assets/，
 *      JSON 的 icon / hoverBg 由 CDN URL 改写为本地文件名（运行时不再访问 poe2db）；
 *   6) 校验：断言两个 JSON 的每个 icon / hoverBg 均为纯文件名且对应文件存在非空；
 *   7) 通货详情：三语 Stackable_Currency 列表 + 详情页 CurrencyPopup（currency.mjs，
 *      可单独跑 node pipeline/build-fx-skills/currency.mjs）；
 *   8) 产出（游戏数据 SQLite 化：四表并入 shared/data/game.db，不再写 JSON）：
 *        game.db#fx_skill        —— 目录 → 宝石（含 gemId/icon/color/三语名）
 *        game.db#fx_gem_detail   —— gemId → 三语 tooltip（tt_* JSON）
 *        game.db#currency_detail —— 英文名 → 三语通货 tooltip（含 stackMax）
 *        game.db#unique_detail   —— 英文名 → 三语暗金 tooltip（含 base）
 *        shared/assets/    —— 技能图标与悬浮底图（webp）
 *        pipeline/build-fx-skills/report.json —— 匹配率 / 解析成功率 / 素材统计 / 失败清单
 *
 * 素材文件名契约（与应用侧同事共用，不可擅改）：
 *   文件名 = CDN URL path 的 basename 全小写（如 rangerlightningarrow.webp）；
 *   若不同 URL 撞同名 → <url sha1 前 8 位>_<basename>。
 *
 * 用法：
 *   node pipeline/build-fx-skills/index.mjs [Bundles2 目录]
 *   Bundles2 可选：显式提供（位置参数或 POT_BUNDLES2）时启用 sidecar 枚举并重写 fx_skill；
 *   未提供则跳过 sidecar 与 fx_skill 重写（保留库中现有行），仅重建宝石/通货/暗金详情——
 *   本机无游戏目录也能重跑宝石详情。抓取结果缓存到 cache/，重跑免流量。
 *
 * author: wangjie
 */
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DIR_TO_GEM, EXTRA_FX_DIR_TO_GEM, COMMON_DIRS } from './aliases.mjs'
import { fetchBinary, fetchText, pool } from './http.mjs'
import { buildGemDetails } from '../lib/fx-gems.mjs'
import { mapAssetUrls } from '../lib/fx-assets.mjs'
import { buildUiAssets } from './ui-assets.mjs'
import { buildCurrencyDetails } from './currency.mjs'
import { buildUniqueDetails } from './uniques.mjs'
import { writeFxSkills, writeFxGemDetails, restoreFxSkills } from './write-db.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, '../shared/data/game.db')
// 词库管线全量重建前把旧库留在这里；本机没有 Bundles2 时，技能特效表与宝石颜色从它恢复
const PREV_DB = GAME_DB + '.prev'
const ASSETS_DIR = resolve(ROOT, '../shared/assets')
const REPORT = resolve(ROOT, 'pipeline/build-fx-skills/report.json')
const SIDECAR = resolve(
  ROOT,
  'resources/bin',
  process.platform === 'win32' ? 'pot-bundle.exe' : 'pot-bundle'
)

// 列表 / 详情 URL 与列表解析 + 逐宝石详情组装已上移至 ../lib/fx-gems.mjs（与 datasync 运行时域共用）。
// LANGS 仍在本入口用于报告统计（detailTotal = gems.length * LANGS.length）。
const LANGS = ['us', 'cn', 'tw']

// Bundles2 可选化：仅当显式提供（位置参数或 POT_BUNDLES2 环境变量）时才启用 sidecar 枚举
// 特效目录重写 fx_skill；未提供则跳过 fx_skill，仅重建宝石/通货/暗金详情（本机无游戏目录也能重跑）。
const bundles2 = process.argv[2] || process.env.POT_BUNDLES2 || ''
const useSidecar = bundles2 !== ''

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
  'sword_', // 剑系（1.0.0 决斗者）
  'sceptre_', // 权杖连结
  'scepter_',
  'traps_', // 陷阱（1.0.0）
  'reservation_', // 保留光环（1.0.0）
  'warcry_', // 战吼
  'totem_', // 图腾
  'blood_', // 血系变体：blood_reap→Reap
  'bone_',
  'berserk_'
]

/** 职业 / 升华前缀（特效目录常带施法职业名，剥离后再匹配）。 */
const CLASS_PREFIXES = [
  'assassin_',
  'duelist_',
  'shadow_',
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

const kb = (bytes) => (bytes / 1024).toFixed(1) + ' KB'

async function main() {
  console.log('== pot 技能特效数据管线（poe2db 三语） ==')
  // game.db 恒需；sidecar/Bundles2 仅在启用目录枚举时校验存在。
  const required = [['game.db', GAME_DB]]
  if (useSidecar) required.push(['sidecar', SIDECAR], ['Bundles2', bundles2])
  for (const [label, p] of required) {
    if (!existsSync(p)) {
      console.error(`❌ ${label} 不存在:`, p)
      process.exit(1)
    }
  }
  if (useSidecar) {
    console.log(`Bundles2 目录已提供 → 启用 sidecar 特效目录枚举 + 重写 fx_skill：${bundles2}`)
  } else {
    console.log(
      '未提供 Bundles2 目录（无位置参数且无 POT_BUNDLES2）→ 跳过 sidecar 枚举与 fx_skill 重写，' +
        '保留库中现有 fx_skill 行，仅重建 fx_gem_detail / currency_detail / unique_detail。'
    )
  }

  // 1-2) 三语列表 + 逐宝石三语详情 → details（共享 ../lib/fx-gems.mjs，与 datasync gamedetails
  //       运行时域共用同一实现；此处注入 http.mjs 磁盘缓存 fetchText/pool，行为逐字等价）。
  console.log('抓取三语列表页 + 详情页并解析 tooltip …')
  const gemResult = await buildGemDetails({ fetchText, pool })
  const { gems, activeGems, supportGems, details, parseFail } = gemResult
  const { listCacheHits, spiritCached, supportCacheHits, detailCacheHits, detailFetches } = gemResult
  const attrDist = gems.reduce((a, g) => ((a[g.attr] = (a[g.attr] || 0) + 1), a), {})
  console.log(
    `宝石总数: ${gems.length}（主动/精神 ${activeGems.length} + 辅助 ${supportGems.length}；` +
      `列表页缓存命中 ${listCacheHits}/3；精神页缓存 ${spiritCached ? '命中' : '新抓'}；` +
      `辅助列表缓存命中 ${supportCacheHits}/3）`
  )
  console.log(
    `  属性档: 力 ${attrDist.str || 0} / 敏 ${attrDist.dex || 0} / 智 ${attrDist.int || 0} / ` +
      `精神 ${attrDist.spirit || 0} / 其他 ${attrDist.none || 0}`
  )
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
  // 主动/精神/元技能宝石参与常规 spells/ 目录匹配；全量宝石（含辅助/血脉辅助）供 EXTRA_FX_DIR_TO_GEM 精确匹配。
  const allGemByName = new Map()
  for (const g of gems) {
    if (!g.nameEn) continue
    const n = norm(g.nameEn)
    if (n && !allGemByName.has(n)) allGemByName.set(n, g)
  }
  for (const g of activeGems) {
    if (!g.nameEn) continue // 无名宝石不作匹配目标（补不了名）
    addCode(g.id, g)
    if (g.code) addCode(g.code, g)
    if (g.skillId) addCode(g.skillId, g)
    for (const nm of [g.nameEn, g.nameTw, g.nameCn]) if (nm) addName(nm, g)
  }
  const findGem = (key) => gemByCode.get(key) || gemByName.get(key)
  // 压扁查证：code 类优先于显示名，避免短显示名撞车。
  const findGemFlat = (key) => gemByCodeFlat.get(flat(key)) || gemByNameFlat.get(flat(key))

  // 匹配与 fx_skill 重写整块受 useSidecar 门控：未提供 Bundles2 时跳过，
  // skills/dirs/unmatched/via 保持空/零，库中现有 fx_skill 行原样保留。
  const skills = []
  const dirs = []
  const unmatched = []
  const via = { direct: 0, strip: 0, alias: 0, flat: 0, gamedb: 0 }
  let totalFiles = 0
  if (useSidecar) {
    // game.db 兜底索引
    const db = new DatabaseSync(GAME_DB, { readOnly: true })
    const dbGems = db
      .prepare(
        "SELECT type_en, type_cn, type_tw FROM trade_item WHERE category='gem' AND type_en IS NOT NULL"
      )
      .all()
    db.close()
    const dbByNorm = new Map()
    for (const g of dbGems) dbByNorm.set(norm(g.type_en), g)

    // 3) sidecar 目录集合
    console.log('列举 spells 目录 …')
    const files = sidecarList('metadata/effects/spells/')
    totalFiles = files.length
    const dirSet = new Set()
    for (const f of files) {
      const m = f.path.match(/^metadata\/effects\/spells\/([^/]+)\//)
      if (!m) continue
      const d = m[1]
      if (d === 'monsters_effects') continue
      if (d.startsWith('ground_effects')) continue
      dirSet.add(d)
    }
    for (const d of [...dirSet].sort()) dirs.push(d)
    console.log(`spells 玩家技能目录: ${dirs.length}（总文件 ${files.length}）`)

    // 4) 匹配
    const matchDir = (dir) => {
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
    // 3b) 追加多级子目录 / 暗金技能目录（ascendancy_classes / supports / curse_aura / uniques），仅收录在实机 Bundles2 内存在可屏蔽文件的目录
    const extraFiles = [
      ...files,
      ...sidecarList('metadata/effects/misc/uniques/'),
      ...sidecarList('metadata/effects/microtransactions/misc/uniques/')
    ]
    const extraDirsPresent = new Set()
    const seenFullDirs = new Set(skills.map((s) => s.dir.toLowerCase()))
    for (const f of extraFiles) {
      const p = f.path.replace(/\\/g, '/').toLowerCase()
      if (!/\.(ao|aoc|epk|pet|trl)$/.test(p)) continue
      for (const extraDir of Object.keys(EXTRA_FX_DIR_TO_GEM)) {
        if (p.startsWith(extraDir + '/')) extraDirsPresent.add(extraDir)
      }
    }
    for (const [extraDir, gemName] of Object.entries(EXTRA_FX_DIR_TO_GEM)) {
      if (!extraDirsPresent.has(extraDir) || seenFullDirs.has(extraDir)) continue
      const g = findGem(norm(gemName)) || allGemByName.get(norm(gemName))
      if (!g) continue
      seenFullDirs.add(extraDir)
      via.alias++
      const leaf = extraDir.split('/').pop() || extraDir
      skills.push({
        dir: extraDir,
        nameEn: g.nameEn,
        nameTw: g.nameTw || undefined,
        nameCn: g.nameCn || undefined,
        common: COMMON_DIRS.has(norm(leaf)),
        gemId: g.id,
        icon: g.icon,
        color: g.color
      })
    }
    skills.sort((a, b) => a.dir.localeCompare(b.dir))
  }

  // 5) 素材本地化：按分类下载到子目录，字段改写为 "<分类>/<文件名>" 相对路径
  //    skill-icons/ ← 技能图标（skills.icon + details.icon）
  //    hover-art/   ← 宝石悬浮艺术图（details.hoverBg，gemhoverimage* 系列）
  //    ui/          ← 头框 / 分隔线切片（buildUiAssets 负责）
  const CAT_ICON = 'skill-icons'
  const CAT_HOVER = 'hover-art'
  const CAT_UI = 'ui'
  const ICON_DIR = resolve(ASSETS_DIR, CAT_ICON)
  const HOVER_DIR = resolve(ASSETS_DIR, CAT_HOVER)
  const UI_DIR = resolve(ASSETS_DIR, CAT_UI)
  for (const d of [ASSETS_DIR, ICON_DIR, HOVER_DIR, UI_DIR]) {
    if (!existsSync(d)) mkdirSync(d, { recursive: true })
  }

  // 5.1 分类收集唯一素材 URL：details 内 icon/hoverBg（gemResult）∪ matched skills 的 icon
  const iconUrls = new Set(gemResult.iconUrls)
  for (const s of skills) if (s.icon) iconUrls.add(s.icon)
  const hoverUrls = gemResult.hoverUrls

  // 5.2 URL → "<分类>/<basename>"（共享 ../lib/fx-assets.mjs：basename 全小写，同名不同 URL 撞名加 sha1 前缀）
  const urlToRel = mapAssetUrls(iconUrls, hoverUrls)

  // 5.3 下载（幂等：目标已存在且非空则跳过；磁盘缓存保证重跑零流量）
  const allUrls = [...iconUrls, ...hoverUrls]
  console.log(
    `本地化素材（${iconUrls.size} icon + ${hoverUrls.size} hover = ${allUrls.length} 唯一 URL）…`
  )
  let dlOk = 0
  let dlSkip = 0
  const dlFail = [] // {url, file, error}
  await pool(allUrls, async (url) => {
    const rel = urlToRel.get(url)
    const target = resolve(ASSETS_DIR, rel)
    if (existsSync(target) && statSync(target).size > 0) {
      dlSkip++
      return
    }
    try {
      const { buffer } = await fetchBinary(url)
      writeFileSync(target, buffer)
      dlOk++
    } catch (e) {
      dlFail.push({ url, file: rel, error: e.message })
      urlToRel.delete(url) // 无本地文件：该字段本轮回退为省略
    }
  })
  console.log(`素材：下载 ${dlOk} / 跳过 ${dlSkip} / 失败 ${dlFail.length}`)

  // 5.4 改写 JSON 字段：URL → "<分类>/<文件名>"；映射缺失（下载失败）则删字段
  const localize = (obj, key) => {
    const rel = urlToRel.get(obj[key])
    if (rel) obj[key] = rel
    else delete obj[key]
  }
  for (const s of skills) if (s.icon) localize(s, 'icon')
  for (const id in details) {
    const d = details[id]
    if (d.icon) localize(d, 'icon')
    if (d.hoverBg) localize(d, 'hoverBg')
  }

  // 5.5 清理旧的平铺素材：删除 fx-assets 根下遗留的 .webp/.png（迁移前的扁平文件）；根下只留分类目录
  let flatRemoved = 0
  for (const name of readdirSync(ASSETS_DIR)) {
    const p = resolve(ASSETS_DIR, name)
    if (statSync(p).isFile() && /\.(webp|png)$/i.test(name)) {
      rmSync(p)
      flatRemoved++
    }
  }
  console.log(`清理根目录旧平铺素材 ${flatRemoved} 个`)

  // 5.6 UI 头框 / 分隔线切片（在素材校验前）
  const ui = await buildUiAssets({ assetsDir: UI_DIR, log: console.log })

  // 分类目录体积与文件数统计（排除 manifest.json）
  const dirStat = (dir) => {
    let bytes = 0
    let files = 0
    if (existsSync(dir)) {
      for (const name of readdirSync(dir)) {
        if (name === 'manifest.json') continue
        const st = statSync(resolve(dir, name))
        if (st.isFile()) {
          bytes += st.size
          files++
        }
      }
    }
    return { files, bytes }
  }
  const iconStat = dirStat(ICON_DIR)
  const hoverStat = dirStat(HOVER_DIR)
  const uiStat = dirStat(UI_DIR)
  const assetFiles = iconStat.files + hoverStat.files + uiStat.files
  const assetBytes = iconStat.bytes + hoverStat.bytes + uiStat.bytes

  // 6) 写库（fx_skill + fx_gem_detail → game.db；同一 RW 句柄续写通货/暗金两表）
  console.log('写入 game.db（fx_skill + fx_gem_detail + currency_detail + unique_detail）…')
  const wdb = new DatabaseSync(GAME_DB)
  wdb.exec('PRAGMA foreign_keys = ON')
  let fxSkillRows, fxGemRows, currency, unique
  try {
    // 未提供 Bundles2 且有重建前的旧库：挂上旧库，现库为空的颜色与技能特效从它取
    const usePrev = !useSidecar && existsSync(PREV_DB)
    if (usePrev) wdb.prepare('ATTACH DATABASE ? AS prev').run(PREV_DB)

    // color 上移 item_gem_detail：优先取 skills 的 gemId→color；无 skills（未提供 Bundles2）时
    // 从现库 item_gem_detail 保留既有 color，现库没有再取旧库，避免重建丢色。
    const colorByGem = {}
    for (const s of skills) if (s.gemId && s.color && !(s.gemId in colorByGem)) colorByGem[s.gemId] = s.color
    for (const schema of usePrev ? ['main', 'prev'] : ['main']) {
      if (Object.keys(colorByGem).length) break
      try {
        for (const r of wdb
          .prepare(
            `SELECT r.ext_key g, d.color c FROM ${schema}.item_gem_detail d JOIN ${schema}.item_ref r ON r.item_id=d.item_id AND r.source='poe2db-gem' WHERE d.color IS NOT NULL`
          )
          .all())
          colorByGem[r.g] = r.c
      } catch {
        /* 库未建 item_gem_detail（首建库）：无既有 color 可保留 */
      }
    }

    // 顺序契约：宝石详情先写（建 item(kind=gem) 脊柱）→ 技能特效后写（item_id 经宝石存在性挂接，不违 FK）。
    fxGemRows = writeFxGemDetails(wdb, details, colorByGem)

    // useSidecar：重写 item_skill_effect；否则保留库中现有行，仅报告其行数。
    if (useSidecar) {
      fxSkillRows = writeFxSkills(wdb, skills)
    } else {
      try {
        fxSkillRows = wdb.prepare('SELECT COUNT(*) c FROM item_skill_effect').get().c
      } catch {
        fxSkillRows = 0
      }
      if (fxSkillRows === 0 && usePrev) {
        fxSkillRows = restoreFxSkills(wdb, 'prev')
        console.log(`item_skill_effect 为空：从重建前的旧库恢复 ${fxSkillRows} 行（本机无 Bundles2，无法重建）`)
      } else console.log(`跳过 item_skill_effect 重写（保留现有 ${fxSkillRows} 行）`)
    }
    if (usePrev) wdb.exec('DETACH DATABASE prev')

    // 7) 通货详情（poe2db 三语 Stackable_Currency → item_currency_detail 表，共用 db）
    currency = await buildCurrencyDetails({ log: console.log, db: wdb })

    // 7.1) 暗金详情（poe2db 三语 Unique_item → item_unique_detail 表，共用 db）
    unique = await buildUniqueDetails({ log: console.log, db: wdb })
  } catch (e) {
    // 四段写入各自独立提交（宝石→技能→通货→暗金），中途失败时库停在「部分已更新」中间态，
    // 无自动回滚——明确提示复位方式，避免半新半旧的库被误当完整产物提交。
    console.error('❌ 写库中途失败，shared/data/game.db 可能已处于部分更新状态（前序段已提交）。')
    console.error('   请执行 git checkout -- ../shared/data/game.db 复位后重跑本管线。')
    throw e
  } finally {
    wdb.close()
  }
  console.log(`写入 game.db fx_skill：${fxSkillRows} 行 / fx_gem_detail：${fxGemRows} 行`)

  // 6.1 校验：内存数据断言每个 icon / hoverBg 均为纯分类文件名且文件存在非空
  console.log('校验素材引用 …')
  const vErrors = []
  let vChecked = 0
  const checkRef = (val, where) => {
    vChecked++
    // 字段值须形如 "<分类>/<文件名>"，分类 ∈ {skill-icons, hover-art}
    if (typeof val !== 'string' || !/^(skill-icons|hover-art)\/[^/:]+$/.test(val)) {
      vErrors.push(`${where}: 非法分类路径 → ${val}`)
      return
    }
    const p = resolve(ASSETS_DIR, val)
    if (!existsSync(p) || statSync(p).size === 0) {
      vErrors.push(`${where}: 文件缺失或为空 → ${val}`)
    }
  }
  for (const s of skills) if (s.icon) checkRef(s.icon, `skill ${s.dir}.icon`)
  for (const id in details) {
    const d = details[id]
    if (d.icon) checkRef(d.icon, `gem ${id}.icon`)
    if (d.hoverBg) checkRef(d.hoverBg, `gem ${id}.hoverBg`)
  }
  const validation = {
    checked: vChecked,
    ok: vChecked - vErrors.length,
    bad: vErrors.length,
    errors: vErrors.slice(0, 20)
  }
  if (vErrors.length) {
    console.error(`❌ 素材校验失败 ${vErrors.length} 处：`)
    for (const e of vErrors.slice(0, 20)) console.error('   ' + e)
  } else {
    console.log(`✅ 素材校验通过：${vChecked} 个引用全部为本地文件且非空`)
  }

  const matched = dirs.length - unmatched.length
  const detailTotal = gems.length * LANGS.length
  const detailOk = detailTotal - parseFail.length
  // 详情 kind 分布（withDetails 中主动/精神 vs 辅助）
  const kindDist = Object.values(details).reduce(
    (a, d) => ((a[d.kind] = (a[d.kind] || 0) + 1), a),
    {}
  )
  const report = {
    builtAt: new Date().toISOString(),
    bundles2: useSidecar ? bundles2 : '(未提供，跳过 fx_skill 重写)',
    gems: {
      total: gems.length,
      active: activeGems.length,
      support: supportGems.length,
      withDetails: Object.keys(details).length,
      withDetailsActive: kindDist.active || 0,
      withDetailsSupport: kindDist.support || 0,
      withDetailsLineage: kindDist.lineage || 0,
      withDetailsMeta: kindDist.meta || 0,
      tooltipParse: {
        total: detailTotal,
        ok: detailOk,
        rate: `${((detailOk / detailTotal) * 100).toFixed(1)}%`,
        failCount: parseFail.length,
        failSample: parseFail.slice(0, 20)
      }
    },
    dirs: {
      skipped: !useSidecar,
      total: dirs.length,
      matched,
      matchRate: dirs.length ? `${((matched / dirs.length) * 100).toFixed(1)}%` : 'n/a（跳过 sidecar）',
      // 注：spells/ 目录含大量非玩家宝石特效（怪物 / Boss / 光环 / 基础攻击 / UI），
      // 天然无法匹配到宝石，故按目录算的匹配率偏低属正常；宝石覆盖率更能反映补全程度。
      gemsCovered: new Set(skills.filter((s) => s.gemId).map((s) => s.gemId)).size,
      gemsTotal: gems.length,
      via,
      commonCount: skills.filter((s) => s.common).length,
      unmatchedCount: unmatched.length,
      unmatchedSample: unmatched.slice(0, 60)
    },
    assets: {
      totalUrls: allUrls.length,
      icons: iconUrls.size,
      hovers: hoverUrls.size,
      downloaded: dlOk,
      skipped: dlSkip,
      failed: dlFail.length,
      failSample: dlFail.slice(0, 20),
      flatRemoved,
      byDir: {
        'skill-icons': { files: iconStat.files, size: kb(iconStat.bytes) },
        'hover-art': { files: hoverStat.files, size: kb(hoverStat.bytes) },
        ui: { files: uiStat.files, size: kb(uiStat.bytes) }
      },
      fileCount: assetFiles,
      totalSize: `${(assetBytes / 1024 / 1024).toFixed(2)} MB`,
      ui: ui.stats
    },
    currency: currency.report,
    unique: unique.report,
    validation,
    uiValidation: ui.validation,
    output: {
      'game.db#fx_skill': `${fxSkillRows} 行`,
      'game.db#fx_gem_detail': `${fxGemRows} 行`,
      'game.db#currency_detail': currency.report.output.currency_detail,
      'game.db#unique_detail': unique.report.output.unique_detail,
      'fx-assets/skill-icons/': `${iconStat.files} 文件 / ${kb(iconStat.bytes)}`,
      'fx-assets/hover-art/': `${hoverStat.files} 文件 / ${kb(hoverStat.bytes)}`,
      'fx-assets/ui/': `${uiStat.files} 文件 / ${kb(uiStat.bytes)}`
    }
  }
  writeFileSync(REPORT, JSON.stringify(report, null, 2) + '\n')

  console.log('---- 统计 ----')
  console.log(
    `宝石: ${gems.length}（主动/精神 ${activeGems.length} + 辅助 ${supportGems.length}；` +
      `含 details ${report.gems.withDetails}：active ${report.gems.withDetailsActive} / ` +
      `support ${report.gems.withDetailsSupport} / lineage ${report.gems.withDetailsLineage} / ` +
      `meta ${report.gems.withDetailsMeta}）`
  )
  console.log(
    `tooltip 解析成功率: ${report.gems.tooltipParse.rate}（${detailOk}/${detailTotal}，失败 ${parseFail.length}）`
  )
  console.log(`目录: ${dirs.length}，匹配 ${matched}，匹配率 ${report.dirs.matchRate}`)
  console.log(
    `  direct ${via.direct} / strip ${via.strip} / alias ${via.alias} / flat ${via.flat} / gamedb ${via.gamedb}`
  )
  console.log(`常用标注: ${report.dirs.commonCount}，未匹配: ${unmatched.length}`)
  console.log(
    `素材: 唯一 ${allUrls.length}（icon ${iconUrls.size} / hover ${hoverUrls.size}）` +
      ` / 下载 ${dlOk} / 跳过 ${dlSkip} / 失败 ${dlFail.length}；清理旧平铺 ${flatRemoved}`
  )
  console.log(
    `  分类目录: skill-icons ${iconStat.files} 文件 ${kb(iconStat.bytes)} / ` +
      `hover-art ${hoverStat.files} 文件 ${kb(hoverStat.bytes)} / ` +
      `ui ${uiStat.files} 文件 ${kb(uiStat.bytes)}`
  )
  console.log(
    `校验: 素材 ${validation.ok}/${validation.checked}` +
      (validation.bad ? `（${validation.bad} 处失败）` : '') +
      ` / UI ${ui.validation.ok}/${ui.validation.checked}` +
      (ui.validation.bad ? `（${ui.validation.bad} 处失败）` : '')
  )
  console.log(
    `通货: ${currency.report.ok}/${currency.report.total}（跳过 ${currency.report.skipped}，` +
      `容错记录 ${currency.report.failCount} 条）`
  )
  console.log(
    `暗金: ${unique.report.ok}/${unique.report.total}（跳过 ${unique.report.skipped}，` +
      `容错记录 ${unique.report.failCount} 条）`
  )
  console.log(`产出: ${GAME_DB}#fx_skill (${report.output['game.db#fx_skill']})`)
  console.log(`产出: ${GAME_DB}#fx_gem_detail (${report.output['game.db#fx_gem_detail']})`)
  console.log(`产出: ${GAME_DB}#currency_detail (${report.output['game.db#currency_detail']})`)
  console.log(`产出: ${GAME_DB}#unique_detail (${report.output['game.db#unique_detail']})`)
  console.log(`产出: ${ICON_DIR} (${report.output['fx-assets/skill-icons/']})`)
  console.log(`产出: ${HOVER_DIR} (${report.output['fx-assets/hover-art/']})`)
  console.log(`产出: ${UI_DIR} (${report.output['fx-assets/ui/']})`)
  console.log(`报告: ${REPORT}`)
}

main().catch((e) => {
  console.error('❌ 管线失败:', e)
  process.exit(1)
})
