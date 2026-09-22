/**
 * 两端共用数据与素材（仓库根 shared/）的路径解析。
 * 打包后由 electron-builder extraResources 放在安装包 Resources/shared/；开发时位于桌面工程上一级的 shared/。
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'

/** shared/ 下的文件路径，如 sharedPath('data', 'game.db')。 */
export function sharedPath(...segments: string[]): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'shared', ...segments)
    : join(app.getAppPath(), '..', 'shared', ...segments)
}
