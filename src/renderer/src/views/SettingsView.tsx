import { useEffect, useState } from 'react'
import { Select } from '../components/Select'
import { modifier } from '../modifier'
import { REGEX_QUICK_HOTKEY_DEFAULT, type AppSettings, type AuthStatus, type GameClientKind, type GameClientLang, type GamePathCandidate } from '@shared/auth'
import { useT } from '../i18n'

/** 金色纪律开关滑块（替代复选框）：轨道/滑块取 tokens.css 金色系 token，无饱和红绿蓝。
 *  语义按钮 role="switch"，键盘可达；受控由 checked/onChange 驱动。 */
function Switch({
  checked,
  onChange,
  label,
  hint
}: {
  checked: boolean
  onChange(next: boolean): void
  label: string
  hint?: string
}): JSX.Element {
  return (
    <div className="switch-row">
      <span className="switch-text">
        <strong>{label}</strong>
        {hint && <span>{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch${checked ? ' on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-thumb" />
      </button>
    </div>
  )
}

/** 官方网站登录块（网页登录抓 cookie，解锁需登录的功能）：并入「游戏」卡，不再独立成卡 */
function AccountLogin(): JSX.Element {
  const t = useT()
  const [status, setStatus] = useState<AuthStatus>({ loggedIn: false })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.pot.auth.status().then(setStatus)
  }, [])

  const login = async (): Promise<void> => {
    setBusy(true)
    try {
      setStatus(await window.pot.auth.login())
    } finally {
      setBusy(false)
    }
  }
  const logout = async (): Promise<void> => {
    setStatus(await window.pot.auth.logout())
  }

  return (
    <div className="settings-sub">
      <div className="settings-sub-head">
        <strong>{t('settings.account.title')}</strong>
        <span>{t('settings.account.desc')}</span>
      </div>
      <div className="account-row">
        <span className={`account-state ${status.loggedIn ? 'on' : ''}`}>
          <i className="state-dot" />
          {status.loggedIn ? t('settings.account.loggedIn') : t('settings.account.loggedOut')}
        </span>
        {status.loggedIn ? (
          <button className="btn ghost" onClick={logout}>
            {t('settings.account.logout')}
          </button>
        ) : (
          <button className="btn primary" disabled={busy} onClick={login}>
            {busy ? t('settings.account.loggingIn') : t('settings.account.login')}
          </button>
        )}
      </div>
    </div>
  )
}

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
      <p>{t('settings.game.desc')}</p>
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
        {/* 正则速取热键：Electron accelerator 文本；清空 = 禁用；保存即重注册（main 侧 reschedule） */}
        <div className="field-row">
          <label>{t('settings.game.regexHotkey')}</label>
          <input
            className="input"
            placeholder={REGEX_QUICK_HOTKEY_DEFAULT}
            defaultValue={settings.regexQuickHotkey ?? REGEX_QUICK_HOTKEY_DEFAULT}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v !== (settings.regexQuickHotkey ?? REGEX_QUICK_HOTKEY_DEFAULT)) onSaveSettings({ ...settings, regexQuickHotkey: v })
            }}
            title={t('settings.game.regexHotkeyHint')}
          />
        </div>
        <div className="field-hint">{t('settings.game.regexHotkeyHint')}</div>
      </div>

      {/* 官网市场登录整体移入本卡 */}
      <AccountLogin />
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
        {/* 后台自动同步物价：Switch 滑块（金色纪律） */}
        <Switch
          checked={settings.autoSyncPrices}
          onChange={(next) => onSaveSettings({ ...settings, autoSyncPrices: next })}
          label={t('settings.prices.autoSync')}
          hint={t('settings.prices.autoSyncHint')}
        />
        {/* 同步频率小时数（1-24，默认 3）：注入 PricesSync 的检查间隔。关闭自动同步时置灰不可编辑 */}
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
            <span className="sync-hours-hint">{t('settings.app.syncHoursHint')}</span>
          </div>
        </div>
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

/** 单域同步进度（datasync:progress 通道推送）：done/total 或阶段文案。 */
interface SyncProgress {
  phase: string
  done?: number
  total?: number
}

/** 卡片三「数据同步」：逐域手动同步 + 顶部「全部同步」批量串行；每域显示上次同步时间、进行中进度与失败提示。
 *  可同步域（全部同步串行序）：词缀词库 → 做装数据 → 技能/通货/暗金详情 → 实时物价 → 官方补丁公告。
 *  词库/做装/详情走 datasync 通道（落 userData/game.db 工作副本）；物价/补丁走各自既有通道。
 *  异界策略无网络管线，数据随 App 版本内置更新，不在此提供同步（见卡片描述）。 */
function DataSyncCard({ settings }: { settings: AppSettings }): JSX.Element {
  const t = useT()
  const [pricesAt, setPricesAt] = useState('')
  const [patchesAt, setPatchesAt] = useState('')
  // 特效分类上次同步时刻（读只读维度缓存 builtAt，无扫描开销）
  const [fxdimsAt, setFxdimsAt] = useState('')
  // datasync 三域上次同步时刻（读 datasync 状态）
  const [syncAt, setSyncAt] = useState<Record<string, string>>({})
  // 各域上次失败文案（金色纪律：警示用 --warn 暖橙，不引入红色）；成功即清空
  const [errors, setErrors] = useState<Record<string, string>>({})
  // 各域进行中进度（datasync:progress 推送；同步结束清空）
  const [progress, setProgress] = useState<Record<string, SyncProgress>>({})
  // 当前正在同步的域 key（串行，同一时刻至多一个）；批量时逐域点亮
  const [running, setRunning] = useState<string | null>(null)
  const [allRunning, setAllRunning] = useState(false)

  // 上次同步时刻：物价读持久缓存（不触发网络）；datasync 三域读 datasync 状态；补丁仅本会话内更新
  useEffect(() => {
    window.pot.prices.syncStatus().then((s) => {
      if (s.syncedAt) setPricesAt(s.syncedAt)
    })
    window.pot.datasync.status().then((st) => {
      const at: Record<string, string> = {}
      const err: Record<string, string> = {}
      for (const key of ['modifier', 'craft', 'gamedetails', 'items']) {
        const rec = st[key]
        if (rec?.lastSyncAt) at[key] = rec.lastSyncAt
        if (rec?.lastError) err[key] = rec.lastError
      }
      setSyncAt((s) => ({ ...s, ...at }))
      setErrors((e) => ({ ...e, ...err }))
    })
    // 特效分类上次同步时刻：只读维度缓存（绝不哈希、绝不扫描），取 builtAt
    window.pot.gamefiles.fxDims().then((r) => {
      if (r.builtAt) setFxdimsAt(r.builtAt)
    })
    // 订阅进度：仅记录当前进行中域的最新进度
    const off = window.pot.datasync.onProgress((ev) => {
      setProgress((p) => ({ ...p, [ev.domain]: { phase: ev.phase, done: ev.done, total: ev.total } }))
    })
    return off
  }, [])

  const syncPrices = async (): Promise<void> => {
    const r = await window.pot.prices.sync(settings.defaultLeague)
    setPricesAt(r.syncedAt)
  }
  const syncPatches = async (): Promise<void> => {
    await window.pot.patches.refresh()
    setPatchesAt(new Date().toISOString())
  }
  // datasync 域通道：run 返回 { ok, error }，失败抛错交 runOne 统一记录；成功更新该域时刻
  const syncDatasync = (key: string) => async (): Promise<void> => {
    const r = await window.pot.datasync.run(key)
    if (!r.ok) throw new Error(r.error || 'sync failed')
    setSyncAt((s) => ({ ...s, [key]: new Date().toISOString() }))
  }
  // 特效分类：主动扫描重建维度缓存（用户主动路径）；失败抛错交 runOne 统一记录，成功记 builtAt
  const syncFxDims = async (): Promise<void> => {
    const r = await window.pot.gamefiles.fxDimsSync()
    if (!r.ok) throw new Error(r.error || 'sync failed')
    setFxdimsAt(r.builtAt ?? new Date().toISOString())
  }

  // 全部同步串行序：词库 → 做装 → 详情 → 物价 → 补丁（新域插在游戏数据侧，物价/补丁殿后）
  const domains: { key: string; label: string; at: string; run: () => Promise<void> }[] = [
    { key: 'modifier', label: t('settings.sync.modifier'), at: syncAt.modifier ?? '', run: syncDatasync('modifier') },
    { key: 'craft', label: t('settings.sync.craft'), at: syncAt.craft ?? '', run: syncDatasync('craft') },
    { key: 'gamedetails', label: t('settings.sync.gamedetails'), at: syncAt.gamedetails ?? '', run: syncDatasync('gamedetails') },
    { key: 'items', label: t('settings.sync.items'), at: syncAt.items ?? '', run: syncDatasync('items') },
    { key: 'fxdims', label: t('settings.sync.fxdims'), at: fxdimsAt, run: syncFxDims },
    { key: 'prices', label: t('settings.sync.prices'), at: pricesAt, run: syncPrices },
    { key: 'patches', label: t('settings.sync.patches'), at: patchesAt, run: syncPatches }
  ]

  /** 进行中域的进度文案：有 done/total 显示计数，否则回退「同步中…」。 */
  const progressText = (key: string): string => {
    const p = progress[key]
    if (p && typeof p.done === 'number' && typeof p.total === 'number' && p.total > 0) {
      return `${p.done}/${p.total}`
    }
    return t('settings.sync.syncing')
  }

  const runOne = async (key: string, run: () => Promise<void>): Promise<void> => {
    setRunning(key)
    setProgress((p) => ({ ...p, [key]: { phase: 'start' } }))
    try {
      await run()
      setErrors((e) => ({ ...e, [key]: '' })) // 成功清除该域错误
    } catch (err) {
      // 单域失败不阻塞其它；错误不再静默，记入该域行内提示（网络波动时可重试）
      setErrors((e) => ({ ...e, [key]: err instanceof Error ? err.message : String(err) }))
    } finally {
      setRunning(null)
      setProgress((p) => ({ ...p, [key]: { phase: 'done' } }))
    }
  }

  const runAll = async (): Promise<void> => {
    setAllRunning(true)
    for (const d of domains) {
      setRunning(d.key)
      setProgress((p) => ({ ...p, [d.key]: { phase: 'start' } }))
      try {
        await d.run()
        setErrors((e) => ({ ...e, [d.key]: '' }))
      } catch (err) {
        setErrors((e) => ({ ...e, [d.key]: err instanceof Error ? err.message : String(err) }))
      }
    }
    setRunning(null)
    setAllRunning(false)
  }

  const anyBusy = running != null || allRunning

  return (
    <section className="settings-card">
      <div className="settings-card-head">
        <h3>{t('settings.section.sync')}</h3>
        <button className="btn primary" disabled={anyBusy} onClick={runAll}>
          {allRunning ? t('settings.sync.allRunning') : t('settings.sync.all')}
        </button>
      </div>
      <p>{t('settings.sync.desc')}</p>
      <div className="sync-list">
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
            <button className="btn ghost" disabled={anyBusy} onClick={() => runOne(d.key, d.run)}>
              {running === d.key ? t('settings.sync.syncing') : t('settings.sync.action')}
            </button>
          </div>
        ))}
      </div>
      <p className="sync-note">{t('settings.sync.atlasNote')}</p>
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
        <DataSyncCard settings={settings} />
        <AppSettingsCard settings={settings} onSaveSettings={onSaveSettings} />
      </div>
      <aside className="settings-side">
        <SystemInfoCard />
      </aside>
    </div>
  )
}
