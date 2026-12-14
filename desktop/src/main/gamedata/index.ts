/**
 * 游戏数据运行时加载（设计 §5.2）：main 进程启动即 memoize 单例。
 * sql.js（WASM 零构建）读 shared/data/game.db + sql-wasm.wasm → loadGameData 组装 GameData → db.close()。
 * 加载失败保留清晰 main 日志；IPC game:data 返回 GameData。
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { loadGameData } from '@shared/gamedb/load'
import type { GameData } from '@shared/gamedb/types'
import { withGameDb } from './sqlite'

let cache: Promise<GameData> | null = null

/** 首次调用发起加载（后续复用同一 Promise）；失败时清缓存以允许重试 */
export function ensureGameData(): Promise<GameData> {
  if (!cache) {
    cache = loadOnce().catch((err) => {
      cache = null
      throw err
    })
  }
  return cache
}

/**
 * 失效 GameData 单例（运行时数据同步后调用）：下次 ensureGameData 重新从生效库加载。
 * 注意：本函数仅清缓存，不重新加载——由后续 ensureGameData 触发。
 */
export function invalidateGameData(): void {
  cache = null
}

async function loadOnce(): Promise<GameData> {
  try {
    return await withGameDb((db) => {
      const data = loadGameData(db)
      console.log(
        `[gamedata] 加载完成：stats=${data.modifier.stats.length} items=${data.modifier.items.length} craftClasses=${data.craft.classes.length} atlasMarks=${data.atlasMarks.affixes.length}词缀/${data.atlasMarks.rumours.length}传言/${data.atlasMarks.maps.length}地图`
      )
      return data
    })
  } catch (err) {
    console.error('[gamedata] 加载 game.db 失败（词库/做装数据不可用）:', err)
    throw err
  }
}

/** 注册 IPC：renderer 引导序取全量 GameData */
export function registerGameDataIpc(): void {
  ipcMain.handle(IPC.gameData, () => ensureGameData())
}
