/**
 * 正则公式 IPC wiring（仿 atlas）
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { RegexPreset } from '@shared/regex-presets'
import * as presets from './service'

export function registerRegexPresetsIpc(): void {
  ipcMain.handle(IPC.regexPresetsList, () => presets.list())
  ipcMain.handle(IPC.regexPresetsSave, (_e, entry: RegexPreset) => presets.save(entry))
  ipcMain.handle(IPC.regexPresetsRemove, (_e, id: string) => presets.remove(id))
}
