/**
 * Trade 服务 IPC 接线
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { SearchPayload } from '@shared/trade'
import { TradeClient } from './client'
import { getCookieHeader } from '../auth'

export const client = new TradeClient(getCookieHeader)

export function registerTradeIpc(): void {
  ipcMain.handle(IPC.tradeSearch, async (_e, league: string, payload: SearchPayload) => {
    try {
      return await client.search(league, payload)
    } catch (err) {
      // TradeError 是 plain object，IPC 只序列化 Error.message：包一层带结构前缀
      throw new Error('TRADE_ERR:' + JSON.stringify(err))
    }
  })
  ipcMain.handle(IPC.tradeFetchMore, async (_e, queryId: string, ids: string[]) => {
    try {
      return await client.fetchMore(queryId, ids)
    } catch (err) {
      throw new Error('TRADE_ERR:' + JSON.stringify(err))
    }
  })
  ipcMain.handle(IPC.tradeRateSnapshot, () => ({
    search: client.searchLimiter.snapshot(),
    fetch: client.fetchLimiter.snapshot()
  }))
}
