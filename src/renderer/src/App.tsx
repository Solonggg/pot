import { useEffect, useMemo } from 'react'
import { MarketView } from './views/MarketView'
import { ResultsView } from './views/ResultsView'
import { FavoritesView } from './views/FavoritesView'
import { HistoryView } from './views/HistoryView'
import { LexiconView } from './views/LexiconView'
import { PatchesView } from './views/PatchesView'
import { PricesView } from './views/PricesView'
import { PlannedView, type PlannedModule } from './views/PlannedView'
import { SettingsView } from './views/SettingsView'
import { RegexToolView } from './views/RegexToolView'
import { PurchaseDrawer } from './components/PurchaseDrawer'
import { PotLogoMark } from './components/PotLogo'
import { Select } from './components/Select'
import { lexicon } from './lexicon'
import { applyOverrides, buildOverrideMap } from './lexicon/overrides'
import { useAppStore, type ViewKey } from './store'
import type { DisplayLang } from './lexicon/match'
import './styles/market.css'
import './styles/results.css'
import './styles/lexicon.css'
import './styles/patches.css'
import './styles/prices.css'
import './styles/settings.css'
import './styles/regex-tool.css'

/** 全部视图标题（含不在导航中的内部视图） */
const VIEW_META: Record<ViewKey, { title: string; subtitle: string }> = {
  market: { title: '市场搜索', subtitle: '覆盖官网全部筛选条件，支持简中 / 繁中 / English 检索' },
  results: { title: '搜索结果', subtitle: '' },
  prices: { title: '实时物价', subtitle: '通货与暗金物品行情，当前价 + 7 天趋势（数据来自 poe2scout）' },
  history: { title: '搜索历史', subtitle: '最近 50 次搜索条件，一键复制回市场搜索' },
  favorites: { title: '我的收藏', subtitle: '物品快照本地保存，价格与在售状态可能已变化' },
  regex: { title: '正则工具', subtitle: '为游戏内商店 / 市场 / 仓库搜索框生成最短高亮正则' },
  patches: { title: '官方补丁', subtitle: '官方公告与原文入口' },
  lexicon: { title: '词库工作台', subtitle: '本地多语言词缀库，你的校准不会因应用更新丢失' },
  l10n: { title: '汉化补丁', subtitle: '游戏客户端简中化（规划中）' },
  fx: { title: '特效屏蔽', subtitle: '技能与环境特效精简（规划中）' },
  settings: { title: '账号与设置', subtitle: '登录、默认偏好与本地数据边界' }
}
/** 侧栏功能导航（设置在底部独立区，不在此列） */
const NAV_VIEWS: ViewKey[] = ['market', 'prices', 'history', 'favorites', 'regex', 'patches', 'lexicon', 'l10n', 'fx']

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

/** 预留模块规划内容（汉化补丁 / 特效屏蔽） */
const PLANNED_MODULES: Record<'l10n' | 'fx', PlannedModule> = {
  l10n: {
    intro: 'PoE2 客户端仅提供英文与繁中。本模块将基于自建词库（繁中 + 你的本地校准）生成简中文本补丁，应用到游戏客户端。',
    features: [
      '自动定位游戏安装目录，备份原始文本资源',
      '基于词库 OpenCC 直译 + 词库工作台校准生成简中文本',
      '游戏版本更新后检测失效并一键重新生成',
      '一键还原官方原始文件'
    ],
    risk: '修改游戏文件不在 GGG 官方支持范围内，存在账号风险；功能开放前会明确知情确认，且默认不启用。'
  },
  fx: {
    intro: '高频刷图场景下技能与环境特效过载，影响能见度与帧率。本模块将提供特效精简与屏蔽方案。',
    features: [
      '按分类开关：地面特效 / 技能粒子 / 环境光效 / 尸体残留',
      '社区验证的预设方案（能见度优先 / 性能优先）',
      '一键还原官方原始文件',
      '游戏版本更新后自动检测失效'
    ],
    risk: '修改游戏文件不在 GGG 官方支持范围内，存在账号风险；功能开放前会明确知情确认，且默认不启用。'
  }
}

export default function App(): JSX.Element {
  const s = useAppStore()
  const { view, lang, league, result } = s
  const current = VIEW_META[view]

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
          <strong>{current.title}</strong> · Path of Exile 2 工具
        </div>
        <div className="window-actions" aria-label="窗口控制">
          <button aria-label="最小化" onClick={() => window.pot.window.action('minimize')}>
            —
          </button>
          <button aria-label="最大化" onClick={() => window.pot.window.action('maximize')}>
            □
          </button>
          <button className="close" aria-label="关闭" onClick={() => window.pot.window.action('close')}>
            ×
          </button>
        </div>
      </header>

      <aside className="sidebar">
        <div className="sidebar-label">工作区</div>
        <nav aria-label="主导航">
          {NAV_VIEWS.map((key) => {
            const activeKey = view === 'results' ? 'history' : view
            return (
              <button key={key} className={`nav-button${activeKey === key ? ' active' : ''}`} onClick={() => s.setView(key)}>
                {NAV_ICONS[key]}
                <span>{VIEW_META[key].title}</span>
              </button>
            )
          })}
        </nav>
        <div className="sidebar-foot">
          <button className={`nav-button${view === 'settings' ? ' active' : ''}`} onClick={() => s.setView('settings')}>
            {NAV_ICONS['settings']}
            <span>账号与设置</span>
          </button>
          <div className="service-state">
            <i className="state-dot" />
            <span>官方市场服务正常</span>
          </div>
        </div>
      </aside>

      <div className="globalbar">
        <div className="global-item">
          <div>
            <div className="global-label">联盟</div>
            <Select
              className="global-select"
              ariaLabel="联盟"
              value={league}
              onChange={s.setLeague}
              options={POE2_LEAGUES.map((l) => ({ value: l.id, label: l.text }))}
            />
          </div>
        </div>
        <div className="global-item grow" />
        <div className="lang-switch" aria-label="显示语言">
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
                <h1 className="view-title">{current.title}</h1>
                {/* 始终渲染副标题行（空时占位），保证各视图 view-head 等高、菱形分隔线不跳 */}
                <div className="view-subtitle">
                  {view === 'results' && result ? `${league}（${result.total} 条结果）` : current.subtitle || ' '}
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
          {view === 'l10n' && <PlannedView module={PLANNED_MODULES.l10n} />}
          {view === 'fx' && <PlannedView module={PLANNED_MODULES.fx} />}
          {view === 'lexicon' && <LexiconView overrides={s.overrides} onSave={s.saveOverride} onRemove={s.removeOverride} />}
        </section>
        <PurchaseDrawer lang={lang} item={s.buyItem} open={!!s.buyItem} onClose={() => s.setBuyItem(null)} />
      </main>

      <footer className="statusbar">
        <span>
          <strong>开发版</strong> · v0.1.0
        </span>
      </footer>
    </div>
  )
}
