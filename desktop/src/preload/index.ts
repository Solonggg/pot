import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type AtlasHudClick, type AtlasHudDrag, type AtlasJumpProgress, type PotApi, type WindowAction } from '@shared/ipc'

const api: PotApi = {
  platform: process.platform,
  gameData: () => ipcRenderer.invoke(IPC.gameData),
  window: {
    action: (action: WindowAction) => ipcRenderer.send(IPC.windowAction, action)
  },
  regexPresets: {
    list: () => ipcRenderer.invoke(IPC.regexPresetsList),
    save: (entry) => ipcRenderer.invoke(IPC.regexPresetsSave, entry),
    remove: (id: string) => ipcRenderer.invoke(IPC.regexPresetsRemove, id)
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
    uniqueDetails: () => ipcRenderer.invoke(IPC.pricesUniqueDetails),
    onSynced: (cb) => {
      const handler = (_e: unknown, info: unknown): void => cb(info as { syncedAt: string; league: string })
      ipcRenderer.on(IPC.pricesSynced, handler)
      return () => ipcRenderer.removeListener(IPC.pricesSynced, handler)
    }
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    save: (s) => ipcRenderer.invoke(IPC.settingsSave, s)
  },
  game: {
    detectPath: () => ipcRenderer.invoke(IPC.gameDetectPath),
    browsePath: () => ipcRenderer.invoke(IPC.gameBrowsePath),
    browseFont: () => ipcRenderer.invoke(IPC.gameBrowseFont)
  },
  gamefiles: {
    status: () => ipcRenderer.invoke(IPC.gamefilesStatus),
    apply: (req) => ipcRenderer.invoke(IPC.gamefilesApply, req),
    restore: (domain) => ipcRenderer.invoke(IPC.gamefilesRestore, domain),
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
  filter: {
    status: () => ipcRenderer.invoke(IPC.filterStatus),
    catalog: () => ipcRenderer.invoke(IPC.filterCatalog),
    apply: () => ipcRenderer.invoke(IPC.filterApply),
    remove: () => ipcRenderer.invoke(IPC.filterRemove),
    sound: (pack: string, file: string) => ipcRenderer.invoke(IPC.filterSound, pack, file),
    preview: (profile, config) => ipcRenderer.invoke(IPC.filterPreview, profile, config),
    rebalanceByPrices: (keepManual) => ipcRenderer.invoke(IPC.filterRebalanceByPrices, keepManual)
  },
  datasync: {
    run: (domain: string) => ipcRenderer.invoke(IPC.datasyncRun, domain),
    status: () => ipcRenderer.invoke(IPC.datasyncStatus),
    checkManifest: () => ipcRenderer.invoke(IPC.datasyncCheckManifest),
    applyManifest: () => ipcRenderer.invoke(IPC.datasyncApplyManifest),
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
  },
  nav: {
    status: () => ipcRenderer.invoke(IPC.navStatus),
    open: () => ipcRenderer.invoke(IPC.navOpen),
    close: () => ipcRenderer.invoke(IPC.navClose),
    toggle: () => ipcRenderer.invoke(IPC.navToggle),
    setOptions: (patch) => ipcRenderer.invoke(IPC.navSetOptions, patch),
    browseLog: () => ipcRenderer.invoke(IPC.navBrowseLog),
    onState: (cb) => {
      const handler = (_e: unknown, st: unknown): void => cb(st as never)
      ipcRenderer.on(IPC.navState, handler)
      return () => ipcRenderer.removeListener(IPC.navState, handler)
    }
  },
  builds: {
    state: () => ipcRenderer.invoke(IPC.buildsState),
    saveState: (state) => ipcRenderer.invoke(IPC.buildsSaveState, state),
    prices: (league) => ipcRenderer.invoke(IPC.buildsPrices, league),
    importPob: (input, customName) => ipcRenderer.invoke(IPC.buildsImportPob, input, customName),
    exportIngame: (file, opts) => ipcRenderer.invoke(IPC.buildsExportIngame, file, opts),
    openExternal: (url) => ipcRenderer.invoke(IPC.buildsOpenExternal, url)
  },
  workshop: {
    state: () => ipcRenderer.invoke(IPC.workshopState),
    saveState: (state) => ipcRenderer.invoke(IPC.workshopSaveState, state),
    fetchTradePrice: (req, divinePriceEx) => ipcRenderer.invoke(IPC.workshopFetchTradePrice, req, divinePriceEx),
    openTradeUrl: (url) => ipcRenderer.invoke(IPC.workshopOpenTradeUrl, url),
    hudStatus: () => ipcRenderer.invoke(IPC.workshopHudStatus),
    hudOpen: (session) => ipcRenderer.invoke(IPC.workshopHudOpen, session),
    hudClose: () => ipcRenderer.invoke(IPC.workshopHudClose),
    hudToggle: (session) => ipcRenderer.invoke(IPC.workshopHudToggle, session),
    hudSetSession: (session) => ipcRenderer.invoke(IPC.workshopHudSetSession, session),
    hudSetPrefs: (patch) => ipcRenderer.invoke(IPC.workshopHudSetPrefs, patch),
    readClipboard: () => ipcRenderer.invoke(IPC.workshopReadClipboard),
    onHudState: (cb) => {
      const handler = (_e: unknown, st: unknown): void => cb(st as never)
      ipcRenderer.on(IPC.workshopHudState, handler)
      return () => ipcRenderer.removeListener(IPC.workshopHudState, handler)
    }
  },
  atlasNav: {
    syncCastles: () => ipcRenderer.invoke(IPC.atlasNavSyncCastles),
    setCastleMarked: (league, index, marked) => ipcRenderer.invoke(IPC.atlasNavSetCastleMarked, league, index, marked),
    onCastleMarked: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, league: string, index: number, marked: boolean): void => cb(league, index, marked)
      ipcRenderer.on(IPC.atlasNavCastleMarked, handler)
      return () => ipcRenderer.removeListener(IPC.atlasNavCastleMarked, handler)
    },
    status: () => ipcRenderer.invoke(IPC.atlasNavStatus),
    openHud: () => ipcRenderer.invoke(IPC.atlasNavOpenHud),
    closeHud: () => ipcRenderer.invoke(IPC.atlasNavCloseHud),
    toggleHud: () => ipcRenderer.invoke(IPC.atlasNavToggleHud),
    onZoom: (cb) => {
      const handler = (): void => cb()
      ipcRenderer.on(IPC.atlasNavZoom, handler)
      return () => ipcRenderer.removeListener(IPC.atlasNavZoom, handler)
    },
    onStep: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, delta: 1 | -1): void => cb(delta)
      ipcRenderer.on(IPC.atlasNavStep, handler)
      return () => ipcRenderer.removeListener(IPC.atlasNavStep, handler)
    },
    onJumpProgress: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, progress: AtlasJumpProgress): void => cb(progress)
      ipcRenderer.on(IPC.atlasNavJumpProgress, handler)
      return () => ipcRenderer.removeListener(IPC.atlasNavJumpProgress, handler)
    },
    jump: (req) => ipcRenderer.invoke(IPC.atlasNavJump, req),
    abortJump: () => ipcRenderer.invoke(IPC.atlasNavAbortJump),
    clearCache: () => ipcRenderer.invoke(IPC.atlasNavClearCache),
    setRegions: (regions) => ipcRenderer.send(IPC.atlasNavSetRegions, regions),
    setEditing: (editing) => ipcRenderer.send(IPC.atlasNavEditing, editing),
    onViewport: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, viewport: Parameters<typeof cb>[0]): void => cb(viewport)
      ipcRenderer.on(IPC.atlasNavViewport, handler)
      return () => ipcRenderer.removeListener(IPC.atlasNavViewport, handler)
    },
    onHudDrag: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, drag: AtlasHudDrag | null): void => cb(drag)
      ipcRenderer.on(IPC.atlasNavHudDrag, handler)
      return () => ipcRenderer.removeListener(IPC.atlasNavHudDrag, handler)
    },
    onHudClick: (cb) => {
      const handler = (_: Electron.IpcRendererEvent, click: AtlasHudClick): void => cb(click)
      ipcRenderer.on(IPC.atlasNavHudClick, handler)
      return () => ipcRenderer.removeListener(IPC.atlasNavHudClick, handler)
    },
    onState: (cb) => {
      const handler = (_e: unknown, st: unknown): void => cb(st as never)
      ipcRenderer.on(IPC.atlasNavState, handler)
      return () => ipcRenderer.removeListener(IPC.atlasNavState, handler)
    }
  },
  priceCheck: {
    status: () => ipcRenderer.invoke(IPC.priceCheckStatus),
    catalog: () => ipcRenderer.invoke(IPC.priceCheckCatalog),
    syncCatalog: () => ipcRenderer.invoke(IPC.priceCheckSyncCatalog),
    search: (input) => ipcRenderer.invoke(IPC.priceCheckSearch, input),
    localEstimate: (opts) => ipcRenderer.invoke(IPC.priceCheckLocalEstimate, opts),
    openWeb: (url) => ipcRenderer.invoke(IPC.priceCheckOpenWeb, url),
    openOverlay: (opts) => ipcRenderer.invoke(IPC.priceCheckOpenOverlay, opts),
    closeOverlay: () => ipcRenderer.invoke(IPC.priceCheckCloseOverlay),
    setPinned: (pinned) => ipcRenderer.invoke(IPC.priceCheckSetPinned, pinned),
    scanClipboard: (opts) => ipcRenderer.invoke(IPC.priceCheckScanClipboard, opts),
    onOverlayState: (cb) => {
      const handler = (_e: unknown, st: unknown): void => cb(st as never)
      ipcRenderer.on(IPC.priceCheckOverlayState, handler)
      return () => ipcRenderer.removeListener(IPC.priceCheckOverlayState, handler)
    }
  }
}

contextBridge.exposeInMainWorld('pot', api)
