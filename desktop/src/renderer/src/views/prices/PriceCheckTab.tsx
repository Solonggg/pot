/**
 * 主窗口「实时物价 → 查价器」工作区页签：
 *   - 顶部紧凑控制条：快捷键查价开关、查价热键、默认挂单态、读取剪贴板、粘贴文本、打开独立浮窗、同步词库；
 *   - 下方承载双列 PriceCheckPanel（左：解析结果与词缀勾选；右：官方实时挂单与历史记录）；
 *   - 支持 Ctrl+V 直接在页内粘贴任意游戏物品文本即时查价。
 * author: wangjie
 */
import { useCallback, useEffect, useState } from 'react'
import {
  normalizePriceCheckConfig,
  type ParsedPriceItem,
  type PriceCheckCatalog,
  type PriceCheckCatalogStatus,
  type PriceCheckHistoryEntry,
  type PriceCheckSearchResult,
  type TradeSearchStatus
} from '@shared/price-check'
import { PriceCheckPanel } from '../../components/price-check/PriceCheckPanel'
import { Select } from '../../components/Select'
import { Switch } from '../../components/Switch'
import { useAppStore } from '../../store'
import { useT } from '../../i18n'

const HOTKEY_OPTIONS = [
  { value: 'Ctrl+D', label: 'Ctrl+D' },
  { value: 'Alt+D', label: 'Alt+D' },
  { value: 'Ctrl+Shift+D', label: 'Ctrl+Shift+D' },
  { value: 'Alt+Q', label: 'Alt+Q' }
]

const PIN_HOTKEY_OPTIONS = [
  { value: 'Ctrl+Alt+D', label: 'Ctrl+Alt+D' },
  { value: 'Alt+Shift+D', label: 'Alt+Shift+D' }
]

export function PriceCheckTab({ league, divinePriceEx }: { league: string; divinePriceEx: number }): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const config = normalizePriceCheckConfig(settings.priceCheck)

  const [catalog, setCatalog] = useState<PriceCheckCatalog | null>(null)
  const [catStatus, setCatStatus] = useState<PriceCheckCatalogStatus | null>(null)
  const [syncingCat, setSyncingCat] = useState(false)
  const [rawText, setRawText] = useState<string | null>(null)
  const [scanSeq, setScanSeq] = useState(0)
  const [scanError, setScanError] = useState<string | null>(null)
  const [showPaste, setShowPaste] = useState(false)
  const [pasteDraft, setPasteDraft] = useState('')
  const [history, setHistory] = useState<PriceCheckHistoryEntry[]>([])

  useEffect(() => {
    const api = window.pot?.priceCheck
    if (!api) return
    let alive = true
    api.catalog().then((c) => {
      if (alive) setCatalog(c)
    }).catch(() => {})
    api.status().then((st) => {
      if (!alive) return
      setCatStatus(st.catalogStatus)
      if (st.rawText) {
        setRawText(st.rawText)
        setScanSeq(st.scanSeq)
      }
    }).catch(() => {})

    const off = api.onOverlayState((st) => {
      if (!alive) return
      setCatStatus(st.catalogStatus)
      if (st.rawText && st.scanSeq > 0) {
        setRawText(st.rawText)
        setScanSeq(st.scanSeq)
        setScanError(st.scanError)
      }
      if (st.catalogStatus.source === 'live') {
        api.catalog().then((c) => {
          if (alive) setCatalog(c)
        }).catch(() => {})
      }
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  // 页内直接 Ctrl+V 粘贴物品文本立即查价（输入控件聚焦时不拦截）
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (text && (text.includes('--------') || /Rarity:|稀有度[:：]/i.test(text))) {
        e.preventDefault()
        setRawText(text)
        setScanError(null)
        setScanSeq((n) => n + 1)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const updateConfig = (patch: Partial<typeof config>): void => {
    void saveSettings({
      ...settings,
      priceCheck: { ...config, ...patch }
    })
  }

  const readClipboardNow = async (): Promise<void> => {
    const api = window.pot?.priceCheck
    if (!api) return
    const st = await api.scanClipboard({ openOverlay: false })
    setRawText(st.rawText)
    setScanError(st.scanError)
    setScanSeq((n) => Math.max(n + 1, st.scanSeq))
  }

  const submitPaste = (): void => {
    const trimmed = pasteDraft.trim()
    if (!trimmed) return
    setRawText(trimmed)
    setScanError(null)
    setScanSeq((n) => n + 1)
    setShowPaste(false)
  }

  const syncCatalogNow = async (): Promise<void> => {
    const api = window.pot?.priceCheck
    if (!api || syncingCat) return
    setSyncingCat(true)
    try {
      const res = await api.syncCatalog()
      setCatStatus(res.status)
      if (res.ok) {
        const fresh = await api.catalog()
        setCatalog(fresh)
      }
    } finally {
      setSyncingCat(false)
    }
  }

  const handleRecordResult = useCallback(
    (item: ParsedPriceItem, res: PriceCheckSearchResult) => {
      const name =
        lang === 'cn'
          ? item.displayName.cn || item.nameRaw
          : lang === 'tw'
            ? item.displayName.tw || item.nameRaw
            : item.displayName.en || item.nameRaw
      const base =
        lang === 'cn'
          ? item.displayBase.cn || item.baseTypeRaw
          : lang === 'tw'
            ? item.displayBase.tw || item.baseTypeRaw
            : item.displayBase.en || item.baseTypeRaw
      setHistory((prev) => {
        const filtered = prev.filter((x) => x.rawText !== item.rawText)
        const next: PriceCheckHistoryEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          scannedAt: new Date().toISOString(),
          rawText: item.rawText,
          displayName: name,
          displayBase: base,
          rarity: item.rarity,
          medianEx: res.medianEx,
          medianDiv: res.medianDiv,
          total: res.total
        }
        return [next, ...filtered].slice(0, 12)
      })
    },
    [lang]
  )

  return (
    <div className="pc-view-shell">
      <div className="pc-view-bar">
        <Switch
          checked={config.enabled}
          onChange={(enabled) => updateConfig({ enabled })}
          label={t('pc.hotkeyEnabled')}
        />
        <div className="pc-view-bar-group">
          <span className="pc-view-bar-label">{t('pc.hotkeyLabel')}</span>
          <Select
            className="pc-hotkey-select"
            ariaLabel={t('pc.hotkeyLabel')}
            value={config.hotkey}
            disabled={!config.enabled}
            onChange={(hotkey) => updateConfig({ hotkey })}
            options={HOTKEY_OPTIONS}
          />
        </div>
        <div className="pc-view-bar-group">
          <span className="pc-view-bar-label">{t('pc.pinHotkeyLabel')}</span>
          <Select
            className="pc-hotkey-select"
            ariaLabel={t('pc.pinHotkeyLabel')}
            value={config.pinHotkey}
            disabled={!config.enabled}
            onChange={(pinHotkey) => updateConfig({ pinHotkey })}
            options={PIN_HOTKEY_OPTIONS}
          />
        </div>
        <div className="pc-view-bar-group">
          <span className="pc-view-bar-label">{t('pc.defaultStatus')}</span>
          <Select
            className="pc-status-select"
            ariaLabel={t('pc.defaultStatus')}
            value={config.defaultStatus}
            onChange={(v) => updateConfig({ defaultStatus: v as TradeSearchStatus })}
            options={[
              { value: 'securable', label: t('pc.status.securable') },
              { value: 'available', label: t('pc.status.available') },
              { value: 'any', label: t('pc.status.any') }
            ]}
          />
        </div>

        <span className="pc-view-bar-spacer" />

        <button type="button" className="btn primary small" onClick={() => void readClipboardNow()}>
          {t('pc.scanClipboard')}
        </button>
        <button
          type="button"
          className="btn ghost small"
          aria-pressed={showPaste}
          onClick={() => setShowPaste((v) => !v)}
        >
          {t('pc.pasteText')}
        </button>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => void window.pot?.priceCheck?.openOverlay({ rawText: rawText ?? undefined, pinned: true })}
        >
          {t('pc.openOverlay')}
        </button>
        <button
          type="button"
          className="btn ghost small"
          disabled={syncingCat || !!catStatus?.syncing}
          onClick={() => void syncCatalogNow()}
        >
          {syncingCat || catStatus?.syncing ? t('pc.syncingCat') : t('pc.syncCat')}
        </button>
      </div>

      {showPaste && (
        <div className="pc-paste-box">
          <textarea
            className="pc-paste-area"
            value={pasteDraft}
            placeholder={t('pc.pastePlaceholder')}
            aria-label={t('pc.pasteText')}
            onChange={(e) => setPasteDraft(e.target.value)}
          />
          <div className="pc-paste-actions">
            <button type="button" className="btn ghost small" onClick={() => setShowPaste(false)}>
              {t('builds.import.cancel')}
            </button>
            <button type="button" className="btn primary small" disabled={!pasteDraft.trim()} onClick={submitPaste}>
              {t('pc.parseAndCheck')}
            </button>
          </div>
        </div>
      )}

      <PriceCheckPanel
        mode="view"
        lang={lang}
        league={league}
        divinePriceEx={divinePriceEx}
        config={config}
        catalog={catalog}
        rawText={rawText}
        scanSeq={scanSeq}
        scanError={scanError}
        history={history}
        onSelectHistory={(text) => {
          setRawText(text)
          setScanError(null)
          setScanSeq((n) => n + 1)
        }}
        onRecordResult={handleRecordResult}
        onOpenOverlay={(text) => void window.pot?.priceCheck?.openOverlay({ rawText: text, pinned: true })}
      />
    </div>
  )
}
