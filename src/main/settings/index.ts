/**
 * 本地用户设置（userData/settings.json）
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import type { AppSettings } from '@shared/auth'

const SETTINGS_FILE = (): string => join(app.getPath('userData'), 'settings.json')

export function loadSettings(): AppSettings {
  try {
    return { defaultLeague: '', displayLang: 'cn', ...JSON.parse(readFileSync(SETTINGS_FILE(), 'utf8')) }
  } catch {
    return { defaultLeague: '', displayLang: 'cn' }
  }
}

function saveSettings(s: AppSettings): void {
  writeFileSync(SETTINGS_FILE(), JSON.stringify(s))
}

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.settingsGet, () => loadSettings())
  ipcMain.handle(IPC.settingsSave, (_e, s: AppSettings) => {
    saveSettings(s)
    return loadSettings()
  })
}
