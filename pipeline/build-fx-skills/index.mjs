/**
 * 技能特效清单构建管线。
 *
 * 流程：
 *   1) sidecar list --filter 'metadata/effects/spells/' 取目录集合
 *      （去 monsters_effects、ground_effects* 等非玩家技能子树）
 *   2) 与 resources/game.db 的 items 表宝石名（category='gem' 的 type_en）匹配：
 *        - 规范化：目录名与宝石名都转小写 + 非字母数字→下划线
 *        - 直接匹配 → 前缀剥离匹配（bow_/cold_/chaos_/... ）→ 别名表（aliases.mjs）
 *   3) 三语显示名：宝石 type_en / type_cn / type_tw（来自 game.db，可能为空）
 *   4) common 标注：aliases.mjs 的 COMMON_DIRS 手工集合
 *   5) 产出 resources/fx-skills.json：
 *        [{ dir, nameEn, nameTw?, nameCn?, common }]
 *      dir 为完整 index 路径前缀（metadata/effects/spells/<目录>），供 plan.ts 直接喂 list --filter。
 *
 * 用法：
 *   node pipeline/build-fx-skills/index.mjs <Bundles2 目录>
 *   （默认读环境变量 POT_BUNDLES2 或本机 Steam 路径）
 *
 * author: wangjie
 */
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DIR_TO_GEM, COMMON_DIRS } from './aliases.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, 'resources/game.db')
const OUT = resolve(ROOT, 'resources/fx-skills.json')
const REPORT = resolve(ROOT, 'pipeline/build-fx-skills/report.json')
const SIDECAR = resolve(ROOT, 'resources/bin/pot-bundle.exe')

const DEFAULT_BUNDLES2 =
  process.env.POT_BUNDLES2 ||
  'F:/Steam/steamapps/common/Path of Exile 2/Bundles2'

const bundles2 = process.argv[2] || DEFAULT_BUNDLES2

/** 规范化：小写 + 非字母数字→下划线 + 去首尾下划线。 */
const norm = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

/** 常见特效前缀（剥离后再试匹配宝石名）。 */
const PREFIXES = [
  'bow_',
  'cold_',
  'chaos_',
  'fire_',
  'lightning_',
  'physical_',
  'melee_',
  'spell_'
]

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

console.log('== pot 技能特效清单构建 ==')
if (!existsSync(SIDECAR)) {
  console.error('❌ sidecar 不存在:', SIDECAR)
  process.exit(1)
}
if (!existsSync(GAME_DB)) {
  console.error('❌ game.db 不存在:', GAME_DB)
  process.exit(1)
}
if (!existsSync(bundles2)) {
  console.error('❌ Bundles2 目录不存在:', bundles2)
  process.exit(1)
}

// 1) 目录集合
console.log('列举 spells 目录 …')
const files = sidecarList('metadata/effects/spells/')
const dirSet = new Set()
for (const f of files) {
  const m = f.path.match(/^metadata\/effects\/spells\/([^/]+)\//)
  if (!m) continue
  const d = m[1]
  // 去非玩家技能子树
  if (d === 'monsters_effects') continue
  if (d.startsWith('ground_effects')) continue
  dirSet.add(d)
}
const dirs = [...dirSet].sort()
console.log(`spells 玩家技能目录: ${dirs.length}（总文件 ${files.length}）`)

// 2) 宝石名表
const db = new DatabaseSync(GAME_DB, { readOnly: true })
const gems = db
  .prepare("SELECT type_en, type_cn, type_tw FROM item WHERE category='gem' AND type_en IS NOT NULL")
  .all()
db.close()
/** normalize(type_en) → {en,cn,tw} */
const gemByNorm = new Map()
for (const g of gems) gemByNorm.set(norm(g.type_en), g)

// 3) 匹配
function matchGem(dir) {
  const n = norm(dir)
  // 别名表优先（用别名值再规范化查证）
  if (DIR_TO_GEM[n]) {
    const g = gemByNorm.get(norm(DIR_TO_GEM[n]))
    if (g) return { gem: g, via: 'alias' }
  }
  // 直接
  if (gemByNorm.has(n)) return { gem: gemByNorm.get(n), via: 'direct' }
  // 前缀剥离
  for (const p of PREFIXES) {
    if (n.startsWith(p)) {
      const s = n.slice(p.length)
      if (gemByNorm.has(s)) return { gem: gemByNorm.get(s), via: 'prefix' }
    }
  }
  return null
}

const skills = []
const unmatched = []
const viaCount = { alias: 0, direct: 0, prefix: 0 }
for (const dir of dirs) {
  const hit = matchGem(dir)
  const common = COMMON_DIRS.has(norm(dir))
  if (hit) {
    viaCount[hit.via]++
    skills.push({
      dir: `metadata/effects/spells/${dir}`,
      nameEn: hit.gem.type_en,
      nameTw: hit.gem.type_tw || undefined,
      nameCn: hit.gem.type_cn || undefined,
      common
    })
  } else {
    unmatched.push(dir)
    // 未匹配的仍收录（用目录名做兜底显示名），保证清单可用；common 标注仍生效。
    skills.push({
      dir: `metadata/effects/spells/${dir}`,
      nameEn: dir,
      common
    })
  }
}

// 去重（同 gem 多目录会出现，允许——每个目录都是独立可屏蔽单位；按 dir 唯一）
skills.sort((a, b) => a.dir.localeCompare(b.dir))

writeFileSync(OUT, JSON.stringify(skills, null, 2) + '\n')

const matched = dirs.length - unmatched.length
const commonCount = skills.filter((s) => s.common).length
const report = {
  builtAt: new Date().toISOString(),
  bundles2,
  totalDirs: dirs.length,
  matched,
  matchRate: `${((matched / dirs.length) * 100).toFixed(1)}%`,
  via: viaCount,
  commonCount,
  unmatchedCount: unmatched.length,
  unmatchedSample: unmatched.slice(0, 60)
}
writeFileSync(REPORT, JSON.stringify(report, null, 2) + '\n')

console.log('---- 匹配统计 ----')
console.log(`目录数: ${dirs.length}`)
console.log(`匹配数: ${matched}（direct ${viaCount.direct} / prefix ${viaCount.prefix} / alias ${viaCount.alias}）`)
console.log(`匹配率: ${report.matchRate}`)
console.log(`常用标注: ${commonCount}`)
console.log(`未匹配: ${unmatched.length}（以目录名兜底收录）`)
console.log(`产出: ${OUT}`)
console.log(`报告: ${REPORT}`)
