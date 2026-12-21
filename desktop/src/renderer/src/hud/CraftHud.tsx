/**
 * 游戏内独立置顶半透明「实操做装 HUD」（?mode=craft-hud，零读内存、100% 合规）：
 *   - 监听主进程广播的 CraftHudStateSnapshot（含当前做装目标、策略首步、剪贴板解析结果）
 *   - 同时支持键鼠全局热键（Alt+C）与手柄组合键（Gamepad API 轮询，默认 LB+RB+Y）单次触发解析
 *   - 命中全部目标 / 歪出热门 BD 高价副产物 / 触及止损时，切换醒目高对比横幅 + 提示音 + 手柄震动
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
        main: session?.defaultNextAction || '按快捷键 / 手柄组合键解析装备',
        sub: session?.defaultNextMeta || '悬停装备按 Ctrl+C 后触发解析',
        lines: targets.map((tg) => ({
          text: `${tg.gen === 'prefix' ? '前' : '后'} T${tg.tier} · ${tg.label}`,
          ok: false,
          frac: false,
          warn: false
        }))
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
      ? `停手！目标 ${hits.length}/${targets.length} 已出货`
      : collateral.length > 0
        ? `别洗！歪中【${collateral[0].buildTitle}】`
        : session?.defaultNextAction || `命中 ${hits.length}/${targets.length}`
    const sub = allHit
      ? '切勿继续点击通货！'
      : collateral.length > 0
        ? `核心 ${collateral[0].hitCount}/${collateral[0].totalTargets} · 热度 ${collateral[0].sharePct}%`
        : `${parsed.name || parsed.baseType} · ilvl ${parsed.itemLevel}`

    return {
      state,
      main,
      sub,
      lines: parsed.affixes.map((a) => ({
        text: `${a.gen === 'prefix' ? '前' : a.gen === 'suffix' ? '后' : '·'}${a.tier ? ` T${a.tier}` : ''}${a.fractured ? '·分裂' : ''} · ${a.raw}`,
        ok: targets.some((tg) => a.gen === tg.gen && (a.statId === tg.statId || a.family === tg.family) && (a.tier ?? 9) <= tg.tier),
        frac: a.fractured,
        warn: collateral.length > 0
      }))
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

  return (
    <div className={`craft-hud-surface cw-hud-standalone state-${evaluation.state}${isPad ? ' pad-mode' : ''}`}>
      <div className={`cw-hud-banner state-${evaluation.state} cw-hud-drag`}>
        <div className="cw-hud-banner-top">
          <div className="cw-hud-banner-main">{evaluation.main}</div>
          <button
            type="button"
            className="cw-hud-close"
            aria-label="close"
            onClick={() => void window.pot?.workshop?.hudClose()}
          >
            ×
          </button>
        </div>
        <div className="cw-hud-banner-sub">{evaluation.sub}</div>
      </div>

      <div className="cw-hud-lines">
        {evaluation.lines.map((ln, i) => (
          <div key={i} className={`cw-hud-line${ln.frac ? ' frac' : ''}${ln.warn ? ' alt' : ''}`}>
            <span>{ln.text}</span>
            <span className={`cw-hud-mark${ln.ok ? ' ok' : ln.warn ? ' alt' : ' miss'}`}>
              {ln.ok ? '✓' : ln.warn ? '★' : '·'}
            </span>
          </div>
        ))}
      </div>

      <div className="cw-hud-foot">
        <span className={isPad ? 'cw-pad-pill' : 'cw-kbd-pill'}>
          {isPad ? GAMEPAD_COMBO_BUTTONS[snap.prefs.gamepadCombo].label : snap.prefs.keyboardHotkey}
        </span>
        <button
          type="button"
          className="cw-hud-scan-mini"
          onClick={() => void window.pot?.workshop?.readClipboard()}
        >
          解析
        </button>
      </div>
    </div>
  )
}
