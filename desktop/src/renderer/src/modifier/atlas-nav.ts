/**
 * 异界导航三语目录（PoE2 1.0 征服者招募兵种 + 玩家藏身处奖励；由 main 经 IPC 传入 GameData.atlasNav 注入）。
 * author: wangjie
 */
import type { AtlasNavCatalog } from '@shared/atlas-nav'

export let atlasNavCatalog: AtlasNavCatalog = { troops: [], recruits: [], hideoutRewards: [] }

export function initAtlasNavCatalog(data: AtlasNavCatalog): void {
  atlasNavCatalog = data
}
