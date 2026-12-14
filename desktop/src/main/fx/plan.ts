/**
 * 特效 PatchPlan 生成：{大类开关集合, 屏蔽技能 dir 列表} → sidecar 一次 list 展开命中文件
 * → TS 侧按各 rule.selects / 技能前缀分发 → 保护白名单过滤 → 一次提取 → 逐文件变换 → 临时文件 → Replacement[]。
 *
 * 大文件量控制（particles + 声音 + 技能可达数万文件）：
 *   - list 合并为一次调用（各启用大类 listFilter + 各技能 dir 前缀作 filter 数组），
 *     一次进程即列全，返回后在 TS 侧按各规则前缀 + selects 分发（避免 26 次 list × ~6s）；
 *   - 提取合并为一次 extractMapped（全部去重 targets 一次性提到 workDir/raw，
 *     paths-file 单次调用、按下标映射，规避命令行超长与跨调用同名覆盖）；
 *   - 变换在提取后逐文件流式做，不一次性把全部内容读进内存做批处理；
 *   - onProgress 在变换循环内节流增量推送（每 ~200 文件或每 5%，最后一定推 done=total）；
 *   - plan 返回统计（每类命中/保护跳过/实际改动数）供 UI 上报。
 *
 * 语义保持（与旧「逐类 list→materialize」实现等价）：
 *   - matched：按各类 listFilter 前缀 + selects 计数（去重前，同一路径可被多类各计 matched 一次）；
 *   - 全局 seen 去重：同一路径只进一次 plan，changed 归属「首个命中的桶」（大类顺序在前、技能在后）；
 *   - 技能定向 isStartupProtectedOnly 只防开机崩溃，不套机制/致命地板白名单。
 *
 * 注意：本模块只生成 plan（写回由 patcher + sidecar.apply 负责）。
 * author: wangjie
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { FxDim } from '@shared/gamefiles'
import { DEFAULT_FX_DIMS } from '@shared/gamefiles'
import { extractMapped, list } from '../gamefiles/sidecar'
import { cachedList } from '../gamefiles/list-cache'
import type { ListEntry, PatchPlan, Replacement } from '../gamefiles/types'
import { CATEGORY_RULES, normalizePath } from './categories'
import type { FxCategory, Transform } from './categories'
import { aoStripDims, epkEmpty, petTrlEmpty } from './transforms'


/** 单类统计。 */
export interface CategoryStat {
  category: FxCategory
  /** list 命中（通过选择器）文件数。 */
  matched: number
  /** 因保护白名单跳过的文件数。 */
  protectedSkipped: number
  /** 变换后确有字节变化、进入 plan 的文件数。 */
  changed: number
}

/** 技能级统计。 */
export interface SkillStat {
  /** 屏蔽的技能目录数。 */
  dirs: number
  matched: number
  protectedSkipped: number
  changed: number
}

/** plan 生成结果。 */
export interface FxPlanResult {
  plan: PatchPlan
  categoryStats: CategoryStat[]
  skillStat: SkillStat
  /** plan 内替换总数（= 各类 + 技能 changed 之和，去重后）。 */
  totalReplacements: number
}

/** plan 生成入参。 */
export interface FxPlanInput {
  bundles2Dir: string
  /** 启用的大类集合。 */
  categories: FxCategory[]
  /** 屏蔽的技能目录（形如 metadata/effects/spells/fireball，来自 game.db fx_skill 表的 dir）。 */
  skillDirs: string[]
  /**
   * 每技能自定义屏蔽维度（key 与 skillDirs 同形）。缺条目的 dir 走 DEFAULT_FX_DIMS。
   * 有自定义即完全按自定义维度：只对包含对应维度的扩展名/块生成目标。
   */
  skillDims?: Record<string, FxDim[]>
  /** 变换产物临时目录（默认自建临时目录）。 */
  workDir?: string
  /** 自建 bundle 名，默认 "Pot"。 */
  bundleName?: string
  /**
   * 备份基线 index 文件绝对路径（透传 extractMapped 的 --index）。
   * 「已 patched」态下现行 index 指向补丁内容，必须从此基线提原始字节，避免二次变换。
   * null/缺省表示现行 index 即基线（不传 --index）。
   */
  indexFile?: string
  /** 变换进度增量回调（节流后每 ~200 文件或每 5% 推一次，最后推 done=total）。 */
  onProgress?: (done: number, total: number) => void
  /** 传入即启用按 index sha 的 list 缓存（见 gamefiles/list-cache）；缺省直连 sidecar list。 */
  listCache?: { indexSha: string; userDataDir: string }
}

/** 磁盘安全文件名：把路径分隔符与非法字符替换为下划线。 */
function safeName(path: string, index: number): string {
  return `${index}_${path.replace(/[\\/:*?"<>|]/g, '_')}`
}

/** 单个 target：路径 + 变换函数 + 归属桶（决定 changed 计入哪一类/技能）。 */
interface Target {
  path: string
  transform: Transform
  /** changed 归属：{kind:'cat', i:大类下标} 或 {kind:'skill'}。 */
  owner: { kind: 'cat'; i: number } | { kind: 'skill' }
}

/** 单类分发结果。 */
interface CatDist {
  targets: Target[]
  matched: number
  protectedSkipped: number
}

/**
 * 从一次 list 的全量文件表中分发某大类的命中目标（等价旧 expandCategory 对 list(listFilter) 的处理）。
 * 先按该类 listFilter 前缀收敛到旧 list 同等范围，再套 selects / isProtected。
 */
function distributeCategory(files: ListEntry[], cat: FxCategory, catIndex: number): CatDist {
  const rule = CATEGORY_RULES[cat]
  let matched = 0
  let protectedSkipped = 0
  const targets: Target[] = []
  for (const f of files) {
    // 收敛到旧 list(rule.listFilter) 的范围：只看该类前缀下的文件（前缀含大小写/斜杠归一）。
    if (!normalizePath(f.path).startsWith(rule.listFilter)) continue
    if (!rule.selects(f.path)) continue
    matched++
    if (rule.isProtected(f.path)) {
      protectedSkipped++
      continue
    }
    targets.push({ path: f.path, transform: rule.transform, owner: { kind: 'cat', i: catIndex } })
  }
  return { targets, matched, protectedSkipped }
}

/** 技能 dir 归一为查表键：去尾斜杠 + 规范化（skillDims key 与 skillDirs 同源，稳妥起见归一比对）。 */
function dirKey(dir: string): string {
  return normalizePath(dir.replace(/\/+$/, ''))
}

/**
 * 从一次 list 的全量文件表中分发技能定向屏蔽目标（等价旧 expandSkills 对每个 list(dir+'/') 的处理）。
 * 每个 dir 取 dims = skillDims?.[dir] ?? DEFAULT_FX_DIMS：
 *   - .pet 仅当含 particles、.trl 仅当含 trails、.epk 仅当含 epk 时入选（沿用 petTrlEmpty/epkEmpty）；
 *   - .ao/.aoc 当 dims 非空时入选，变换 aoStripDims(bytes, dims)；
 *   - dims 为空数组 → 该 dir 不产生任何目标。
 * 只保留开机场景保护（防角色选择界面崩溃），不套用机制/致命地板白名单。
 */
function distributeSkills(
  files: ListEntry[],
  skillDirs: string[],
  skillDims?: Record<string, FxDim[]>
): { targets: Target[]; matched: number; protectedSkipped: number } {
  const dimsByDir = new Map<string, FxDim[]>()
  if (skillDims) for (const [k, v] of Object.entries(skillDims)) dimsByDir.set(dirKey(k), v)
  let matched = 0
  let protectedSkipped = 0
  const targets: Target[] = []
  for (const dir of skillDirs) {
    const dims = dimsByDir.get(dirKey(dir)) ?? [...DEFAULT_FX_DIMS]
    if (dims.length === 0) continue // 空维度：该 dir 全不屏蔽。
    const dimSet = new Set(dims)
    const prefix = normalizePath(dir.endsWith('/') ? dir : dir + '/')
    for (const f of files) {
      const p = normalizePath(f.path)
      if (!p.startsWith(prefix)) continue
      let transform: Transform | null = null
      if (p.endsWith('.ao') || p.endsWith('.aoc')) {
        transform = (bytes) => aoStripDims(bytes, dims)
      } else if (p.endsWith('.epk')) {
        if (dimSet.has('epk')) transform = () => epkEmpty()
      } else if (p.endsWith('.pet')) {
        if (dimSet.has('particles')) transform = () => petTrlEmpty()
      } else if (p.endsWith('.trl')) {
        if (dimSet.has('trails')) transform = () => petTrlEmpty()
      }
      if (!transform) continue
      matched++
      if (isStartupProtectedOnly(f.path)) {
        protectedSkipped++
        continue
      }
      targets.push({ path: f.path, transform, owner: { kind: 'skill' } })
    }
  }
  return { targets, matched, protectedSkipped }
}

/** 仅开机场景保护判定（技能定向屏蔽只需防崩，不套机制/地板白名单）。 */
function isStartupProtectedOnly(path: string): boolean {
  const n = normalizePath(path)
  return n.includes('characterselection') || n.includes('char_selection')
}

/** 变换进度推送步长：每 ~200 文件或每 5%（取更密者），保证不淹没 IPC 又足够平滑。 */
function progressStep(total: number): number {
  return Math.max(1, Math.min(200, Math.ceil(total / 20)))
}

/**
 * 生成特效 PatchPlan。
 * 顺序：一次 list → TS 侧分发（大类在前、技能在后）→ 全局去重 → 一次提取 → 逐文件变换（节流进度）。
 */
export async function buildFxPlan(input: FxPlanInput): Promise<FxPlanResult> {
  const workDir = input.workDir ?? mkdtempSync(join(tmpdir(), 'pot-fx-'))

  // ---- 1. 一次 list：合并各启用大类 listFilter + 各技能 dir 前缀 ----
  const filters: string[] = []
  for (const cat of input.categories) filters.push(CATEGORY_RULES[cat].listFilter)
  for (const dir of input.skillDirs) filters.push(dir.endsWith('/') ? dir : dir + '/')
  const files: ListEntry[] = !filters.length
    ? []
    : input.listCache
      ? await cachedList(input.bundles2Dir, filters, input.listCache.indexSha, input.listCache.userDataDir)
      : (await list(input.bundles2Dir, filters)).files

  // ---- 2. TS 侧分发：各大类 + 技能 ----
  const catDists = input.categories.map((cat, i) => distributeCategory(files, cat, i))
  const skillDist = distributeSkills(files, input.skillDirs, input.skillDims)

  // ---- 3. 同路径变换组合（大类顺序在前、技能在后）：
  // 同一文件被多个类别命中（如 effects + skillSounds/allSounds）时按顺序管道叠加，
  // 避免后一个类别的静音/去效变换被静默丢弃；changed 归属首个命中桶。 ----
  const ordered: Target[] = []
  for (const d of catDists) ordered.push(...d.targets)
  ordered.push(...skillDist.targets)
  const byKey = new Map<string, Target>()
  const deduped: Target[] = []
  for (const t of ordered) {
    const key = normalizePath(t.path)
    const prev = byKey.get(key)
    if (!prev) {
      const entry = { ...t }
      byKey.set(key, entry)
      deduped.push(entry)
    } else {
      const first = prev.transform
      const next = t.transform
      prev.transform = (bytes, path) => next(first(bytes, path), path)
    }
  }

  // ---- 4. 一次提取全部去重 targets ----
  const diskByPath = await extractMapped(
    input.bundles2Dir,
    join(workDir, 'raw'),
    deduped.map((t) => t.path),
    input.indexFile
  )

  // ---- 5. 逐文件变换 + 节流进度 ----
  const reps: Replacement[] = []
  const catChanged = new Array(input.categories.length).fill(0) as number[]
  let skillChanged = 0
  let idx = 0
  const total = deduped.length
  const step = progressStep(total)
  const onProgress = input.onProgress
  for (let n = 0; n < deduped.length; n++) {
    const t = deduped[n]
    const disk = diskByPath[t.path]
    if (disk) {
      const before = readFileSync(disk)
      const after = t.transform(before, t.path)
      if (Buffer.compare(before, after) !== 0) {
        const out = join(workDir, safeName(t.path, idx++))
        writeFileSync(out, after)
        reps.push({ path: t.path, srcFile: out })
        if (t.owner.kind === 'cat') catChanged[t.owner.i]++
        else skillChanged++
      }
    }
    if (onProgress && (n + 1 === total || (n + 1) % step === 0)) {
      onProgress(n + 1, total)
    }
  }
  // 空目标也推一条终态，让 UI 收尾（done=total=0）。
  if (onProgress && total === 0) onProgress(0, 0)

  // ---- 6. 统计 ----
  const categoryStats: CategoryStat[] = input.categories.map((category, i) => ({
    category,
    matched: catDists[i].matched,
    protectedSkipped: catDists[i].protectedSkipped,
    changed: catChanged[i]
  }))
  const skillStat: SkillStat = {
    dirs: input.skillDirs.length,
    matched: skillDist.matched,
    protectedSkipped: skillDist.protectedSkipped,
    changed: skillChanged
  }

  const plan: PatchPlan = {
    replacements: reps,
    bundleName: input.bundleName ?? 'Pot'
  }
  return {
    plan,
    categoryStats,
    skillStat,
    totalReplacements: reps.length
  }
}
