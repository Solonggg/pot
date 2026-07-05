/**
 * 特效 PatchPlan 生成：{大类开关集合, 屏蔽技能 dir 列表} → sidecar list 展开命中文件
 * → 保护白名单过滤 → 提取 → 逐文件变换 → 临时文件 → Replacement[]。
 *
 * 大文件量控制（particles 可能上万文件）：
 *   - 变换在提取后逐文件流式做，不一次性把全部内容读进内存做批处理；
 *   - 提取分批（EXTRACT_BATCH），避免单次 sidecar 命令行 / 缓冲爆炸；
 *   - plan 返回统计（每类命中/保护跳过/实际改动数）供 UI 上报。
 *
 * 注意：本模块只生成 plan（写回由 patcher + sidecar.apply 负责，T4 接线）。
 * author: wangjie
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { extract, list } from '../gamefiles/sidecar'
import type { PatchPlan, Replacement } from '../gamefiles/types'
import { CATEGORY_RULES, normalizePath } from './categories'
import type { CategoryRule, FxCategory } from './categories'

/** 单类提取批大小：一次 extract 传的文件数上限（控命令行长度与内存）。 */
const EXTRACT_BATCH = 500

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
  /** 屏蔽的技能目录（形如 metadata/effects/spells/fireball，来自 fx-skills.json 的 dir）。 */
  skillDirs: string[]
  /** 变换产物临时目录（默认自建临时目录）。 */
  workDir?: string
  /** 自建 bundle 名，默认 "Pot"。 */
  bundleName?: string
}

/** 磁盘安全文件名：把路径分隔符与非法字符替换为下划线。 */
function safeName(path: string, index: number): string {
  return `${index}_${path.replace(/[\\/:*?"<>|]/g, '_')}`
}

/** index 内路径的 basename（正斜杠、小写）。sidecar extract 以 basename 平铺写盘。 */
function baseName(path: string): string {
  const n = normalizePath(path)
  const i = n.lastIndexOf('/')
  return i < 0 ? n : n.slice(i + 1)
}

/**
 * 把 paths 拆成若干组，使每组内 basename 不重复。
 * 原因：sidecar extract 以 basename 平铺写入 outDir，同一次提取里若有重名会互相覆盖，
 * 无法映射回原路径；按 basename 去重分组后，每组提取到独立子目录即可 1:1 对应。
 */
function splitByUniqueBasename(paths: string[]): string[][] {
  const groups: string[][] = []
  const seenInGroup: Set<string>[] = []
  for (const p of paths) {
    const b = baseName(p)
    let placed = false
    for (let g = 0; g < groups.length; g++) {
      if (!seenInGroup[g].has(b) && groups[g].length < EXTRACT_BATCH) {
        groups[g].push(p)
        seenInGroup[g].add(b)
        placed = true
        break
      }
    }
    if (!placed) {
      groups.push([p])
      seenInGroup.push(new Set([b]))
    }
  }
  return groups
}

/**
 * 对一组「路径 → 变换器」目标执行：提取 → 逐文件变换 → 写临时文件 → 产出 Replacement。
 * 返回 [replacements, changed 数]。提取失败的文件跳过、不阻断。
 * 大文件量控制：按「组」分批提取（每组 basename 唯一、上限 EXTRACT_BATCH），
 * 每组写入独立子目录，逐文件读取-变换-写出，不一次性把全部内容读进内存。
 */
async function materialize(
  bundles2Dir: string,
  workDir: string,
  targets: { path: string; rule: CategoryRule }[],
  seen: Set<string>,
  startIndex: number
): Promise<{ reps: Replacement[]; changed: number; nextIndex: number }> {
  const reps: Replacement[] = []
  let changed = 0
  let idx = startIndex

  // 去重：同一路径可能被多个类命中（如声音三档重叠），只处理一次。
  const paths = targets.map((t) => t.path).filter((p) => !seen.has(normalizePath(p)))
  for (const p of paths) seen.add(normalizePath(p))
  const ruleByPath = new Map(targets.map((t) => [normalizePath(t.path), t.rule]))

  let groupIdx = 0
  for (const group of splitByUniqueBasename(paths)) {
    const groupDir = join(workDir, 'raw', String(groupIdx++))
    const res = await extract(bundles2Dir, groupDir, group)
    // 建 basename → 磁盘路径 映射（组内 basename 唯一，可安全按 basename 反查）。
    const diskByBase = new Map<string, string>()
    for (const f of res.extracted) diskByBase.set(baseName(f), f)
    for (const path of group) {
      const disk = diskByBase.get(baseName(path))
      if (!disk) continue
      const rule = ruleByPath.get(normalizePath(path))
      if (!rule) continue
      const before = readFileSync(disk)
      const after = rule.transform(before, path)
      if (Buffer.compare(before, after) === 0) continue
      const out = join(workDir, safeName(path, idx++))
      writeFileSync(out, after)
      reps.push({ path, srcFile: out })
      changed++
    }
  }
  return { reps, changed, nextIndex: idx }
}

/**
 * 展开一个大类的命中目标：sidecar list(filter) → 选择器过滤 → 保护过滤。
 * 返回 [目标列表, matched, protectedSkipped]。
 */
async function expandCategory(
  bundles2Dir: string,
  cat: FxCategory
): Promise<{ targets: { path: string; rule: CategoryRule }[]; matched: number; protectedSkipped: number }> {
  const rule = CATEGORY_RULES[cat]
  const res = await list(bundles2Dir, rule.listFilter)
  let matched = 0
  let protectedSkipped = 0
  const targets: { path: string; rule: CategoryRule }[] = []
  for (const f of res.files) {
    if (!rule.selects(f.path)) continue
    matched++
    if (rule.isProtected(f.path)) {
      protectedSkipped++
      continue
    }
    targets.push({ path: f.path, rule })
  }
  return { targets, matched, protectedSkipped }
}

/**
 * 展开技能定向屏蔽：对每个技能 dir，list 其下 .ao/.aoc/.pet/.trl/.epk，按扩展名选变换器。
 * 剥块用技能特效规则（effects），.pet/.trl/.epk 用置空。保护白名单仍生效。
 */
async function expandSkills(
  bundles2Dir: string,
  skillDirs: string[]
): Promise<{ targets: { path: string; rule: CategoryRule }[]; matched: number; protectedSkipped: number }> {
  const effects = CATEGORY_RULES.effects
  const particles = CATEGORY_RULES.particles // .pet/.trl 置空
  const mtx = CATEGORY_RULES.mtx // 复用其 .epk/.pet/.trl 逻辑
  let matched = 0
  let protectedSkipped = 0
  const targets: { path: string; rule: CategoryRule }[] = []
  for (const dir of skillDirs) {
    const filter = dir.endsWith('/') ? dir : dir + '/'
    const res = await list(bundles2Dir, filter)
    for (const f of res.files) {
      const p = normalizePath(f.path)
      let rule: CategoryRule | null = null
      if (p.endsWith('.ao') || p.endsWith('.aoc')) rule = effects
      else if (p.endsWith('.epk')) rule = mtx // .epk 纯 BOM
      else if (p.endsWith('.pet') || p.endsWith('.trl')) rule = particles // BOM+"0"
      if (!rule) continue
      matched++
      // 技能定向屏蔽：用户明确选中该技能即意图屏蔽其全部自身特效，
      // 故只保留开机场景保护（防角色选择界面崩溃），不套用机制/致命地板白名单。
      if (isStartupProtectedOnly(f.path)) {
        protectedSkipped++
        continue
      }
      targets.push({ path: f.path, rule })
    }
  }
  return { targets, matched, protectedSkipped }
}

/** 仅开机场景保护判定（技能定向屏蔽只需防崩，不套机制/地板白名单）。 */
function isStartupProtectedOnly(path: string): boolean {
  const n = normalizePath(path)
  return n.includes('characterselection') || n.includes('char_selection')
}

/**
 * 生成特效 PatchPlan。
 * 顺序：先大类、后技能；全局去重（同路径只进一次 plan）。
 */
export async function buildFxPlan(input: FxPlanInput): Promise<FxPlanResult> {
  const workDir = input.workDir ?? mkdtempSync(join(tmpdir(), 'pot-fx-'))
  const seen = new Set<string>()
  const reps: Replacement[] = []
  const categoryStats: CategoryStat[] = []
  let idx = 0

  for (const cat of input.categories) {
    const { targets, matched, protectedSkipped } = await expandCategory(input.bundles2Dir, cat)
    const m = await materialize(input.bundles2Dir, workDir, targets, seen, idx)
    idx = m.nextIndex
    reps.push(...m.reps)
    categoryStats.push({ category: cat, matched, protectedSkipped, changed: m.changed })
  }

  const skillExpand = await expandSkills(input.bundles2Dir, input.skillDirs)
  const skillMat = await materialize(
    input.bundles2Dir,
    workDir,
    skillExpand.targets,
    seen,
    idx
  )
  idx = skillMat.nextIndex
  reps.push(...skillMat.reps)
  const skillStat: SkillStat = {
    dirs: input.skillDirs.length,
    matched: skillExpand.matched,
    protectedSkipped: skillExpand.protectedSkipped,
    changed: skillMat.changed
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
