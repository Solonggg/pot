/**
 * 查价器核心交互面板（服务游戏内深色简化浮窗与主窗口「实时物价 → 查价器」浅色双列工作区）：
 *   - 4 层极简骨架：物品标题栏（浮窗内自带拖拽与图钉/关闭）→ 预设与扁平词缀行 → 单行筛选条 → 摘要与本地化挂单；
 *   - 整行点击勾选词缀即时重查，数值下限防抖自动重查，挂单词缀按当前界面语言自动本地化；
 *   - 本地 poe.ninja 底价 / 现价轻量化并入报价摘要行右侧，无独立大横幅与冗余控件。
 * author: wangjie
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  buildInitialPriceCheckQuery,
  buildPriceCheckMatcherIndex,
  formatTradeCurrencyShort,
  localizeTradeModLine,
  parsePriceCheckClipboard,
  type AffinityTier,
  type ParsedPriceItem,
  type ParsedPriceMod,
  type PriceCheckCatalog,
  type PriceCheckConfig,
  type PriceCheckEquipmentFilter,
  type PriceCheckHistoryEntry,
  type PriceCheckLocalEstimate,
  type PriceCheckModFilter,
  type PriceCheckQueryInput,
  type PriceCheckQuickPreset,
  type PriceCheckSearchResult,
  type TradeSearchStatus,
  type TradeStatDomain
} from '@shared/price-check'
import { formatPrice } from '@shared/prices'
import type { DisplayLang } from '@shared/modifier'
import { t as tr } from '../../i18n'

export interface PriceCheckOverlayControls {
  pinned: boolean
  onTogglePin: () => void
  onClose: () => void
  onScanClipboard: () => void
}

export interface PriceCheckPanelProps {
  mode: 'overlay' | 'view'
  lang: DisplayLang
  league: string
  divinePriceEx: number
  config: PriceCheckConfig
  catalog: PriceCheckCatalog | null
  rawText: string | null
  scanSeq: number
  scanError?: string | null
  history?: PriceCheckHistoryEntry[]
  overlayControls?: PriceCheckOverlayControls
  onSelectHistory?: (rawText: string) => void
  onRecordResult?: (item: ParsedPriceItem, result: PriceCheckSearchResult) => void
}

const NUMERIC_DEBOUNCE_MS = 380

function relativeIndexed(iso: string, lang: DisplayLang): string {
  if (!iso) return '—'
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms) || ms < 0) return tr('time.justNow', lang)
  const min = Math.floor(ms / 60_000)
  if (min < 1) return lang === 'en' ? 'now' : lang === 'tw' ? '剛剛' : '刚刚'
  if (min < 60) return lang === 'en' ? `${min}m` : `${min}分`
  const hr = Math.floor(min / 60)
  if (hr < 24) return lang === 'en' ? `${hr}h` : lang === 'tw' ? `${hr}時` : `${hr}时`
  return lang === 'en' ? `${Math.floor(hr / 24)}d` : `${Math.floor(hr / 24)}天`
}

function domainBadge(domain: TradeStatDomain, lang: DisplayLang, affinityTier?: AffinityTier): { text: string; cls: string } {
  if (affinityTier === 'greater') {
    return { text: lang === 'en' ? 'High' : lang === 'tw' ? '高階' : '高阶', cls: 'pc-tag-greater' }
  }
  if (affinityTier === 'moderate') {
    return { text: lang === 'en' ? 'Mid' : lang === 'tw' ? '中階' : '中阶', cls: 'pc-tag-moderate' }
  }
  if (affinityTier === 'lesser') {
    return { text: lang === 'en' ? 'Low' : lang === 'tw' ? '低階' : '低阶', cls: 'pc-tag-lesser' }
  }
  switch (domain) {
    case 'fractured':
      return { text: lang === 'en' ? 'Frac' : '裂', cls: 'pc-tag-frac' }
    case 'desecrated':
      return { text: lang === 'en' ? 'Des' : lang === 'tw' ? '褻' : '渎', cls: 'pc-tag-des' }
    case 'enchant':
      return { text: lang === 'en' ? 'Ench' : '附', cls: 'pc-tag-ench' }
    case 'implicit':
      return { text: lang === 'en' ? 'Imp' : '固', cls: 'pc-tag-imp' }
    case 'rune':
      return { text: lang === 'en' ? 'Rune' : '符', cls: 'pc-tag-rune' }
    case 'skill':
      return { text: lang === 'en' ? 'Skill' : '技', cls: 'pc-tag-skill' }
    case 'pseudo':
      return { text: lang === 'en' ? 'Sum' : lang === 'tw' ? '總' : '总', cls: 'pc-tag-pseudo' }
    case 'crafted':
      return { text: lang === 'en' ? 'Craft' : '工', cls: 'pc-tag-ench' }
    default:
      return { text: lang === 'en' ? 'Exp' : lang === 'tw' ? '顯' : '显', cls: 'pc-tag-exp' }
  }
}

function localizedModLabel(mod: ParsedPriceMod, lang: DisplayLang): string {
  const tpl =
    lang === 'cn'
      ? mod.statTextCn || mod.statTextTw || mod.statTextEn
      : lang === 'tw'
        ? mod.statTextTw || mod.statTextEn
        : mod.statTextEn
  if (!tpl) return mod.displayText
  const clean = tpl.replace(/\s*\((?:local|區域|区域|局部|本地)\)\s*$/i, '').replace(/\n+/g, ' / ')
  if (mod.values.length === 0) return clean
  let idx = 0
  return clean.replace(/([+-]?)#/g, (_m, sign: string) => {
    const v = mod.values[idx++] ?? mod.rollValue
    if (v == null) return `${sign}#`
    const s = String(v)
    if (sign === '+') return v < 0 ? s : `+${s}`
    if (sign === '-') return v < 0 ? s : `-${s}`
    return s
  })
}

function formatSummaryPrice(ex: number | null, div: number | null, divinePriceEx: number): string {
  if (ex == null) return '—'
  if (div != null && div >= 1) return `${div} div`
  return formatPrice(ex, divinePriceEx)
}

function formatCompactFloor(ex: number, div: number | null, divinePriceEx: number): string {
  if (div != null && div >= 1) return `${div}d`
  return formatPrice(ex, divinePriceEx)
}

function cycleTriState(v: 'any' | 'true' | 'false'): 'any' | 'true' | 'false' {
  if (v === 'any') return 'false'
  if (v === 'false') return 'true'
  return 'any'
}

function isPresetActive(
  preset: PriceCheckQuickPreset,
  query: PriceCheckQueryInput,
  activePresetId: string | null
): boolean {
  if (preset.exactValues !== undefined) return activePresetId === preset.id
  const enabledUids = query.stats.filter((s) => s.enabled).map((s) => s.uid)
  if (enabledUids.length !== preset.modUids.length) return false
  const target = new Set(preset.modUids)
  return enabledUids.every((u) => target.has(u))
}

export function PriceCheckPanel({
  mode,
  lang,
  league,
  divinePriceEx,
  config,
  catalog,
  rawText,
  scanSeq,
  scanError,
  history,
  overlayControls,
  onSelectHistory,
  onRecordResult
}: PriceCheckPanelProps): JSX.Element {
  const t = useCallback((k: string, vars?: Record<string, string | number>) => tr(k, lang, vars), [lang])

  const index = useMemo(() => (catalog ? buildPriceCheckMatcherIndex(catalog) : null), [catalog])

  const parsed = useMemo(() => {
    if (!rawText || !index) return null
    return parsePriceCheckClipboard(rawText, index, config.relaxPct)
  }, [rawText, index, config.relaxPct])

  const [query, setQuery] = useState<PriceCheckQueryInput | null>(null)
  const [activePresetId, setActivePresetId] = useState<string | null>(null)
  const [localEst, setLocalEst] = useState<PriceCheckLocalEstimate | null>(null)
  const [result, setResult] = useState<PriceCheckSearchResult | null>(null)
  const [searching, setSearching] = useState(false)
  const [expandedListingId, setExpandedListingId] = useState<string | null>(null)

  const reqSeqRef = useRef(0)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearDebounce = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
  }, [])

  useEffect(() => clearDebounce, [clearDebounce])

  const runSearch = useCallback(
    async (q: PriceCheckQueryInput, itemForRecord?: ParsedPriceItem | null) => {
      clearDebounce()
      const seq = ++reqSeqRef.current
      setSearching(true)
      try {
        const res = await window.pot.priceCheck.search(q)
        if (seq !== reqSeqRef.current) return
        setResult(res)
        if (res.ok && itemForRecord && onRecordResult) {
          onRecordResult(itemForRecord, res)
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return
        setResult({
          ok: false,
          total: 0,
          searchId: null,
          webUrl: '',
          listings: [],
          medianEx: null,
          medianDiv: null,
          minEx: null,
          minDiv: null,
          p25Ex: null,
          p75Ex: null,
          divinePriceEx,
          cached: false,
          fetchedAt: new Date().toISOString(),
          error: err instanceof Error ? err.message : String(err)
        })
      } finally {
        if (seq === reqSeqRef.current) setSearching(false)
      }
    },
    [clearDebounce, divinePriceEx, onRecordResult]
  )

  const scheduleSearch = useCallback(
    (q: PriceCheckQueryInput, itemForRecord?: ParsedPriceItem | null) => {
      clearDebounce()
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null
        void runSearch(q, itemForRecord)
      }, NUMERIC_DEBOUNCE_MS)
    },
    [clearDebounce, runSearch]
  )

  // 新物品扫描进来：重置筛选态、0ms 拉本地参考价并自动发起首轮查价
  useEffect(() => {
    clearDebounce()
    setExpandedListingId(null)
    if (!parsed || !parsed.ok) {
      setQuery(null)
      setLocalEst(null)
      setResult(null)
      setActivePresetId(null)
      return
    }
    const initQ = buildInitialPriceCheckQuery(parsed, config, league)
    setQuery(initQ)
    setActivePresetId(parsed.quickPresets[0]?.id ?? null)
    setResult(null)

    let alive = true
    window.pot?.priceCheck
      ?.localEstimate({
        league,
        nameEn: parsed.nameEn,
        baseTypeEn: parsed.baseTypeEn,
        rarity: parsed.rarity,
        gemLevel: parsed.gemLevel
      })
      .then((est) => {
        if (alive) setLocalEst(est)
      })
      .catch(() => {
        if (alive) setLocalEst(null)
      })

    void runSearch(initQ, parsed)
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, scanSeq, league])

  const commitQueryImmediate = (nextQ: PriceCheckQueryInput): void => {
    setQuery(nextQ)
    void runSearch(nextQ, parsed)
  }

  const updateModFilter = (uid: string, patch: Partial<PriceCheckModFilter>, immediate: boolean): void => {
    if (!query) return
    setActivePresetId(null)
    const nextQ: PriceCheckQueryInput = {
      ...query,
      stats: query.stats.map((s) => (s.uid === uid ? { ...s, ...patch } : s))
    }
    setQuery(nextQ)
    if (immediate) void runSearch(nextQ, parsed)
    else scheduleSearch(nextQ, parsed)
  }

  const updateEquipFilter = (
    key: keyof PriceCheckEquipmentFilter,
    patch: Partial<{ enabled: boolean; min?: number }>,
    immediate: boolean
  ): void => {
    if (!query) return
    const cur = query.equipment?.[key] ?? { enabled: false }
    const nextQ: PriceCheckQueryInput = {
      ...query,
      equipment: {
        ...(query.equipment ?? {}),
        [key]: { ...cur, ...patch }
      }
    }
    setQuery(nextQ)
    if (immediate) void runSearch(nextQ, parsed)
    else scheduleSearch(nextQ, parsed)
  }

  const applyPreset = (preset: PriceCheckQuickPreset): void => {
    if (!query || !parsed) return
    const uidSet = new Set(preset.modUids)
    const modByUid = new Map(parsed.mods.map((m) => [m.uid, m]))
    const nextStats = query.stats.map((s) => {
      const enabled = uidSet.has(s.uid)
      const mod = modByUid.get(s.uid)
      if (!enabled) return { ...s, enabled: false }
      if (preset.exactValues === true && mod?.rollValue != null) {
        return { ...s, enabled: true, min: mod.rollValue, max: mod.isSeedMod ? mod.rollValue : undefined }
      }
      if (preset.exactValues === false) {
        return { ...s, enabled: true, min: undefined, max: undefined }
      }
      return { ...s, enabled: true }
    })
    setActivePresetId(preset.id)
    commitQueryImmediate({ ...query, stats: nextStats })
  }

  const toggleStatus = (status: TradeSearchStatus): void => {
    if (!query || query.status === status) return
    commitQueryImmediate({ ...query, status })
  }

  const openInBrowser = (): void => {
    if (!result?.webUrl) return
    void window.pot?.priceCheck?.openWeb(result.webUrl)
  }

  const renderOverlayActions = (showClipboard: boolean): JSX.Element | null => {
    if (mode !== 'overlay' || !overlayControls) return null
    return (
      <div className="pc-head-actions">
        {showClipboard && (
          <button
            type="button"
            className="pc-hud-btn"
            aria-label={t('pc.scanClipboard')}
            title={t('pc.scanClipboard')}
            onClick={overlayControls.onScanClipboard}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="8" y="4" width="8" height="4" rx="1" />
              <path d="M16 6h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
            </svg>
          </button>
        )}
        <button
          type="button"
          className="pc-hud-btn"
          aria-pressed={overlayControls.pinned}
          aria-label={t('pc.pin')}
          title={t('pc.pin')}
          onClick={overlayControls.onTogglePin}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1h1V4H7v2h1a1 1 0 0 1 1 1z" />
          </svg>
        </button>
        <button
          type="button"
          className="pc-hud-btn"
          aria-label={t('app.close')}
          title="Esc"
          onClick={overlayControls.onClose}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    )
  }

  const renderFallbackHead = (): JSX.Element | null => {
    if (mode !== 'overlay') return null
    return (
      <div className="pc-item-head pc-item-head-fallback">
        <div className="pc-item-main">
          <span className="pc-item-name">{t('pc.title')}</span>
        </div>
        {renderOverlayActions(true)}
      </div>
    )
  }

  if (scanError && (!parsed || !parsed.ok)) {
    return (
      <div className={`pc-panel pc-mode-${mode}`}>
        {renderFallbackHead()}
        <div className="pc-empty-wrap">
          <div className="pc-empty-card pc-error-note">{scanError}</div>
        </div>
      </div>
    )
  }

  if (!parsed) {
    return (
      <div className={`pc-panel pc-mode-${mode}`}>
        {renderFallbackHead()}
        <div className="pc-empty-wrap">
          <div className="pc-empty-card">
            <div className="pc-empty-title">{t('pc.emptyTitle')}</div>
            <div className="pc-empty-keys">
              <kbd>{config.hotkey}</kbd>
              <span>{t('pc.emptyCheck')}</span>
              <kbd>{config.pinHotkey}</kbd>
              <span>{t('pc.emptyPin')}</span>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!parsed.ok || !query) {
    return (
      <div className={`pc-panel pc-mode-${mode}`}>
        {renderFallbackHead()}
        <div className="pc-empty-wrap">
          <div className="pc-empty-card pc-error-note">{parsed.error || t('pc.parseFail')}</div>
        </div>
      </div>
    )
  }

  const titleName =
    lang === 'cn'
      ? parsed.displayName.cn || parsed.nameRaw
      : lang === 'tw'
        ? parsed.displayName.tw || parsed.nameRaw
        : parsed.displayName.en || parsed.nameRaw
  const baseLabel =
    lang === 'cn'
      ? parsed.displayBase.cn || parsed.baseTypeRaw
      : lang === 'tw'
        ? parsed.displayBase.tw || parsed.baseTypeRaw
        : parsed.displayBase.en || parsed.baseTypeRaw
  const showBaseSub = !!baseLabel && baseLabel.toLowerCase() !== titleName.toLowerCase()

  const filterByUid = new Map(query.stats.map((s) => [s.uid, s]))
  const isNonUniqueGear =
    (parsed.rarity === 'rare' || parsed.rarity === 'magic' || parsed.rarity === 'normal') &&
    parsed.tradeCategory != null &&
    !parsed.tradeCategory.startsWith('map.') &&
    !parsed.tradeCategory.startsWith('currency')

  // 装备基础属性细栏（武器 DPS / 防具三防 / 精魂；珠宝与通货完全隐藏）
  const eqToggles: Array<{ key: keyof PriceCheckEquipmentFilter; label: string; value: number }> = []
  if (parsed.rarity !== 'unique') {
    if (parsed.combat.dps) eqToggles.push({ key: 'dps', label: 'DPS', value: parsed.combat.dps })
    else {
      if (parsed.combat.pdps) eqToggles.push({ key: 'pdps', label: 'pDPS', value: parsed.combat.pdps })
      if (parsed.combat.edps) eqToggles.push({ key: 'edps', label: 'eDPS', value: parsed.combat.edps })
    }
    if (parsed.combat.armour) eqToggles.push({ key: 'ar', label: t('pc.eq.ar'), value: parsed.combat.armour })
    if (parsed.combat.evasion) eqToggles.push({ key: 'ev', label: t('pc.eq.ev'), value: parsed.combat.evasion })
    if (parsed.combat.es) eqToggles.push({ key: 'es', label: t('pc.eq.es'), value: parsed.combat.es })
    if (parsed.combat.spirit) eqToggles.push({ key: 'spirit', label: t('pc.eq.spirit'), value: parsed.combat.spirit })
  }
  if (parsed.runeSockets && parsed.runeSockets >= 2 && parsed.tradeCategory !== 'jewel') {
    eqToggles.push({ key: 'runeSockets', label: t('pc.eq.sockets'), value: parsed.runeSockets })
  }

  const showIlvlInput = isNonUniqueGear && parsed.itemLevel != null && parsed.tradeCategory !== 'jewel'
  const showEqBar = eqToggles.length > 0 || showIlvlInput
  const showCorruptedBtn = parsed.rarity !== 'currency' && parsed.rarity !== 'divination'
  const showSameBaseBtn = isNonUniqueGear && !!parsed.baseTypeEn
  const showListingMods =
    parsed.specialUniqueKey != null || parsed.rarity === 'rare' || parsed.rarity === 'magic'

  const weaponSubMetrics: string[] = []
  if (parsed.rarity !== 'unique' && parsed.combat.dps) {
    if (parsed.combat.pdps) weaponSubMetrics.push(`pDPS ${Math.round(parsed.combat.pdps)}`)
    if (parsed.combat.edps) weaponSubMetrics.push(`eDPS ${Math.round(parsed.combat.edps)}`)
  }

  const renderModRow = (mod: ParsedPriceMod, isPseudo = false): JSX.Element => {
    const flt = filterByUid.get(mod.uid)
    const badge = domainBadge(mod.domain, lang, mod.affinityTier)
    const enabled = !!flt?.enabled
    const hasNumeric = isPseudo || (mod.rollValue != null && !mod.affinityTier)
    const labelText = localizedModLabel(mod, lang)

    const toggleRow = (): void => {
      if (!mod.matched) return
      updateModFilter(mod.uid, { enabled: !enabled }, true)
    }

    return (
      <div
        key={mod.uid}
        className={`pc-mod-row${isPseudo ? ' pc-mod-pseudo' : ''}${enabled ? ' is-on' : ''}${!mod.matched ? ' is-unmatched' : ''}`}
        onClick={toggleRow}
      >
        <input
          type="checkbox"
          disabled={!mod.matched}
          checked={enabled}
          aria-label={labelText}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            if (!mod.matched) return
            updateModFilter(mod.uid, { enabled: e.target.checked }, true)
          }}
        />
        <span className={`pc-tag ${badge.cls}`}>{badge.text}</span>
        {mod.tier != null && <span className="pc-tier">T{mod.tier}</span>}
        <span className="pc-mod-text" title={mod.rawText}>
          {labelText}
          {mod.rollRange && (
            <em className="pc-roll-range">
              ({mod.rollRange[0]}–{mod.rollRange[1]})
            </em>
          )}
        </span>
        {!mod.matched ? (
          <span className="pc-unmatched-badge">{t('pc.unmatched')}</span>
        ) : hasNumeric ? (
          <input
            type="number"
            className="input pc-num-inp"
            aria-label={`${labelText} ${t('pc.minPlaceholder')}`}
            title={t('pc.minPlaceholder')}
            placeholder={t('pc.minPlaceholder')}
            value={flt?.min ?? ''}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query) {
                e.stopPropagation()
                void runSearch(query, parsed)
              }
            }}
            onChange={(e) => {
              const v = e.target.value === '' ? undefined : Number(e.target.value)
              updateModFilter(mod.uid, { enabled: true, min: Number.isFinite(v) ? v : undefined }, false)
            }}
          />
        ) : null}
      </div>
    )
  }

  const itemColumn = (
    <div className="pc-col-item">
      {/* 第 1 层：合并单行物品标题（浮窗模式自带拖拽与图钉/关闭） */}
      <div className={`pc-item-head rarity-${parsed.rarity}`}>
        <div className="pc-item-main">
          <span className="pc-item-name" title={titleName}>
            {titleName}
          </span>
          {showBaseSub && <span className="pc-item-base">{baseLabel}</span>}
          {!showBaseSub && parsed.stackSize != null && parsed.stackSize > 1 && (
            <span className="pc-item-base">{t('pc.stack', { n: parsed.stackSize })}</span>
          )}
          {parsed.itemLevel != null && parsed.rarity !== 'currency' && parsed.rarity !== 'gem' && (
            <span className="pc-meta-pill">i{parsed.itemLevel}</span>
          )}
          {parsed.areaLevel != null && <span className="pc-meta-pill">Lv{parsed.areaLevel}</span>}
          {parsed.waystoneTier != null && <span className="pc-meta-pill">T{parsed.waystoneTier}</span>}
          {parsed.gemLevel != null && <span className="pc-meta-pill">Lv{parsed.gemLevel}</span>}
          {parsed.gemSockets != null && parsed.gemSockets > 0 && (
            <span className="pc-meta-pill">{parsed.gemSockets}S</span>
          )}
          {parsed.runeSockets != null && parsed.runeSockets > 0 && (
            <span className="pc-meta-pill">{parsed.runeSockets}S</span>
          )}
          {parsed.quality != null && parsed.quality > 0 && <span className="pc-meta-pill">Q{parsed.quality}%</span>}
          {parsed.unidentified && <span className="pc-meta-pill warn">{t('pc.flag.unid')}</span>}
          {parsed.corrupted && !parsed.twiceCorrupted && (
            <span className="pc-meta-pill danger">{t('pc.flag.corruptedShort')}</span>
          )}
          {parsed.twiceCorrupted && <span className="pc-meta-pill danger">{t('pc.flag.twiceCorrupted')}</span>}
          {parsed.sanctified && <span className="pc-meta-pill gold">{t('pc.flag.sanctifiedShort')}</span>}
          {parsed.mutated && <span className="pc-meta-pill gold">{t('pc.flag.mutated')}</span>}
          {parsed.mirrored && <span className="pc-meta-pill">{t('pc.flag.mirrored')}</span>}
        </div>
        {renderOverlayActions(false)}
      </div>

      {/* 第 2 层：极简预设条 + 装备细栏（按需） + 扁平词缀列表 */}
      {parsed.quickPresets.length > 0 && (
        <div className="pc-presets" role="toolbar" aria-label={t('pc.presetsAria')}>
          {parsed.quickPresets.map((pr) => {
            const active = isPresetActive(pr, query, activePresetId)
            return (
              <button
                key={pr.id}
                type="button"
                className={`pc-preset-btn${active ? ' active' : ''}`}
                aria-pressed={active}
                onClick={() => applyPreset(pr)}
              >
                {pr.label[lang]}
              </button>
            )
          })}
        </div>
      )}

      {showEqBar && (
        <div className="pc-eq-bar">
          {eqToggles.map(({ key, label, value }) => {
            const ef = query.equipment?.[key]
            const enabled = !!ef?.enabled
            return (
              <div
                key={key}
                className={`pc-eq-item${enabled ? ' active' : ''}`}
                onClick={() =>
                  updateEquipFilter(
                    key,
                    {
                      enabled: !enabled,
                      min: ef?.min ?? Math.floor(value * (1 - config.relaxPct / 100))
                    },
                    true
                  )
                }
              >
                <input
                  type="checkbox"
                  checked={enabled}
                  aria-label={label}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    updateEquipFilter(
                      key,
                      {
                        enabled: e.target.checked,
                        min: ef?.min ?? Math.floor(value * (1 - config.relaxPct / 100))
                      },
                      true
                    )
                  }
                />
                <span className="pc-eq-name">{label}</span>
                <input
                  type="number"
                  className="input pc-num-inp pc-eq-inp"
                  aria-label={`${label} ${t('pc.minPlaceholder')}`}
                  value={ef?.min ?? ''}
                  placeholder={String(Math.round(value))}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && query) {
                      e.stopPropagation()
                      void runSearch(query, parsed)
                    }
                  }}
                  onChange={(e) => {
                    const v = e.target.value === '' ? undefined : Number(e.target.value)
                    updateEquipFilter(key, { enabled: true, min: Number.isFinite(v) ? v : undefined }, false)
                  }}
                />
              </div>
            )
          })}
          {weaponSubMetrics.length > 0 && (
            <span className="pc-eq-sub">{weaponSubMetrics.join(' · ')}</span>
          )}
          {showIlvlInput && (
            <label className="pc-ilvl-inline">
              <span>iLvl</span>
              <input
                type="number"
                className="input pc-num-inp pc-ilvl-inp"
                aria-label="iLvl min"
                value={query.ilvlMin ?? ''}
                placeholder="—"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && query) void runSearch(query, parsed)
                }}
                onChange={(e) => {
                  const v = e.target.value === '' ? undefined : Number(e.target.value)
                  const nextQ = { ...query, ilvlMin: Number.isFinite(v) ? v : undefined }
                  setQuery(nextQ)
                  scheduleSearch(nextQ, parsed)
                }}
              />
            </label>
          )}
        </div>
      )}

      {(parsed.mods.length > 0 || parsed.pseudoMods.length > 0) && (
        <div className="pc-mods-list">
          {parsed.mods.map((mod) => renderModRow(mod, false))}
          {parsed.pseudoMods.length > 0 && (
            <div className="pc-pseudo-sep">
              <span>{t('pc.pseudoGroup')}</span>
            </div>
          )}
          {parsed.pseudoMods.map((pm) => renderModRow(pm, true))}
        </div>
      )}

      {/* 第 3 层：单行极简筛选条（三段状态 + 腐化 + 同底材 + 市集 ↗） */}
      <div className="pc-toolbar">
        <div className="pc-toolbar-left">
          <div className="pc-seg" role="group" aria-label={t('pc.defaultStatus')}>
            {(
              [
                ['securable', t('pc.status.securable')],
                ['available', t('pc.status.available')],
                ['any', t('pc.status.any')]
              ] as const
            ).map(([st, label]) => (
              <button
                key={st}
                type="button"
                className={`pc-seg-btn${query.status === st ? ' active' : ''}`}
                aria-pressed={query.status === st}
                onClick={() => toggleStatus(st)}
              >
                {label}
              </button>
            ))}
          </div>

          {showCorruptedBtn && (
            <button
              type="button"
              className={`pc-tool-btn${query.corrupted !== 'any' ? ' active' : ''}`}
              aria-pressed={query.corrupted !== 'any'}
              onClick={() => commitQueryImmediate({ ...query, corrupted: cycleTriState(query.corrupted) })}
            >
              {query.corrupted === 'any'
                ? t('pc.corrupted.any')
                : query.corrupted === 'true'
                  ? t('pc.corrupted.yes')
                  : t('pc.corrupted.no')}
            </button>
          )}

          {showSameBaseBtn && (
            <button
              type="button"
              className={`pc-tool-btn${query.useBaseType ? ' active' : ''}`}
              aria-pressed={query.useBaseType}
              onClick={() => commitQueryImmediate({ ...query, useBaseType: !query.useBaseType })}
            >
              {t('pc.exactBase')}
            </button>
          )}
        </div>

        <div className="pc-toolbar-right">
          <button
            type="button"
            className="pc-trade-btn"
            disabled={!result?.webUrl}
            onClick={openInBrowser}
          >
            {t('pc.openTrade')}
          </button>
        </div>
      </div>
    </div>
  )

  const summarySecondary = (() => {
    if (!result?.ok || result.medianEx == null) return null
    if (result.medianDiv != null && result.medianDiv >= 1) {
      return `≈ ${Math.round(result.medianEx)} ex`
    }
    if (result.medianDiv != null && result.medianDiv >= 0.2) {
      return `≈ ${result.medianDiv.toFixed(2)} div`
    }
    return null
  })()

  const resultsColumn = (
    <div className="pc-col-results">
      {/* 第 4 层：报价摘要行（含轻量化本地底价/ninja 参考）+ 扁平本地化挂单 */}
      <div className="pc-summary">
        <div className="pc-summary-main">
          <strong className="pc-summary-val">
            {searching && !result
              ? '…'
              : result?.ok && result.medianEx != null
                ? formatSummaryPrice(result.medianEx, result.medianDiv, result.divinePriceEx)
                : '—'}
          </strong>
          {summarySecondary && <span className="pc-summary-sub">{summarySecondary}</span>}
          {searching && result && <span className="pc-busy-dot" aria-label={t('pc.searching')} />}
        </div>

        <div className="pc-summary-meta">
          {localEst && (
            <span className="pc-local-inline">
              {localEst.isVariableUnique ? (
                <>
                  {t('pc.localFloor')} {formatCompactFloor(localEst.priceEx, localEst.priceDiv, divinePriceEx)}
                </>
              ) : (
                <>
                  {t('pc.localNinja')} {formatSummaryPrice(localEst.priceEx, localEst.priceDiv, divinePriceEx)}
                  {localEst.trend7d != null && Math.abs(localEst.trend7d) >= 0.1 && (
                    <em className={`pc-trend-inline ${localEst.trend7d > 0 ? 'up' : 'down'}`}>
                      {' · '}
                      {localEst.trend7d > 0 ? '+' : ''}
                      {localEst.trend7d.toFixed(1)}%
                    </em>
                  )}
                </>
              )}
            </span>
          )}
          {localEst && result?.ok && <span className="pc-meta-sep" aria-hidden="true">·</span>}
          {result?.ok && <span>{t('pc.totalHits', { n: result.total })}</span>}
          {result?.cached && <span className="pc-cached-tag">{t('pc.cached')}</span>}
        </div>
      </div>

      <div className="pc-listings-wrap">
        {searching && !result ? (
          <div className="pc-state-msg">{t('pc.searching')}</div>
        ) : result && !result.ok ? (
          <div className="pc-state-msg error">
            <span>{result.error}</span>
            <div className="pc-state-actions">
              <button type="button" className="pc-tool-btn" onClick={() => void runSearch(query, parsed)}>
                {t('pc.retry')}
              </button>
              {result.webUrl && (
                <button type="button" className="pc-tool-btn" onClick={openInBrowser}>
                  {t('pc.openTrade')}
                </button>
              )}
            </div>
          </div>
        ) : result && result.listings.length === 0 ? (
          <div className="pc-state-msg">
            <span>{t('pc.noListings')}</span>
            <div className="pc-state-actions">
              {parsed.quickPresets.length > 1 &&
                isPresetActive(parsed.quickPresets[0], query, activePresetId) && (
                  <button
                    type="button"
                    className="pc-tool-btn active"
                    onClick={() => applyPreset(parsed.quickPresets[1])}
                  >
                    {parsed.quickPresets[1].label[lang]}
                  </button>
                )}
              {query.status === 'securable' && (
                <button type="button" className="pc-tool-btn" onClick={() => toggleStatus('available')}>
                  {t('pc.tryAvailable')}
                </button>
              )}
            </div>
          </div>
        ) : result ? (
          <div className="pc-listings">
            {result.listings.map((item) => {
              const expanded = expandedListingId === item.id
              const visibleMods = (expanded ? item.modLines : item.modLines.slice(0, 3)).map((ml) =>
                localizeTradeModLine(ml, index, lang)
              )
              return (
                <div
                  key={item.id}
                  className={`pc-listing-row${expanded ? ' expanded' : ''}`}
                  onClick={() => setExpandedListingId(expanded ? null : item.id)}
                >
                  <div className="pc-listing-top">
                    <span className="pc-listing-price">{formatTradeCurrencyShort(item.amount, item.currency)}</span>
                    <span className="pc-listing-acc" title={item.account}>
                      {item.account || '—'}
                    </span>
                    <span className="pc-listing-flags">
                      {item.ilvl != null && <i>i{item.ilvl}</i>}
                      {item.corrupted && <i className="danger">{t('pc.flag.corruptedShort')}</i>}
                      {item.sanctified && <i className="gold">{t('pc.flag.sanctifiedShort')}</i>}
                    </span>
                    <span className="pc-listing-time">{relativeIndexed(item.indexedAt, lang)}</span>
                  </div>
                  {(showListingMods || expanded) && visibleMods.length > 0 && (
                    <div className="pc-listing-mods">
                      {visibleMods.map((ml, idx) => (
                        <span key={idx} className="pc-listing-mod-line">
                          · {ml}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : null}
      </div>

      {mode === 'view' && history && history.length > 0 && (
        <div className="pc-history">
          <div className="pc-history-head">{t('pc.recentHistory')}</div>
          <div className="pc-history-list">
            {history.map((h) => (
              <button
                key={h.id}
                type="button"
                className={`pc-history-item rarity-${h.rarity}`}
                onClick={() => onSelectHistory?.(h.rawText)}
              >
                <span className="pc-history-name">{h.displayName}</span>
                <span className="pc-history-price">
                  {h.medianEx != null ? formatSummaryPrice(h.medianEx, h.medianDiv, divinePriceEx) : '—'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )

  return (
    <div className={`pc-panel pc-mode-${mode}`}>
      {itemColumn}
      {resultsColumn}
    </div>
  )
}
