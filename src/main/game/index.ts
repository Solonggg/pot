/**
 * 游戏安装路径探测与选择
 * author: wangjie
 */
import { ipcMain, dialog } from 'electron'
import { IPC } from '@shared/ipc'
import type { GamePathCandidate } from '@shared/auth'
import { detectGamePaths, buildCandidateForPath } from './detect'

export function registerGameIpc(): void {
  // 自动探测游戏安装路径候选
  ipcMain.handle(IPC.gameDetectPath, (): Promise<GamePathCandidate[]> => detectGamePaths())

  // 手动浏览选择游戏安装目录
  ipcMain.handle(IPC.gameBrowsePath, async (): Promise<GamePathCandidate | null> => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (res.canceled || res.filePaths.length === 0) return null
    return buildCandidateForPath(res.filePaths[0])
  })
}
