/**
 * 做装工坊 · Tab 3「实操 HUD 与账本」（高对比、键鼠/手柄双支持、批量洗底正则、实盘账本）：
 *   - 左：醒目游戏内 HUD 预览（支持真实剪贴板解析 + 4 种状态快速演练）
 *   - 右：置顶独立 HUD 开关 + 键鼠/手柄触发绑定 + 提示音/震动/歪货开关 + 批量洗底仓库正则
 *   - 下：实盘做装账本（投入 / 实赚 / 歪货回血 + 极简表格与记一笔表单）
 *
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import type { DisplayLang } from '../../modifier/match'
import { buildsCatalog } from '../../modifier/builds'
import { detectCollateralWins, parsePoE2ClipboardItem } from '@shared/craft-solver'
import type {
  CraftHudPrefs,
  CraftHudSession,
  CraftLedgerEntry,
  CraftLedgerOutcome,
  GamepadComboId
} from '@shared/workshop'
import type { StartKind } from '@shared/craft-solver'
import { buildCraftClassPools } from '../../lib/craft-pools'
import {
  GAMEPAD_COMBO_BUTTONS,
  playCraftAlert,
  rumbleGamepad,
  startGamepadComboWatcher
} from '../../lib/workshop-io'
import { Switch } from '../Switch'
import { t } from '../../i18n'

type HudPreviewState = 'go' | 'hit' | 'alt' | 'stop'

interface PreviewLine {
  side: 'prefix' | 'suffix' | 'other'
  tierLabel: string
  text: string
  ok: boolean
  warn?: boolean
  frac?: boolean
}

const PREVIEW_BADGE: Record<HudPreviewState, string> = {
  go: '继续',
  hit: '出货停手',
  alt: '歪货别洗',
  stop: '止损停手'
}

const DEMO_SAMPLE_ITEMS: Record<
  HudPreviewState,
  { bannerMain: string; bannerSub: string; progress: string; lines: PreviewLine[] }
> = {
  go: {
    bannerMain: '左旋结晶 + 完美迅捷精华',
    bannerSub: '100% · 65 ex',
    progress: '3/4',
    lines: [
      { side: 'prefix', tierLabel: 'T1 分裂', text: '物理伤害 166%', ok: true, frac: true },
      { side: 'prefix', tierLabel: 'T1', text: '附加物理点伤', ok: true },
      { side: 'suffix', tierLabel: 'T5', text: '火焰抗性 11%', ok: false },
      { side: 'suffix', tierLabel: 'T1', text: '投射物技能 +4', ok: true }
    ]
  },
  hit: {
    bannerMain: '停手！目标 4/4 已出货',
    bannerSub: '警报已触发 · 切勿再点',
    progress: '4/4',
    lines: [
      { side: 'prefix', tierLabel: 'T1 分裂', text: '物理伤害 166%', ok: true, frac: true },
      { side: 'prefix', tierLabel: 'T1', text: '附加物理点伤', ok: true },
      { side: 'suffix', tierLabel: '精华', text: '攻击速度 26%', ok: true },
      { side: 'suffix', tierLabel: 'T1', text: '投射物技能 +4', ok: true }
    ]
  },
  alt: {
    bannerMain: '别洗！歪中热门 BD 核心 4 词',
    bannerSub: '直接挂市集回血换新底',
    progress: '4 词歪货',
    lines: [
      { side: 'prefix', tierLabel: 'T1 分裂', text: '物理伤害 166%', ok: true, frac: true },
      { side: 'prefix', tierLabel: 'T1', text: '附加物理点伤', ok: true },
      { side: 'suffix', tierLabel: 'T1', text: '暴击率 4.8%', ok: true, warn: true },
      { side: 'suffix', tierLabel: 'T1', text: '攻击速度 27%', ok: true, warn: true }
    ]
  },
  stop: {
    bannerMain: '止损停手 · 挂半成品卖',
    bannerSub: '续洗成本 > 换底重来',
    progress: '1/4',
    lines: [
      { side: 'prefix', tierLabel: 'T1 分裂', text: '物理伤害 166%', ok: true, frac: true },
      { side: 'prefix', tierLabel: 'T6', text: '命中值 +88', ok: false },
      { side: 'suffix', tierLabel: 'T5', text: '魔力回复 18%', ok: false },
      { side: 'suffix', tierLabel: 'T6', text: '闪电抗性 12%', ok: false }
    ]
  }
}

export function CraftHudLedgerTab({
  lang,
  hudOpen,
  prefs,
  session,
  ledger,
  lastClipboardText,
  onToggleHud,
  onUpdatePrefs,
  onScanNow,
  onAddLedger,
  onRemoveLedger
}: {
  lang: DisplayLang
  hudOpen: boolean
  prefs: CraftHudPrefs
  session: CraftHudSession | null
  ledger: CraftLedgerEntry[]
  lastClipboardText: string | null
  onToggleHud: () => void
  onUpdatePrefs: (patch: Partial<CraftHudPrefs>) => void
  onScanNow: () => void
  onAddLedger: (entry: Omit<CraftLedgerEntry, 'id' | 'createdAt'>) => void
  onRemoveLedger: (id: string) => void
}): JSX.Element {
  const [previewMode, setPreviewMode] = useState<HudPreviewState>(() => {
    if (typeof window === 'undefined') return 'go'
    const q = new URLSearchParams(window.location.search).get('hudState')
    return q === 'hit' || q === 'alt' || q === 'stop' ? q : 'go'
  })
  const [useLiveScan, setUseLiveScan] = useState(false)
  const [padConnected, setPadConnected] = useState<string | null>(null)
  const [rxLang, setRxLang] = useState<'en' | 'tw'>('en')
  const [copied, setCopied] = useState(false)
  const [adding, setAdding] = useState(false)
  const [formName, setFormName] = useState('')
  const formBase = 'Bow'
  const [formStart, setFormStart] = useState<StartKind>('fracture')
  const [formOutcome, setFormOutcome] = useState<CraftLedgerOutcome>('hit')
  const [formCost, setFormCost] = useState('20')
  const [formSell, setFormSell] = useState('35')

  // 手柄组合键监听（仅在实操 HUD 页启用）
  useEffect(() => {
    return startGamepadComboWatcher(
      () => prefs.gamepadCombo,
      () => {
        setUseLiveScan(true)
        onScanNow()
      },
      (name) => setPadConnected(name)
    )
  }, [prefs.gamepadCombo, onScanNow])

  // 当收到新剪贴板文本时实时解析
  const liveParsed = useMemo(() => {
    if (!lastClipboardText) return null
    return parsePoE2ClipboardItem(lastClipboardText, (code) => buildCraftClassPools(code)?.parserPool ?? [])
  }, [lastClipboardText])

  const liveEval = useMemo(() => {
    if (!useLiveScan || !liveParsed?.ok || !liveParsed.itemState) return null
    const st = liveParsed.itemState
    const targets = session?.targets ?? []
    const hits = targets.filter((tg) =>
      [...st.prefix, ...st.suffix].some(
        (m) => m.gen === tg.gen && (m.statId === tg.statId || m.family === tg.family) && (m.tier ?? 99) <= tg.tier
      )
    )
    const allHit = targets.length > 0 && hits.length >= targets.length
    const collateral = prefs.collateralRadar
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
          lang
        )
      : []

    const state: HudPreviewState = allHit ? 'hit' : collateral.length > 0 ? 'alt' : 'go'
    const bannerMain = allHit
      ? `停手！目标 ${hits.length}/${targets.length} 已出货`
      : collateral.length > 0
        ? `别洗！歪中【${collateral[0].buildTitle}】${collateral[0].hitCount}/${collateral[0].totalTargets}`
        : session?.defaultNextAction || `${liveParsed.name} · 命中 ${hits.length}/${targets.length}`
    const bannerSub = allHit
      ? prefs.inputMode === 'gamepad'
        ? '三连震 · 切勿再点'
        : '警报已响 · 切勿再点'
      : collateral.length > 0
        ? `热度 ${collateral[0].sharePct}% · 直接挂市集`
        : session?.defaultNextMeta || `ilvl ${liveParsed.itemLevel}`

    return {
      state,
      bannerMain,
      bannerSub,
      progress: targets.length > 0 ? `${hits.length}/${targets.length}` : '',
      lines: liveParsed.affixes.map(
        (a): PreviewLine => ({
          side: a.gen === 'prefix' || a.gen === 'suffix' ? a.gen : 'other',
          tierLabel: `${a.tier ? `T${a.tier}` : '·'}${a.fractured ? ' 分裂' : ''}`,
          text: a.raw,
          ok: targets.some((tg) => a.gen === tg.gen && (a.statId === tg.statId || a.family === tg.family) && (a.tier ?? 9) <= tg.tier),
          frac: a.fractured,
          warn: collateral.length > 0 && !targets.some((tg) => a.family === tg.family)
        })
      )
    }
  }, [useLiveScan, liveParsed, session, prefs.collateralRadar, prefs.inputMode, lang])

  const activeHud = liveEval ?? {
    state: previewMode,
    bannerMain:
      previewMode === 'go' && session?.defaultNextAction ? session.defaultNextAction : DEMO_SAMPLE_ITEMS[previewMode].bannerMain,
    bannerSub:
      previewMode === 'go' && session?.defaultNextMeta ? session.defaultNextMeta : DEMO_SAMPLE_ITEMS[previewMode].bannerSub,
    progress: DEMO_SAMPLE_ITEMS[previewMode].progress,
    lines: DEMO_SAMPLE_ITEMS[previewMode].lines
  }

  const regexStr =
    rxLang === 'en'
      ? session?.batchRegexEn || '"merciless|flaring|celebration|projectile" "!reduced"'
      : session?.batchRegexTw || '"物理傷害|攻擊速度|投射物技能" "!減少"'

  const copyRegex = (): void => {
    void navigator.clipboard?.writeText(regexStr).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  const triggerPreviewState = (st: HudPreviewState): void => {
    setUseLiveScan(false)
    setPreviewMode(st)
    if (st === 'hit' || st === 'alt' || st === 'stop') {
      const alertKind = st === 'hit' ? 'hit' : st === 'alt' ? 'collateral' : 'stop'
      if (prefs.soundAlert) playCraftAlert(alertKind)
      if (prefs.gamepadRumble) rumbleGamepad(alertKind)
    }
  }

  // 账本汇总
  const ledgerTotals = useMemo(() => {
    let spent = 0
    let earned = 0
    let collateralCount = 0
    for (const e of ledger) {
      spent += e.costDiv
      earned += e.sellDiv
      if (e.outcome === 'collateral') collateralCount++
    }
    const net = earned - spent
    const roi = spent > 0 ? Math.round((net / spent) * 100) : 0
    return {
      spent: Math.round(spent * 10) / 10,
      net: Math.round(net * 10) / 10,
      roi,
      collateralPct: ledger.length ? Math.round((collateralCount / ledger.length) * 100) : 0
    }
  }, [ledger])

  const submitLedger = (): void => {
    const costDiv = Math.max(0, Number(formCost) || 0)
    const sellDiv = Math.max(0, Number(formSell) || 0)
    const itemName = formName.trim() || session?.recipeName || formBase
    onAddLedger({
      itemName,
      baseCode: session?.baseCode ?? formBase,
      startKind: formStart,
      outcome: formOutcome,
      costDiv,
      sellDiv
    })
    setAdding(false)
    setFormName('')
  }

  const isPad = prefs.inputMode === 'gamepad'

  return (
    <div className="cw-hud-tab" data-testid="workshop-hud-tab">
      <div className="cw-hud-top-grid">
        {/* 左：醒目游戏内 HUD 预览 */}
        <div className="cw-hud-preview-col">
          <div className="cw-seg cw-seg-full" role="group">
            {(['go', 'hit', 'alt', 'stop'] as const).map((st) => (
              <button
                key={st}
                type="button"
                className={`seg-btn${!useLiveScan && previewMode === st ? ' active' : ''}`}
                onClick={() => triggerPreviewState(st)}
              >
                {t(`workshop.hud.state.${st}`, lang)}
              </button>
            ))}
          </div>

          <div className={`craft-hud-surface cw-hud-card state-${activeHud.state}${isPad ? ' pad-mode' : ''}`}>
            <div className={`cw-hud-banner state-${activeHud.state}`}>
              <div className="cw-hud-banner-top">
                <div className="cw-hud-status-row">
                  <span className={`cw-hud-pill state-${activeHud.state}`}>{PREVIEW_BADGE[activeHud.state]}</span>
                  {activeHud.progress && <span className="cw-hud-progress">{activeHud.progress}</span>}
                </div>
              </div>
              <div className="cw-hud-banner-main">{activeHud.bannerMain}</div>
              <div className="cw-hud-banner-sub">{activeHud.bannerSub}</div>
            </div>
            <div className="cw-hud-lines">
              {activeHud.lines.map((ln, idx) => (
                <div
                  key={idx}
                  className={`cw-hud-line${ln.ok ? ' is-hit' : ''}${ln.frac ? ' frac' : ''}${ln.warn ? ' alt' : ''}`}
                >
                  <span className={`cw-hud-side ${ln.side}`}>{ln.side === 'prefix' ? '前' : ln.side === 'suffix' ? '后' : '·'}</span>
                  <span className="cw-hud-tier">{ln.tierLabel}</span>
                  <span className="cw-hud-txt">{ln.text}</span>
                  <span className={`cw-hud-mark${ln.ok ? ' ok' : ln.warn ? ' alt' : ' miss'}`}>
                    {ln.ok ? '✓' : ln.warn ? '★' : '·'}
                  </span>
                </div>
              ))}
            </div>
            <div className="cw-hud-foot">
              <span className={isPad ? 'cw-pad-pill' : 'cw-kbd-pill'}>
                {isPad ? GAMEPAD_COMBO_BUTTONS[prefs.gamepadCombo].label : prefs.keyboardHotkey}
              </span>
              <span className="cw-hud-foot-meta">
                {session ? `${session.recipeName} · ilvl ${session.itemLevel}` : 'Dualstring Bow · ilvl 82'}
              </span>
            </div>
          </div>
        </div>

        {/* 右：极简控制 + 批量洗底正则 */}
        <div className="cw-hud-ctl-col">
          <div className="regex-panel cw-ctl-card">
            <div className="cw-ctl-head">
              <h4>{t('workshop.hud.title', lang)}</h4>
              <div className="cw-ctl-head-actions">
                <div className="cw-seg">
                  <button
                    type="button"
                    className={`seg-btn${!isPad ? ' active' : ''}`}
                    onClick={() => onUpdatePrefs({ inputMode: 'kbm' })}
                  >
                    {t('workshop.hud.kbm', lang)}
                  </button>
                  <button
                    type="button"
                    className={`seg-btn${isPad ? ' active' : ''}`}
                    onClick={() => onUpdatePrefs({ inputMode: 'gamepad' })}
                  >
                    {t('workshop.hud.gamepad', lang)}
                  </button>
                </div>
                <button type="button" className="btn primary" onClick={onToggleHud}>
                  {hudOpen ? t('workshop.hud.close', lang) : t('workshop.hud.open', lang)}
                </button>
              </div>
            </div>

            <div className="cw-bind-grid">
              <div className="cw-bind-box">
                <span>{t('workshop.hud.scanKbm', lang)}</span>
                <span className="cw-kbd-pill">{prefs.keyboardHotkey}</span>
              </div>
              <div className="cw-bind-box">
                <span>{t('workshop.hud.scanPad', lang)}</span>
                <select
                  className="select cw-combo-sel"
                  value={prefs.gamepadCombo}
                  onChange={(e) => onUpdatePrefs({ gamepadCombo: e.target.value as GamepadComboId })}
                >
                  {(Object.keys(GAMEPAD_COMBO_BUTTONS) as GamepadComboId[]).map((id) => (
                    <option key={id} value={id}>
                      {GAMEPAD_COMBO_BUTTONS[id].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="cw-switches">
              <Switch
                checked={prefs.soundAlert}
                onChange={(v) => onUpdatePrefs({ soundAlert: v })}
                label={t('workshop.hud.sound', lang)}
              />
              <Switch
                checked={prefs.gamepadRumble}
                onChange={(v) => onUpdatePrefs({ gamepadRumble: v })}
                label={t('workshop.hud.rumble', lang)}
              />
              <Switch
                checked={prefs.collateralRadar}
                onChange={(v) => onUpdatePrefs({ collateralRadar: v })}
                label={t('workshop.hud.collateral', lang)}
              />
              <button
                type="button"
                className="btn sm cw-scan-btn"
                onClick={() => {
                  setUseLiveScan(true)
                  onScanNow()
                }}
              >
                {t('workshop.hud.scanNow', lang)}
              </button>
            </div>
            {padConnected && <div className="cw-pad-status">Gamepad: {padConnected}</div>}
          </div>

          {/* 批量洗底仓库高亮正则（极简 1 行） */}
          <div className="regex-panel cw-ctl-card">
            <div className="cw-ctl-head">
              <h4>{t('workshop.hud.regexTitle', lang)}</h4>
              <div className="cw-seg">
                <button type="button" className={`seg-btn${rxLang === 'en' ? ' active' : ''}`} onClick={() => setRxLang('en')}>
                  EN
                </button>
                <button type="button" className={`seg-btn${rxLang === 'tw' ? ' active' : ''}`} onClick={() => setRxLang('tw')}>
                  繁中
                </button>
              </div>
            </div>
            <div className="cw-regex-row">
              <input className="input cw-regex-inp" readOnly value={regexStr} />
              <span className="cw-regex-len">{regexStr.length}/250</span>
              <button type="button" className="btn primary sm" onClick={copyRegex}>
                {copied ? t('workshop.hud.copied', lang) : t('workshop.hud.copy', lang)}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 下：实盘做装账本 */}
      <div className="regex-panel cw-ledger-panel">
        <div className="cw-ledger-head">
          <div className="cw-ledger-stats">
            <h4>{t('workshop.ledger.title', lang)}</h4>
            <span className="num">
              {t('workshop.ledger.spent', lang)} <b>{ledgerTotals.spent} D</b>
            </span>
            <span className={`num${ledgerTotals.net >= 0 ? ' pos' : ' neg'}`}>
              {t('workshop.ledger.net', lang)}{' '}
              <b>
                {ledgerTotals.net >= 0 ? '+' : ''}
                {ledgerTotals.net} D ({ledgerTotals.roi >= 0 ? '+' : ''}
                {ledgerTotals.roi}%)
              </b>
            </span>
            {ledger.length > 0 && <span className="num">歪货 {ledgerTotals.collateralPct}%</span>}
          </div>
          <button type="button" className="btn sm" onClick={() => setAdding((v) => !v)}>
            {t('workshop.ledger.add', lang)}
          </button>
        </div>

        {adding && (
          <div className="cw-ledger-form">
            <input
              className="input"
              placeholder={session?.recipeName || '装备名'}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />
            <select className="select" value={formStart} onChange={(e) => setFormStart(e.target.value as StartKind)}>
              <option value="white">{t('workshop.start.white', lang)}</option>
              <option value="blue">{t('workshop.start.blue', lang)}</option>
              <option value="fracture">{t('workshop.start.fracture', lang)}</option>
            </select>
            <select
              className="select"
              value={formOutcome}
              onChange={(e) => setFormOutcome(e.target.value as CraftLedgerOutcome)}
            >
              <option value="hit">{t('workshop.ledger.outcome.hit', lang)}</option>
              <option value="collateral">{t('workshop.ledger.outcome.collateral', lang)}</option>
              <option value="stop_loss">{t('workshop.ledger.outcome.stop_loss', lang)}</option>
            </select>
            <input
              className="input cw-num-inp"
              type="number"
              min={0}
              step={0.5}
              value={formCost}
              onChange={(e) => setFormCost(e.target.value)}
              placeholder="成本 D"
            />
            <input
              className="input cw-num-inp"
              type="number"
              min={0}
              step={0.5}
              value={formSell}
              onChange={(e) => setFormSell(e.target.value)}
              placeholder="卖价 D"
            />
            <button type="button" className="btn primary sm" onClick={submitLedger}>
              {t('workshop.ledger.save', lang)}
            </button>
          </div>
        )}

        {ledger.length === 0 ? (
          <div className="cw-ledger-empty">{t('workshop.ledger.empty', lang)}</div>
        ) : (
          <table className="cw-table">
            <tbody>
              {ledger.map((e) => {
                const net = Math.round((e.sellDiv - e.costDiv) * 10) / 10
                return (
                  <tr key={e.id}>
                    <td className="cw-item-title">{e.itemName}</td>
                    <td>
                      <span className={`cw-tag ${e.outcome === 'hit' ? 'ok' : e.outcome === 'collateral' ? 'gold' : 'bad'}`}>
                        {t(`workshop.ledger.outcome.${e.outcome}`, lang)}
                      </span>
                    </td>
                    <td className="num">{e.costDiv} D</td>
                    <td className="num">{e.sellDiv} D</td>
                    <td className={`num cw-profit-big${net >= 0 ? ' pos' : ' neg'}`}>
                      {net >= 0 ? '+' : ''}
                      {net} D
                    </td>
                    <td className="num">
                      <button type="button" className="btn sm" onClick={() => onRemoveLedger(e.id)}>
                        ×
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
