/**
 * 游戏内独立置顶半透明「快捷键查价浮窗」（?mode=price-check）：
 *   - 高对比战术深灰玻璃风格，与 PoE2 画面自然融合；
 *   - 顶部紧凑拖拽栏：联盟标、词库状态点、图钉锁定、读取剪贴板与关闭按钮；
 *   - 支持 Esc 一键关闭，自动响应主进程全局热键（Ctrl+D / Ctrl+Alt+D）推送的新扫描物品。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import {
  DEFAULT_PRICE_CHECK_CONFIG,
  type PriceCheckCatalog,
  type PriceCheckOverlaySnapshot
} from '@shared/price-check'
import { PriceCheckPanel } from '../components/price-check/PriceCheckPanel'
import { t as tr } from '../i18n'

const INITIAL_SNAP: PriceCheckOverlaySnapshot = {
  open: true,
  pinned: false,
  lang: 'cn',
  league: 'Conquerors of Wraeclast',
  divinePriceEx: 250,
  chaosPriceEx: 2.5,
  config: { ...DEFAULT_PRICE_CHECK_CONFIG },
  hotkeyActive: true,
  catalogStatus: {
    source: 'gamedb',
    syncedAt: null,
    statCount: 0,
    itemCount: 0,
    syncing: false,
    error: null
  },
  rawText: null,
  scannedAt: null,
  scanSeq: 0,
  scanError: null
}

export function PriceCheckHud(): JSX.Element {
  const [snap, setSnap] = useState<PriceCheckOverlaySnapshot>(INITIAL_SNAP)
  const [catalog, setCatalog] = useState<PriceCheckCatalog | null>(null)

  useEffect(() => {
    const api = window.pot?.priceCheck
    if (!api) return
    let alive = true
    api.status().then((st) => {
      if (alive) setSnap(st)
    }).catch(() => {})
    api.catalog().then((cat) => {
      if (alive) setCatalog(cat)
    }).catch(() => {})

    const off = api.onOverlayState((next) => {
      if (!alive) return
      setSnap(next)
      // 词库后台同步完成后无缝切换最新 live 词库
      if (next.catalogStatus.source === 'live' && (!catalog || catalog.syncedAt !== next.catalogStatus.syncedAt)) {
        api.catalog().then((cat) => {
          if (alive) setCatalog(cat)
        }).catch(() => {})
      }
    })
    return () => {
      alive = false
      off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Esc 立即关闭浮窗
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        void window.pot?.priceCheck?.closeOverlay()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const lang = snap.lang
  const isLiveCat = snap.catalogStatus.source === 'live'

  return (
    <div className="pc-hud" data-pinned={snap.pinned ? 'true' : 'false'}>
      <header className="pc-hud-head">
        <div className="pc-hud-brand">
          <svg className="pc-hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M3 17l5-5 4 3 6-7" />
            <path d="M21 8h-4M21 8v4M3 21h18" />
          </svg>
          <span className="pc-hud-title">{tr('pc.title', lang)}</span>
          <span className="pc-hud-league">{snap.league}</span>
          <span
            className={`pc-hud-dot${isLiveCat ? ' live' : ''}`}
            title={isLiveCat ? tr('pc.catLive', lang) : tr('pc.catLocal', lang)}
          />
        </div>
        <div className="pc-hud-actions">
          <button
            type="button"
            className="pc-hud-btn"
            aria-label={tr('pc.scanClipboard', lang)}
            title={tr('pc.scanClipboard', lang)}
            onClick={() => void window.pot?.priceCheck?.scanClipboard({ openOverlay: true, pinned: snap.pinned })}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="8" y="4" width="8" height="4" rx="1" />
              <path d="M16 6h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
            </svg>
          </button>
          <button
            type="button"
            className="pc-hud-btn"
            aria-pressed={snap.pinned}
            aria-label={tr('pc.pin', lang)}
            title={tr('pc.pin', lang)}
            onClick={() => void window.pot?.priceCheck?.setPinned(!snap.pinned)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1h1V4H7v2h1a1 1 0 0 1 1 1z" />
            </svg>
          </button>
          <button
            type="button"
            className="pc-hud-btn"
            aria-label={tr('app.close', lang)}
            title="Esc"
            onClick={() => void window.pot?.priceCheck?.closeOverlay()}
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>

      <div className="pc-hud-body">
        <PriceCheckPanel
          mode="overlay"
          lang={lang}
          league={snap.league}
          divinePriceEx={snap.divinePriceEx}
          config={snap.config}
          catalog={catalog}
          rawText={snap.rawText}
          scanSeq={snap.scanSeq}
          scanError={snap.scanError}
        />
      </div>

      <footer className="pc-hud-foot">
        <span className="pc-hud-keys">
          {snap.config.hotkey} · {snap.config.pinHotkey} · Esc
        </span>
        <span className="pc-hud-rate">1 div ≈ {Math.round(snap.divinePriceEx)} ex</span>
      </footer>
    </div>
  )
}
