/**
 * 查价器核心交互面板（同时服务主窗口「实时物价 → 查价器」双列浅色模式与游戏内浮窗深色模式）：
 *   - 自动解析剪贴板物品（EN/TW/CN、Ctrl+C 与 Ctrl+Alt+C 高级词缀、13 类复杂传奇珠宝）；
 *   - 0ms 展示本地 poe.ninja 参考价（高变体暗金自动标明底价参考）；
 *   - 特殊暗金珠宝一键快捷筛选预设（苍白王谕 3 亲和降级、妄想症单大点、信仰棱镜精确等级、永恒珠宝精确种子等）；
 *   - 逐条词缀勾选、min/max 区间、装备 DPS/三防筛选、状态与账号折叠切换，自动查官方 trade2 前 10 单去钓鱼中位价。
 * author: wangjie
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  buildInitialPriceCheckQuery,
  buildPriceCheckMatcherIndex,
  formatTradeCurrencyShort,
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
  onSelectHistory?: (rawText: string) => void
  onRecordResult?: (item: ParsedPriceItem, result: PriceCheckSearchResult) => void
  onOpenOverlay?: (rawText: string) => void
}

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
    return { text: lang === 'en' ? 'Greater' : lang === 'tw' ? '高階' : '高阶', cls: 'pc-tag-greater' }
  }
  if (affinityTier === 'moderate') {
    return { text: lang === 'en' ? 'Mod' : lang === 'tw' ? '中階' : '中阶', cls: 'pc-tag-moderate' }
  }
  if (affinityTier === 'lesser') {
    return { text: lang === 'en' ? 'Lesser' : lang === 'tw' ? '低階' : '低阶', cls: 'pc-tag-lesser' }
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
  return clean.replace(/#/g, () => {
    const v = mod.values[idx++] ?? mod.rollValue
    return v != null ? String(v) : '#'
  })
}

function formatSummaryPrice(ex: number | null, div: number | null, divinePriceEx: number): string {
  if (ex == null) return '—'
  if (div != null && div >= 1) {
    return `${div} div`
  }
  return formatPrice(ex, divinePriceEx)
}

function cycleTriState(v: 'any' | 'true' | 'false'): 'any' | 'true' | 'false' {
  if (v === 'any') return 'false'
  if (v === 'false') return 'true'
  return 'any'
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
  onSelectHistory,
  onRecordResult,
  onOpenOverlay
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

  const runSearch = useCallback(
    async (q: PriceCheckQueryInput, itemForRecord?: ParsedPriceItem | null) => {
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
    [divinePriceEx, onRecordResult]
  )

  // 新物品扫描进来：重置筛选态、0ms 拉本地参考价并自动发起首轮查价
  useEffect(() => {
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

  const updateModFilter = (uid: string, patch: Partial<PriceCheckModFilter>): void => {
    setActivePresetId(null)
    setQuery((prev) =>
      prev
        ? {
            ...prev,
            stats: prev.stats.map((s) => (s.uid === uid ? { ...s, ...patch } : s))
          }
        : prev
    )
  }

  const updateEquipFilter = (
    key: keyof PriceCheckEquipmentFilter,
    patch: Partial<{ enabled: boolean; min?: number }>
  ): void => {
    setQuery((prev) => {
      if (!prev) return prev
      const cur = prev.equipment?.[key] ?? { enabled: false }
      return {
        ...prev,
        equipment: {
          ...(prev.equipment ?? {}),
          [key]: { ...cur, ...patch }
        }
      }
    })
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
    const nextQ: PriceCheckQueryInput = { ...query, stats: nextStats }
    setActivePresetId(preset.id)
    setQuery(nextQ)
    void runSearch(nextQ, parsed)
  }

  const toggleStatus = (status: TradeSearchStatus): void => {
    if (!query) return
    const nextQ: PriceCheckQueryInput = { ...query, status }
    setQuery(nextQ)
    void runSearch(nextQ, parsed)
  }

  const openInBrowser = (): void => {
    if (!result?.webUrl) return
    void window.pot?.priceCheck?.openWeb(result.webUrl)
  }

  if (scanError && (!parsed || !parsed.ok)) {
    return (
      <div className={`pc-panel pc-mode-${mode}`}>
        <div className="pc-empty-card pc-error-note">{scanError}</div>
      </div>
    )
  }

  if (!parsed) {
    return (
      <div className={`pc-panel pc-mode-${mode}`}>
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
    )
  }

  if (!parsed.ok || !query) {
    return (
      <div className={`pc-panel pc-mode-${mode}`}>
        <div className="pc-empty-card pc-error-note">{parsed.error || t('pc.parseFail')}</div>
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
  const eqEntries: Array<{ key: keyof PriceCheckEquipmentFilter; label: string; value: number }> = []
  if (parsed.combat.dps) eqEntries.push({ key: 'dps', label: 'DPS', value: parsed.combat.dps })
  if (parsed.combat.pdps) eqEntries.push({ key: 'pdps', label: 'pDPS', value: parsed.combat.pdps })
  if (parsed.combat.edps) eqEntries.push({ key: 'edps', label: 'eDPS', value: parsed.combat.edps })
  if (parsed.combat.armour) eqEntries.push({ key: 'ar', label: t('pc.eq.ar'), value: parsed.combat.armour })
  if (parsed.combat.evasion) eqEntries.push({ key: 'ev', label: t('pc.eq.ev'), value: parsed.combat.evasion })
  if (parsed.combat.es) eqEntries.push({ key: 'es', label: t('pc.eq.es'), value: parsed.combat.es })
  if (parsed.combat.spirit) eqEntries.push({ key: 'spirit', label: t('pc.eq.spirit'), value: parsed.combat.spirit })
  if (parsed.runeSockets && parsed.runeSockets >= 2) {
    eqEntries.push({ key: 'runeSockets', label: t('pc.eq.sockets'), value: parsed.runeSockets })
  }

  const showListingMods =
    parsed.specialUniqueKey != null || parsed.rarity === 'rare' || parsed.rarity === 'magic'

  const itemColumn = (
    <div className="pc-col-item">
      {/* 物品标题栏 */}
      <div className={`pc-item-head rarity-${parsed.rarity}`}>
        <div className="pc-item-titles">
          <div className="pc-item-name">{titleName}</div>
          {showBaseSub && <div className="pc-item-base">{baseLabel}</div>}
        </div>
        <div className="pc-item-badges">
          {parsed.itemLevel != null && <span className="pc-meta-pill">iLvl {parsed.itemLevel}</span>}
          {parsed.areaLevel != null && <span className="pc-meta-pill">Lv {parsed.areaLevel}</span>}
          {parsed.waystoneTier != null && <span className="pc-meta-pill">T{parsed.waystoneTier}</span>}
          {parsed.gemLevel != null && <span className="pc-meta-pill">Lv {parsed.gemLevel}</span>}
          {parsed.gemSockets != null && parsed.gemSockets > 0 && (
            <span className="pc-meta-pill">{parsed.gemSockets}S</span>
          )}
          {parsed.quality != null && parsed.quality > 0 && <span className="pc-meta-pill">Q{parsed.quality}%</span>}
          {parsed.unidentified && <span className="pc-meta-pill warn">{t('pc.flag.unid')}</span>}
          {parsed.corrupted && !parsed.twiceCorrupted && (
            <span className="pc-meta-pill danger">{t('pc.flag.corrupted')}</span>
          )}
          {parsed.twiceCorrupted && <span className="pc-meta-pill danger">{t('pc.flag.twiceCorrupted')}</span>}
          {parsed.sanctified && <span className="pc-meta-pill gold">{t('pc.flag.sanctified')}</span>}
          {parsed.mutated && <span className="pc-meta-pill gold">{t('pc.flag.mutated')}</span>}
          {parsed.mirrored && <span className="pc-meta-pill">{t('pc.flag.mirrored')}</span>}
          {parsed.advanced && <span className="pc-meta-pill ok">Alt</span>}
        </div>
      </div>

      {/* 本地 poe.ninja 0ms 参考行 */}
      {localEst && (
        <div className="pc-local-bar">
          <span className="pc-local-label">
            {localEst.isVariableUnique ? t('pc.localFloor') : t('pc.localNinja')}
          </span>
          <strong className="pc-local-price">
            {formatSummaryPrice(localEst.priceEx, localEst.priceDiv, divinePriceEx)}
          </strong>
          {localEst.trend7d != null && (
            <span className={`pc-trend ${localEst.trend7d > 0.5 ? 'up' : localEst.trend7d < -0.5 ? 'down' : 'flat'}`}>
              {localEst.trend7d > 0 ? '+' : ''}
              {localEst.trend7d.toFixed(1)}%
            </span>
          )}
          {localEst.quantity != null && (
            <span className="pc-local-qty">{t('pc.listingsCount', { n: localEst.quantity })}</span>
          )}
        </div>
      )}

      {/* 特殊珠宝一键快捷预设（苍白王谕 / 妄想症 / 信仰棱镜 / 可控变形 / 永恒珠宝等） */}
      {parsed.quickPresets.length > 0 && (
        <div className="pc-presets" role="toolbar" aria-label={t('pc.presetsAria')}>
          {parsed.quickPresets.map((pr) => (
            <button
              key={pr.id}
              type="button"
              className="chip"
              aria-pressed={activePresetId === pr.id}
              onClick={() => applyPreset(pr)}
            >
              {pr.label[lang]}
            </button>
          ))}
        </div>
      )}

      {/* 装备属性筛选（DPS / 三防 / 精魂 / 插槽） */}
      {eqEntries.length > 0 && (
        <div className="pc-eq-row">
          {eqEntries.map(({ key, label, value }) => {
            const ef = query.equipment?.[key]
            const enabled = !!ef?.enabled
            return (
              <label key={key} className={`pc-eq-chip${enabled ? ' active' : ''}`}>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) =>
                    updateEquipFilter(key, {
                      enabled: e.target.checked,
                      min: ef?.min ?? Math.floor(value * (1 - config.relaxPct / 100))
                    })
                  }
                />
                <span className="pc-eq-name">{label}</span>
                <input
                  type="number"
                  className="input pc-num-inp pc-eq-inp"
                  aria-label={`${label} min`}
                  value={ef?.min ?? ''}
                  placeholder={String(value)}
                  onChange={(e) => {
                    const v = e.target.value === '' ? undefined : Number(e.target.value)
                    updateEquipFilter(key, { enabled: true, min: Number.isFinite(v) ? v : undefined })
                  }}
                />
              </label>
            )
          })}
        </div>
      )}

      {/* 词缀列表（显式 / 固定 / 附魔 / 分裂 / 渎灵 / 亲和 / Pseudo） */}
      {(parsed.mods.length > 0 || parsed.pseudoMods.length > 0) && (
        <div className="pc-mods-list">
          {parsed.mods.map((mod) => {
            const flt = filterByUid.get(mod.uid)
            const badge = domainBadge(mod.domain, lang, mod.affinityTier)
            const enabled = !!flt?.enabled
            const hasNumeric = mod.rollValue != null && !mod.affinityTier
            return (
              <div
                key={mod.uid}
                className={`pc-mod-row${enabled ? ' is-on' : ''}${!mod.matched ? ' is-unmatched' : ''}`}
              >
                <input
                  type="checkbox"
                  disabled={!mod.matched}
                  checked={enabled}
                  aria-label={mod.displayText}
                  onChange={(e) => {
                    if (!mod.matched) return
                    updateModFilter(mod.uid, { enabled: e.target.checked })
                  }}
                />
                <span className={`pc-tag ${badge.cls}`}>{badge.text}</span>
                {mod.tier != null && <span className="pc-tier">T{mod.tier}</span>}
                <span className="pc-mod-text" title={mod.rawText}>
                  {localizedModLabel(mod, lang)}
                  {mod.rollRange && (
                    <em className="pc-roll-range">
                      ({mod.rollRange[0]}–{mod.rollRange[1]})
                    </em>
                  )}
                </span>
                {!mod.matched ? (
                  <span className="pc-unmatched-badge">{t('pc.unmatched')}</span>
                ) : hasNumeric ? (
                  <div className="pc-mod-nums">
                    <input
                      type="number"
                      className="input pc-num-inp"
                      aria-label="min"
                      placeholder="min"
                      value={flt?.min ?? ''}
                      onChange={(e) => {
                        const v = e.target.value === '' ? undefined : Number(e.target.value)
                        updateModFilter(mod.uid, { enabled: true, min: Number.isFinite(v) ? v : undefined })
                      }}
                    />
                    <input
                      type="number"
                      className="input pc-num-inp"
                      aria-label="max"
                      placeholder="max"
                      value={flt?.max ?? ''}
                      onChange={(e) => {
                        const v = e.target.value === '' ? undefined : Number(e.target.value)
                        updateModFilter(mod.uid, { enabled: true, max: Number.isFinite(v) ? v : undefined })
                      }}
                    />
                  </div>
                ) : null}
              </div>
            )
          })}

          {parsed.pseudoMods.length > 0 && (
            <div className="pc-pseudo-sep">
              <span>{t('pc.pseudoGroup')}</span>
            </div>
          )}
          {parsed.pseudoMods.map((pm) => {
            const flt = filterByUid.get(pm.uid)
            const enabled = !!flt?.enabled
            const badge = domainBadge('pseudo', lang)
            return (
              <div key={pm.uid} className={`pc-mod-row pc-mod-pseudo${enabled ? ' is-on' : ''}`}>
                <input
                  type="checkbox"
                  checked={enabled}
                  aria-label={pm.displayText}
                  onChange={(e) => updateModFilter(pm.uid, { enabled: e.target.checked })}
                />
                <span className={`pc-tag ${badge.cls}`}>{badge.text}</span>
                <span className="pc-mod-text">{localizedModLabel(pm, lang)}</span>
                <div className="pc-mod-nums">
                  <input
                    type="number"
                    className="input pc-num-inp"
                    aria-label="min"
                    placeholder="min"
                    value={flt?.min ?? ''}
                    onChange={(e) => {
                      const v = e.target.value === '' ? undefined : Number(e.target.value)
                      updateModFilter(pm.uid, { enabled: true, min: Number.isFinite(v) ? v : undefined })
                    }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 底部查询控制条 */}
      <div className="pc-controls">
        <div className="pc-controls-chips">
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
              className="chip"
              aria-pressed={query.status === st}
              onClick={() => toggleStatus(st)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className="chip"
            aria-pressed={query.collapse}
            onClick={() => {
              const nextQ = { ...query, collapse: !query.collapse }
              setQuery(nextQ)
              void runSearch(nextQ, parsed)
            }}
          >
            {t('pc.collapse')}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={query.corrupted !== 'any'}
            onClick={() => {
              const nextQ = { ...query, corrupted: cycleTriState(query.corrupted) }
              setQuery(nextQ)
              void runSearch(nextQ, parsed)
            }}
          >
            {query.corrupted === 'any'
              ? t('pc.corrupted.any')
              : query.corrupted === 'true'
                ? t('pc.corrupted.yes')
                : t('pc.corrupted.no')}
          </button>
          {parsed.rarity !== 'currency' && parsed.rarity !== 'gem' && parsed.baseTypeEn && (
            <button
              type="button"
              className="chip"
              aria-pressed={query.useBaseType}
              onClick={() => {
                const nextQ = { ...query, useBaseType: !query.useBaseType }
                setQuery(nextQ)
                void runSearch(nextQ, parsed)
              }}
            >
              {t('pc.exactBase')}
            </button>
          )}
        </div>

        <div className="pc-controls-actions">
          <button
            type="button"
            className="btn primary small"
            disabled={searching}
            onClick={() => void runSearch(query, parsed)}
          >
            {searching ? t('pc.searching') : t('pc.searchNow')}
          </button>
          <button
            type="button"
            className="btn ghost small"
            disabled={!result?.webUrl}
            onClick={openInBrowser}
          >
            {t('pc.openTrade')}
          </button>
          {mode === 'view' && onOpenOverlay && (
            <button
              type="button"
              className="btn ghost small"
              onClick={() => onOpenOverlay(parsed.rawText)}
            >
              {t('pc.openOverlay')}
            </button>
          )}
          {parsed.itemLevel != null && parsed.rarity !== 'currency' && parsed.rarity !== 'gem' && (
            <label className="pc-ilvl-chip">
              <span>iLvl≥</span>
              <input
                type="number"
                className="input pc-num-inp pc-ilvl-inp"
                aria-label="ilvl min"
                value={query.ilvlMin ?? ''}
                placeholder="—"
                onChange={(e) => {
                  const v = e.target.value === '' ? undefined : Number(e.target.value)
                  setQuery((prev) => (prev ? { ...prev, ilvlMin: Number.isFinite(v) ? v : undefined } : prev))
                }}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  )

  const resultsColumn = (
    <div className="pc-col-results">
      {/* 结果摘要栏 */}
      <div className="pc-summary">
        <div className="pc-summary-main">
          <span className="pc-summary-label">{t('pc.median')}</span>
          <strong className="pc-summary-val">
            {searching && !result
              ? '…'
              : result?.ok && result.medianEx != null
                ? formatSummaryPrice(result.medianEx, result.medianDiv, result.divinePriceEx)
                : '—'}
          </strong>
          {result?.ok && result.medianEx != null && result.medianDiv != null && result.medianDiv >= 1 && (
            <span className="pc-summary-sub">≈ {Math.round(result.medianEx)} ex</span>
          )}
        </div>
        <div className="pc-summary-meta">
          {result?.ok && result.minEx != null && (
            <span>
              {t('pc.minPrice')} {formatSummaryPrice(result.minEx, result.minDiv, result.divinePriceEx)}
            </span>
          )}
          {result?.ok && <span>{t('pc.totalHits', { n: result.total })}</span>}
          {result?.cached && <span className="pc-cached-tag">{t('pc.cached')}</span>}
          {result?.rateLimitNote && <span className="pc-rl-tag">RL {result.rateLimitNote}</span>}
        </div>
      </div>

      {/* 挂单列表 / 加载 / 错误 / 空态 */}
      <div className="pc-listings-wrap">
        {searching && !result ? (
          <div className="pc-state-msg">{t('pc.searching')}</div>
        ) : result && !result.ok ? (
          <div className="pc-state-msg error">
            <span>{result.error}</span>
            {result.webUrl && (
              <button type="button" className="btn ghost small" onClick={openInBrowser}>
                {t('pc.openTrade')}
              </button>
            )}
          </div>
        ) : result && result.listings.length === 0 ? (
          <div className="pc-state-msg">
            <span>{t('pc.noListings')}</span>
            {query.status === 'securable' && (
              <button type="button" className="btn ghost small" onClick={() => toggleStatus('available')}>
                {t('pc.tryAvailable')}
              </button>
            )}
          </div>
        ) : result ? (
          <div className="pc-listings">
            {result.listings.map((item) => {
              const expanded = expandedListingId === item.id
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
                  {(showListingMods || expanded) && item.modLines.length > 0 && (
                    <div className="pc-listing-mods">
                      {(expanded ? item.modLines : item.modLines.slice(0, 3)).map((ml, idx) => (
                        <span key={idx} className="pc-listing-mod-line">
                          {ml}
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

      {/* 主窗口模式：近期查价记录 */}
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
