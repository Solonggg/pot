/**
 * 购买交接保底方案（implementation-plan D6）：复制定位信息 + 聚焦游戏窗口
 * Windows: PowerShell AppActivate；macOS: osascript（调试用）
 * author: wangjie
 */
import { ipcMain, clipboard, dialog } from 'electron'
import { exec } from 'child_process'
import { IPC } from '@shared/ipc'
import type { HandoffResult, GamePathCandidate } from '@shared/auth'
import { detectGamePaths, buildCandidateForPath } from './detect'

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

  // 自动探测游戏安装路径候选
  ipcMain.handle(IPC.gameDetectPath, (): Promise<GamePathCandidate[]> => detectGamePaths())

  // 手动浏览选择游戏安装目录
  ipcMain.handle(IPC.gameBrowsePath, async (): Promise<GamePathCandidate | null> => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (res.canceled || res.filePaths.length === 0) return null
    return buildCandidateForPath(res.filePaths[0])
  })
}
