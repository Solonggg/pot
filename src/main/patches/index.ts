/**
 * 补丁 IPC wiring
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { merged, refresh } from './service'

export function registerPatchesIpc(): void {
  ipcMain.handle(IPC.patchesList, () => merged())
  ipcMain.handle(IPC.patchesRefresh, async () => {
    try {
      const fresh = await refresh()
      return { ok: true, fresh, patches: merged() }
    } catch (err) {
      return { ok: false, fresh: 0, patches: merged(), error: (err as Error).message }
    }
  })
}
