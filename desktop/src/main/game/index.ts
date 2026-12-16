/**
 * 游戏安装路径探测与选择
 * author: wangjie
 */
import { ipcMain, dialog } from 'electron'
import { readFileSync } from 'fs'
import { IPC } from '@shared/ipc'
import type { GamePathCandidate } from '@shared/auth'
import type { FontFileInspectResult } from '@shared/gamefiles'
import { inspectFontBuffer } from '../qol/font'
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

  // 选择本地 .ttf / .otf 字体文件并解析字体族名与繁中字形覆盖率
  ipcMain.handle(IPC.gameBrowseFont, async (): Promise<FontFileInspectResult | null> => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'TrueType / OpenType Font', extensions: ['ttf', 'otf'] }]
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const filePath = res.filePaths[0]
    try {
      const buf = readFileSync(filePath)
      return inspectFontBuffer(buf, filePath)
    } catch (e) {
      return { ok: false, path: filePath, error: e instanceof Error ? e.message : String(e) }
    }
  })
}
