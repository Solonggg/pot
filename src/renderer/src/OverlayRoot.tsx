import { useEffect, useState } from 'react'
import { ItemCard } from './components/ItemCard'
import { ResultRow } from './views/ResultsView'
import type { SearchResult, TradeError } from '@shared/trade'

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

/** Overlay 查价浮层（design-spec §9.2）：摘要条 + tooltip 结果卡 + 价格梯队 */
export function OverlayRoot(): JSX.Element {
  const [state, setState] = useState<OverlayState>({ phase: 'reading' })
  const [activeIdx, setActiveIdx] = useState(0)

  useEffect(() => {
    document.body.classList.add('no-grain', 'overlay-mode') // 游戏内 GPU 敏感：禁噪点 + 透明背景
    window.pocket.overlay.onState((s) => {
      // 阶段消息增量合并（done 不携带 item 摘要，保留 searching 阶段的）
      setState((prev) => ({ ...prev, ...(s as OverlayState) }))
      setActiveIdx(0)
    })
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') window.pocket.overlay.hide()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const items = state.result?.items ?? []
  const active = items[Math.min(activeIdx, Math.max(items.length - 1, 0))]

  return (
    <div className="overlay-shell">
      <div className="overlay-bar">
        <span className={`overlay-item-name ${state.item?.rarity ?? ''}`}>
          {state.item ? (state.item.name || state.item.baseType) : '查价'}
        </span>
        {state.phase === 'done' && state.matched != null && (
          <span className="overlay-match">
            词缀 {state.matched}/{state.total}
          </span>
        )}
        <button className="icon-btn" aria-label="关闭" onClick={() => window.pocket.overlay.hide()}>
          ×
        </button>
      </div>

      {state.phase === 'reading' && <div className="overlay-note">正在读取物品…</div>}
      {state.phase === 'no-item' && <div className="overlay-note">未识别到物品。请在游戏内将鼠标悬停物品后按快捷键。</div>}
      {state.phase === 'searching' && <div className="overlay-note">正在查询市场（{state.matched}/{state.total} 条词缀已匹配）…</div>}
      {state.phase === 'error' && (
        <div className="overlay-note warn">
          {state.error?.message ?? '查询失败'}
          {state.error?.waitMs ? `（约 ${Math.ceil(state.error.waitMs / 1000)} 秒后重试）` : ''}
        </div>
      )}

      {state.phase === 'done' && active && (
        <>
          <div className="overlay-card-wrap">
            <ItemCard lang="cn" item={active} favored={false} onToggleFavorite={() => {}} />
          </div>
          <div className="overlay-ladder">
            {items.slice(0, 5).map((it, i) => (
              <ResultRow key={it.id} lang="cn" item={it} active={i === activeIdx} onClick={() => setActiveIdx(i)} />
            ))}
          </div>
          <div className="overlay-foot">
            {state.league} · 共 {state.result!.total} 条{state.result!.fromCache ? '（缓存）' : ''}
          </div>
        </>
      )}
      {state.phase === 'done' && !active && <div className="overlay-note">没有符合条件的在售物品。</div>}
    </div>
  )
}
