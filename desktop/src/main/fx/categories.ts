/**
 * 特效大类规则：六大类开关 → 路径选择器 + 变换器 + 保护白名单。
 * 全部选择器 / 保护清单从 tiny-poe2smoother 的 src/patches.rs 移植（见各常量注释）。
 *
 * 六大类（本项目对 tiny 16 类的收敛，只保留特效屏蔽相关）：
 *   particles  粒子特效   metadata/particles/**（.pet/.trl 置空，带粒子保护前缀）
 *   effects    技能特效   metadata/effects/spells/**（剥 client 块，40+ 保护前缀）
 *   ground     地面特效   ground_effects* 目录（剥块，但默认保留致命地板白名单）
 *   env        环境天气   metadata/environmentsettings/**.env（rain/clouds/fog 归零）
 *   mtx        MTX 特效   metadata/effects/microtransactions/**（.epk 纯 BOM，.pet/.trl→"0"）
 *   声音三档   allSounds / skillSounds / monsterSounds（清空 SoundEvents/SoundParams）
 *
 * author: wangjie
 */
import {
  aoStripClient,
  envEmpty,
  epkEmpty,
  petTrlEmpty,
  soundsEmpty
} from './transforms'

/** 一个文件的变换函数：入原始字节，出新字节。 */
export type Transform = (bytes: Buffer, path: string) => Buffer

/** 六大类 + 声音三档的开关键。 */
export type FxCategory =
  | 'particles'
  | 'effects'
  | 'ground'
  | 'env'
  | 'mtx'
  | 'allSounds'
  | 'skillSounds'
  | 'monsterSounds'

// ---- 路径规范化与匹配辅助（对照 patches.rs::normalize_path / *_path_ci） ----

/** 规范化：反斜杠→正斜杠 + 全小写。 */
export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase()
}

/** 大小写/分隔符无关的前缀匹配（先规范化）。 */
function startsWith(path: string, prefix: string): boolean {
  return normalizePath(path).startsWith(prefix)
}

/** 大小写无关的后缀匹配。 */
function endsWith(path: string, suffix: string): boolean {
  return normalizePath(path).endsWith(suffix)
}

// ---- 保护白名单（全部对照 patches.rs 同名常量逐条移植） ----

/**
 * 粒子保护前缀（对照 PARTICLE_PROTECTED_PREFIXES，共 9 条）。
 * 这些是机制/奖励/首领相关粒子，置空会丢失可玩性信息或首领可读性。
 */
export const PARTICLE_PROTECTED_PREFIXES: readonly string[] = [
  'metadata/particles/monster_effects/league_legion/rewardsystem',
  'metadata/particles/monster_effects/league_legion/endgame',
  'metadata/particles/monster_effects/league_delve/general',
  'metadata/particles/monster_effects/atlasexiles/adjudicator',
  'metadata/particles/monster_effects/atlasexiles/adjudicatormonsters',
  'metadata/particles/enviro_effects/act3/blood_temple',
  'metadata/particles/ground_effects_v2/smoke_blind_chimera',
  'metadata/particles/monster_effects/atlasofworldsbosses/chimera',
  'metadata/particles/monster_effects/atlasexiles/orion'
]

/**
 * 技能特效 / 地面特效保护前缀（对照 EFFECT_PROTECTED_PREFIXES，共 29 条）。
 * 分两类：① 机制/首领可读性特效（league_*、atlas boss、prophecy 等）② 致命地板。
 * 每条注释说明为何保护：致命地板若被清空，玩家将踩到看不见的伤害地面（体验灾难 + 送死）。
 */
export const EFFECT_PROTECTED_PREFIXES: readonly string[] = [
  // ① 机制标记 / 首领可读性（清空会丢失机制提示或首领攻击预警）
  'metadata/effects/spells/monsters_effects/league_expedition/dynamic_marker', // 探险动态标记
  'metadata/effects/spells/monsters_effects/atlasofworldsbosses', // 图鉴首领整体
  'metadata/effects/spells/monsters_effects/league_azmeri/guiding_light', // 阿兹迈莉引导光
  'metadata/effects/spells/monsters_effects/league_azmeri/monster_fx',
  'metadata/effects/spells/monsters_effects/league_azmeri/resources/affecting_area',
  'metadata/effects/spells/monsters_effects/league_azmeri/resources/feature_room_dust',
  'metadata/effects/spells/monsters_effects/league_azmeri/resources/guiding_light',
  'metadata/effects/spells/monsters_effects/league_azmeri/resources/wisp_doodads',
  'metadata/effects/spells/monsters_effects/league_legion/rewardsystem', // 军团奖励提示
  'metadata/effects/spells/monsters_effects/league_blight/rewardsystem', // 凋落奖励提示
  'metadata/effects/spells/monsters_effects/league_archnemesis', // 宿敌词缀可读性
  'metadata/effects/spells/monsters_effects/league_ritual/cold_ritual', // 仪式范围
  'metadata/effects/spells/monsters_effects/league_ultimatum/mechanics/fx/arena_limit.pet', // 决斗场边界
  'metadata/effects/spells/monsters_effects/league_sanctum', // 圣所机制
  'metadata/effects/spells/monsters_effects/league_hellscape/mechanics', // 炼狱机制
  'metadata/effects/spells/monsters_effects/atlasofworldsbosses/maven', // 支配者
  'metadata/effects/spells/monsters_effects/atlasexiles/adjudicator', // 判决者
  'metadata/effects/spells/monsters_effects/atlasofworldsbosses/chimera', // 奇美拉首领
  'metadata/effects/spells/monsters_effects/atlasexiles/orion', // 猎户流放者
  'metadata/effects/spells/monsters_effects/prophecy_league', // 预言机制
  // ② 致命地板（caustic 毒地 / desecrated 亵渎 / chimera 烟等——踩上去会受伤，必须可见）
  'metadata/effects/spells/ground_effects/chimera_smoke', // 奇美拉致盲烟
  'metadata/effects/spells/ground_effects/evil', // 邪恶地面
  'metadata/effects/spells/ground_effects_v2/smoke_blind_chimera', // 奇美拉致盲烟 v2
  'metadata/effects/spells/ground_effects/caustic', // 腐蚀毒地
  'metadata/effects/spells/ground_effects_v2/caustic_arrow_ground', // 腐蚀箭地面
  'metadata/effects/spells/ground_effects_v2/desecrated', // 亵渎地面
  'metadata/effects/spells/ground_effects_v2/desecrated_maligaro', // 玛拉迦罗亵渎
  'metadata/effects/spells/ground_effects_v2/desecrated_red', // 红色亵渎
  'metadata/effects/spells/ground_effects_v3/caustic' // 腐蚀地面 v3
]

/**
 * 开机场景 / 角色选择保护（对照 STARTUP_SCENE_PROTECTED_PREFIXES + is_startup_scene_protected 的
 * 子串规则）。清空这些会让角色选择界面崩溃（"Skin mesh not found" / "Unexpected token 0"）。
 * 实测：characterselection / char_selection 两种拼写在真实 index 中都出现，需子串匹配全覆盖。
 */
export const STARTUP_SCENE_PROTECTED_PREFIXES: readonly string[] = [
  'metadata/terrain/characterselection',
  'metadata/environment/characterselection',
  'metadata/doodads/characterselection',
  'metadata/materials/characterselection',
  'metadata/effects/characterselection'
]

/** 是否开机场景保护（对照 is_startup_scene_protected：子串 + 前缀双保险）。 */
export function isStartupSceneProtected(path: string): boolean {
  const n = normalizePath(path)
  return (
    n.includes('characterselection') ||
    n.includes('char_selection') ||
    STARTUP_SCENE_PROTECTED_PREFIXES.some((p) => n.startsWith(p))
  )
}

/** 命中任意粒子保护前缀。 */
export function isParticleProtected(path: string): boolean {
  const n = normalizePath(path)
  return PARTICLE_PROTECTED_PREFIXES.some((p) => n.startsWith(p))
}

/** 命中任意技能/地面保护前缀。 */
export function isEffectProtected(path: string): boolean {
  const n = normalizePath(path)
  return EFFECT_PROTECTED_PREFIXES.some((p) => n.startsWith(p))
}

// ---- 扩展名判定（对照 patches.rs::is_metadata_*_ext） ----

/** 动画/脚本文件（可含 SoundEvents/SoundParams）：.ao/.aoc/.ot/.otc。 */
function isAnimExt(path: string): boolean {
  return (
    endsWith(path, '.ao') ||
    endsWith(path, '.aoc') ||
    endsWith(path, '.ot') ||
    endsWith(path, '.otc')
  )
}

// ---- 声音目标判定（对照 patches.rs::is_sound_target） ----

/** 全部声音目标：metadata/effects|characters|monsters|terrain|environment 下的动画文件（排除 environmentsettings 与开机场景）。 */
function isAllSoundTarget(path: string): boolean {
  if (isStartupSceneProtected(path)) return false
  const inScope =
    (startsWith(path, 'metadata/effects') ||
      startsWith(path, 'metadata/characters') ||
      startsWith(path, 'metadata/monsters') ||
      startsWith(path, 'metadata/terrain') ||
      startsWith(path, 'metadata/environment')) &&
    !startsWith(path, 'metadata/environmentsettings')
  return inScope && isAnimExt(path)
}

/** 技能声音目标：spells 下（排除 monsters_effects）的动画文件。 */
function isSkillSoundTarget(path: string): boolean {
  return (
    startsWith(path, 'metadata/effects/spells') &&
    !startsWith(path, 'metadata/effects/spells/monsters_effects') &&
    isAnimExt(path)
  )
}

/** 怪物声音目标：spells/monsters_effects 或 metadata/monsters 下的动画文件。 */
function isMonsterSoundTarget(path: string): boolean {
  return (
    (startsWith(path, 'metadata/effects/spells/monsters_effects') && isAnimExt(path)) ||
    (startsWith(path, 'metadata/monsters') && isAnimExt(path))
  )
}

// ---- 六大类规则定义 ----

/** 单个大类的规则：选择器（判定文件是否属该类）+ 变换器 + 是否受保护白名单约束。 */
export interface CategoryRule {
  /** sidecar list --filter 用的路径前缀（缩小扫描范围）。 */
  listFilter: string
  /** 精确选择器：给定路径是否是本类的处理目标。 */
  selects: (path: string) => boolean
  /** 是否受保护（返回 true 表示该文件应跳过、原样保留）。 */
  isProtected: (path: string) => boolean
  /** 变换函数。 */
  transform: Transform
}

/**
 * 粒子：metadata/particles/** 下 .pet/.trl 置空为 BOM+"0"，命中粒子保护前缀跳过。
 * 对照 patches.rs::Particles + particles()。
 */
const particlesRule: CategoryRule = {
  listFilter: 'metadata/particles/',
  selects: (p) =>
    startsWith(p, 'metadata/particles') && (endsWith(p, '.pet') || endsWith(p, '.trl')),
  isProtected: (p) => isStartupSceneProtected(p) || isParticleProtected(p),
  transform: () => petTrlEmpty()
}

/**
 * 技能特效：metadata/effects/spells/** 下 .ao/.aoc 剥 client 非白名单块。
 * 排除 ground_effects*（交给 ground 类）与保护前缀。对照 patches.rs::Effects + effects()。
 */
const effectsRule: CategoryRule = {
  listFilter: 'metadata/effects/spells/',
  selects: (p) =>
    startsWith(p, 'metadata/effects/spells') &&
    !startsWith(p, 'metadata/effects/spells/ground_effects') &&
    (endsWith(p, '.ao') || endsWith(p, '.aoc')),
  isProtected: (p) => isStartupSceneProtected(p) || isEffectProtected(p),
  transform: (bytes) => aoStripClient(bytes)
}

/**
 * 地面特效：ground_effects* 目录下 .ao/.aoc 剥块；致命地板（caustic/desecrated/chimera 等）
 * 由 EFFECT_PROTECTED_PREFIXES 硬编码保护。对照 patches.rs 中 ground_effects 归属 Effects 的部分，
 * 本项目拆为独立开关以便"只关地面、留技能"或反之。
 */
const groundRule: CategoryRule = {
  listFilter: 'metadata/effects/spells/ground_effects',
  selects: (p) =>
    startsWith(p, 'metadata/effects/spells/ground_effects') &&
    (endsWith(p, '.ao') || endsWith(p, '.aoc')),
  isProtected: (p) => isStartupSceneProtected(p) || isEffectProtected(p),
  transform: (bytes) => aoStripClient(bytes)
}

/**
 * 环境天气：metadata/environmentsettings/**.env，rain/clouds 归零 + fog 等键破坏。
 * 对照 patches.rs 的 Fog/Rain/Clouds/EnvParticles（本项目合并为一档）。
 */
const envRule: CategoryRule = {
  listFilter: 'metadata/environmentsettings/',
  selects: (p) => startsWith(p, 'metadata/environmentsettings') && endsWith(p, '.env'),
  isProtected: () => false,
  transform: (bytes) => envEmpty(bytes)
}

/**
 * MTX：metadata/effects/microtransactions/** 下 .epk 纯 BOM、.pet/.trl→"0"，.ao/.aoc 不动。
 * 对照 patches.rs::MtxSoft + mtx_soft()。
 */
const mtxRule: CategoryRule = {
  listFilter: 'metadata/effects/microtransactions/',
  selects: (p) =>
    startsWith(p, 'metadata/effects/microtransactions') &&
    (endsWith(p, '.epk') || endsWith(p, '.pet') || endsWith(p, '.trl')),
  isProtected: (p) => isStartupSceneProtected(p),
  transform: (_bytes, path) => {
    if (endsWith(path, '.epk')) return epkEmpty()
    return petTrlEmpty()
  }
}

/** 声音变换器统一：清空 SoundEvents/SoundParams，命中保护前缀原样返回。 */
function soundTransform(bytes: Buffer, path: string): Buffer {
  if (isStartupSceneProtected(path) || isEffectProtected(path)) return bytes
  return soundsEmpty(bytes)
}

/** 全部声音。对照 patches.rs::DisableSounds。 */
const allSoundsRule: CategoryRule = {
  listFilter: 'metadata/',
  selects: isAllSoundTarget,
  isProtected: (p) => isStartupSceneProtected(p) || isEffectProtected(p),
  transform: soundTransform
}

/** 技能声音。对照 patches.rs::SkillSounds。 */
const skillSoundsRule: CategoryRule = {
  listFilter: 'metadata/effects/spells/',
  selects: isSkillSoundTarget,
  isProtected: (p) => isStartupSceneProtected(p) || isEffectProtected(p),
  transform: soundTransform
}

/** 怪物声音。对照 patches.rs::MonsterSounds（含 metadata/monsters 与 spells/monsters_effects 两支）。 */
const monsterSoundsRule: CategoryRule = {
  listFilter: 'metadata/',
  selects: isMonsterSoundTarget,
  isProtected: (p) => isStartupSceneProtected(p) || isEffectProtected(p),
  transform: soundTransform
}

/** 六大类 + 声音三档规则表。 */
export const CATEGORY_RULES: Record<FxCategory, CategoryRule> = {
  particles: particlesRule,
  effects: effectsRule,
  ground: groundRule,
  env: envRule,
  mtx: mtxRule,
  allSounds: allSoundsRule,
  skillSounds: skillSoundsRule,
  monsterSounds: monsterSoundsRule
}

/**
 * 推荐档（安全项集合）：粒子 + MTX + 环境天气。
 * 理由：这三类不含机制可读性 / 致命地板风险，且性能收益明显；技能/地面/声音留给用户按需开。
 * 对照 tiny 的 performance/optimal 预设思路（保守取交集）。
 */
export const RECOMMENDED_CATEGORIES: readonly FxCategory[] = ['particles', 'mtx', 'env']
