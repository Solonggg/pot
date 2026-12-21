/**
 * 游戏内独立置顶半透明「实操做装 HUD」（?mode=craft-hud，零读内存、100% 合规）：
 *   - 高对比深灰玻璃 + 锐利无衬线 + 强信号色状态徽标，0.2 秒扫视即知继续/停手/歪货
 *   - 同时支持键鼠全局热键（Alt+C）与手柄组合键（Gamepad API 轮询，默认 LB+RB+Y）单次触发解析
 *   - 命中全部目标 / 歪出热门 BD 高价副产物时，切换醒目高对比横幅 + 提示音 + 手柄震动
 *
 * author: wangjie
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildsCatalog } from '../modifier/builds'
import { detectCollateralWins, parsePoE2ClipboardItem } from '@shared/craft-solver'
import { DEFAULT_CRAFT_HUD_PREFS, type CraftHudStateSnapshot } from '@shared/workshop'
import { buildCraftClassPools } from '../lib/craft-pools'
import {
  GAMEPAD_COMBO_BUTTONS,
  playCraftAlert,
  rumbleGamepad,
  startGamepadComboWatcher
} from '../lib/workshop-io'

interface HudAffixLine {
  side: 'prefix' | 'suffix' | 'other'
  tierLabel: string
  text: string
  ok: boolean
  frac: boolean
  warn: boolean
}

const STATE_BADGE: Record<'go' | 'hit' | 'alt' | 'stop', string> = {
  go: '继续',
  hit: '出货停手',
  alt: '歪货别洗',
  stop: '止损停手'
}

export function CraftHud(): JSX.Element {
  const [snap, setSnap] = useState<CraftHudStateSnapshot>({
    open: true,
    lang: 'cn',
    prefs: { ...DEFAULT_CRAFT_HUD_PREFS },
    session: null,
    lastClipboardText: null,
    lastScanAt: null
  })
  const lastAlertScanRef = useRef<string | null>(null)

  useEffect(() => {
    const api = window.pot?.workshop
    if (!api) return
    api.hudStatus().then(setSnap).catch(() => {})
    return api.onHudState(setSnap)
  }, [])

  // 手柄组合键轮询：1 次按下严格触发 1 次剪贴板解析
  useEffect(() => {
    return startGamepadComboWatcher(
      () => snap.prefs.gamepadCombo,
      () => {
        void window.pot?.workshop?.readClipboard()
      }
    )
  }, [snap.prefs.gamepadCombo])

  const parsed = useMemo(() => {
    if (!snap.lastClipboardText) return null
    return parsePoE2ClipboardItem(snap.lastClipboardText, (code) => buildCraftClassPools(code)?.parserPool ?? [])
  }, [snap.lastClipboardText])

  const evaluation = useMemo(() => {
    const session = snap.session
    const targets = session?.targets ?? []
    if (!parsed?.ok || !parsed.itemState) {
      return {
        state: 'go' as const,
        badge: targets.length > 0 ? '待解析' : '就绪',
        progress: targets.length > 0 ? `0/${targets.length}` : '',
        main: session?.defaultNextAction || '等待解析装备',
        sub: session?.defaultNextMeta || '悬停装备 Ctrl+C → 按快捷键立即判定',
        lines: targets.map(
          (tg): HudAffixLine => ({
            side: tg.gen,
            tierLabel: `T${tg.tier}`,
            text: tg.label,
            ok: false,
            frac: false,
            warn: false
          })
        )
      }
    }

    const st = parsed.itemState
    const itemMods = [...st.prefix, ...st.suffix]
    const hits = targets.filter((tg) =>
      itemMods.some((m) => m.gen === tg.gen && (m.statId === tg.statId || m.family === tg.family) && (m.tier ?? 99) <= tg.tier)
    )
    const allHit = targets.length > 0 && hits.length >= targets.length
    const collateral = snap.prefs.collateralRadar
      ? detectCollateralWins(
          st,
          buildsCatalog,
          targets.map((tg) => ({
            targetId: tg.targetId,
            statId: tg.statId,
            family: tg.family,
            gen: tg.gen,
            label: tg.label,
            tier: { mode: 'minimum', tier: tg.tier },
            source: 'any',
            required: true
          })),
          snap.lang
        )
      : []

    const state = allHit ? ('hit' as const) : collateral.length > 0 ? ('alt' as const) : ('go' as const)
    const main = allHit
      ? `停手！目标已出货`
      : collateral.length > 0
        ? `别洗！歪中【${collateral[0].buildTitle}】`
        : session?.defaultNextAction || `${parsed.name || parsed.baseType}`
    const sub = allHit
      ? '切勿继续点击通货'
      : collateral.length > 0
        ? `核心 ${collateral[0].hitCount}/${collateral[0].totalTargets} · 热度 ${collateral[0].sharePct}%`
        : `${parsed.name || parsed.baseType} · ilvl ${parsed.itemLevel}`

    return {
      state,
      badge: STATE_BADGE[state],
      progress: targets.length > 0 ? `${hits.length}/${targets.length}` : '',
      main,
      sub,
      lines: parsed.affixes.map(
        (a): HudAffixLine => ({
          side: a.gen === 'prefix' || a.gen === 'suffix' ? a.gen : 'other',
          tierLabel: `${a.tier ? `T${a.tier}` : '·'}${a.fractured ? ' 分裂' : ''}`,
          text: a.raw,
          ok: targets.some((tg) => a.gen === tg.gen && (a.statId === tg.statId || a.family === tg.family) && (a.tier ?? 9) <= tg.tier),
          frac: a.fractured,
          warn: collateral.length > 0
        })
      )
    }
  }, [parsed, snap.session, snap.prefs.collateralRadar, snap.lang])

  // 每次新扫描落入出货/歪货态时触发提示音 + 手柄震动
  useEffect(() => {
    if (!snap.lastScanAt || snap.lastScanAt === lastAlertScanRef.current) return
    lastAlertScanRef.current = snap.lastScanAt
    if (evaluation.state === 'hit' || evaluation.state === 'alt') {
      const kind = evaluation.state === 'hit' ? 'hit' : 'collateral'
      if (snap.prefs.soundAlert) playCraftAlert(kind)
      if (snap.prefs.gamepadRumble) rumbleGamepad(kind)
    }
  }, [snap.lastScanAt, evaluation.state, snap.prefs.soundAlert, snap.prefs.gamepadRumble])

  const isPad = snap.prefs.inputMode === 'gamepad'
  const triggerLabel = isPad ? GAMEPAD_COMBO_BUTTONS[snap.prefs.gamepadCombo].label : snap.prefs.keyboardHotkey

  return (
    <div className={`craft-hud-surface cw-hud-standalone state-${evaluation.state}${isPad ? ' pad-mode' : ''}`}>
      <div className={`cw-hud-banner state-${evaluation.state} cw-hud-drag`}>
        <div className="cw-hud-banner-top">
          <div className="cw-hud-status-row">
            <span className={`cw-hud-pill state-${evaluation.state}`}>{evaluation.badge}</span>
            {evaluation.progress && <span className="cw-hud-progress">{evaluation.progress}</span>}
          </div>
          <button
            type="button"
            className="cw-hud-close"
            aria-label="close"
            onClick={() => void window.pot?.workshop?.hudClose()}
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="cw-hud-banner-main">{evaluation.main}</div>
        <div className="cw-hud-banner-sub">{evaluation.sub}</div>
      </div>

      <div className="cw-hud-lines">
        {evaluation.lines.length === 0 ? (
          <div className="cw-hud-empty">
            <div className="cw-hud-step">
              <span className="cw-hud-step-n">1</span>
              <span>
                游戏内悬停装备按 <kbd>Ctrl+C</kbd>
              </span>
            </div>
            <div className="cw-hud-step">
              <span className="cw-hud-step-n">2</span>
              <span>
                按 <kbd>{triggerLabel}</kbd> 判定出货 / 歪货
              </span>
            </div>
          </div>
        ) : (
          evaluation.lines.map((ln, i) => (
            <div
              key={i}
              className={`cw-hud-line${ln.ok ? ' is-hit' : ''}${ln.frac ? ' frac' : ''}${ln.warn ? ' alt' : ''}`}
            >
              <span className={`cw-hud-side ${ln.side}`}>{ln.side === 'prefix' ? '前' : ln.side === 'suffix' ? '后' : '·'}</span>
              <span className="cw-hud-tier">{ln.tierLabel}</span>
              <span className="cw-hud-txt">{ln.text}</span>
              <span className={`cw-hud-mark${ln.ok ? ' ok' : ln.warn ? ' alt' : ' miss'}`}>
                {ln.ok ? '✓' : ln.warn ? '★' : '·'}
              </span>
            </div>
          ))
        )}
      </div>

      <div className="cw-hud-foot">
        <span className={isPad ? 'cw-pad-pill' : 'cw-kbd-pill'}>{triggerLabel}</span>
        {snap.session?.recipeName && <span className="cw-hud-foot-meta">{snap.session.recipeName}</span>}
        <button
          type="button"
          className="cw-hud-scan-mini"
          onClick={() => void window.pot?.workshop?.readClipboard()}
        >
          立即解析
        </button>
      </div>
    </div>
  )
}
