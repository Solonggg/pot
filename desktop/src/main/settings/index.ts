/**
 * 设置 IPC wiring（loadSettings 经此重导出供 main 其他模块使用）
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
    // 「上次实际应用」记录由补丁编排在 main 侧维护；renderer 持有的设置副本可能是旧值，保存时一律保留 main 侧现值。
    const cur = loadSettings()
    const owned = {
      appliedL10n: cur.appliedL10n,
      appliedFx: cur.appliedFx,
      appliedFxSkills: cur.appliedFxSkills,
      appliedFxSkillDims: cur.appliedFxSkillDims,
      appliedAtlasMarks: cur.appliedAtlasMarks,
      appliedAtlasSnapshot: cur.appliedAtlasSnapshot
    }
    // 热键也可独立开关异界浮窗。普通设置保存不得用旧页面状态覆盖它。
    const atlasNav = s.atlasNav
      ? { ...s.atlasNav, restoreHud: s.atlasNav.probeEnabled && !!cur.atlasNav?.restoreHud }
      : cur.atlasNav
    saveSettings({ ...s, atlasNav, ...owned })
    const next = loadSettings()
    onSaved?.(next)
    return next
  })
}
