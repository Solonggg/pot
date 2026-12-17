/**
 * PoE2 1.0.0 官方游戏内规划器（BuildPlanner/*.build）导出纯函数
 * 写入路径：Documents/My Games/Path of Exile 2/BuildPlanner/<slug>.build
 * author: wangjie
 */
import type {
  BuildArchetype,
  BuildEntry,
  BuildStage,
  BuildUniqueInfo,
  PersonalBuildEntry,
  PoE2BuildFile
} from './types'

/** 生成合法安全的文件名（不含扩展名） */
export function sanitizeBuildFileSlug(name: string): string {
  const slug = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 60)
  return slug || 'pot-build'
}

/** 将 Pot 内置 Build 的指定阶段转换为 PoE2 1.0.0 `.build` JSON 结构 */
export function buildEntryToIngameFile(
  entry: BuildEntry,
  archetype: BuildArchetype,
  stage: BuildStage,
  uniques: Record<number, BuildUniqueInfo>,
  ninjaLink?: string
): PoE2BuildFile {
  const skills = stage.skillGroups.map((sg) => ({
    name: sg.activeNameEn,
    supports: [...sg.supportNamesEn],
    role: sg.role,
    ...(sg.noteEn ? { note: sg.noteEn } : {})
  }))

  const inventory_slots = stage.slots.map((sl) => {
    if (sl.itemKind === 'unique' && sl.itemId != null) {
      const u = uniques[sl.itemId]
      return {
        slot: sl.slot,
        kind: 'unique' as const,
        name: u?.nameEn ?? 'Unique Item',
        ...(u?.baseEn ? { baseType: u.baseEn } : {})
      }
    }
    return {
      slot: sl.slot,
      kind: 'rare' as const,
      name: sl.baseCode ?? sl.slot,
      ...(sl.baseCode ? { baseType: sl.baseCode } : {}),
      affixes: sl.craftTargets.map((t) => `${t.labelEn} (T${t.tier})`)
    }
  })

  const ascNote = stage.ascendancyOrder.length ? `Ascendancy: ${stage.ascendancyOrder.join(' -> ')}` : ''
  const ksNote = stage.keystones.length ? `Keystones: ${stage.keystones.join(', ')}` : ''
  const descParts = [archetype.summary.en, ascNote, ksNote, stage.notes.en].filter(Boolean)

  const passives = [...new Set([...(stage.passiveNodes || []), ...(stage.ascendancyNodes || [])])].map(String)

  return {
    version: 1,
    name: `${entry.title.en} (${stage.title.en})`,
    author: 'Pot Toolbox',
    link: ninjaLink || 'https://poe.ninja/poe2/builds/conquerorsofwraeclast',
    description: descParts.join('\n'),
    ascendancy: archetype.ascendancy.en,
    passives,
    skills,
    inventory_slots
  }
}

/** 将个人导入的 PoB2 Build 转换为 PoE2 1.0.0 `.build` JSON 结构 */
export function personalBuildToIngameFile(entry: PersonalBuildEntry): PoE2BuildFile {
  return {
    version: 1,
    name: entry.name,
    author: 'Pot Toolbox (Imported)',
    link: entry.sourceRef || 'https://poe.ninja/poe2/builds',
    description: entry.notes || `Imported from ${entry.source} (${entry.ascendancy}, Lv ${entry.level})`,
    ascendancy: entry.ascendancy,
    passives: [...entry.passiveNodeIds],
    skills: entry.skillGroups
      .filter((sg) => sg.enabled)
      .map((sg) => ({
        name: sg.activeName,
        supports: sg.supports.map((s) => s.name)
      })),
    inventory_slots: entry.uniqueNames.map((u) => ({
      slot: u.slot,
      kind: 'unique' as const,
      name: u.name,
      ...(u.baseType ? { baseType: u.baseType } : {})
    }))
  }
}
