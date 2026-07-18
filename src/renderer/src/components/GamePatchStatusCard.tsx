/**
 * 汉化补丁 / 特效屏蔽两页共享的状态卡：
 *   状态徽标（未应用 / 已应用@时间）+ 游戏路径 + 操作日志（最近若干条，含上次操作时间）
 *   + 外来补丁提示 + 游戏运行中警示。
 * 纯展示组件：数据由父视图注入，无自身 IPC。
 * 金色纪律：状态徽标不用饱和红绿蓝，运行中警示/失败条目用暖橙 --warn，正常用金色边线。
 * author: wangjie
 */
import type { GamePatchOpEntry, GamePatchStatus } from '@shared/gamefiles'
import { useT } from '../i18n'

/** 本地时间显示（应用时间 ISO → 本地可读串）。 */
function fmtTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString()
}

/** 日志行时间：短格式（月/日 时:分），列表密度优先。 */
function fmtTimeShort(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 单条操作日志 → 精简文案：操作（·域）+ 结果。 */
function opText(e: GamePatchOpEntry, t: ReturnType<typeof useT>): string {
  // 还原（显式还原，或某域全关点应用触发的等价还原）统一显示为「还原」。
  const action =
    e.op === 'restore' || e.restored
      ? t('gamefiles.oplog.restore')
      : e.domain
        ? `${t('gamefiles.oplog.apply')}·${t(`gamefiles.oplog.domain.${e.domain}`)}`
        : t('gamefiles.oplog.apply')
  const outcome = !e.ok
    ? `${t('gamefiles.oplog.failed')}（${e.error ?? ''}）`
    : e.replaced && e.replaced > 0
      ? t('gamefiles.oplog.files', { n: e.replaced })
      : t('gamefiles.oplog.done')
  return `${action} · ${outcome}`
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

  // 状态徽标文案 + 语气类名（on=已应用 / 默认=未应用）。
  const stateText =
    status.state === 'patched' ? t('gamefiles.state.patched') : t('gamefiles.state.unpatched')
  const stateTone = status.state === 'patched' ? 'on' : ''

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

      {status.opLog.length > 0 && (
        <div className="gp-oplog">
          <div className="gp-oplog-title">{t('gamefiles.oplog.title')}</div>
          <ul>
            {status.opLog.slice(0, 5).map((e) => (
              <li key={e.ts} className={e.ok ? '' : 'warn'} title={e.error}>
                <span className="gp-oplog-time">{fmtTimeShort(e.ts)}</span>
                <span className="gp-oplog-text">{opText(e, t)}</span>
              </li>
            ))}
          </ul>
        </div>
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
