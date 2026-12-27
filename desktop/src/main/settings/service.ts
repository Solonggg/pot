/**
 * 本地用户设置数据操作：userData/settings.json
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import type { AppSettings } from '@shared/auth'
import { syncNavAndMarks } from '@shared/atlas-nav'
import { DEFAULT_FX_DIMS } from '@shared/gamefiles'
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
  clientLang: 'traditional chinese',
  // 全局屏蔽维度缺省 = 全部视觉维度开、声音关；每技能自定义维度缺省空。
  fxDims: [...DEFAULT_FX_DIMS],
  fxSkillDims: {}
}

export function loadSettings(): AppSettings {
  return syncNavAndMarks({ ...DEFAULTS, ...readJson<Partial<AppSettings>>(file(), {}) })
}

export function saveSettings(s: AppSettings): void {
  writeJsonAtomic(file(), s)
}
