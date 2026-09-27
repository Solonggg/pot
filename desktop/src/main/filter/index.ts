/**
 * 物品过滤器 IPC wiring
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import * as filter from './service'

export function registerFilterIpc(): void {
  ipcMain.handle(IPC.filterStatus, () => filter.status())
  ipcMain.handle(IPC.filterCatalog, () => filter.catalog())
  ipcMain.handle(IPC.filterApply, () => filter.apply())
  ipcMain.handle(IPC.filterRemove, () => filter.remove())
  ipcMain.handle(IPC.filterSound, (_e, pack: string, file: string) => filter.sound(pack, file))
}
