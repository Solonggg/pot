/**
 * game.db 只读打开工具（sql.js WASM 零构建）：供 gamedata / gamefiles / prices 三处复用，
 * 避免重复 initSqlJs + 文件定位代码。sql.js 一次性把整库读入内存，调用方查询完须 close() 释放。
 *
 * 路径：game.db 与 sql-wasm.wasm 均在 resources/**（electron-builder asarUnpack）。
 * 打包后 Electron 的 asar 感知 fs 会把 app.asar/resources/* 读取透明重定向到
 * app.asar.unpacked/resources/*，故与现有 gamedata 加载一致统一用 app.getAppPath()。
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import { readFileSync } from 'fs'
import initSqlJs from 'sql.js'
import type { SqlJsDatabase } from '@shared/gamedb/load'

/** 打开的 game.db 句柄（含 close 释放）。 */
export interface OpenedGameDb extends SqlJsDatabase {
  close(): void
}

/** sql.js 实例单例（wasm 只初始化一次，跨多次 openGameDb 复用）。 */
let sqlPromise: Promise<{ Database: new (bytes: Uint8Array) => OpenedGameDb }> | null = null

function getSql(): Promise<{ Database: new (bytes: Uint8Array) => OpenedGameDb }> {
  if (!sqlPromise) {
    const wasmBinary = readFileSync(join(app.getAppPath(), 'resources/sql-wasm.wasm'))
    sqlPromise = initSqlJs({ wasmBinary }) as unknown as Promise<{
      Database: new (bytes: Uint8Array) => OpenedGameDb
    }>
  }
  return sqlPromise
}

/**
 * 打开 resources/game.db（全量读入内存）。用完必须 db.close()。
 * 失败（缺文件/wasm 加载失败）由调用方 try/catch 处理并回退。
 */
export async function openGameDb(): Promise<OpenedGameDb> {
  const SQL = await getSql()
  const dbBytes = readFileSync(join(app.getAppPath(), 'resources/game.db'))
  return new SQL.Database(dbBytes)
}
