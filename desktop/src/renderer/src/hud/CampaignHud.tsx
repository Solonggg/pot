/**
 * 图内开荒导航置顶浮窗组件（零读内存）：
 *   - 自动订阅主进程 Client.txt 进图事件（nav.onState），进图即切当前区域地形翻转规律、出入口与永久奖励；
 *   - 也支持按章节（Act 1–6）和区域下拉手动查阅；
 *   - 全程暗金高对比度玻璃风格，内联 SVG 图标（零 emoji），支持折叠与鼠标穿透锁定。
 *
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import {
  CAMPAIGN_ZONE_GUIDES,
  getCampaignZoneById,
  rewardsForAreaId,
  type CampaignZoneGuide,
  type CompassHint
} from '@shared/campaign-nav'
import type { NavHudState } from '@shared/ipc'
import type { MinimapOverlayState } from '@shared/campaign-layouts'

type Lang = 'cn' | 'tw' | 'en'
type ActNum = 1 | 2 | 3 | 4 | 5 | 6

const ACTS: readonly ActNum[] = [1, 2, 3, 4, 5, 6]

const COPY: Record<
  Lang,
  {
    title: string
    actShort: (n: number) => string
    actFull: (n: number) => string
    rewardsTitle: string
    rulesTitle: string
    exitsTitle: string
    liveTag: string
    detectedPrefix: string
    logLinked: string
    logMissing: string
    hotkeys: string
    lockTitle: string
    unlockTitle: string
    collapseTitle: string
    expandTitle: string
    closeTitle: string
    scanBtn: string
    scanningBtn: string
    clearBtn: string
    scanMatched: (pct: number, n: number) => string
    scanNoContour: string
    scanLowConf: (pct: number) => string
    scanNoTpl: string
    compass: Record<CompassHint, string>
  }
> = {
  cn: {
    title: '开荒导航',
    actShort: (n) => `${n}章`,
    actFull: (n) => `第 ${n} 章`,
    rewardsTitle: '本图永久奖励',
    rulesTitle: '地形翻转与寻路规律',
    exitsTitle: '关键出入口方向',
    liveTag: '实时',
    detectedPrefix: '当前进图：',
    logLinked: 'Client.txt 已连',
    logMissing: '未连日志',
    hotkeys: 'Alt+Shift+N 显隐 · L 穿透 · M 标图',
    lockTitle: '锁定鼠标穿透 (Alt+Shift+L)',
    unlockTitle: '解除鼠标穿透 (Alt+Shift+L)',
    collapseTitle: '收起',
    expandTitle: '展开',
    closeTitle: '关闭浮窗',
    scanBtn: '扫描 Tab 小地图标注',
    scanningBtn: '正在识别地形轮廓…',
    clearBtn: '清除',
    scanMatched: (pct, n) => `已标 ${n} 处 (${pct}%)`,
    scanNoContour: '未见 Tab 地图轮廓',
    scanLowConf: (pct) => `置信度低 (${pct}%)`,
    scanNoTpl: '无此区模板',
    compass: {
      N: '正北',
      NE: '东北',
      E: '正东',
      SE: '东南',
      S: '正南',
      SW: '西南',
      W: '正西',
      NW: '西北',
      EDGE: '外缘',
      CENTER: '中央',
      LOOP: '环路'
    }
  },
  tw: {
    title: '開荒導航',
    actShort: (n) => `${n}章`,
    actFull: (n) => `第 ${n} 章`,
    rewardsTitle: '本圖永久獎勵',
    rulesTitle: '地形翻轉與尋路規律',
    exitsTitle: '關鍵出入口方向',
    liveTag: '即時',
    detectedPrefix: '目前進圖：',
    logLinked: 'Client.txt 已連',
    logMissing: '未連日誌',
    hotkeys: 'Alt+Shift+N 顯隱 · L 穿透 · M 標圖',
    lockTitle: '鎖定滑鼠穿透 (Alt+Shift+L)',
    unlockTitle: '解除滑鼠穿透 (Alt+Shift+L)',
    collapseTitle: '收起',
    expandTitle: '展開',
    closeTitle: '關閉浮窗',
    scanBtn: '掃描 Tab 小地圖標註',
    scanningBtn: '正在識別地形輪廓…',
    clearBtn: '清除',
    scanMatched: (pct, n) => `已標 ${n} 處 (${pct}%)`,
    scanNoContour: '未見 Tab 地圖輪廓',
    scanLowConf: (pct) => `信心度低 (${pct}%)`,
    scanNoTpl: '無此區模板',
    compass: {
      N: '正北',
      NE: '東北',
      E: '正東',
      SE: '東南',
      S: '正南',
      SW: '西南',
      W: '正西',
      NW: '西北',
      EDGE: '外緣',
      CENTER: '中央',
      LOOP: '環路'
    }
  },
  en: {
    title: 'Campaign Nav',
    actShort: (n) => `A${n}`,
    actFull: (n) => `Act ${n}`,
    rewardsTitle: 'Permanent Rewards',
    rulesTitle: 'Layout & Tile-Flip Rules',
    exitsTitle: 'Key Exits',
    liveTag: 'LIVE',
    detectedPrefix: 'Entered: ',
    logLinked: 'Client.txt live',
    logMissing: 'No log',
    hotkeys: 'Alt+Shift+N HUD · L Lock · M Map',
    lockTitle: 'Enable click-through (Alt+Shift+L)',
    unlockTitle: 'Disable click-through (Alt+Shift+L)',
    collapseTitle: 'Collapse',
    expandTitle: 'Expand',
    closeTitle: 'Close HUD',
    scanBtn: 'Scan Tab Minimap',
    scanningBtn: 'Scanning silhouette…',
    clearBtn: 'Clear',
    scanMatched: (pct, n) => `${n} pins (${pct}%)`,
    scanNoContour: 'No Tab map contour',
    scanLowConf: (pct) => `Low match (${pct}%)`,
    scanNoTpl: 'No template',
    compass: {
      N: 'N',
      NE: 'NE',
      E: 'E',
      SE: 'SE',
      S: 'S',
      SW: 'SW',
      W: 'W',
      NW: 'NW',
      EDGE: 'EDGE',
      CENTER: 'CENTER',
      LOOP: 'LOOP'
    }
  }
}

function readQueryInit(): { lang: Lang; areaId: string } {
  if (typeof window === 'undefined') return { lang: 'cn', areaId: 'G1_2' }
  const q = new URLSearchParams(window.location.search)
  const rawLang = q.get('lang')
  const lang: Lang = rawLang === 'tw' || rawLang === 'en' ? rawLang : 'cn'
  const rawArea = q.get('area')
  const areaId = rawArea && getCampaignZoneById(rawArea) ? rawArea : 'G1_2'
  return { lang, areaId }
}

export function CampaignHud({ initialState }: { initialState?: Partial<NavHudState> } = {}): JSX.Element {
  const queryInit = useMemo(readQueryInit, [])
  const [hudState, setHudState] = useState<NavHudState>(() => ({
    open: true,
    clickThrough: false,
    opacity: 0.92,
    logPath: '',
    logExists: false,
    detectedZone: null,
    areaId: queryInit.areaId,
    lang: queryInit.lang,
    ...initialState
  }))
  const [collapsed, setCollapsed] = useState(false)
  const [overlay, setOverlay] = useState<MinimapOverlayState | null>(null)

  useEffect(() => {
    const api = window.pot?.nav
    if (!api) return
    let active = true
    void api.status().then((s) => {
      if (active) setHudState(s)
    })
    void api.overlayStatus?.().then((ov) => {
      if (active) setOverlay(ov)
    })
    const off = api.onState((s) => {
      if (active) setHudState(s)
    })
    const offOv = api.onOverlayState?.((ov) => {
      if (active) setOverlay(ov)
    })
    return () => {
      active = false
      off()
      offOv?.()
    }
  }, [])

  const lang: Lang = hudState.lang === 'tw' || hudState.lang === 'en' ? hudState.lang : 'cn'
  const copy = COPY[lang]

  const resolved = useMemo(
    () => (hudState.areaId ? getCampaignZoneById(hudState.areaId) : null) ?? getCampaignZoneById('G1_2')!,
    [hudState.areaId]
  )
  const guide: CampaignZoneGuide = resolved.guide
  const rewards = resolved.rewards

  const zonesInAct = useMemo(
    () => CAMPAIGN_ZONE_GUIDES.filter((g) => g.act === guide.act),
    [guide.act]
  )

  const selectArea = (areaId: string): void => {
    setHudState((prev) => ({ ...prev, areaId }))
    void window.pot?.nav?.setOptions({ areaId })
  }

  const selectAct = (act: ActNum): void => {
    const first = CAMPAIGN_ZONE_GUIDES.find((g) => g.act === act)
    if (first) selectArea(first.areaId)
  }

  const toggleClickThrough = (): void => {
    const next = !hudState.clickThrough
    setHudState((prev) => ({ ...prev, clickThrough: next }))
    void window.pot?.nav?.setOptions({ clickThrough: next })
  }

  const closeHud = (): void => {
    void window.pot?.nav?.close()
  }

  const scanMinimap = (): void => {
    void window.pot?.nav?.overlayScan?.(guide.areaId)
  }

  const clearMinimap = (): void => {
    void window.pot?.nav?.overlayClear?.()
  }

  const ovPct = overlay ? Math.round(overlay.confidence * 100) : 0
  const ovBadge =
    overlay && overlay.active && !overlay.scanning
      ? overlay.status === 'matched'
        ? copy.scanMatched(ovPct, overlay.markers.length)
        : overlay.status === 'no-contour'
          ? copy.scanNoContour
          : overlay.status === 'low-confidence'
            ? copy.scanLowConf(ovPct)
            : overlay.status === 'no-template'
              ? copy.scanNoTpl
              : null
      : null

  return (
    <div
      className="nav-hud"
      data-locked={hudState.clickThrough ? 'true' : 'false'}
      data-collapsed={collapsed ? 'true' : 'false'}
      role="region"
      aria-label={copy.title}
    >
      <header className="nav-hud-head">
        <div className="nav-hud-brand">
          <svg className="nav-hud-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" />
            <polygon points="15.5 8.5 13.4 13.4 8.5 15.5 10.6 10.6 15.5 8.5" fill="currentColor" stroke="none" />
          </svg>
          <span className="nav-hud-title">{copy.title}</span>
          <span
            className={`nav-hud-dot${hudState.logExists ? ' live' : ''}`}
            title={hudState.logExists ? copy.logLinked : copy.logMissing}
          />
        </div>

        <div className="nav-hud-actions">
          <button
            type="button"
            className="nav-hud-btn"
            aria-pressed={hudState.clickThrough}
            aria-label={hudState.clickThrough ? copy.unlockTitle : copy.lockTitle}
            title={hudState.clickThrough ? copy.unlockTitle : copy.lockTitle}
            onClick={toggleClickThrough}
          >
            {hudState.clickThrough ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                <rect x="5" y="11" width="14" height="9" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                <rect x="5" y="11" width="14" height="9" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="nav-hud-btn"
            aria-expanded={!collapsed}
            aria-label={collapsed ? copy.expandTitle : copy.collapseTitle}
            title={collapsed ? copy.expandTitle : copy.collapseTitle}
            onClick={() => setCollapsed((v) => !v)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              {collapsed ? <path d="M6 9l6 6 6-6" /> : <path d="M6 15l6-6 6 6" />}
            </svg>
          </button>

          <button
            type="button"
            className="nav-hud-btn"
            aria-label={copy.closeTitle}
            title={copy.closeTitle}
            onClick={closeHud}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6l-12 12" />
            </svg>
          </button>
        </div>
      </header>

      {!collapsed && (
        <>
          <div className="nav-hud-bar">
            <div className="nav-hud-acts" role="group" aria-label="Acts">
              {ACTS.map((act) => (
                <button
                  key={act}
                  type="button"
                  className="nav-hud-act"
                  aria-pressed={guide.act === act}
                  onClick={() => selectAct(act)}
                >
                  {copy.actShort(act)}
                </button>
              ))}
            </div>

            <select
              className="nav-hud-zone-select"
              aria-label={copy.actFull(guide.act)}
              value={guide.areaId}
              onChange={(e) => selectArea(e.target.value)}
            >
              {zonesInAct.map((z) => {
                const hasReward = rewardsForAreaId(z.areaId).length > 0
                return (
                  <option key={z.areaId} value={z.areaId}>
                    {hasReward ? '★ ' : ''}
                    {z.names[lang]}
                  </option>
                )
              })}
            </select>

            {hudState.detectedZone && (
              <div className="nav-hud-detected" title={hudState.detectedZone}>
                <span className="nav-hud-live-pill">{copy.liveTag}</span>
                <span>
                  {copy.detectedPrefix}
                  {hudState.detectedZone}
                </span>
              </div>
            )}

            <div className="nav-hud-scan-row">
              <button
                type="button"
                className="nav-hud-scan-btn"
                disabled={!!overlay?.scanning}
                onClick={scanMinimap}
                title="Alt+Shift+M"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <span>{overlay?.scanning ? copy.scanningBtn : copy.scanBtn}</span>
              </button>
              {overlay?.active && (
                <button type="button" className="nav-hud-clear-btn" onClick={clearMinimap}>
                  {copy.clearBtn}
                </button>
              )}
              {ovBadge && (
                <span className="nav-hud-scan-status" data-status={overlay?.status}>
                  {ovBadge}
                </span>
              )}
            </div>
          </div>

          <main className="nav-hud-body">
            <div className="nav-hud-zone-head">
              <h1 className="nav-hud-zone-name">{guide.names[lang]}</h1>
              <span className="nav-hud-zone-sub">
                {copy.actFull(guide.act)}
                {lang !== 'en' ? ` · ${guide.names.en}` : ''}
              </span>
            </div>

            {rewards.length > 0 && (
              <section className="nav-hud-rewards" aria-label={copy.rewardsTitle}>
                <div className="nav-hud-sec-title">
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 2.5l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 17.04l-5.7 3 1.09-6.35-4.61-4.49 6.37-.93L12 2.5z" />
                  </svg>
                  <span>{copy.rewardsTitle}</span>
                </div>
                <ul className="nav-hud-reward-list">
                  {rewards.map((r, i) => (
                    <li key={`${r.areaIds[0]}-${i}`} className="nav-hud-reward-item">
                      <span className="nav-hud-reward-tag">{r.tag[lang]}</span>
                      <span>{r.detail[lang]}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="nav-hud-section" aria-label={copy.rulesTitle}>
              <div className="nav-hud-sec-title">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z" />
                  <path d="M9 4v14M15 6v14" />
                </svg>
                <span>{copy.rulesTitle}</span>
              </div>
              <ul className="nav-hud-rules">
                {guide.layoutRules.map((rule, i) => (
                  <li key={i}>{rule[lang]}</li>
                ))}
              </ul>
            </section>

            {guide.exits.length > 0 && (
              <section className="nav-hud-section" aria-label={copy.exitsTitle}>
                <div className="nav-hud-sec-title">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M12 3v18M3 12h18" />
                    <path d="M16 7l3-2-2 3M8 17l-3 2 2-3" />
                  </svg>
                  <span>{copy.exitsTitle}</span>
                </div>
                <ul className="nav-hud-exits">
                  {guide.exits.map((ex, i) => (
                    <li key={i} className="nav-hud-exit">
                      <span className="nav-hud-compass">{copy.compass[ex.compass]}</span>
                      <div className="nav-hud-exit-text">
                        <span className="nav-hud-exit-to">{ex.to[lang]}</span>
                        <span className="nav-hud-exit-tip">{ex.tip[lang]}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </main>

          <footer className="nav-hud-foot">
            <span>{hudState.logExists ? copy.logLinked : copy.logMissing}</span>
            <span className="nav-hud-foot-keys">{copy.hotkeys}</span>
          </footer>
        </>
      )}
    </div>
  )
}
