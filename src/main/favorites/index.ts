/**
 * 收藏 IPC wiring
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { TradeItem } from '@shared/trade'
import * as favorites from './service'

export function registerFavoritesIpc(): void {
  ipcMain.handle(IPC.favList, () => favorites.list())
  ipcMain.handle(IPC.favAdd, (_e, item: TradeItem, league: string) => favorites.add(item, league))
  ipcMain.handle(IPC.favRemove, (_e, id: string) => favorites.remove(id))
}
