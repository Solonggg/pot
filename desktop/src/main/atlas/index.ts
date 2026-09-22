/**
 * 异界策略 IPC wiring
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { AtlasStrategy } from '@shared/atlas'
import * as atlas from './service'

export function registerAtlasIpc(): void {
  ipcMain.handle(IPC.atlasList, () => atlas.list())
  ipcMain.handle(IPC.atlasSave, (_e, entry: AtlasStrategy) => atlas.save(entry))
  ipcMain.handle(IPC.atlasRemove, (_e, id: string) => atlas.remove(id))
}
