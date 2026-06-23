/**
 * 设置 IPC wiring（loadSettings 经此重导出供 overlay 等模块使用）
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { AppSettings } from '@shared/auth'
import { loadSettings, saveSettings } from './service'

export { loadSettings } from './service'

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.settingsGet, () => loadSettings())
  ipcMain.handle(IPC.settingsSave, (_e, s: AppSettings) => {
    saveSettings(s)
    return loadSettings()
  })
}
