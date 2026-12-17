/**
 * 热门 Build 目录数据（由 main 经 IPC 传入 GameData.builds 后注入）。
 * export let + init 赋值：ESM live binding，引导序保证注入先于 App 挂载。
 * author: wangjie
 */
import type { BuildArchetype, BuildsCatalog } from '@shared/builds/types'

/** 热门 Build 目录（initBuilds 前为空占位） */
export let buildsCatalog: BuildsCatalog = { archetypes: [], entries: [], gems: {}, uniques: {} }
export let buildArchetypeById = new Map<string, BuildArchetype>()

/** 注入热门 Build 目录；App 挂载前调用 */
export function initBuilds(data: BuildsCatalog | undefined): void {
  buildsCatalog = data ?? { archetypes: [], entries: [], gems: {}, uniques: {} }
  buildArchetypeById = new Map(buildsCatalog.archetypes.map((a) => [a.id, a]))
}
