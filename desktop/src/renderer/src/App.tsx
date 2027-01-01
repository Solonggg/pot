import { useEffect, useMemo, useState } from 'react'
import { PatchesView } from './views/PatchesView'
import { PricesView } from './views/PricesView'
import { BuildsView } from './views/BuildsView'
import { L10nView } from './views/L10nView'
import { FxView } from './views/FxView'
import { SettingsView } from './views/SettingsView'
import { RegexToolView } from './views/RegexToolView'
import { ModsView } from './views/ModsView'
import { SkillsView } from './views/SkillsView'
import { ItemsView } from './views/ItemsView'
import { CraftSimView } from './views/CraftSimView'
import { AtlasMarksView } from './views/AtlasMarksView'
import { FilterView } from './views/FilterView'
import { Select } from './components/Select'
import { computePatchPending, SidebarPatchDock } from './components/SidebarPatchDock'
import { modifier } from './modifier'
import { useAppStore, type ViewKey } from './store'
import type { DisplayLang } from './modifier/match'
import { t } from './i18n'
import './styles/controls.css'
import './styles/pager.css'
import './styles/patches.css'
import './styles/prices.css'
import './styles/price-check.css'
import './styles/builds.css'
import './styles/skills.css'
import './styles/items.css'
import './styles/settings.css'
import './styles/regex-tool.css'
import './styles/mods.css'
import './styles/atlas.css'
import './styles/filter.css'
import './styles/craftsim.css'
import './styles/gamefiles.css'
import './components/poe-tooltip/poe-tooltip.css'

/** 视图标题移至 i18n：view.<key>.title（侧栏导航用）；副标题与视图头已于 2026-07-05 移除 */
/** 侧栏功能导航分组（组标题见 i18n nav.group.*；设置在底部独立区，不在此列）
 *  组序：工具（物价/做装/正则/异界/补丁/特效）→ 数据库（官方数据查询入口） */
const NAV_GROUPS: { group: string; views: ViewKey[] }[] = [
  // 工具（2026-09-27 交易、终局并入）：先看价、挑 BD、做装、生成搜索串，再到改游戏文件的页（过滤器 → 异界 → 补丁 → 特效）
  { group: 'tools', views: ['prices', 'builds', 'craftsim', 'regex', 'filter', 'atlas', 'l10n', 'fx'] },
  // 数据库：官方数据查询入口（词缀 / 技能 / 官方补丁，后续装备等亦归入此组）
  { group: 'database', views: ['mods', 'skills', 'items', 'patches'] }
]

/** 顶部显示语言切换（新增语言在此登记 + 加对应 locale 文件即可） */
const LANGS: { id: DisplayLang; label: string }[] = [
  { id: 'tw', label: '繁體中文' },
  { id: 'cn', label: '简体中文' },
  { id: 'en', label: 'English' }
]

const NAV_ICONS: Partial<Record<ViewKey, JSX.Element>> = {
  prices: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M3 17l5-5 4 3 6-7" />
      <path d="M21 8h-4M21 8v4M3 21h18" />
    </svg>
  ),
  builds: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M4.5 4.5 17 17M13.8 18.2l4.4-4.4M16.2 16.2l3.3 3.3" />
      <path d="M19.5 4.5 7 17M5.8 13.8l4.4 4.4M7.8 16.2l-3.3 3.3" />
    </svg>
  ),
  mods: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M4 6h10M4 12h16M4 18h12" />
      <path d="M18 5l2 2-2 2" />
    </svg>
  ),
  skills: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M7 3h10l4 6-9 12L3 9z" />
      <path d="M3 9h18M7 3l5 6 5-6M12 9v12" />
    </svg>
  ),
  items: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
      <path d="M3 8l9 5 9-5M12 13v8" />
    </svg>
  ),
  craftsim: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M14 3l7 7-4 4-7-7zM10 7 4 13v4h4l6-6" />
      <path d="m5 19 2 2" />
    </svg>
  ),
  atlas: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" />
      <path d="M3.5 9h17M3.5 15h17M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18" />
    </svg>
  ),
  regex: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M16 3v6m-2.6-4.5 5.2 3m0-3-5.2 3M5 17h.01M9 21h10" />
      <circle cx="6" cy="18" r="2.4" />
    </svg>
  ),
  patches: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M6 3h9l3 3v15H6z" />
      <path d="M9 10h6M9 14h6M9 18h4" />
    </svg>
  ),
  l10n: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M4 5h7M7.5 3v2c0 4-1.8 7.5-4.5 9.5M5.5 9c1.4 2.6 3.8 4.6 6.5 5.5M13 19l4-9 4 9m-7-2.5h6" />
    </svg>
  ),
  fx: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
      <path d="M4 4 20 20" />
    </svg>
  ),
  filter: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M3 5h18l-7 8v6l-4 2v-8z" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" />
    </svg>
  )
}

export default function App(): JSX.Element {
  const view = useAppStore((s) => s.view)
  const lang = useAppStore((s) => s.lang)
  const league = useAppStore((s) => s.league)
  const setView = useAppStore((s) => s.setView)
  const setLeague = useAppStore((s) => s.setLeague)
  const setLang = useAppStore((s) => s.setLang)
  const init = useAppStore((s) => s.init)
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const patches = useAppStore((s) => s.patches)
  const patchesLoaded = useAppStore((s) => s.patchesLoaded)
  const patchesRefreshing = useAppStore((s) => s.patchesRefreshing)
  const refreshPatches = useAppStore((s) => s.refreshPatches)
  const translatePatch = useAppStore((s) => s.translatePatch)
  const translatingId = useAppStore((s) => s.translatingId)
  const translateError = useAppStore((s) => s.translateError)
  const patchStatus = useAppStore((s) => s.patchStatus)

  const patchPending = useMemo(
    () => computePatchPending(settings, patchStatus?.state === 'patched'),
    [settings, patchStatus?.state]
  )

  // 联盟下拉选项：联盟同步换库后整树重挂载，useMemo([]) 随新实例重新求值（模块级常量会锁死旧清单）
  const poe2Leagues = useMemo(() => modifier.leagues.filter((l) => l.realm === 'poe2'), [])
  const isMac = window.pot?.platform === 'darwin'

  // 懒挂载保活：首次访问才挂载，切走后保留 DOM 与内部状态（hidden 隐藏），杜绝切换热门 Build / 做装工坊时重建卡顿
  const [visited, setVisited] = useState<ViewKey[]>(() => [view])
  const mountedViews = useMemo(
    () => (visited.includes(view) ? visited : [...visited, view]),
    [visited, view]
  )
  useEffect(() => {
    setVisited((prev) => (prev.includes(view) ? prev : [...prev, view]))
  }, [view])

  useEffect(() => {
    init()
  }, [init])

  const renderView = (key: ViewKey): JSX.Element => {
    switch (key) {
      case 'prices':
        return <PricesView />
      case 'builds':
        return <BuildsView lang={lang} />
      case 'mods':
        return <ModsView lang={lang} />
      case 'skills':
        return <SkillsView />
      case 'items':
        return <ItemsView />
      case 'craftsim':
        return <CraftSimView lang={lang} initialTab="radar" />
      case 'filter':
        return <FilterView />
      case 'atlas':
        return <AtlasMarksView lang={lang} settings={settings} onSaveSettings={saveSettings} />
      case 'regex':
        return <RegexToolView lang={lang} />
      case 'patches':
        return (
          <PatchesView
            patches={patches}
            loaded={patchesLoaded}
            refreshing={patchesRefreshing}
            onRefresh={refreshPatches}
            onTranslate={translatePatch}
            translatingId={translatingId}
            translateError={translateError}
          />
        )
      case 'settings':
        return <SettingsView settings={settings} onSaveSettings={saveSettings} />
      case 'l10n':
        return <L10nView settings={settings} onSaveSettings={saveSettings} />
      case 'fx':
        return <FxView settings={settings} onSaveSettings={saveSettings} />
    }
  }

  return (
    <div className="app-shell">
      <header className="titlebar">
        <div className="brand-mark">
          <span className="brand-name">Pot</span>
        </div>
        {/* 联盟选择：原全局栏迁入标题栏，无「联盟」标签文字 */}
        <div className="titlebar-league">
          <Select
            ariaLabel={t('app.league', lang)}
            value={league}
            onChange={setLeague}
            options={poe2Leagues.map((l) => ({ value: l.id, label: l.text }))}
          />
        </div>
        {/* 弹性空白同时承担窗口拖拽区，把语言切换推向右侧 */}
        <div className="titlebar-spacer" />
        {/* 语言切换：与联盟选择同款下拉，位于窗口控制钮左侧；选项用各自语言书写，切错语言也能认出来 */}
        <div className="titlebar-lang">
          <Select
            ariaLabel={t('app.langSwitch', lang)}
            value={lang}
            onChange={(v) => setLang(v as DisplayLang)}
            options={LANGS.map((l) => ({ value: l.id, label: l.label }))}
          />
        </div>
        {/* macOS 原生左上角红绿灯已承担窗口控制，仅在非 macOS 渲染右上角窗口钮 */}
        {!isMac && (
          <div className="window-actions" aria-label={t('app.windowControls', lang)}>
            <button aria-label={t('app.min', lang)} onClick={() => window.pot.window.action('minimize')}>
              —
            </button>
            <button aria-label={t('app.max', lang)} onClick={() => window.pot.window.action('maximize')}>
              □
            </button>
            <button className="close" aria-label={t('app.close', lang)} onClick={() => window.pot.window.action('close')}>
              ×
            </button>
          </div>
        )}
      </header>

      <aside className="sidebar">
        <nav aria-label={t('app.mainNav', lang)}>
          {NAV_GROUPS.map(({ group, views }) => {
            return (
              <div key={group} className="nav-group">
                <div className="sidebar-label">{t(`nav.group.${group}`, lang)}</div>
                {views.map((key) => {
                  const hasDot =
                    (key === 'atlas' && patchPending.navDot.atlas) ||
                    (key === 'l10n' && patchPending.navDot.l10n) ||
                    (key === 'fx' && patchPending.navDot.fx)
                  return (
                    <button key={key} className={`nav-button${view === key ? ' active' : ''}`} onClick={() => setView(key)}>
                      {NAV_ICONS[key]}
                      <span>{t(`view.${key}.title`, lang)}</span>
                      {hasDot && <i className="nav-pending-dot" aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </nav>
        <div className="sidebar-foot">
          <SidebarPatchDock pending={patchPending} />
          <button className={`nav-button${view === 'settings' ? ' active' : ''}`} onClick={() => setView('settings')}>
            {NAV_ICONS['settings']}
            <span>{t('view.settings.title', lang)}</span>
          </button>
        </div>
      </aside>

      <main className="main">
        {mountedViews.map((key) => {
          const active = view === key
          return (
            <section
              key={key}
              className="view"
              hidden={!active}
              aria-hidden={!active || undefined}
              data-view={key}
            >
              {renderView(key)}
            </section>
          )
        })}
      </main>
    </div>
  )
}
