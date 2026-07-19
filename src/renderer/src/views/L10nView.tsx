/**
 * 补丁工具视图（域 key 仍为 l10n）：上半为汉化选项（简中化暂时停用 / T1·T2 标记 / 物价 / 用户校准），
 * 下半为「视野与地图」qol 补丁（小地图去雾 / 异界去雾 / 视距）；一个应用按钮提交整页（domain='l10n'），
 * 一次写回。应用与还原都只作用本页 l10n 域；特效侧由 main 沿用上次实际应用状态，两页互不影响。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import type { L10nOptions, ViewDistance } from '@shared/gamefiles'
import { GamePatchStatusCard } from '../components/GamePatchStatusCard'
import { GamePatchActions } from '../components/GamePatchActions'
import { Switch } from '../components/Switch'
import { Select } from '../components/Select'
import { useGamePatch } from './useGamePatch'
import { useAppStore } from '../store'
import { useT } from '../i18n'

const DEFAULT_L10N: L10nOptions = {
  simplified: false,
  tierGold: false,
  tierGold2: false,
  priceInject: false,
  userText: false,
  minimapReveal: false,
  atlasReveal: false,
  viewDistance: 1
}

/** 汉化文本开关（顺序即渲染序）。qol 补丁另起分区。 */
const TEXT_TOGGLES = ['simplified', 'tierGold', 'tierGold2', 'priceInject', 'userText'] as const

/** 简中化暂时停用：编辑态与提交值一律强制 false（下次应用会移除已打的简中化）。 */
function normalizeOpts(o: L10nOptions): L10nOptions {
  return { ...o, simplified: false }
}

export function L10nView({
  settings,
  onSaveSettings
}: {
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  const gp = useGamePatch()
  const [opts, setOpts] = useState<L10nOptions>(() => normalizeOpts(settings.l10nOptions ?? DEFAULT_L10N))

  // 设置外部变更（如另一会话保存）时同步本地开关（并强制简中化关）。
  useEffect(() => {
    setOpts(normalizeOpts(settings.l10nOptions ?? DEFAULT_L10N))
  }, [settings.l10nOptions])

  // 统一提交：强制简中化关后落本地态 + 持久化编辑态。
  const commit = (next: L10nOptions): void => {
    const norm = normalizeOpts(next)
    setOpts(norm)
    onSaveSettings({ ...settings, l10nOptions: norm })
  }

  const running = gp.status?.gameRunning ?? false
  const noPath = !(gp.status?.hasGamePath ?? false)
  const disabled = gp.busy || running || noPath

  const onApply = (): void => {
    // 提交本页整套 l10n 域开关（汉化 + qol）；简中化强制 false；特效侧沿用上次实际应用状态。
    void gp.apply({ domain: 'l10n', l10n: normalizeOpts(opts) })
  }

  return (
    <div className="gp-layout">
      <section className="settings-card">
        <h3>{t('l10nView.toggles.title')}</h3>
        <p>{t('l10nView.toggles.desc')}</p>
        <div className="gp-toggles">
          {TEXT_TOGGLES.map((k) => {
            const isSimplified = k === 'simplified'
            return (
              <Switch
                key={k}
                // 简中化暂时停用：恒显示关、恒禁用。
                checked={isSimplified ? false : opts[k] ?? false}
                disabled={gp.busy || isSimplified}
                onChange={(v) => commit({ ...opts, [k]: v })}
                label={t(`l10nView.toggle.${k}.title`)}
                // 简中化显示「暂时停用」；用户校准保留说明小字；其余标题自明。
                hint={
                  isSimplified
                    ? t('l10nView.toggle.simplified.disabledHint')
                    : k === 'userText'
                      ? t('l10nView.toggle.userText.hint')
                      : undefined
                }
              />
            )
          })}
        </div>

        {/* 分区：视野与地图（qol 补丁，属同一 l10n 域提交）。 */}
        <div className="gp-subsection">
          <h3>{t('l10nView.qol.title')}</h3>
          <p>{t('l10nView.qol.desc')}</p>
          <div className="gp-toggles">
            <Switch
              checked={opts.minimapReveal ?? false}
              disabled={gp.busy}
              onChange={(v) => commit({ ...opts, minimapReveal: v })}
              label={t('l10nView.toggle.minimapReveal.title')}
            />
            <Switch
              checked={opts.atlasReveal ?? false}
              disabled={gp.busy}
              onChange={(v) => commit({ ...opts, atlasReveal: v })}
              label={t('l10nView.toggle.atlasReveal.title')}
            />
          </div>
          <div className="field-row gp-view-distance">
            <label>{t('l10nView.qol.viewDistance.label')}</label>
            <Select
              className="select"
              ariaLabel={t('l10nView.qol.viewDistance.label')}
              value={String(opts.viewDistance ?? 1)}
              onChange={(v) => commit({ ...opts, viewDistance: Number(v) as ViewDistance })}
              options={[
                { value: '1', label: t('l10nView.qol.viewDistance.default') },
                { value: '1.1', label: '1.1×' },
                { value: '1.25', label: '1.25×' },
                { value: '1.5', label: '1.5×' }
              ]}
            />
          </div>
          {/* 风险提示（暖橙小字，遵金色纪律不引入饱和红）。 */}
          <div className="gp-risk-hint">{t('l10nView.qol.riskHint')}</div>
        </div>

        <GamePatchActions
          disabled={disabled}
          busy={gp.busy}
          progress={gp.progress}
          stages={gp.stages}
          result={gp.lastResult}
          onApply={onApply}
          onRestore={() => void gp.restore('l10n')}
          canRestore={gp.status?.state === 'patched'}
          restoreHint={t('l10nView.restoreHint')}
        />
      </section>

      {/* 状态卡紧跟应用区之后（与特效页右栏顺序一致）。 */}
      <GamePatchStatusCard
        status={gp.status}
        statusError={gp.statusError}
        onRetry={() => void gp.refresh()}
        onGoSettings={() => useAppStore.getState().setView('settings')}
      />
    </div>
  )
}
