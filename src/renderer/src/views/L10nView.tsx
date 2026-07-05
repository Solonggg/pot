/**
 * 汉化补丁视图：状态卡 + 三开关（简中化 / T1 金色 / 通货物价注入）+ 应用（四阶段进度）+ 还原。
 * 应用为「汉化 + 特效一次写回」：本页提交时带上设置中已存的特效开关，避免相互覆盖。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import type { L10nOptions } from '@shared/gamefiles'
import { GamePatchStatusCard } from '../components/GamePatchStatusCard'
import { GamePatchActions } from '../components/GamePatchActions'
import { useGamePatch } from './useGamePatch'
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
    // 一次写回：本页三开关 + 设置中已存的特效开关一并提交。
    void gp.apply({
      l10n: opts,
      fx: settings.fxOptions ?? { categories: [] },
      skillDirs: settings.fxSkills ?? []
    })
  }

  return (
    <div className="gp-layout">
      <GamePatchStatusCard status={gp.status} />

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

        <div className="gp-note">{t('gamefiles.combinedWriteNote')}</div>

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
