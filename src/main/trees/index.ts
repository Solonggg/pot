/**
 * 技能树 / 异界树读侧 IPC：读 game.db tree_payload 单行 JSON.parse 返回。
 * 与 gamefiles 读侧同族策略——首查后模块级缓存（两域各一份），开库/查询/解析失败返回 null，
 * 不阻塞 UI。运行时数据同步换库后由 invalidateTreeCache 清缓存，下次读走生效库。
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { TreeKind, TreePayload } from '@shared/trees'
import { openGameDb } from '../gamedata/sqlite'
import type { SqlJsDatabase } from '@shared/gamedb/load'

type SqlValue = string | number | Uint8Array | null

/** 两域各一份运行时缓存（'passive' / 'atlas'）。 */
const cache = new Map<TreeKind, TreePayload>()

/** 失效树缓存（运行时数据同步换库后调用）：下次读重新查生效库。 */
export function invalidateTreeCache(): void {
  cache.clear()
}

/** exec 取首结果集行（无结果=空数组）。 */
function dbRows(db: SqlJsDatabase, sql: string): SqlValue[][] {
  const r = db.exec(sql)
  return r.length ? r[0].values : []
}

/**
 * 读单棵树 payload（缓存优先）。缺行 / 解析失败均返回 null。
 * @param tree 'passive' | 'atlas'（受控枚举，直接内联进 SQL 无注入风险）
 */
export async function readTreePayload(tree: TreeKind): Promise<TreePayload | null> {
  const cached = cache.get(tree)
  if (cached) return cached
  try {
    const db = await openGameDb()
    try {
      const rows = dbRows(db, `SELECT json FROM tree_payload WHERE tree = '${tree}'`)
      if (!rows.length || rows[0][0] == null) return null
      const payload = JSON.parse(String(rows[0][0])) as TreePayload
      cache.set(tree, payload)
      return payload
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

/** 注册技能树读侧 IPC。 */
export function registerTreesIpc(): void {
  ipcMain.handle(IPC.treePayload, (_e, tree: TreeKind): Promise<TreePayload | null> =>
    readTreePayload(tree === 'atlas' ? 'atlas' : 'passive')
  )
}
