/**
 * 设置 IPC wiring（loadSettings 经此重导出供 overlay 等模块使用）
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { AppSettings } from '@shared/auth'
import { loadSettings, saveSettings } from './service'

export { loadSettings } from './service'

/**
 * @param onSaved 保存后回调（如物价自动同步开关变更 → 重新调度，闭环启用/停用）；
 *   由 main 注入，避免 settings↔prices 模块循环依赖
 */
export function registerSettingsIpc(onSaved?: (s: AppSettings) => void): void {
  ipcMain.handle(IPC.settingsGet, () => loadSettings())
  ipcMain.handle(IPC.settingsSave, (_e, s: AppSettings) => {
    saveSettings(s)
    const next = loadSettings()
    onSaved?.(next)
    return next
  })
}
