/**
 * 游戏数据注入入口（引导序）：main 经 IPC 传入 GameData → 依次注入词库与做装。
 * 顺序要求：initModifier 先于 initCraft（craft 的 statById 依赖 modifier.stats）。
 * author: wangjie
 */
import { initModifier } from './data'
import { initCraft } from './craft'
import { initAtlasMarks } from './atlas-marks'
import { initAtlasNavCatalog } from './atlas-nav'
import { initBuilds } from './builds'
import type { GameData } from '@shared/gamedb/types'

export function initGameData(data: GameData): void {
  initModifier(data.modifier)
  initCraft(data.craft)
  initAtlasMarks(data.atlasMarks)
  initAtlasNavCatalog(data.atlasNav)
  initBuilds(data.builds)
}
