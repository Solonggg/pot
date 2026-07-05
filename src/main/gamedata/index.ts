/**
 * 游戏数据运行时加载（设计 §5.2）：main 进程启动即 memoize 单例。
 * sql.js（WASM 零构建）读 resources/game.db + sql-wasm.wasm → loadGameData 组装 GameData → db.close()。
 * 加载失败保留清晰 main 日志；IPC game:data 返回 GameData。overlay 亦复用本单例。
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { join } from 'path'
import { readFileSync } from 'fs'
import initSqlJs from 'sql.js'
import { IPC } from '@shared/ipc'
import { loadGameData } from '@shared/gamedb/load'
import type { GameData } from '@shared/gamedb/types'
import type { AtlasStrategyData } from '@shared/atlas'

let cache: Promise<GameData> | null = null

/** 首次调用发起加载（后续复用同一 Promise）；失败会打印日志并使 Promise reject */
export function ensureGameData(): Promise<GameData> {
  if (!cache) cache = loadOnce()
  return cache
}

async function loadOnce(): Promise<GameData> {
  const base = app.getAppPath()
  const dbPath = join(base, 'resources/game.db')
  const wasmPath = join(base, 'resources/sql-wasm.wasm')
  const atlasPath = join(base, 'resources/atlas-strategies.json')
  try {
    const wasmBinary = readFileSync(wasmPath)
    const SQL = await initSqlJs({ wasmBinary })
    const dbBytes = readFileSync(dbPath)
    // 异界策略数据独立 JSON（构建期产出），随 GameData 一并加载
    const atlas = JSON.parse(readFileSync(atlasPath, 'utf8')) as AtlasStrategyData
    const db = new SQL.Database(dbBytes)
    try {
      const data = loadGameData(db, atlas)
      console.log(
        `[gamedata] 加载完成：stats=${data.lexicon.stats.length} items=${data.lexicon.items.length} craftClasses=${data.craft.classes.length} atlas=${data.atlas.mechanics.length}机制`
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
