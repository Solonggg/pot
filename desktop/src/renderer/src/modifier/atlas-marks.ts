/**
 * 异界标记数据（可标记词缀池 + 岛屿传言；由 main 经 IPC 传入 GameData.atlasMarks 后注入）。
 * export let + init 赋值：ESM live binding，消费方 import 语句不变；引导序保证注入先于 App 挂载。
 * author: wangjie
 */
import type { AtlasMarksData } from '@shared/atlas-marks'

/** 异界标记数据（initAtlasMarks 前为空占位） */
export let atlasMarksData: AtlasMarksData = { affixes: [], rumours: [], maps: [] }

/** 注入异界标记数据；App 挂载前调用 */
export function initAtlasMarks(data: AtlasMarksData): void {
  atlasMarksData = data
}
