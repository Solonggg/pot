import { useEffect, useMemo } from 'react'
import { MarketView } from './views/MarketView'
import { ResultsView } from './views/ResultsView'
import { FavoritesView } from './views/FavoritesView'
import { HistoryView } from './views/HistoryView'
import { LexiconView } from './views/LexiconView'
import { PatchesView } from './views/PatchesView'
import { PricesView } from './views/PricesView'
import { PlannedView } from './views/PlannedView'
import { SettingsView } from './views/SettingsView'
import { RegexToolView } from './views/RegexToolView'
import { ModsView } from './views/ModsView'
import { CraftSimView } from './views/CraftSimView'
import { AtlasStrategyView } from './views/AtlasStrategyView'
import { PurchaseDrawer } from './components/PurchaseDrawer'
import { PotLogoMark } from './components/PotLogo'
import { Select } from './components/Select'
import { lexicon } from './lexicon'
import { applyOverrides, buildOverrideMap } from './lexicon/overrides'
import { useAppStore, type ViewKey } from './store'
import type { DisplayLang } from './lexicon/match'
import { t } from './i18n'
import './styles/market.css'
import './styles/results.css'
import './styles/lexicon.css'
import './styles/patches.css'
import './styles/prices.css'
import './styles/settings.css'
import './styles/regex-tool.css'
import './styles/mods.css'
import './styles/atlas.css'
import './styles/craftsim.css'

/** 视图标题/副标题已移至 i18n：view.<key>.title / view.<key>.subtitle */
/** 侧栏功能导航分组（组标题见 i18n nav.group.*；设置在底部独立区，不在此列） */
const NAV_GROUPS: { group: string; views: ViewKey[] }[] = [
  { group: 'trade', views: ['market', 'prices', 'history', 'favorites'] },
  { group: 'craft', views: ['mods', 'craftsim'] },
  { group: 'strategy', views: ['atlas', 'regex'] },
  { group: 'news', views: ['patches'] },
  { group: 'tools', views: ['lexicon', 'l10n', 'fx'] }
]

/** 顶部显示语言切换（新增语言在此登记 + 加对应 locale 文件即可） */
const LANGS: { id: DisplayLang; label: string }[] = [
  { id: 'cn', label: '简中' },
  { id: 'tw', label: '繁中' },
  { id: 'en', label: 'English' }
]

const NAV_ICONS: Partial<Record<ViewKey, JSX.Element>> = {
  market: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <circle cx="11" cy="11" r="6" />
      <path d="m16 16 4 4M11 8v6M8 11h6" />
    </svg>
  ),
  prices: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M3 17l5-5 4 3 6-7" />
      <path d="M21 8h-4M21 8v4M3 21h18" />
    </svg>
  ),
  history: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </svg>
  ),
  favorites: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.5l6.3-.8z" />
    </svg>
  ),
  mods: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M4 6h10M4 12h16M4 18h12" />
      <path d="M18 5l2 2-2 2" />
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
  lexicon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M4 5h6a3 3 0 0 1 3 3v12a3 3 0 0 0-3-3H4zM20 5h-4a3 3 0 0 0-3 3v12a3 3 0 0 1 3-3h4z" />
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
  settings: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" />
    </svg>
  )
}

const POE2_LEAGUES = lexicon.leagues.filter((l) => l.realm === 'poe2')

export default function App(): JSX.Element {
  const s = useAppStore()
  const { view, lang, league, result } = s

  const favoredIds = useMemo(() => new Set(s.favorites.map((f) => f.item.id)), [s.favorites])
  /** 校准叠加后的词库（搜索建议即时生效） */
  const effectiveStats = useMemo(() => applyOverrides(lexicon.stats, buildOverrideMap(s.overrides)), [s.overrides])

  useEffect(() => {
    s.init()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && view === 'market') {
        const btn = document.querySelector<HTMLButtonElement>('.search-bar .btn.primary')
        btn?.click()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view])

  return (
    <div className="app-shell">
      <header className="titlebar">
        <div className="brand-mark">
          <PotLogoMark className="brand-glyph" title="Pot logo" />
          <span className="brand-name">Pot</span>
        </div>
        <div className="title-context">
          <strong>{t(`view.${view}.title`, lang)}</strong> · {t('app.appName', lang)}
        </div>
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
      </header>

      <aside className="sidebar">
        <nav aria-label={t('app.mainNav', lang)}>
          {NAV_GROUPS.map(({ group, views }) => {
            const activeKey = view === 'results' ? 'history' : view
            return (
              <div key={group} className="nav-group">
                <div className="sidebar-label">{t(`nav.group.${group}`, lang)}</div>
                {views.map((key) => (
                  <button key={key} className={`nav-button${activeKey === key ? ' active' : ''}`} onClick={() => s.setView(key)}>
                    {NAV_ICONS[key]}
                    <span>{t(`view.${key}.title`, lang)}</span>
                  </button>
                ))}
              </div>
            )
          })}
        </nav>
        <div className="sidebar-foot">
          <button className={`nav-button${view === 'settings' ? ' active' : ''}`} onClick={() => s.setView('settings')}>
            {NAV_ICONS['settings']}
            <span>{t('view.settings.title', lang)}</span>
          </button>
          <div className="service-state">
            <i className="state-dot" />
            <span>{t('app.serviceOk', lang)}</span>
          </div>
        </div>
      </aside>

      <div className="globalbar">
        <div className="global-item">
          <div>
            <div className="global-label">{t('app.league', lang)}</div>
            <Select
              className="global-select"
              ariaLabel={t('app.league', lang)}
              value={league}
              onChange={s.setLeague}
              options={POE2_LEAGUES.map((l) => ({ value: l.id, label: l.text }))}
            />
          </div>
        </div>
        <div className="global-item grow" />
        <div className="lang-switch" aria-label={t('app.langSwitch', lang)}>
          {LANGS.map((l) => (
            <button key={l.id} className={lang === l.id ? 'active' : ''} onClick={() => s.setLang(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </div>

      <main className="main">
        <section className="view">
          <div className="view-head">
            <div className="view-head-row">
              <div>
                <h1 className="view-title">{t(`view.${view}.title`, lang)}</h1>
                {/* 始终渲染副标题行（空时占位），保证各视图 view-head 等高、菱形分隔线不跳 */}
                <div className="view-subtitle">
                  {view === 'results' && result
                    ? t('view.results.subtitleDynamic', lang, { league, total: result.total })
                    : t(`view.${view}.subtitle`, lang) || ' '}
                </div>
              </div>
            </div>
            <div className="gem-divider">
              <i />
            </div>
          </div>
          {view === 'market' && (
            <MarketView
              lang={lang}
              statRows={effectiveStats}
              onSearch={s.runSearch}
              searching={s.searching}
              prefill={s.prefill}
              result={result}
              tradeError={s.tradeError}
              favoredIds={favoredIds}
              onToggleFavorite={s.toggleFavorite}
              onBuy={s.setBuyItem}
            />
          )}
          {view === 'results' && (
            <ResultsView lang={lang} result={result} error={s.tradeError} favoredIds={favoredIds} onToggleFavorite={s.toggleFavorite} onBuy={s.setBuyItem} />
          )}
          {view === 'history' && <HistoryView entries={s.history} onApply={(e) => s.applyPrefill(e.payload)} onRemove={s.removeHistory} />}
          {view === 'favorites' && (
            <FavoritesView lang={lang} favorites={s.favorites} onRemove={s.removeFavorite} onCopyToSearch={s.copyFavoriteToSearch} />
          )}
          {view === 'prices' && <PricesView />}
          {view === 'mods' && <ModsView lang={lang} />}
          {view === 'craftsim' && <CraftSimView lang={lang} />}
          {view === 'atlas' && (
            <AtlasStrategyView lang={lang} strategies={s.strategies} onSave={s.saveStrategy} onRemove={s.removeStrategy} />
          )}
          {view === 'regex' && <RegexToolView lang={lang} />}
          {view === 'patches' && (
            <PatchesView
              patches={s.patches}
              refreshing={s.patchesRefreshing}
              onRefresh={s.refreshPatches}
              onTranslate={s.translatePatch}
              translatingId={s.translatingId}
              translateError={s.translateError}
              translator={s.settings.translator}
            />
          )}
          {view === 'settings' && <SettingsView settings={s.settings} onSaveSettings={s.saveSettings} />}
          {view === 'l10n' && <PlannedView moduleKey="l10n" />}
          {view === 'fx' && <PlannedView moduleKey="fx" />}
          {view === 'lexicon' && <LexiconView overrides={s.overrides} onSave={s.saveOverride} onRemove={s.removeOverride} />}
        </section>
        <PurchaseDrawer lang={lang} item={s.buyItem} open={!!s.buyItem} onClose={() => s.setBuyItem(null)} />
      </main>

      <footer className="statusbar">
        <span>
          <strong>{t('app.devBuild', lang)}</strong> · v0.1.0
        </span>
      </footer>
    </div>
  )
}
