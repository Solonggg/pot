import { useEffect, useState } from 'react'
import { ItemCard } from './components/ItemCard'
import { ResultRow } from './views/ResultsView'
import type { SearchResult, TradeError } from '@shared/trade'
import { t } from './i18n'
import { useAppStore } from './store'

interface OverlayState {
  phase: 'reading' | 'no-item' | 'searching' | 'done' | 'error'
  item?: { name: string | null; baseType: string | null; rarity: string }
  matched?: number
  total?: number
  unmatched?: string[]
  result?: SearchResult
  league?: string
  error?: TradeError
}

/** Overlay 查价浮层：摘要条 + tooltip 结果卡 + 价格梯队，见 doc/standards/ui-design.md */
export function OverlayRoot(): JSX.Element {
  const lang = useAppStore((s) => s.lang)
  const [state, setState] = useState<OverlayState>({ phase: 'reading' })
  const [activeIdx, setActiveIdx] = useState(0)

  useEffect(() => {
    document.body.classList.add('no-grain', 'overlay-mode') // 游戏内 GPU 敏感：禁噪点 + 透明背景
    // overlay 是独立窗口，store 默认简中；同步用户的显示语言偏好（settings 不可用则保持简中）
    window.pot.settings?.get?.().then((cfg) => cfg?.displayLang && useAppStore.setState({ lang: cfg.displayLang }))
    const offState = window.pot.overlay.onState((s) => {
      // 阶段消息增量合并（done 不携带 item 摘要，保留 searching 阶段的）
      setState((prev) => ({ ...prev, ...(s as OverlayState) }))
      setActiveIdx(0)
    })
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') window.pot.overlay.hide()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      offState()
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const items = state.result?.items ?? []
  const active = items[Math.min(activeIdx, Math.max(items.length - 1, 0))]

  return (
    <div className="overlay-shell">
      <div className="overlay-bar">
        <span className={`overlay-item-name ${state.item?.rarity ?? ''}`}>
          {state.item ? (state.item.name || state.item.baseType) : t('overlay.title', lang)}
        </span>
        {state.phase === 'done' && state.matched != null && (
          <span className="overlay-match">{t('overlay.match', lang, { matched: state.matched, total: state.total ?? 0 })}</span>
        )}
        <button className="icon-btn" aria-label={t('purchase.close', lang)} onClick={() => window.pot.overlay.hide()}>
          ×
        </button>
      </div>

      {state.phase === 'reading' && <div className="overlay-note">{t('overlay.reading', lang)}</div>}
      {state.phase === 'no-item' && <div className="overlay-note">{t('overlay.noItem', lang)}</div>}
      {state.phase === 'searching' && (
        <div className="overlay-note">{t('overlay.searching', lang, { matched: state.matched ?? 0, total: state.total ?? 0 })}</div>
      )}
      {state.phase === 'error' && (
        <div className="overlay-note warn">
          {state.error?.message ?? t('overlay.queryFail', lang)}
          {state.error?.waitMs ? t('overlay.retryAfter', lang, { sec: Math.ceil(state.error.waitMs / 1000) }) : ''}
        </div>
      )}

      {state.phase === 'done' && active && (
        <>
          <div className="overlay-card-wrap">
            <ItemCard lang={lang} item={active} favored={false} onToggleFavorite={() => {}} />
          </div>
          <div className="overlay-ladder">
            {items.slice(0, 5).map((it, i) => (
              <ResultRow key={it.id} lang={lang} item={it} active={i === activeIdx} onClick={() => setActiveIdx(i)} />
            ))}
          </div>
          <div className="overlay-foot">
            {t('overlay.cardFoot', lang, { league: state.league ?? '', total: state.result!.total })}
            {state.result!.fromCache ? t('results.cached', lang) : ''}
          </div>
        </>
      )}
      {state.phase === 'done' && !active && <div className="overlay-note">{t('overlay.noMatch', lang)}</div>}
    </div>
  )
}
