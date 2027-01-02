import { matchesTroopTier, type TroopTier } from './troop-id'
import type { MapFilterMatch } from './atlas-marks'
import { baseTroopId, indexAtlasCatalog, resolveRecruitTroop, type AtlasNavCatalog, type AtlasNodeRecord } from './atlas-nav'

/** 异界世界坐标每格 500 单位。最外圈留黑，防止纹理环绕后点亮远端的同名图钉。 */
export const RECRUIT_GRID_SIZE = 1024
export type RecruitCell = Pick<AtlasNodeRecord, 'gridX' | 'gridY'> & { name?: string }
export type MechanicCell = RecruitCell & { areaId: string }

const NON_MECHANIC_KINDS = new Set(['hideout', 'recruit', 'castle'])

export function selectRecruitCells(
  nodes: AtlasNodeRecord[], catalog: AtlasNavCatalog, troopIds: string[], lang?: 'cn' | 'tw' | 'en',
  minTier: TroopTier = 'basic'
): RecruitCell[] {
  if (!troopIds.length) return []
  const ids = new Set(troopIds)
  const index = indexAtlasCatalog(catalog)
  const cells: RecruitCell[] = []
  for (const node of nodes) {
    if (node.areaId !== 'Conquerors_Endgame_Recruit' || node.completed || node.failed || node.recruitUnits === 0) continue
    if (![node.gridX, node.gridY].every((v) => Number.isInteger(v) && Math.abs(v) < RECRUIT_GRID_SIZE / 2 - 1)) continue
    const troop = resolveRecruitTroop(node, index)?.troop
    if (!troop || !matchesTroopTier(troop.tier, minTier) || !ids.has(baseTroopId(troop.id, troop.tier))) continue
    cells.push({ gridX: node.gridX, gridY: node.gridY, name: lang ? troop.name[lang] || troop.name.en : undefined })
  }
  return cells
}

/** 选取符合自定义玩法过滤规则的未完成网格坐标（排除藏身处/招募/城堡、越界点及已获地图级光柱的区域）。 */
export function selectMechanicCells(
  nodes: AtlasNodeRecord[],
  mechanicFilters: ReadonlyMap<string, MapFilterMatch>,
  lang: 'cn' | 'tw' | 'en' = 'cn',
  excludeAreas?: ReadonlySet<string>
): MechanicCell[] {
  if (!mechanicFilters.size) return []
  const cells: MechanicCell[] = []
  for (const node of nodes) {
    if (!node.areaId || node.completed || node.failed) continue
    if (NON_MECHANIC_KINDS.has(node.kind) || excludeAreas?.has(node.areaId)) continue
    if (!node.mechanics?.length) continue
    if (![node.gridX, node.gridY].every((v) => Number.isInteger(v) && Math.abs(v) < RECRUIT_GRID_SIZE / 2 - 1)) continue
    const hits = node.mechanics
      .map((id) => ({ id, rule: mechanicFilters.get(id) }))
      .filter((x): x is { id: string; rule: MapFilterMatch } => !!x.rule)
    if (!hits.length) continue
    const primary = hits.find((h) => h.rule.label) ?? hits[0]
    const name = primary.rule.label || primary.rule.name[lang] || primary.rule.name.en
    cells.push({ gridX: node.gridX, gridY: node.gridY, areaId: node.areaId, name })
  }
  return cells
}
