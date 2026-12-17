/**
 * 图内小地图导航（第二层 · 全屏透明点击穿透标注层）：
 *   - 订阅主进程 `IPC.navOverlayState`，在匹配到的 Tab 小地图轮廓坐标上叠加出入口/永久奖励/首领/传送点标注；
 *   - 窗口全程 `pointer-events: none` + `setIgnoreMouseEvents(true)`，不阻挡任何游戏操作、不启用噪点层；
 *   - 图标采用内联矢量 SVG（零 emoji），配色与第一层 `player.dds` 图集完全统一（翡翠绿出口 / 锻金永久奖励 / 绯红首领 / 天青传送点）。
 *
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { LayoutPoiKind, MinimapOverlayState } from '@shared/campaign-layouts'

type Lang = 'cn' | 'tw' | 'en'

const COPY: Record<
  Lang,
  {
    scanning: string
    matched: (conf: number, tpl: string) => string
    noContour: string
    lowConfidence: (conf: number) => string
    noTemplate: string
    errorPrefix: string
    hotkeyClose: string
  }
> = {
  cn: {
    scanning: '正在识别 Tab 小地图轮廓…',
    matched: (c, tpl) => `已识别地形 (${c}% · ${tpl})`,
    noContour: '未检测到 Tab 小地图轮廓 — 请按 Tab 居中打开大地图后按 Alt+Shift+M 重扫（开启去迷雾浅蓝底色识别更稳）',
    lowConfidence: (c) => `轮廓匹配置信度偏低 (${c}%) — 请按 Tab 居中大地图后重扫，或参考右侧开荒指南针`,
    noTemplate: '当前区域暂无预设地形模板，可参考右侧开荒 HUD 方向规律',
    errorPrefix: '画面采集失败：',
    hotkeyClose: 'Alt+Shift+M 关闭'
  },
  tw: {
    scanning: '正在識別 Tab 小地圖輪廓…',
    matched: (c, tpl) => `已識別地形 (${c}% · ${tpl})`,
    noContour: '未偵測到 Tab 小地圖輪廓 — 請按 Tab 置中開啟大地圖後按 Alt+Shift+M 重掃（開啟去迷霧淺藍底色更準）',
    lowConfidence: (c) => `輪廓比對信心偏低 (${c}%) — 請按 Tab 置中大地圖後重掃，或參考右側開荒指南針`,
    noTemplate: '目前區域暫無預設地形模板，可參考右側開荒 HUD 方向規律',
    errorPrefix: '畫面擷取失敗：',
    hotkeyClose: 'Alt+Shift+M 關閉'
  },
  en: {
    scanning: 'Scanning Tab minimap silhouette…',
    matched: (c, tpl) => `Layout matched (${c}% · ${tpl})`,
    noContour: 'No Tab minimap contour detected — open centered Tab map and press Alt+Shift+M',
    lowConfidence: (c) => `Low contour confidence (${c}%) — center Tab map and rescan, or follow HUD compass`,
    noTemplate: 'No layout template for this zone — follow the Campaign HUD compass',
    errorPrefix: 'Capture failed: ',
    hotkeyClose: 'Alt+Shift+M to hide'
  }
}

function MarkerIcon({ kind }: { kind: LayoutPoiKind }): JSX.Element {
  if (kind === 'exit') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
        <path d="M10 12h10M16 8l4 4-4 4" />
      </svg>
    )
  }
  if (kind === 'reward') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2l2.9 6.6L22 12l-7.1 3.4L12 22l-2.9-6.6L2 12l7.1-3.4L12 2z" />
      </svg>
    )
  }
  if (kind === 'boss') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
        <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />
      </svg>
    )
  }
  if (kind === 'waypoint') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <polygon points="12 3 21 12 12 21 3 12 12 3" />
        <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function MinimapOverlay(): JSX.Element | null {
  const [st, setSt] = useState<MinimapOverlayState>({
    active: false,
    scanning: false,
    areaId: null,
    zoneName: null,
    lang: 'cn',
    status: 'idle',
    matchedTemplateId: null,
    transformLabel: null,
    confidence: 0,
    bbox: null,
    markers: [],
    updatedAt: 0
  })

  const isShot = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('shot') === '1'

  useEffect(() => {
    const api = window.pot?.nav
    if (!api) return
    let alive = true
    void api.overlayStatus().then((s) => {
      if (alive) setSt(s)
    })
    const off = api.onOverlayState((s) => {
      if (alive) setSt(s)
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  if (!st.active) return null

  const lang: Lang = st.lang === 'tw' || st.lang === 'en' ? st.lang : 'cn'
  const copy = COPY[lang]
  const pct = Math.round(st.confidence * 100)

  let bannerText = ''
  if (st.status === 'scanning') bannerText = copy.scanning
  else if (st.status === 'matched') bannerText = copy.matched(pct, st.matchedTemplateId ?? '')
  else if (st.status === 'no-contour') bannerText = copy.noContour
  else if (st.status === 'low-confidence') bannerText = copy.lowConfidence(pct)
  else if (st.status === 'no-template') bannerText = copy.noTemplate
  else if (st.status === 'error') bannerText = `${copy.errorPrefix}${st.error ?? ''}`

  return (
    <div className={`mm-overlay${isShot ? ' shot-backdrop' : ''}`} role="presentation">
      {bannerText && (
        <div className="mm-overlay-banner" data-status={st.status}>
          <span className="mm-overlay-banner-dot" />
          <span className="mm-overlay-banner-text">{bannerText}</span>
          <span className="mm-overlay-banner-key">{copy.hotkeyClose}</span>
        </div>
      )}

      {st.bbox && st.status === 'matched' && (
        <div
          className="mm-overlay-bbox"
          style={{
            left: `${st.bbox.x}px`,
            top: `${st.bbox.y}px`,
            width: `${st.bbox.w}px`,
            height: `${st.bbox.h}px`
          }}
        >
          <span className="mm-corner tl" />
          <span className="mm-corner tr" />
          <span className="mm-corner bl" />
          <span className="mm-corner br" />
        </div>
      )}

      {st.status === 'matched' &&
        st.markers.map((m, idx) => (
          <div
            key={`${m.kind}-${idx}-${m.x}-${m.y}`}
            className={`mm-pin mm-pin-${m.kind}`}
            style={{ left: `${m.x}px`, top: `${m.y}px` }}
          >
            <span className="mm-pin-anchor" />
            <span className="mm-pin-pill">
              <span className="mm-pin-icon">
                <MarkerIcon kind={m.kind} />
              </span>
              <span className="mm-pin-label">{m.kind === 'reward' ? m.label.replace(/^★\s*/, '') : m.label}</span>
            </span>
          </div>
        ))}
    </div>
  )
}
