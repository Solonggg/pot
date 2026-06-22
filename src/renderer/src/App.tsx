import { useEffect, useMemo, useState } from 'react'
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
import { Select } from './components/Select'
import { lexicon } from './lexicon'
import { applyOverrides, buildOverrideMap } from './lexicon/overrides'
import type { DisplayLang } from './lexicon/match'
import { hasCjkText } from '@shared/trade'
import type { SearchPayload, SearchResult, TradeError, TradeItem } from '@shared/trade'
import type { FavoriteEntry } from '@shared/favorites'
import type { LexiconOverride } from '@shared/lexicon'
import type { PatchEntry } from '@shared/patches'
import type { AppSettings } from '@shared/auth'
import type { HistoryEntry } from '@shared/history'
import { buildItemQuery, tradeItemToParsed, type LexStatRow } from '@shared/parser/to-query'
import './styles/market.css'
import './styles/results.css'
import './styles/lexicon.css'
import './styles/patches.css'
import './styles/prices.css'
import './styles/settings.css'
import './styles/regex-tool.css'

type ViewKey = 'market' | 'results' | 'prices' | 'history' | 'favorites' | 'regex' | 'patches' | 'lexicon' | 'l10n' | 'fx' | 'settings'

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

/** 初始视图：支持 ?view= 参数（开发静默截图模式用） */
const initialView = ((): ViewKey => {
  const v = new URLSearchParams(window.location.search).get('view') as ViewKey | null
  return v && v in VIEW_META ? v : 'market'
})()

export default function App(): JSX.Element {
  const [view, setView] = useState<ViewKey>(initialView)
  const [lang] = useState<DisplayLang>('cn')
  const [league, setLeague] = useState(POE2_LEAGUES[0]?.id ?? 'Standard')
  const [searching, setSearching] = useState(false)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [tradeError, setTradeError] = useState<TradeError | null>(null)
  const [favorites, setFavorites] = useState<FavoriteEntry[]>([])
  const [overrides, setOverrides] = useState<LexiconOverride[]>([])
  const [patches, setPatches] = useState<PatchEntry[]>([])
  const [patchesRefreshing, setPatchesRefreshing] = useState(false)
  const [settings, setSettings] = useState<AppSettings>({ defaultLeague: '', displayLang: 'cn' })
  const [buyItem, setBuyItem] = useState<TradeItem | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [prefill, setPrefill] = useState<{ payload: SearchPayload; nonce: number } | null>(null)
  const current = VIEW_META[view]

  const favoredIds = useMemo(() => new Set(favorites.map((f) => f.item.id)), [favorites])
  /** 校准叠加后的词库（搜索建议即时生效） */
  const effectiveStats = useMemo(() => applyOverrides(lexicon.stats, buildOverrideMap(overrides)), [overrides])

  useEffect(() => {
    window.pocket.favorites.list().then(setFavorites)
    window.pocket.lexicon.listOverrides().then(setOverrides)
    window.pocket.patches.list().then(setPatches)
    window.pocket.settings.get().then(setSettings)
    window.pocket.history.list().then(setHistory)
    // macOS 红绿灯避让
    if (window.pocket.platform === 'darwin') document.body.classList.add('darwin')
    // 截图模式自动搜索：真实默认查询（在线弓类，价格升序）；防 StrictMode 双调
    if (new URLSearchParams(window.location.search).get('autosearch') === '1' && !(window as { __auto?: boolean }).__auto) {
      ;(window as { __auto?: boolean }).__auto = true
      runSearch({
        query: {
          status: { option: 'online' },
          stats: [{ type: 'and', filters: [] }],
          filters: { type_filters: { filters: { category: { option: 'weapon.bow' } } } }
        },
        sort: { price: 'asc' }
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 历史/收藏一键复制到市场搜索 */
  const applyPrefill = (payload: SearchPayload): void => {
    setPrefill({ payload, nonce: Date.now() })
    setView('market')
  }

  const toggleFavorite = async (item: TradeItem): Promise<void> => {
    const existed = favorites.find((f) => f.item.id === item.id)
    if (existed) {
      await window.pocket.favorites.remove(existed.id)
      setFavorites((s) => s.filter((f) => f.id !== existed.id))
    } else {
      const entry = await window.pocket.favorites.add(item, league)
      setFavorites((s) => [entry, ...s])
    }
  }

  const runSearch = async (payload: SearchPayload, summary?: string): Promise<void> => {
    // 入口拦截：官方 .com 接口的物品名/基底只认英文，中文直传必 400（且浪费配额）
    const q = payload.query as { name?: string; type?: string }
    const cjkField = [q.name, q.type].find((s) => s && hasCjkText(s))
    if (cjkField) {
      setTradeError({
        code: 'HTTP',
        message: `官方市场接口的物品名/基底类型仅支持英文（如 Composite Bow），"${cjkField}"无法检索。中文条件请改用词缀输入（支持简中/繁中）。`
      })
      setView('results')
      return
    }
    setSearching(true)
    setTradeError(null)
    try {
      const res = await window.pocket.trade.search(league, payload)
      setResult(res)
      setView('results')
      if (summary) {
        const entry = await window.pocket.history.add({ league, payload, summary })
        setHistory((s) => [entry, ...s.filter((e) => e.id !== entry.id && JSON.stringify(e.payload) !== JSON.stringify(payload))].slice(0, 50))
      }
    } catch (err) {
      // main 侧以 TRADE_ERR:{json} 形式抛出结构化 TradeError
      const msg = (err as Error).message ?? ''
      const idx = msg.indexOf('TRADE_ERR:')
      let parsed: TradeError
      try {
        parsed = idx >= 0 ? (JSON.parse(msg.slice(idx + 'TRADE_ERR:'.length)) as TradeError) : { code: 'NETWORK', message: msg || '未知错误' }
      } catch {
        parsed = { code: 'NETWORK', message: msg || '未知错误' }
      }
      setTradeError(parsed)
      setView('results')
    } finally {
      setSearching(false)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && view === 'market') {
        const btn = document.querySelector<HTMLButtonElement>('.summary-actions .btn.primary')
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
          <svg className="brand-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z" />
            <path d="m8 10 4-2 4 2-4 2zM12 12v5" />
          </svg>
          <span className="brand-name">PoePocket</span>
        </div>
        <div className="title-context">
          <strong>{current.title}</strong> · Path of Exile 2 桌面口袋工具
        </div>
        <div className="window-actions" aria-label="窗口控制">
          <button aria-label="最小化" onClick={() => window.pocket.window.action('minimize')}>
            —
          </button>
          <button aria-label="最大化" onClick={() => window.pocket.window.action('maximize')}>
            □
          </button>
          <button className="close" aria-label="关闭" onClick={() => window.pocket.window.action('close')}>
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
              <button key={key} className={`nav-button${activeKey === key ? ' active' : ''}`} onClick={() => setView(key)}>
                {NAV_ICONS[key]}
                <span>{VIEW_META[key].title}</span>
              </button>
            )
          })}
        </nav>
        <div className="sidebar-foot">
          <button className={`nav-button${view === 'settings' ? ' active' : ''}`} onClick={() => setView('settings')}>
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
              onChange={setLeague}
              options={POE2_LEAGUES.map((l) => ({ value: l.id, label: l.text }))}
            />
          </div>
        </div>
        <div className="global-item grow" />
        <div className="lang-switch" aria-label="显示语言">
          <button className="active">简中</button>
          <button>繁中</button>
          <button>English</button>
        </div>
      </div>

      <main className="main">
        <section className="view">
          <div className="view-head">
            <div className="view-head-row">
              <div>
                <h1 className="view-title">{current.title}</h1>
                {view === 'results' && result ? (
                  <div className="view-subtitle">
                    {league}（{result.total} 条结果）
                  </div>
                ) : (
                  current.subtitle && <div className="view-subtitle">{current.subtitle}</div>
                )}
              </div>
            </div>
            <div className="gem-divider">
              <i />
            </div>
          </div>
          {view === 'market' && <MarketView lang={lang} statRows={effectiveStats} onSearch={runSearch} searching={searching} prefill={prefill} />}
          {view === 'results' && (
            <ResultsView lang={lang} result={result} error={tradeError} favoredIds={favoredIds} onToggleFavorite={toggleFavorite} onBuy={setBuyItem} />
          )}
          {view === 'history' && (
            <HistoryView
              entries={history}
              onApply={(e) => applyPrefill(e.payload)}
              onRemove={async (id) => {
                await window.pocket.history.remove(id)
                setHistory((s) => s.filter((e) => e.id !== id))
              }}
            />
          )}
          {view === 'favorites' && (
            <FavoritesView
              lang={lang}
              favorites={favorites}
              onRemove={async (id) => {
                await window.pocket.favorites.remove(id)
                setFavorites((s) => s.filter((f) => f.id !== id))
              }}
              onCopyToSearch={(item) => {
                const q = buildItemQuery(tradeItemToParsed(item), lexicon.stats as unknown as LexStatRow[])
                applyPrefill(q.payload)
              }}
            />
          )}
          {view === 'prices' && <PricesView />}
          {view === 'regex' && <RegexToolView lang={lang} />}
          {view === 'patches' && (
            <PatchesView
              patches={patches}
              refreshing={patchesRefreshing}
              onRefresh={async () => {
                setPatchesRefreshing(true)
                try {
                  const res = await window.pocket.patches.refresh()
                  setPatches(res.patches)
                } finally {
                  setPatchesRefreshing(false)
                }
              }}
            />
          )}
          {view === 'settings' && (
            <SettingsView
              settings={settings}
              onSaveSettings={async (next) => {
                const saved = await window.pocket.settings.save(next)
                setSettings(saved)
                if (saved.defaultLeague) setLeague(saved.defaultLeague)
              }}
            />
          )}
          {view === 'l10n' && <PlannedView module={PLANNED_MODULES.l10n} />}
          {view === 'fx' && <PlannedView module={PLANNED_MODULES.fx} />}
          {view === 'lexicon' && (
            <LexiconView
              overrides={overrides}
              onSave={async (entry) => {
                await window.pocket.lexicon.saveOverride(entry)
                setOverrides((s) => {
                  const rest = s.filter((o) => !(o.statId === entry.statId && o.textEn === entry.textEn))
                  return [...rest, entry]
                })
              }}
              onRemove={async (statId, textEn) => {
                await window.pocket.lexicon.removeOverride(statId, textEn)
                setOverrides((s) => s.filter((o) => !(o.statId === statId && o.textEn === textEn)))
              }}
            />
          )}
        </section>
        <PurchaseDrawer lang={lang} item={buyItem} open={!!buyItem} onClose={() => setBuyItem(null)} />
      </main>

      <footer className="statusbar">
        <span>
          <strong>开发版</strong> · v0.1.0
        </span>
      </footer>
    </div>
  )
}
