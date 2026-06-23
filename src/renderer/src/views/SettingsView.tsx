import { useEffect, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon } from '../lexicon'
import type { AppSettings, AuthStatus } from '@shared/auth'

/** 官方网站登录卡：网页登录抓 cookie，解锁需登录的功能（weight 词缀逻辑、更高限流配额） */
function AccountCard(): JSX.Element {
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
      <h3>官方网站登录（可选）</h3>
      <p>登录解锁需账号的功能：weight 加权词缀逻辑、更高的市场请求配额。登录在官方页面手动完成，仅会话 cookie 存本地。</p>
      <div className="account-row">
        <span className={`account-state ${status.loggedIn ? 'on' : ''}`}>
          <i className="state-dot" />
          {status.loggedIn ? '已登录（使用你的账号 cookie）' : '未登录'}
        </span>
        {status.loggedIn ? (
          <button className="btn ghost" onClick={logout}>
            退出登录
          </button>
        ) : (
          <button className="btn primary" disabled={busy} onClick={login}>
            {busy ? '登录窗已打开…' : '网页登录'}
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
  return (
    <div className="settings-layout">
      <AccountCard />

      <section className="settings-card">
        <h3>数据与隐私边界</h3>
        <p>只保留实现核心市场流程所需的数据。</p>
        <div className="privacy-list">
          <div className="privacy-row">
            <strong>登录可选，cookie 仅存本地</strong>
            <span>默认走与官网相同的公开接口；如登录，仅会话 cookie 存于本地用于注入请求，不上传任何账号信息。</span>
          </div>
          <div className="privacy-row">
            <strong>市场请求遵循官方限频</strong>
            <span>冷却期间保留当前结果，不进行并发突发请求。</span>
          </div>
          <div className="privacy-row">
            <strong>购买在游戏内完成</strong>
            <span>应用不扣款、不确认交易，也不自动操作游戏角色。</span>
          </div>
        </div>
      </section>

      <section className="settings-card">
        <h3>语言与默认联盟</h3>
        <p>设置会保存到本地用户配置。</p>
        <div className="setting-form">
          <div className="field-row">
            <label>界面语言</label>
            <Select
              className="select"
              ariaLabel="界面语言"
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
            <label>默认联盟</label>
            <Select
              className="select"
              ariaLabel="默认联盟"
              value={settings.defaultLeague}
              onChange={(v) => onSaveSettings({ ...settings, defaultLeague: v })}
              options={lexicon.leagues.filter((l) => l.realm === 'poe2').map((l) => ({ value: l.id, label: l.text }))}
            />
          </div>
          <div className="field-row">
            <label>公告翻译器</label>
            <Select
              className="select"
              ariaLabel="公告翻译器"
              value={settings.translator}
              onChange={(v) => onSaveSettings({ ...settings, translator: v as AppSettings['translator'] })}
              options={[
                { value: 'claude', label: '本地 claude CLI' },
                { value: 'codex', label: '本地 codex CLI' },
              ]}
            />
          </div>
        </div>
      </section>

      <div className="disclaimer">This product isn&apos;t affiliated with or endorsed by Grinding Gear Games in any way.</div>
    </div>
  )
}
