/**
 * 汉化 / 特效两页共享的操作区：应用（四阶段进度条）+ 还原 + 结果/错误提示。
 * 金色纪律：进度条用金色渐变，错误用暖橙 --warn（非饱和红）。
 * author: wangjie
 */
import type { GamePatchResult, ProgressEvent, ProgressStage } from '@shared/gamefiles'
import { useT } from '../i18n'

/** 错误码 → i18n key。 */
function errorKey(code: GamePatchResult['errorCode']): string {
  switch (code) {
    case 'game-running':
      return 'gamefiles.error.gameRunning'
    case 'no-game-path':
      return 'gamefiles.error.noGamePath'
    case 'nothing-to-apply':
      return 'gamefiles.error.nothingToApply'
    case 'op-in-flight':
      return 'gamefiles.error.opInFlight'
    default:
      return 'gamefiles.error.failed'
  }
}

export function GamePatchActions({
  disabled,
  busy,
  progress,
  stages,
  result,
  canRestore,
  onApply,
  onRestore,
  restoreHint
}: {
  disabled: boolean
  busy: boolean
  progress: ProgressEvent | null
  stages: ProgressStage[]
  result: GamePatchResult | null
  canRestore: boolean
  onApply(): void
  /** 可选：传入才渲染「还原」按钮。还原按域进行（只撤本页补丁，另一页保留）。 */
  onRestore?: () => void
  /** 还原按钮下方的说明小字（各页自述本页还原语义）。 */
  restoreHint?: string
}): JSX.Element {
  const t = useT()
  const activeIdx = progress ? stages.indexOf(progress.stage) : -1

  return (
    <div className="gp-actions">
      <div className="gp-buttons">
        <button className="btn primary" disabled={disabled} onClick={onApply}>
          {busy ? t('gamefiles.applying') : t('gamefiles.apply')}
        </button>
        {onRestore && (
          <button className="btn ghost" disabled={busy || !canRestore} onClick={onRestore}>
            {t('gamefiles.restore')}
          </button>
        )}
      </div>
      {/* 还原语义提示（muted 色遵金色纪律）。 */}
      {onRestore && restoreHint && <div className="gp-restore-hint">{restoreHint}</div>}

      {progress && (
        <div className="gp-progress" role="progressbar" aria-label={t('gamefiles.progress.label')}>
          <div className="gp-progress-stages">
            {stages.map((st, i) => (
              <div
                key={st}
                className={`gp-stage ${i < activeIdx ? 'done' : i === activeIdx ? 'active' : ''}`}
              >
                <span className="gp-stage-dot" />
                <span className="gp-stage-name">{t(`gamefiles.stage.${st}`)}</span>
              </div>
            ))}
          </div>
          {/* 增量阶段（如 transform 数万文件）显示 N/M 小字，避免纯阶段点看似冻结。 */}
          {progress.total > 1 && (
            <div className="gp-progress-count">
              {progress.done}/{progress.total}
            </div>
          )}
        </div>
      )}

      {!busy && result && !result.ok && (
        <>
          <div className="gp-result warn">{t(errorKey(result.errorCode))}</div>
          {/* 透出 main 侧生成的中文原始错误信息（仅存在时），muted 小字辅助定位真实故障。 */}
          {result.errorMessage && <div className="gp-result-detail">{result.errorMessage}</div>}
        </>
      )}
      {!busy && result && result.ok && (
        <div className="gp-result ok">
          {result.restored
            ? result.replaced && result.replaced > 0
              ? t('gamefiles.result.restoredDomain') // 按域还原：本页撤销，另一页补丁重建保留
              : t('gamefiles.result.restored')
            : result.replaced && result.replaced > 0
              ? t('gamefiles.result.applied', { n: result.replaced })
              : t('gamefiles.result.done')}
        </div>
      )}
    </div>
  )
}
