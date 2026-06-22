/**
 * 实时物价服务 IPC 接线
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { PriceKind } from '@shared/prices'
import { PricesClient } from './client'

export const client = new PricesClient()

export function registerPricesIpc(): void {
  ipcMain.handle(IPC.pricesMeta, async () => {
    try {
      return await client.meta()
    } catch (err) {
      // PricesError 是 plain object，IPC 只序列化 Error.message：包一层带结构前缀
      throw new Error('PRICES_ERR:' + JSON.stringify(err))
    }
  })
  ipcMain.handle(IPC.pricesList, async (_e, league: string, kind: PriceKind, category: string) => {
    try {
      return await client.list(league, kind, category)
    } catch (err) {
      throw new Error('PRICES_ERR:' + JSON.stringify(err))
    }
  })
}
