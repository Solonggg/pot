/**
 * 汉化 / 特效两页共享的补丁操作逻辑：状态加载、应用、还原、进度订阅、开关持久化读取。
 * 两个视图各自持有本地开关态；「应用」按域提交（domain='l10n' 或 'fx'），只带本页开关，
 * 另一页由 main 侧从「上次实际应用」记录补齐——物理上仍是一次全量写回。
 * author: wangjie
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ApplyRequest,
  FxDimsResult,
  GamePatchResult,
  GamePatchStatus,
  ProgressEvent,
  ProgressStage
} from '@shared/gamefiles'

export interface UseGamePatch {
  status: GamePatchStatus | null
  /** 状态读取失败（IPC 异常）：状态卡显示失败提示与重试，不再停死在加载态。 */
  statusError: boolean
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
  /** 忽略传入的第三方补丁痕迹文件名（写入设置），完成后以返回状态直接刷新状态卡。 */
  ignoreForeign(files: string[]): Promise<void>
  /** 只读本地维度缓存（瞬时，不哈希不扫描；未同步过返回空表）。 */
  fxDims(): Promise<FxDimsResult>
  /** 阶段序（进度条分段展示用）。 */
  stages: ProgressStage[]
}

const STAGES: ProgressStage[] = ['extract', 'transform', 'pack', 'write']

export function useGamePatch(): UseGamePatch {
  const [status, setStatus] = useState<GamePatchStatus | null>(null)
  const [statusError, setStatusError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ProgressEvent | null>(null)
  const [lastResult, setLastResult] = useState<GamePatchResult | null>(null)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    // 失败不让 promise 逃逸成未处理拒绝：置 statusError 供状态卡显示失败态 + 重试。
    try {
      const s = await window.pot.gamefiles.status()
      if (mounted.current) {
        setStatus(s)
        setStatusError(false)
      }
    } catch (e) {
      console.error('[gamefiles] 状态读取失败：', e)
      if (mounted.current) setStatusError(true)
    }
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

  const ignoreForeign = useCallback(async (files: string[]) => {
    if (files.length === 0) return
    const s = await window.pot.gamefiles.ignoreForeign(files)
    if (mounted.current) setStatus(s)
  }, [])

  const fxDims = useCallback(() => window.pot.gamefiles.fxDims(), [])

  return {
    status,
    statusError,
    refresh,
    busy,
    progress,
    lastResult,
    apply,
    restore,
    ignoreForeign,
    fxDims,
    stages: STAGES
  }
}
