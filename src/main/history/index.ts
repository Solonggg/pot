/**
 * 搜索历史 IPC wiring
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { HistoryEntry } from '@shared/history'
import * as history from './service'

export function registerHistoryIpc(): void {
  ipcMain.handle(IPC.historyList, () => history.list())
  ipcMain.handle(IPC.historyAdd, (_e, entry: Omit<HistoryEntry, 'id' | 'createdAt'>) => history.add(entry))
  ipcMain.handle(IPC.historyRemove, (_e, id: string) => history.remove(id))
}
