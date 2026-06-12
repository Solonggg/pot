/**
 * 购买交接保底方案（implementation-plan D6）：复制定位信息 + 聚焦游戏窗口
 * Windows: PowerShell AppActivate；macOS: osascript（调试用）
 * author: wangjie
 */
import { ipcMain, clipboard } from 'electron'
import { exec } from 'child_process'
import { IPC } from '@shared/ipc'
import type { HandoffResult } from '@shared/auth'

function focusGame(): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      const ps = `(New-Object -ComObject WScript.Shell).AppActivate('Path of Exile 2')`
      exec(`powershell -NoProfile -Command "${ps}"`, (err, stdout) => {
        resolve(!err && stdout.trim().toLowerCase() === 'true')
      })
    } else if (process.platform === 'darwin') {
      exec(`osascript -e 'tell application "Path of Exile 2" to activate'`, (err) => resolve(!err))
    } else {
      resolve(false)
    }
  })
}

export function registerGameIpc(): void {
  ipcMain.handle(IPC.gameHandoff, async (_e, whisper: string | null): Promise<HandoffResult> => {
    if (whisper) clipboard.writeText(whisper)
    const gameFocused = await focusGame()
    return { copied: !!whisper, gameFocused }
  })
}
