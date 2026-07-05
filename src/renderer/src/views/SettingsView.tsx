import { useEffect, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon } from '../lexicon'
import type { AppSettings, AuthStatus, GameClientKind, GameClientLang, GamePathCandidate } from '@shared/auth'
import { useT } from '../i18n'

/** 官方网站登录卡：网页登录抓 cookie，解锁需登录的功能（weight 词缀逻辑、更高限流配额） */
function AccountCard(): JSX.Element {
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
    <section className="settings-card">
      <h3>{t('settings.account.title')}</h3>
      <p>{t('settings.account.desc')}</p>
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
    </section>
  )
}

/** 客户端类型文案 */
function clientLabel(t: (k: string) => string, client: GameClientKind): string {
  if (client === 'steam') return t('settings.game.clientSteam')
  if (client === 'standalone') return t('settings.game.clientStandalone')
  return t('settings.game.clientUnknown')
}

/** 游戏客户端卡：安装路径 + 自动识别 Steam / 官方独立客户端（为汉化补丁 / 特效屏蔽铺路） */
function GameClientCard({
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
      <h3>{t('settings.game.title')}</h3>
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
              {exeFound === true && (
                <span className="game-exe ok">{t('settings.game.exeFound')}</span>
              )}
              {exeFound === false && (
                <span className="game-exe warn">{t('settings.game.exeMissing')}</span>
              )}
            </div>
            <div className="game-current-path" title={settings.gamePath}>
              {settings.gamePath}
            </div>
          </>
        )}

        {/* 默认联盟（原「语言与默认联盟」卡迁入，限 poe2 联盟） */}
        <div className="field-row">
          <label>{t('settings.game.defaultLeague')}</label>
          <Select
            className="select"
            ariaLabel={t('settings.game.defaultLeague')}
            value={settings.defaultLeague}
            onChange={(v) => onSaveSettings({ ...settings, defaultLeague: v })}
            options={lexicon.leagues.filter((l) => l.realm === 'poe2').map((l) => ({ value: l.id, label: l.text }))}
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
              { value: 'traditional chinese', label: '繁體中文' },
            ]}
          />
        </div>
      </div>
    </section>
  )
}

/** 设置（design-spec §5.2） */
export function SettingsView({
  settings,
  onSaveSettings
}: {
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  return (
    <div className="settings-layout">
      <AccountCard />

      <section className="settings-card">
        <h3>{t('settings.privacy.title')}</h3>
        <p>{t('settings.privacy.desc')}</p>
        <div className="privacy-list">
          <div className="privacy-row">
            <strong>{t('settings.privacy.cookieTitle')}</strong>
            <span>{t('settings.privacy.cookieDesc')}</span>
          </div>
          <div className="privacy-row">
            <strong>{t('settings.privacy.rateTitle')}</strong>
            <span>{t('settings.privacy.rateDesc')}</span>
          </div>
          <div className="privacy-row">
            <strong>{t('settings.privacy.buyTitle')}</strong>
            <span>{t('settings.privacy.buyDesc')}</span>
          </div>
        </div>
      </section>

      <section className="settings-card">
        <h3>{t('settings.lang.title')}</h3>
        <p>{t('settings.lang.desc')}</p>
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
                { value: 'en', label: 'English' },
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
                { value: 'codex', label: t('settings.translator.codex') },
              ]}
            />
          </div>
          {/* 后台自动同步物价（原独立「实时物价」卡迁入，放在公告翻译器之后） */}
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={settings.autoSyncPrices}
              onChange={(e) => onSaveSettings({ ...settings, autoSyncPrices: e.target.checked })}
            />
            <span className="toggle-label">
              <strong>{t('settings.prices.autoSync')}</strong>
              <span>{t('settings.prices.autoSyncHint')}</span>
            </span>
          </label>
        </div>
      </section>

      <GameClientCard settings={settings} onSaveSettings={onSaveSettings} />

      <div className="disclaimer">This product isn&apos;t affiliated with or endorsed by Grinding Gear Games in any way.</div>
    </div>
  )
}
