/**
 * 汉化补丁 / 特效屏蔽两页共享的状态卡：
 *   状态徽标（未应用 / 已应用@时间 / 游戏已更新）+ 游戏路径 + 外来补丁提示 + 游戏运行中警示。
 * 纯展示组件：数据由父视图注入，无自身 IPC。
 * 金色纪律：状态徽标不用饱和红绿蓝，游戏更新/运行中用暖橙 --warn，正常用金色边线。
 * author: wangjie
 */
import type { GamePatchStatus } from '@shared/gamefiles'
import { useT } from '../i18n'

/** 本地时间显示（应用时间 ISO → 本地可读串）。 */
function fmtTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString()
}

export function GamePatchStatusCard({
  status,
  statusError,
  onRetry,
  onIgnoreForeign,
  onGoSettings
}: {
  status: GamePatchStatus | null
  /** 状态读取失败（IPC 异常）：显示失败提示与重试按钮，替代无限加载态。 */
  statusError?: boolean
  /** 失败态的重试回调（宿主视图接 gp.refresh）。 */
  onRetry?: () => void
  /** 忽略第三方补丁痕迹回调（由宿主视图接 IPC；组件保持无自身 IPC 约定）。 */
  onIgnoreForeign?: (files: string[]) => void
  /** 未设置游戏目录时的「前往设置」跳转（由宿主视图接 store）。 */
  onGoSettings?: () => void
}): JSX.Element {
  const t = useT()

  if (!status) {
    return (
      <section className="settings-card gp-status">
        {statusError ? (
          <div className="gp-status-warn">
            {t('gamefiles.status.loadFailed')}
            {onRetry && (
              <button type="button" className="btn small gp-goto-settings" onClick={onRetry}>
                {t('gamefiles.status.retry')}
              </button>
            )}
          </div>
        ) : (
          <div className="gp-status-line">{t('gamefiles.status.loading')}</div>
        )}
      </section>
    )
  }

  // 状态徽标文案 + 语气类名（gold=正常 / warn=需注意）。
  const stateText =
    status.state === 'patched'
      ? t('gamefiles.state.patched')
      : status.state === 'game-updated'
        ? t('gamefiles.state.gameUpdated')
        : t('gamefiles.state.unpatched')
  const stateTone = status.state === 'game-updated' ? 'warn' : status.state === 'patched' ? 'on' : ''

  return (
    <section className="settings-card gp-status">
      <div className="gp-status-head">
        <span className={`gp-badge ${stateTone}`}>
          <i className="state-dot" />
          {stateText}
        </span>
        {status.state === 'patched' && status.appliedAt && (
          <span className="gp-status-time">{t('gamefiles.status.appliedAt', { time: fmtTime(status.appliedAt) })}</span>
        )}
      </div>

      {status.hasGamePath ? (
        <div className="gp-status-path" title={status.gamePath}>
          <span className="gp-status-label">{t('gamefiles.status.gamePath')}</span>
          <span className="gp-status-value">{status.gamePath}</span>
        </div>
      ) : (
        <div className="gp-status-warn">
          {t('gamefiles.status.noGamePath')}
          {onGoSettings && (
            <button type="button" className="btn small gp-goto-settings" onClick={onGoSettings}>
              {t('gamefiles.status.goSettings')}
            </button>
          )}
        </div>
      )}

      {status.hasGamePath && (
        <div className="gp-status-path">
          <span className="gp-status-label">{t('gamefiles.status.indexHash')}</span>
          <span className="gp-status-value mono">{status.indexHashShort || '—'}</span>
        </div>
      )}

      {status.state === 'game-updated' && (
        <div className="gp-status-warn">{t('gamefiles.status.gameUpdatedHint')}</div>
      )}

      {status.foreignPatch && (
        <div className="gp-status-warn">
          <span className="gp-status-foreign-head">
            {t('gamefiles.status.foreignPatch')}
            {onIgnoreForeign && (
              <button
                type="button"
                className="gp-ignore-btn"
                onClick={() => onIgnoreForeign(status.foreignPatchFiles)}
              >
                {t('gamefiles.status.foreignIgnore')}
              </button>
            )}
          </span>
          <span className="gp-status-foreign">{status.foreignPatchFiles.slice(0, 4).join(', ')}</span>
        </div>
      )}

      {status.gameRunning && <div className="gp-status-warn strong">{t('gamefiles.status.gameRunning')}</div>}
    </section>
  )
}
