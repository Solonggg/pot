/**
 * 游戏数据运行时加载（设计 §5.2）：main 进程启动即 memoize 单例。
 * sql.js（WASM 零构建）读 shared/data/game.db + sql-wasm.wasm → loadGameData 组装 GameData → db.close()。
 * 加载失败保留清晰 main 日志；IPC game:data 返回 GameData。overlay 亦复用本单例。
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { loadGameData } from '@shared/gamedb/load'
import type { GameData } from '@shared/gamedb/types'
import { openGameDb } from './sqlite'

let cache: Promise<GameData> | null = null

/** 首次调用发起加载（后续复用同一 Promise）；失败会打印日志并使 Promise reject */
export function ensureGameData(): Promise<GameData> {
  if (!cache) cache = loadOnce()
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
    const db = await openGameDb()
    try {
      // atlas 策略数据同库存于 atlas_payload 表，loadGameData 内部经 loadAtlas 一并读取
      const data = loadGameData(db)
      console.log(
        `[gamedata] 加载完成：stats=${data.modifier.stats.length} items=${data.modifier.items.length} craftClasses=${data.craft.classes.length} atlas=${data.atlas.mechanics.length}机制`
      )
      return data
    } finally {
      db.close()
    }
  } catch (err) {
    console.error('[gamedata] 加载 game.db 失败（词库/做装数据不可用）:', err)
    throw err
  }
}

/** 注册 IPC：renderer 引导序取全量 GameData */
export function registerGameDataIpc(): void {
  ipcMain.handle(IPC.gameData, () => ensureGameData())
}
