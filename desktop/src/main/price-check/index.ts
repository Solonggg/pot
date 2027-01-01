/**
 * 查价器主进程 IPC 注册与生命周期出口。
 * author: wangjie
 */
import { ipcMain, shell } from 'electron'
import { IPC } from '@shared/ipc'
import type { PriceCheckQueryInput } from '@shared/price-check'
import { normalizeTrade2BrowserUrl } from '../craft-workshop'
import { getCatalogStatus, getPriceCheckCatalog, syncLivePriceCheckCatalog } from './catalog-store'
import { lookupLocalPriceEstimate, searchTrade2PriceCheck } from './trade-client'
import {
  broadcastOverlayState,
  buildOverlaySnapshot,
  closePriceCheckOverlay,
  disposePriceCheckOverlay,
  openPriceCheckOverlay,
  reconfigurePriceCheck,
  scanClipboardDirect,
  setPriceCheckPinned
} from './overlay'

export {
  openPriceCheckOverlay,
  closePriceCheckOverlay,
  reconfigurePriceCheck,
  disposePriceCheckOverlay
}

export function registerPriceCheckIpc(): void {
  ipcMain.handle(IPC.priceCheckStatus, () => buildOverlaySnapshot())
  ipcMain.handle(IPC.priceCheckCatalog, () => getPriceCheckCatalog(() => broadcastOverlayState()))
  ipcMain.handle(IPC.priceCheckSyncCatalog, async () => {
    try {
      await syncLivePriceCheckCatalog(() => broadcastOverlayState())
      return { ok: true, status: getCatalogStatus() }
    } catch (err) {
      return {
        ok: false,
        status: getCatalogStatus(),
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })
  ipcMain.handle(IPC.priceCheckSearch, (_e, input: PriceCheckQueryInput) => searchTrade2PriceCheck(input))
  ipcMain.handle(
    IPC.priceCheckLocalEstimate,
    (
      _e,
      opts: { league: string; nameEn: string | null; baseTypeEn: string | null; rarity: string; gemLevel?: number | null }
    ) => lookupLocalPriceEstimate(opts)
  )
  ipcMain.handle(IPC.priceCheckOpenWeb, async (_e, rawUrl: string) => {
    try {
      const target = normalizeTrade2BrowserUrl(rawUrl)
      await shell.openExternal(target)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '无效链接' }
    }
  })
  ipcMain.handle(IPC.priceCheckOpenOverlay, (_e, opts?: { rawText?: string; pinned?: boolean }) =>
    openPriceCheckOverlay(opts)
  )
  ipcMain.handle(IPC.priceCheckCloseOverlay, () => closePriceCheckOverlay())
  ipcMain.handle(IPC.priceCheckSetPinned, (_e, nextPinned: boolean) => setPriceCheckPinned(nextPinned))
  ipcMain.handle(IPC.priceCheckScanClipboard, (_e, opts?: { openOverlay?: boolean; pinned?: boolean }) =>
    scanClipboardDirect(opts)
  )

  reconfigurePriceCheck()
}
