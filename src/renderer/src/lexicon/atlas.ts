/**
 * 内置异界策略数据（游戏数据 SQLite 化：由 main 经 IPC 传入 GameData.atlas 后 initAtlas 注入）。
 * export let + init 赋值：ESM live binding，消费方 import 语句不变；引导序保证注入先于 App 挂载。
 * author: wangjie
 */
import type { AtlasStrategyData } from '@shared/atlas'

/** 异界策略数据（initAtlas 前为空占位，避免顶层解构 undefined） */
export let atlasData: AtlasStrategyData = {
  version: '',
  sourceNote: { cn: '', tw: '', en: '' },
  mechanics: []
}

/** 注入异界策略数据（main 经 IPC 传入的 GameData.atlas）；App 挂载前调用 */
export function initAtlas(data: AtlasStrategyData): void {
  atlasData = data
}
