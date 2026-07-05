/**
 * 汉化 / 特效两页共享的补丁操作逻辑：状态加载、应用、还原、进度订阅、开关持久化读取。
 * 两个视图各自持有本地开关态，但「应用」时必须一次性提交汉化 + 特效全量（一次写回），
 * 故 apply 入参同时带 l10n 与 fx——由调用方从设置读取「另一侧」的当前开关合并提交。
 * author: wangjie
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ApplyRequest,
  GamePatchResult,
  GamePatchStatus,
  ProgressEvent,
  ProgressStage
} from '@shared/gamefiles'

export interface UseGamePatch {
  status: GamePatchStatus | null
  /** 重新拉取状态。 */
  refresh(): Promise<void>
  /** 正在应用 / 还原。 */
  busy: boolean
  /** 当前进度（应用时）；null 表示无进行中操作。 */
  progress: ProgressEvent | null
  /** 上次操作结果（用于出错误提示）；null 表示尚无。 */
  lastResult: GamePatchResult | null
  apply(req: ApplyRequest): Promise<void>
  restore(): Promise<void>
  /** 阶段序（进度条分段展示用）。 */
  stages: ProgressStage[]
}

const STAGES: ProgressStage[] = ['extract', 'transform', 'pack', 'write']

export function useGamePatch(): UseGamePatch {
  const [status, setStatus] = useState<GamePatchStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ProgressEvent | null>(null)
  const [lastResult, setLastResult] = useState<GamePatchResult | null>(null)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    const s = await window.pot.gamefiles.status()
    if (mounted.current) setStatus(s)
  }, [])

  useEffect(() => {
    mounted.current = true
    void refresh()
    // 进度订阅（组件卸载时取消，防监听器泄漏）。
    const off = window.pot.gamefiles.onProgress((ev) => {
      if (mounted.current) setProgress(ev)
    })
    return () => {
      mounted.current = false
      off()
    }
  }, [refresh])

  const apply = useCallback(
    async (req: ApplyRequest) => {
      setBusy(true)
      setProgress({ stage: 'extract', done: 0, total: 1 })
      setLastResult(null)
      try {
        const res = await window.pot.gamefiles.apply(req)
        if (mounted.current) setLastResult(res)
        await refresh()
      } finally {
        if (mounted.current) {
          setBusy(false)
          setProgress(null)
        }
      }
    },
    [refresh]
  )

  const restore = useCallback(async () => {
    setBusy(true)
    setLastResult(null)
    try {
      const res = await window.pot.gamefiles.restore()
      if (mounted.current) setLastResult(res)
      await refresh()
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [refresh])

  return { status, refresh, busy, progress, lastResult, apply, restore, stages: STAGES }
}
