import { useEffect, useState } from 'react'
import { Select } from '../components/Select'
import { Switch } from '../components/Switch'
import { modifier } from '../modifier'
import { type AppSettings, type GameClientKind, type GameClientLang, type GamePathCandidate } from '@shared/auth'
import { normalizePriceCheckConfig } from '@shared/price-check'
import { useAppStore, SYNC_DOMAIN_ORDER } from '../store'
import { useT } from '../i18n'

/** 客户端类型文案 */
function clientLabel(t: (k: string) => string, client: GameClientKind): string {
  if (client === 'steam') return t('settings.game.clientSteam')
  if (client === 'standalone') return t('settings.game.clientStandalone')
  return t('settings.game.clientUnknown')
}

/** 卡片一「游戏」：安装目录（含自动识别）+ 默认联盟 + 客户端语言 + 官网市场登录 */
function GameCard({
  settings,
  onSaveSettings
}: {
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  // 路径输入本地态：仅本地编辑，失焦时才带启发式分类保存
  const [pathInput, setPathInput] = useState(settings.gamePath)
  const [busy, setBusy] = useState(false)
  // 多候选列表（自动识别命中 ≥2 时展示供选用）
  const [candidates, setCandidates] = useState<GamePathCandidate[]>([])
  // 提示：'notFound' = 自动识别无结果
  const [hint, setHint] = useState<'' | 'notFound'>('')
  // 当前已选路径的 PathOfExile.exe 校验结果（探测 / 浏览时取得，未知为 null）
  const [exeFound, setExeFound] = useState<boolean | null>(null)

  useEffect(() => {
    setPathInput(settings.gamePath)
  }, [settings.gamePath])

  /** 选用某候选（浏览 / 自动识别命中）：保存 path + client + exe 校验态 */
  const applyCandidate = (c: GamePathCandidate): void => {
    setCandidates([])
    setHint('')
    setExeFound(c.exeFound)
    onSaveSettings({ ...settings, gamePath: c.path, gameClient: c.client })
  }

  /** 手输路径失焦：非空且有变化时按启发式分类保存（exe 校验态转未知，交下次探测 / 浏览确认） */
  const commitPathInput = (): void => {
    const p = pathInput.trim()
    if (p === settings.gamePath) return
    const client: GameClientKind = p
      ? /[\\/]steamapps[\\/]/i.test(p)
        ? 'steam'
        : 'standalone'
      : 'unknown'
    setExeFound(null)
    onSaveSettings({ ...settings, gamePath: p, gameClient: client })
  }

  const detect = async (): Promise<void> => {
    setBusy(true)
    setHint('')
    setCandidates([])
    try {
      const found = await window.pot.game.detectPath()
      if (found.length === 0) {
        setHint('notFound')
      } else if (found.length === 1) {
        applyCandidate(found[0])
      } else {
        applyCandidate(found[0])
        setCandidates(found)
      }
    } finally {
      setBusy(false)
    }
  }

  const browse = async (): Promise<void> => {
    const c = await window.pot.game.browsePath()
    if (c) applyCandidate(c)
  }

  const hasPath = settings.gamePath.trim().length > 0

  return (
    <section className="settings-card">
      <h3>{t('settings.section.game')}</h3>
      <div className="setting-form">
        <div className="game-path-row">
          <input
            className="input game-path-input"
            type="text"
            value={pathInput}
            placeholder={t('settings.game.pathPlaceholder')}
            aria-label={t('settings.game.path')}
            onChange={(e) => setPathInput(e.target.value)}
            onBlur={commitPathInput}
          />
          <button className="btn ghost" onClick={browse}>
            {t('settings.game.browse')}
          </button>
          <button className="btn primary" disabled={busy} onClick={detect}>
            {busy ? t('settings.game.detecting') : t('settings.game.detect')}
          </button>
        </div>

        {hint === 'notFound' && <div className="game-hint">{t('settings.game.notFound')}</div>}

        {candidates.length > 1 && (
          <div className="game-candidates">
            <span className="game-candidates-label">{t('settings.game.multiFound')}</span>
            {candidates.map((c) => (
              <button
                key={c.path}
                className={`game-candidate ${c.path === settings.gamePath ? 'active' : ''}`}
                onClick={() => applyCandidate(c)}
              >
                <span className="game-badge">{clientLabel(t, c.client)}</span>
                <span className="game-candidate-path">{c.path}</span>
              </button>
            ))}
          </div>
        )}

        {hasPath && (
          <>
            <div className="game-status">
              <span className="game-badge">{clientLabel(t, settings.gameClient)}</span>
              {exeFound === true && <span className="game-exe ok">{t('settings.game.exeFound')}</span>}
              {exeFound === false && <span className="game-exe warn">{t('settings.game.exeMissing')}</span>}
            </div>
            <div className="game-current-path" title={settings.gamePath}>
              {settings.gamePath}
            </div>
          </>
        )}

        {/* 默认联盟（限 poe2 联盟） */}
        <div className="field-row">
          <label>{t('settings.game.defaultLeague')}</label>
          <Select
            className="select"
            ariaLabel={t('settings.game.defaultLeague')}
            value={settings.defaultLeague}
            onChange={(v) => onSaveSettings({ ...settings, defaultLeague: v })}
            options={modifier.leagues.filter((l) => l.realm === 'poe2').map((l) => ({ value: l.id, label: l.text }))}
          />
        </div>
        {/* 客户端语言：玩家游戏内使用的文本语言，供汉化补丁 / 特效模块定位语言数据目录；label 用语言原生名，不走 i18n */}
        <div className="field-row">
          <label>{t('settings.game.clientLang')}</label>
          <Select
            className="select"
            ariaLabel={t('settings.game.clientLang')}
            value={settings.clientLang}
            onChange={(v) => onSaveSettings({ ...settings, clientLang: v as GameClientLang })}
            options={[
              { value: 'english', label: 'English' },
              { value: 'french', label: 'Français' },
              { value: 'german', label: 'Deutsch' },
              { value: 'spanish', label: 'Español' },
              { value: 'japanese', label: '日本語' },
              { value: 'korean', label: '한국어' },
              { value: 'portuguese', label: 'Português' },
              { value: 'russian', label: 'Русский' },
              { value: 'thai', label: 'ไทย' },
              { value: 'traditional chinese', label: '繁體中文' }
            ]}
          />
        </div>
      </div>

    </section>
  )
}

/** 卡片二「APP 设置」：界面语言 + 公告翻译器 + 后台自动同步物价（Switch）+ 同步频率小时数 */
function AppSettingsCard({
  settings,
  onSaveSettings
}: {
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  // 小时数本地输入态：失焦时钳制到 1-24 再保存（默认 3）
  const [hoursInput, setHoursInput] = useState(String(settings.priceSyncHours))
  useEffect(() => setHoursInput(String(settings.priceSyncHours)), [settings.priceSyncHours])

  const commitHours = (): void => {
    let n = Math.round(Number(hoursInput))
    if (!Number.isFinite(n)) n = 3
    n = Math.min(24, Math.max(1, n))
    setHoursInput(String(n))
    if (n !== settings.priceSyncHours) onSaveSettings({ ...settings, priceSyncHours: n })
  }

  return (
    <section className="settings-card">
      <h3>{t('settings.section.app')}</h3>
      <div className="setting-form">
        <div className="field-row">
          <label>{t('settings.lang.uiLang')}</label>
          <Select
            className="select"
            ariaLabel={t('settings.lang.uiLang')}
            value={settings.displayLang}
            onChange={(v) => onSaveSettings({ ...settings, displayLang: v as AppSettings['displayLang'] })}
            options={[
              { value: 'cn', label: '简体中文' },
              { value: 'tw', label: '繁體中文' },
              { value: 'en', label: 'English' }
            ]}
          />
        </div>
        <div className="field-row">
          <label>{t('settings.lang.translator')}</label>
          <Select
            className="select"
            ariaLabel={t('settings.lang.translator')}
            value={settings.translator}
            onChange={(v) => onSaveSettings({ ...settings, translator: v as AppSettings['translator'] })}
            options={[
              { value: 'claude', label: t('settings.translator.claude') },
              { value: 'codex', label: t('settings.translator.codex') }
            ]}
          />
        </div>
        <Switch
          checked={settings.autoSyncPrices}
          onChange={(next) => onSaveSettings({ ...settings, autoSyncPrices: next })}
          label={t('settings.prices.autoSync')}
        />
        <div className={`field-row${settings.autoSyncPrices ? '' : ' disabled'}`}>
          <label>{t('settings.app.syncHours')}</label>
          <div className="sync-hours-field">
            <input
              className="input sync-hours-input"
              type="number"
              min={1}
              max={24}
              value={hoursInput}
              disabled={!settings.autoSyncPrices}
              aria-label={t('settings.app.syncHours')}
              onChange={(e) => setHoursInput(e.target.value)}
              onBlur={commitHours}
            />
          </div>
        </div>
        {(() => {
          const pc = normalizePriceCheckConfig(settings.priceCheck)
          return (
            <>
              <Switch
                checked={pc.enabled}
                onChange={(enabled) => onSaveSettings({ ...settings, priceCheck: { ...pc, enabled } })}
                label={t('pc.hotkeyEnabled')}
              />
              <div className={`field-row${pc.enabled ? '' : ' disabled'}`}>
                <label>{t('pc.hotkeyLabel')}</label>
                <Select
                  className="select"
                  ariaLabel={t('pc.hotkeyLabel')}
                  value={pc.hotkey}
                  disabled={!pc.enabled}
                  onChange={(hotkey) => onSaveSettings({ ...settings, priceCheck: { ...pc, hotkey } })}
                  options={[
                    { value: 'Ctrl+D', label: 'Ctrl+D' },
                    { value: 'Alt+D', label: 'Alt+D' },
                    { value: 'Ctrl+Shift+D', label: 'Ctrl+Shift+D' },
                    { value: 'Alt+Q', label: 'Alt+Q' }
                  ]}
                />
              </div>
            </>
          )
        })()}
      </div>
    </section>
  )
}

/** ISO 时刻 → 相对时间文案（复用 time.* 三语键）；空/非法返回 '' */
function relativeTime(iso: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const ms = Date.now() - Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const min = Math.floor(ms / 60000)
  if (min < 1) return t('time.justNow')
  if (min < 60) return t('time.minutesAgo', { n: min })
  const hr = Math.floor(min / 60)
  if (hr < 24) return t('time.hoursAgo', { n: hr })
  return t('time.daysAgo', { n: Math.floor(hr / 24) })
}

/** 卡片三「数据同步」：逐域手动同步 + 顶部「全部同步」批量串行；同步态托管在 zustand，
 *  避免 datasync:changed 触发 <App key={dataEpoch} /> 重挂载后丢失进度或允许重复触发。 */
function DataSyncCard(): JSX.Element {
  const t = useT()
  const running = useAppStore((s) => s.syncRunning)
  const allRunning = useAppStore((s) => s.syncAllRunning)
  const syncAt = useAppStore((s) => s.syncAt)
  const errors = useAppStore((s) => s.syncErrors)
  const progress = useAppStore((s) => s.syncProgress)
  const loadSyncStatus = useAppStore((s) => s.loadSyncStatus)
  const runSyncDomain = useAppStore((s) => s.runSyncDomain)
  const runSyncAll = useAppStore((s) => s.runSyncAll)
  const manifestChecking = useAppStore((s) => s.manifestChecking)
  const manifestApplying = useAppStore((s) => s.manifestApplying)
  const manifestCheck = useAppStore((s) => s.manifestCheck)
  const manifestError = useAppStore((s) => s.manifestError)
  const checkManifest = useAppStore((s) => s.checkManifest)
  const applyManifest = useAppStore((s) => s.applyManifest)

  useEffect(() => {
    loadSyncStatus()
  }, [loadSyncStatus])

  const domains = SYNC_DOMAIN_ORDER.map((key) => ({
    key,
    label: t(`settings.sync.${key}`),
    at: syncAt[key] ?? ''
  }))

  /** 进行中域的进度文案：有 done/total 显示计数，否则回退「同步中…」。 */
  const progressText = (key: string): string => {
    const p = progress[key]
    if (p && typeof p.done === 'number' && typeof p.total === 'number' && p.total > 0) {
      return `${p.done}/${p.total}`
    }
    return t('settings.sync.syncing')
  }

  const anyBusy = running != null || allRunning || manifestApplying

  const manifestSummary = (): JSX.Element => {
    const errMsg = manifestError || errors.manifest || ''
    if (manifestApplying) return <span className="sync-progress">{progressText('manifest')}</span>
    if (manifestChecking) return <span className="sync-progress">{t('settings.sync.manifestChecking')}</span>
    if (errMsg) {
      return (
        <span className="sync-error" title={errMsg}>
          {t('settings.sync.failed')}
        </span>
      )
    }
    if (manifestCheck?.ok) {
      if (manifestCheck.hasUpdate && manifestCheck.schemaCompatible === false) {
        return <span className="sync-error">{t('settings.sync.manifestIncompatible', { v: manifestCheck.remoteSchemaVersion ?? '' })}</span>
      }
      if (manifestCheck.hasUpdate) {
        return (
          <span className="sync-progress">
            {t('settings.sync.manifestAvailable', {
              ver: manifestCheck.remoteGameVersion || manifestCheck.remoteDataRev || ''
            })}
          </span>
        )
      }
      return (
        <span>
          {t('settings.sync.manifestUpToDate', {
            ver: manifestCheck.localGameVersion || manifestCheck.localDataRev || ''
          })}
        </span>
      )
    }
    return <span>{syncAt.manifest ? `${t('settings.sync.lastLabel')} ${relativeTime(syncAt.manifest, t)}` : t('settings.sync.never')}</span>
  }

  return (
    <section className="settings-card">
      <div className="settings-card-head">
        <h3>{t('settings.section.sync')}</h3>
        <button className="btn primary" disabled={anyBusy} onClick={() => void runSyncAll()}>
          {allRunning ? t('settings.sync.allRunning') : t('settings.sync.all')}
        </button>
      </div>
      <div className="sync-list">
        {/* GitHub Manifest 整包手动热更新（含异界/物品/技能/词缀全库 + 差量新图标） */}
        <div className="sync-row">
          <span className="sync-name">{t('settings.sync.manifest')}</span>
          <span className="sync-time">{manifestSummary()}</span>
          {manifestCheck?.ok && manifestCheck.hasUpdate && manifestCheck.schemaCompatible !== false ? (
            <button className="btn primary" disabled={anyBusy} onClick={() => void applyManifest()}>
              {manifestApplying ? t('settings.sync.syncing') : t('settings.sync.manifestUpdate')}
            </button>
          ) : (
            <button className="btn ghost" disabled={anyBusy || manifestChecking} onClick={() => void checkManifest()}>
              {manifestChecking ? t('settings.sync.manifestChecking') : t('settings.sync.manifestCheck')}
            </button>
          )}
        </div>
        {domains.map((d) => (
          <div key={d.key} className="sync-row">
            <span className="sync-name">{d.label}</span>
            <span className="sync-time">
              {running === d.key ? (
                <span className="sync-progress">{progressText(d.key)}</span>
              ) : errors[d.key] ? (
                <span className="sync-error" title={errors[d.key]}>
                  {t('settings.sync.failed')}
                </span>
              ) : d.at ? (
                `${t('settings.sync.lastLabel')} ${relativeTime(d.at, t)}`
              ) : (
                t('settings.sync.never')
              )}
            </span>
            <button className="btn ghost" disabled={anyBusy} onClick={() => void runSyncDomain(d.key)}>
              {running === d.key ? t('settings.sync.syncing') : t('settings.sync.action')}
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

/** 卡片四「系统说明」：应用版本 + 数据来源 + 免责声明 */
function SystemInfoCard(): JSX.Element {
  const t = useT()
  return (
    <section className="settings-card">
      <h3>{t('settings.section.system')}</h3>
      <div className="privacy-list">
        <div className="privacy-row">
          <strong>{t('settings.system.version')}</strong>
          <span>
            {t('app.devBuild')} · v0.1.0
          </span>
        </div>
        <div className="privacy-row">
          <strong>{t('settings.system.sourcesTitle')}</strong>
          <span>{t('settings.system.sourcesDesc')}</span>
        </div>
        <div className="privacy-row">
          <strong>{t('settings.system.disclaimerTitle')}</strong>
          <span>{t('settings.system.disclaimerDesc')}</span>
        </div>
      </div>
    </section>
  )
}

/** 设置页：双列「左宽右窄」——左列主内容三卡（游戏 / 数据同步 / APP 设置），右窄栏系统说明 */
export function SettingsView({
  settings,
  onSaveSettings
}: {
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  return (
    <div className="settings-layout">
      <div className="settings-main">
        <GameCard settings={settings} onSaveSettings={onSaveSettings} />
        <DataSyncCard />
        <AppSettingsCard settings={settings} onSaveSettings={onSaveSettings} />
      </div>
      <aside className="settings-side">
        <SystemInfoCard />
      </aside>
    </div>
  )
}
