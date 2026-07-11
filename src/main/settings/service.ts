/**
 * 本地用户设置数据操作：userData/settings.json
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import type { AppSettings } from '@shared/auth'
import { readJson, writeJsonAtomic } from '../lib/storage'

const file = (): string => join(app.getPath('userData'), 'settings.json')
const DEFAULTS: AppSettings = {
  defaultLeague: '',
  displayLang: 'cn',
  translator: 'claude',
  autoSyncPrices: true,
  priceSyncHours: 3,
  gamePath: '',
  gameClient: 'unknown',
  clientLang: 'traditional chinese'
}

export function loadSettings(): AppSettings {
  return { ...DEFAULTS, ...readJson<Partial<AppSettings>>(file(), {}) }
}

export function saveSettings(s: AppSettings): void {
  writeJsonAtomic(file(), s)
}
