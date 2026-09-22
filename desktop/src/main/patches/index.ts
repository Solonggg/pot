/**
 * 补丁 IPC wiring
 * author: wangjie
 */
import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { merged, refresh, translate } from './service'
import { loadSettings } from '../settings'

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
  ipcMain.handle(IPC.patchesTranslate, async (_e, threadId: string) => {
    try {
      return { ok: true, entry: await translate(threadId, loadSettings().translator) }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
}
