/**
 * 补丁工具视图（域 key 仍为 l10n）：物价注入与视野地图 qol 补丁（小地图去雾 / 异界去雾 / 通货交换页签图标 / 视距）
 * 同列展示；一个应用按钮提交整页（domain='l10n'），一次写回。应用与还原都只作用本页 l10n 域，
 * 特效与异界标记由 main 沿用上次实际应用状态，互不影响。异界标记在「异界」页编辑，这里只读摘要。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import type { FontFileInspectResult, FontPreset, FontReplaceConfig, L10nOptions, ViewDistance } from '@shared/gamefiles'
import type { NavHudState } from '@shared/ipc'
import { normalizeAtlasMarks, resolveMarks, rumourEnabled } from '@shared/atlas-marks'
import { GamePatchStatusCard } from '../components/GamePatchStatusCard'
import { GamePatchActions } from '../components/GamePatchActions'
import { Switch } from '../components/Switch'
import { atlasMarksData } from '../modifier/atlas-marks'
import { useGamePatch } from './useGamePatch'
import { useAppStore } from '../store'
import { useT } from '../i18n'

const DEFAULT_FONT: FontReplaceConfig = { preset: 'default' }

const DEFAULT_L10N: L10nOptions = {
  priceInject: false,
  minimapReveal: false,
  atlasReveal: false,
  viewDistance: 1,
  cxTabIcons: false,
  campaignRewards: false,
  minimapIconsBoost: false,
  fontReplace: DEFAULT_FONT
}

/** 补丁开关（顺序即渲染序）。 */
const PATCH_TOGGLES = [
  'priceInject',
  'minimapReveal',
  'atlasReveal',
  'cxTabIcons',
  'campaignRewards',
  'minimapIconsBoost'
] as const

/** 浮窗透明度档位。 */
const HUD_OPACITIES: readonly number[] = [0.7, 0.8, 0.92, 1]

/** 视距倍率标签选项（1× 文案带「默认」后缀，取 i18n）。 */
const VIEW_DISTANCES: readonly ViewDistance[] = [1, 1.1, 1.25, 1.5]

/** 客户端字体替换模式选项。 */
const FONT_PRESETS: readonly FontPreset[] = ['default', 'semibold', 'custom']

function pickFont(f: Partial<FontReplaceConfig> | undefined): FontReplaceConfig {
  const preset: FontPreset = f?.preset === 'semibold' || f?.preset === 'custom' ? f.preset : 'default'
  return {
    preset,
    ...(f?.customPath ? { customPath: f.customPath } : {}),
    ...(f?.customFamily ? { customFamily: f.customFamily } : {})
  }
}

/** 只取本页字段（旧 settings.json 里已下线开关的残留键不带入提交）。 */
function pickOpts(o: Partial<L10nOptions> | undefined): L10nOptions {
  const v = { ...DEFAULT_L10N, ...(o ?? {}) }
  return {
    priceInject: !!v.priceInject,
    minimapReveal: !!v.minimapReveal,
    atlasReveal: !!v.atlasReveal,
    viewDistance: v.viewDistance ?? 1,
    cxTabIcons: !!v.cxTabIcons,
    campaignRewards: !!v.campaignRewards,
    minimapIconsBoost: !!v.minimapIconsBoost,
    fontReplace: pickFont(v.fontReplace)
  }
}

function fileBasename(p: string): string {
  const parts = p.split(/[\\/]/)
  return parts[parts.length - 1] || p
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
  const [opts, setOpts] = useState<L10nOptions>(() => pickOpts(settings.l10nOptions))
  const [fontInspect, setFontInspect] = useState<FontFileInspectResult | null>(null)
  const [hud, setHud] = useState<NavHudState | null>(null)

  useEffect(() => {
    const api = window.pot?.nav
    if (!api) return
    let active = true
    void api.status().then((s) => {
      if (active) setHud(s)
    })
    const off = api.onState((s) => {
      if (active) setHud(s)
    })
    return () => {
      active = false
      off()
    }
  }, [])

  // 设置外部变更（如另一会话保存）时同步本地开关。
  useEffect(() => {
    setOpts(pickOpts(settings.l10nOptions))
  }, [settings.l10nOptions])

  const commit = (next: L10nOptions): void => {
    setOpts(next)
    onSaveSettings({ ...settings, l10nOptions: next })
  }

  const fontCfg = opts.fontReplace ?? DEFAULT_FONT

  const onBrowseFont = async (): Promise<void> => {
    const res = await window.pot.game.browseFont()
    if (!res) return
    setFontInspect(res)
    if (res.ok && res.path) {
      commit({
        ...opts,
        fontReplace: { preset: 'custom', customPath: res.path, customFamily: res.family }
      })
    }
  }

  const running = gp.status?.gameRunning ?? false
  const noPath = !(gp.status?.hasGamePath ?? false)
  const disabled = gp.busy || running || noPath

  // 异界标记摘要（编辑态）：换界石 / 碑牌生效条数，传言注释开启时计全部传言。
  const marks = resolveMarks(atlasMarksData.affixes, normalizeAtlasMarks(settings.atlasMarks))
  const rumours = rumourEnabled(normalizeAtlasMarks(settings.atlasMarks)) ? atlasMarksData.rumours.length : 0

  return (
    <div className="gp-layout">
      <section className="settings-card">
        <h3>{t('l10nView.toggles.title')}</h3>
        <div className="gp-toggles">
          {PATCH_TOGGLES.map((k) => (
            <Switch
              key={k}
              checked={opts[k] ?? false}
              disabled={gp.busy}
              onChange={(v) => commit({ ...opts, [k]: v })}
              label={t(`l10nView.toggle.${k}.title`)}
              hint={
                k === 'campaignRewards' || k === 'minimapIconsBoost'
                  ? t(`l10nView.toggle.${k}.hint`)
                  : undefined
              }
            />
          ))}
        </div>

        {/* 视距：复用 switch-row 排版对齐开关项；取值少，用全局 chip 标签单选（同词缀库基底先例）。 */}
        <div className="switch-row gp-view-distance">
          <span className="switch-text">
            <strong>{t('l10nView.qol.viewDistance.label')}</strong>
          </span>
          <div className="chip-list" role="radiogroup" aria-label={t('l10nView.qol.viewDistance.label')}>
            {VIEW_DISTANCES.map((v) => (
              <button
                key={v}
                type="button"
                className="chip"
                role="radio"
                aria-checked={(opts.viewDistance ?? 1) === v}
                aria-pressed={(opts.viewDistance ?? 1) === v}
                disabled={gp.busy}
                onClick={() => commit({ ...opts, viewDistance: v })}
              >
                {v === 1 ? t('l10nView.qol.viewDistance.default') : `${v}×`}
              </button>
            ))}
          </div>
        </div>

        {/* 客户端字体替换：复用 switch-row + chip-list 单选；custom 时展开本地 .ttf/.otf 选择行。 */}
        <div className="switch-row gp-view-distance">
          <span className="switch-text">
            <strong>{t('l10nView.qol.font.label')}</strong>
          </span>
          <div className="chip-list" role="radiogroup" aria-label={t('l10nView.qol.font.label')}>
            {FONT_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                className="chip"
                role="radio"
                aria-checked={fontCfg.preset === p}
                aria-pressed={fontCfg.preset === p}
                disabled={gp.busy}
                onClick={() => {
                  setFontInspect(null)
                  commit({ ...opts, fontReplace: { ...fontCfg, preset: p } })
                }}
              >
                {t(`l10nView.qol.font.${p}`)}
              </button>
            ))}
          </div>
        </div>

        {fontCfg.preset === 'semibold' && <p className="gp-font-hint">{t('l10nView.qol.font.semiboldHint')}</p>}

        {fontCfg.preset === 'custom' && (
          <div className="gp-font-custom">
            <div className="gp-font-meta">
              {fontCfg.customPath ? (
                <>
                  <span className="gp-font-name">
                    {fontCfg.customFamily || fileBasename(fontCfg.customPath)}
                  </span>
                  <span className="gp-font-path" title={fontCfg.customPath}>
                    {fileBasename(fontCfg.customPath)}
                  </span>
                </>
              ) : (
                <span className="gp-font-path">{t('l10nView.qol.font.empty')}</span>
              )}
              {fontInspect && !fontInspect.ok && (
                <span className="gp-font-status err">{fontInspect.error}</span>
              )}
              {fontInspect?.ok && fontInspect.twCoverage && (
                <span className={`gp-font-status ${fontInspect.twCoverage.missing ? 'warn' : 'ok'}`}>
                  {fontInspect.twCoverage.missing
                    ? t('l10nView.qol.font.twWarn', {
                        covered: fontInspect.twCoverage.covered,
                        total: fontInspect.twCoverage.total
                      })
                    : t('l10nView.qol.font.twOk', {
                        covered: fontInspect.twCoverage.covered,
                        total: fontInspect.twCoverage.total
                      })}
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn small"
              disabled={gp.busy}
              onClick={() => void onBrowseFont()}
            >
              {fontCfg.customPath ? t('l10nView.qol.font.change') : t('l10nView.qol.font.pick')}
            </button>
          </div>
        )}

        <div className="gp-divider" />
        <div className="link-row">
          <div>
            <strong>{t('atlasMarks.summary.title')}</strong>
            <span>
              {t('atlasMarks.summary.text', {
                w: marks.filter((m) => m.target === 'waystone').length,
                t: marks.filter((m) => m.target === 'tablet').length,
                r: rumours
              })}
            </span>
          </div>
          <button type="button" className="btn small" onClick={() => useAppStore.getState().setView('atlas')}>
            {t('atlasMarks.summary.edit')}
          </button>
        </div>

        <GamePatchActions
          disabled={disabled}
          busy={gp.busy}
          progress={gp.progress}
          stages={gp.stages}
          result={gp.lastResult}
          onApply={() => void gp.apply({ domain: 'l10n', l10n: opts })}
          onRestore={() => void gp.restore('l10n')}
          canRestore={gp.status?.state === 'patched'}
        />
      </section>

      {/* 图内开荒导航 HUD 控制卡（零读内存，Client.txt 实时联动） */}
      <section className="settings-card">
        <div className="gp-card-head">
          <div className="gp-hud-title-row">
            <h3>{t('l10nView.hud.title')}</h3>
            <span className={`gp-badge${hud?.open ? ' on' : ''}`}>
              <span className="state-dot" />
              {hud?.open ? t('l10nView.hud.stateOpen') : t('l10nView.hud.stateClosed')}
            </span>
          </div>
          <button
            type="button"
            className={`btn small${hud?.open ? '' : ' primary'}`}
            onClick={() => void window.pot?.nav?.toggle().then(setHud)}
          >
            {hud?.open ? t('l10nView.hud.close') : t('l10nView.hud.open')}
          </button>
        </div>

        <p className="gp-font-hint">{t('l10nView.hud.desc')}</p>

        <div className="gp-hud-controls">
          <Switch
            checked={hud?.clickThrough ?? false}
            onChange={(v) => void window.pot?.nav?.setOptions({ clickThrough: v }).then(setHud)}
            label={t('l10nView.hud.clickThrough')}
            hint={t('l10nView.hud.clickThroughHint')}
          />

          <div className="switch-row">
            <span className="switch-text">
              <strong>{t('l10nView.hud.opacity')}</strong>
            </span>
            <div className="chip-list" role="radiogroup" aria-label={t('l10nView.hud.opacity')}>
              {HUD_OPACITIES.map((op) => {
                const cur = hud?.opacity ?? 0.92
                const active = Math.abs(cur - op) < 0.04
                return (
                  <button
                    key={op}
                    type="button"
                    className="chip"
                    role="radio"
                    aria-checked={active}
                    aria-pressed={active}
                    onClick={() => void window.pot?.nav?.setOptions({ opacity: op }).then(setHud)}
                  >
                    {Math.round(op * 100)}%
                  </button>
                )
              })}
            </div>
          </div>

          <div className="gp-font-custom">
            <div className="gp-font-meta">
              <span className="gp-font-name">{t('l10nView.hud.logLabel')}</span>
              <span className={`gp-font-status ${hud?.logExists ? 'ok' : 'warn'}`}>
                {hud?.logExists ? t('l10nView.hud.logOk') : t('l10nView.hud.logMissing')}
              </span>
              {hud?.logPath && (
                <span className="gp-font-path" title={hud.logPath}>
                  {hud.logPath}
                </span>
              )}
              {hud?.detectedZone && (
                <span className="gp-font-hint">{t('l10nView.hud.detected', { zone: hud.detectedZone })}</span>
              )}
            </div>
            <button
              type="button"
              className="btn small"
              onClick={() => void window.pot?.nav?.browseLog()}
            >
              {t('l10nView.hud.logPick')}
            </button>
          </div>
        </div>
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
