/**
 * 补丁工具视图（域 key 仍为 l10n）：物价注入与视野/地图/字体补丁选项 + 开荒导航 HUD。
 * 开关即改即存 settings.l10nOptions；应用与还原统一走侧栏全局补丁入口。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import { normalizeL10nOptions, type FontFileInspectResult, type FontPreset, type FontReplaceConfig, type L10nOptions, type ViewDistance } from '@shared/gamefiles'
import type { NavHudState } from '@shared/ipc'
import { Switch } from '../components/Switch'
import { useAppStore } from '../store'
import { useT } from '../i18n'

const DEFAULT_FONT: FontReplaceConfig = { preset: 'default' }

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
  const busy = useAppStore((s) => s.patchBusy)
  const [opts, setOpts] = useState<L10nOptions>(() => normalizeL10nOptions(settings.l10nOptions))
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
    setOpts(normalizeL10nOptions(settings.l10nOptions))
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

  return (
    <div className="gp-layout">
      <section className="settings-card">
        <h3>{t('l10nView.toggles.title')}</h3>
        <div className="gp-toggles">
          {PATCH_TOGGLES.map((k) => (
            <Switch
              key={k}
              checked={opts[k] ?? false}
              disabled={busy}
              onChange={(v) => commit({ ...opts, [k]: v })}
              label={t(`l10nView.toggle.${k}.title`)}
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
                disabled={busy}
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
                disabled={busy}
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
              disabled={busy}
              onClick={() => void onBrowseFont()}
            >
              {fontCfg.customPath ? t('l10nView.qol.font.change') : t('l10nView.qol.font.pick')}
            </button>
          </div>
        )}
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

        <div className="gp-hud-controls">
          <Switch
            checked={hud?.clickThrough ?? false}
            onChange={(v) => void window.pot?.nav?.setOptions({ clickThrough: v }).then(setHud)}
            label={t('l10nView.hud.clickThrough')}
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
    </div>
  )
}
