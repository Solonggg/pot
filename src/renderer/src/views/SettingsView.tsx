import { useState } from 'react'
import { lexicon } from '../lexicon'
import type { AuthState, AppSettings } from '@shared/auth'

/** 账号与设置（design-spec §5.2） */
export function SettingsView({
  auth,
  settings,
  onLogin,
  onLogout,
  onSaveSettings,
  loggingIn
}: {
  auth: AuthState
  settings: AppSettings
  onLogin(): void
  onLogout(): void
  onSaveSettings(s: AppSettings): void
  loggingIn: boolean
}): JSX.Element {
  const [clientId, setClientId] = useState(settings.oauthClientId)

  return (
    <div className="settings-layout">
      <section className="settings-card">
        <h3>Path of Exile 账号</h3>
        <p>通过官方 OAuth 授权，不在 PoePocket 中输入密码。</p>
        <div className="account-card ornate">
          <span className="corner" />
          <div className="account-row">
            <div>
              <div className="account-name">{auth.loggedIn ? auth.accountName : '未登录'}</div>
              <div className="account-detail">
                {auth.loggedIn ? '已授权 · 档案与市场身份可用' : auth.clientConfigured ? '通过官方 OAuth 授权后显示账户摘要' : '需要先配置 OAuth 客户端'}
              </div>
            </div>
            <span className={`status-label ${auth.loggedIn ? 'online' : ''}`}>{auth.loggedIn ? '已登录' : '未连接'}</span>
          </div>
          <div className="account-row">
            <span className="account-detail">{auth.loggedIn ? '登录过期时会提示重新授权' : '授权在系统浏览器中完成'}</span>
            {auth.loggedIn ? (
              <button className="btn small" onClick={onLogout}>
                退出登录
              </button>
            ) : (
              <button className="btn small primary" disabled={!auth.clientConfigured || loggingIn} onClick={onLogin}>
                {loggingIn ? '等待授权…' : '使用 OAuth 登录'}
              </button>
            )}
          </div>
        </div>
        {!auth.clientConfigured && (
          <div style={{ marginTop: 14 }} className="setting-form">
            <div className="field-row">
              <label>OAuth Client ID</label>
              <input className="input" placeholder="向 GGG 申请后填入" value={clientId} onChange={(e) => setClientId(e.target.value)} />
            </div>
            <div className="account-detail">
              申请方式见{' '}
              <a style={{ color: 'var(--gold)' }} href="https://www.pathofexile.com/developer/docs/authorization" target="_blank" rel="noreferrer">
                官方授权文档
              </a>
              ；填入后保存即可启用登录。
            </div>
            <button className="btn small" style={{ justifySelf: 'start' }} disabled={!clientId.trim()} onClick={() => onSaveSettings({ ...settings, oauthClientId: clientId.trim() })}>
              保存
            </button>
          </div>
        )}
      </section>

      <section className="settings-card">
        <h3>数据与隐私边界</h3>
        <p>只保留实现核心市场流程所需的数据。</p>
        <div className="privacy-list">
          <div className="privacy-row">
            <strong>令牌存入系统安全存储</strong>
            <span>Electron safeStorage：Windows Credential Manager / macOS Keychain，渲染进程接触不到令牌。</span>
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
            <select className="select" value={settings.displayLang} onChange={(e) => onSaveSettings({ ...settings, displayLang: e.target.value as AppSettings['displayLang'] })}>
              <option value="cn">简体中文</option>
              <option value="tw">繁體中文</option>
              <option value="en">English</option>
            </select>
          </div>
          <div className="field-row">
            <label>默认联盟</label>
            <select className="select" value={settings.defaultLeague} onChange={(e) => onSaveSettings({ ...settings, defaultLeague: e.target.value })}>
              {lexicon.leagues.filter((l) => l.realm === 'poe2').map((l) => (
                <option key={l.id} value={l.id}>
                  {l.text}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <div className="disclaimer">This product isn&apos;t affiliated with or endorsed by Grinding Gear Games in any way.</div>
    </div>
  )
}
