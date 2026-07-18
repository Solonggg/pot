/**
 * 汉化补丁视图：状态卡 + 三开关（简中化 / T1 金色 / 通货物价注入）+ 应用（四阶段进度）+ 还原。
 * 应用只提交本页汉化开关（domain='l10n'）；特效侧由 main 沿用上次实际应用状态，两页语义独立。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import type { L10nOptions } from '@shared/gamefiles'
import { GamePatchStatusCard } from '../components/GamePatchStatusCard'
import { GamePatchActions } from '../components/GamePatchActions'
import { useGamePatch } from './useGamePatch'
import { useAppStore } from '../store'
import { useT } from '../i18n'

const DEFAULT_L10N: L10nOptions = { simplified: false, tierGold: false, priceInject: false }

export function L10nView({
  settings,
  onSaveSettings
}: {
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  const gp = useGamePatch()
  const [opts, setOpts] = useState<L10nOptions>(settings.l10nOptions ?? DEFAULT_L10N)

  // 设置外部变更（如另一会话保存）时同步本地开关。
  useEffect(() => {
    setOpts(settings.l10nOptions ?? DEFAULT_L10N)
  }, [settings.l10nOptions])

  const setOpt = (k: keyof L10nOptions, v: boolean): void => {
    const next = { ...opts, [k]: v }
    setOpts(next)
    onSaveSettings({ ...settings, l10nOptions: next })
  }

  const running = gp.status?.gameRunning ?? false
  const noPath = !(gp.status?.hasGamePath ?? false)
  const disabled = gp.busy || running || noPath

  const onApply = (): void => {
    // 只提交本页汉化开关；特效侧由 main 沿用上次实际应用状态。
    void gp.apply({ domain: 'l10n', l10n: opts })
  }

  return (
    <div className="gp-layout">
      <GamePatchStatusCard
        status={gp.status}
        statusError={gp.statusError}
        onRetry={() => void gp.refresh()}
        onIgnoreForeign={(files) => void gp.ignoreForeign(files)}
        onGoSettings={() => useAppStore.getState().setView('settings')}
      />

      <section className="settings-card">
        <h3>{t('l10nView.toggles.title')}</h3>
        <p>{t('l10nView.toggles.desc')}</p>
        <div className="gp-toggles">
          {(['simplified', 'tierGold', 'priceInject'] as const).map((k) => (
            <label className="toggle-row" key={k}>
              <input
                type="checkbox"
                checked={opts[k]}
                disabled={gp.busy}
                onChange={(e) => setOpt(k, e.target.checked)}
              />
              <span className="toggle-label">
                <strong>{t(`l10nView.toggle.${k}.title`)}</strong>
                <span>{t(`l10nView.toggle.${k}.hint`)}</span>
              </span>
            </label>
          ))}
        </div>

        <GamePatchActions
          disabled={disabled}
          busy={gp.busy}
          progress={gp.progress}
          stages={gp.stages}
          result={gp.lastResult}
          onApply={onApply}
          onRestore={() => void gp.restore()}
          canRestore={gp.status?.state === 'patched' || gp.status?.state === 'game-updated'}
        />
      </section>
    </div>
  )
}
