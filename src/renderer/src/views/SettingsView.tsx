import { Select } from '../components/Select'
import { lexicon } from '../lexicon'
import type { AppSettings } from '@shared/auth'

/** 设置（design-spec §5.2；OAuth 账号卡已随登录功能移除——自用场景市场接口无需登录） */
export function SettingsView({
  settings,
  onSaveSettings
}: {
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  return (
    <div className="settings-layout">
      <section className="settings-card">
        <h3>数据与隐私边界</h3>
        <p>只保留实现核心市场流程所需的数据。</p>
        <div className="privacy-list">
          <div className="privacy-row">
            <strong>无账号、无登录</strong>
            <span>市场检索走与官网相同的公开接口，应用不收集、不上传任何账号信息。</span>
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
        </div>
      </section>

      <div className="disclaimer">This product isn&apos;t affiliated with or endorsed by Grinding Gear Games in any way.</div>
    </div>
  )
}
