import { matchesTroopTier, type TroopTier } from './troop-id'
import { baseTroopId, indexAtlasCatalog, resolveRecruitTroop, type AtlasNavCatalog, type AtlasNodeRecord } from './atlas-nav'

/** 异界世界坐标每格 500 单位。最外圈留黑，防止纹理环绕后点亮远端的同名图钉。 */
export const RECRUIT_GRID_SIZE = 1024
export type RecruitCell = Pick<AtlasNodeRecord, 'gridX' | 'gridY'> & { name?: string }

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
