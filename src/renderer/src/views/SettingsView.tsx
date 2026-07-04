import { useEffect, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon } from '../lexicon'
import type { AppSettings, AuthStatus } from '@shared/auth'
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
            <label>{t('settings.lang.defaultLeague')}</label>
            <Select
              className="select"
              ariaLabel={t('settings.lang.defaultLeague')}
              value={settings.defaultLeague}
              onChange={(v) => onSaveSettings({ ...settings, defaultLeague: v })}
              options={lexicon.leagues.filter((l) => l.realm === 'poe2').map((l) => ({ value: l.id, label: l.text }))}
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
        </div>
      </section>

      <section className="settings-card">
        <h3>{t('settings.prices.title')}</h3>
        <p>{t('settings.prices.desc')}</p>
        <div className="setting-form">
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

      <div className="disclaimer">This product isn&apos;t affiliated with or endorsed by Grinding Gear Games in any way.</div>
    </div>
  )
}
