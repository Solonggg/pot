import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type PotApi, type WindowAction } from '@shared/ipc'

const api: PotApi = {
  platform: process.platform,
  gameData: () => ipcRenderer.invoke(IPC.gameData),
  window: {
    action: (action: WindowAction) => ipcRenderer.send(IPC.windowAction, action),
    isMaximized: () => ipcRenderer.invoke(IPC.windowIsMaximized)
  },
  atlas: {
    list: () => ipcRenderer.invoke(IPC.atlasList),
    save: (entry) => ipcRenderer.invoke(IPC.atlasSave, entry),
    remove: (id: string) => ipcRenderer.invoke(IPC.atlasRemove, id)
  },
  regexPresets: {
    list: () => ipcRenderer.invoke(IPC.regexPresetsList),
    save: (entry) => ipcRenderer.invoke(IPC.regexPresetsSave, entry),
    remove: (id: string) => ipcRenderer.invoke(IPC.regexPresetsRemove, id)
  },
  l10n: {
    userList: () => ipcRenderer.invoke(IPC.l10nUserList),
    userSave: (entry) => ipcRenderer.invoke(IPC.l10nUserSave, entry),
    userRemove: (en: string) => ipcRenderer.invoke(IPC.l10nUserRemove, en),
    scan: () => ipcRenderer.invoke(IPC.l10nScan),
    scanCached: () => ipcRenderer.invoke(IPC.l10nScanCached)
  },
  patches: {
    list: () => ipcRenderer.invoke(IPC.patchesList),
    refresh: () => ipcRenderer.invoke(IPC.patchesRefresh),
    translate: (threadId: string) => ipcRenderer.invoke(IPC.patchesTranslate, threadId)
  },
  prices: {
    meta: () => ipcRenderer.invoke(IPC.pricesMeta),
    list: (league: string, kind, category: string) => ipcRenderer.invoke(IPC.pricesList, league, kind, category),
    sync: (league: string) => ipcRenderer.invoke(IPC.pricesSync, league),
    syncStatus: () => ipcRenderer.invoke(IPC.pricesSyncStatus),
    leagueChanged: (league: string) => ipcRenderer.send(IPC.pricesLeagueChanged, league),
    currencyDetails: () => ipcRenderer.invoke(IPC.pricesCurrencyDetails),
    uniqueDetails: () => ipcRenderer.invoke(IPC.pricesUniqueDetails)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    save: (s) => ipcRenderer.invoke(IPC.settingsSave, s)
  },
  game: {
    detectPath: () => ipcRenderer.invoke(IPC.gameDetectPath),
    browsePath: () => ipcRenderer.invoke(IPC.gameBrowsePath)
  },
  regexQuick: {
    copy: (text: string) => ipcRenderer.send(IPC.regexQuickCopy, text),
    hide: () => ipcRenderer.send(IPC.regexQuickHide)
  },
  gamefiles: {
    status: () => ipcRenderer.invoke(IPC.gamefilesStatus),
    apply: (req) => ipcRenderer.invoke(IPC.gamefilesApply, req),
    restore: (domain?: 'l10n' | 'fx') => ipcRenderer.invoke(IPC.gamefilesRestore, domain),
    fxSkills: () => ipcRenderer.invoke(IPC.gamefilesFxSkills),
    fxDims: () => ipcRenderer.invoke(IPC.gamefilesFxDims),
    fxDimsSync: () => ipcRenderer.invoke(IPC.gamefilesFxDimsSync),
    fxGemDetails: () => ipcRenderer.invoke(IPC.gamefilesFxGemDetails),
    itemDetails: () => ipcRenderer.invoke(IPC.gamefilesItemDetails),
    uniqueDetails: () => ipcRenderer.invoke(IPC.gamefilesUniqueDetails),
    onProgress: (cb) => {
      const handler = (_e: unknown, ev: unknown): void => cb(ev as never)
      ipcRenderer.on(IPC.gamefilesProgress, handler)
      return () => ipcRenderer.removeListener(IPC.gamefilesProgress, handler)
    }
  },
  datasync: {
    run: (domain: string) => ipcRenderer.invoke(IPC.datasyncRun, domain),
    status: () => ipcRenderer.invoke(IPC.datasyncStatus),
    onProgress: (cb) => {
      const handler = (_e: unknown, ev: unknown): void => cb(ev as never)
      ipcRenderer.on(IPC.datasyncProgress, handler)
      return () => ipcRenderer.removeListener(IPC.datasyncProgress, handler)
    },
    onChanged: (cb) => {
      const handler = (_e: unknown, domain: unknown): void => cb(domain as string)
      ipcRenderer.on(IPC.datasyncChanged, handler)
      return () => ipcRenderer.removeListener(IPC.datasyncChanged, handler)
    }
  }
}

contextBridge.exposeInMainWorld('pot', api)
