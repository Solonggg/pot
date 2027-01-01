/**
 * 游戏内独立置顶半透明「快捷键查价浮窗」（?mode=price-check）：
 *   - 4 层扁平结构：合并物品拖拽顶栏（含图钉/关闭）→ 预设与扁平词缀勾选 → 单行筛选条 → 报价摘要与挂单；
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

  return (
    <div className="pc-hud" data-pinned={snap.pinned ? 'true' : 'false'}>
      <PriceCheckPanel
        mode="overlay"
        lang={snap.lang}
        league={snap.league}
        divinePriceEx={snap.divinePriceEx}
        config={snap.config}
        catalog={catalog}
        rawText={snap.rawText}
        scanSeq={snap.scanSeq}
        scanError={snap.scanError}
        overlayControls={{
          pinned: snap.pinned,
          onTogglePin: () => void window.pot?.priceCheck?.setPinned(!snap.pinned),
          onClose: () => void window.pot?.priceCheck?.closeOverlay(),
          onScanClipboard: () =>
            void window.pot?.priceCheck?.scanClipboard({ openOverlay: true, pinned: snap.pinned })
        }}
      />
    </div>
  )
}
