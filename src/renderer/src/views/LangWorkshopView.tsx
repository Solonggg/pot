/**
 * 语言工坊：扫描游戏内未汉化（回退英文）文本，手动校准为中文，经汉化补丁管线写回。
 * 数据自管理（window.pot.l10n.*，不进全局 store）；校准仅存本地，需在汉化页开启「用户校准」并应用后进游戏生效。
 * 界面规范见 doc/standards/ui-design.md，样式复用 modifier.css / controls.css。
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import type { L10nScanResult, L10nUserOverride } from '@shared/l10n'
import { Pager } from '../components/Pager'
import { LangCalibRow } from './langworkshop/LangCalibRow'
import { useAppStore } from '../store'
import { useT } from '../i18n'

const PAGE = 50

type Tab = 'untranslated' | 'calibrated'
type SourceFilter = 'all' | 'dat' | 'csd'

/** 页签/来源筛选后的统一行数据（两页签共用行渲染）。 */
interface Row {
  en: string
  source: 'dat' | 'csd'
  override?: L10nUserOverride
}

export function LangWorkshopView(): JSX.Element {
  const t = useT()
  const setView = useAppStore((s) => s.setView)

  const [overrides, setOverrides] = useState<L10nUserOverride[]>([])
  const [scan, setScan] = useState<L10nScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  /** 扫描失败码：'no-game-path' | 'failed'；null 表示无错误。 */
  const [scanError, setScanError] = useState<string | null>(null)

  const [tab, setTab] = useState<Tab>('untranslated')
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)

  // 初次加载：用户校准 + 上次扫描缓存（不触发新扫描）。
  useEffect(() => {
    void window.pot.l10n.userList().then(setOverrides)
    void window.pot.l10n.scanCached().then((r) => {
      if (r) setScan(r)
    })
  }, [])

  const overrideByEn = useMemo(() => {
    const m = new Map<string, L10nUserOverride>()
    for (const o of overrides) m.set(o.en, o)
    return m
  }, [overrides])

  const runScan = async (): Promise<void> => {
    setScanning(true)
    setScanError(null)
    try {
      const res = await window.pot.l10n.scan()
      if (res.ok && res.result) setScan(res.result)
      else setScanError(res.error ?? 'failed')
    } finally {
      setScanning(false)
    }
  }

  const save = async (entry: L10nUserOverride): Promise<void> => {
    await window.pot.l10n.userSave(entry)
    setOverrides((prev) => [...prev.filter((o) => o.en !== entry.en), entry])
  }
  const remove = async (en: string): Promise<void> => {
    await window.pot.l10n.userRemove(en)
    setOverrides((prev) => prev.filter((o) => o.en !== en))
  }

  // 未翻译 = 扫描结果减去已校准 en；已校准 = overrides 全量。
  const scannedItems = scan?.items ?? []
  const untranslated = useMemo(
    () => scannedItems.filter((it) => !overrideByEn.has(it.en)),
    [scannedItems, overrideByEn]
  )

  const rowsAll: Row[] = useMemo(() => {
    const base: Row[] =
      tab === 'untranslated'
        ? untranslated.map((it) => ({ en: it.en, source: it.source }))
        : overrides.map((o) => ({ en: o.en, source: o.source, override: o }))
    const q = filter.trim().toLowerCase()
    return base.filter((r) => {
      if (sourceFilter !== 'all' && r.source !== sourceFilter) return false
      if (q && !r.en.toLowerCase().includes(q) && !(r.override?.tw ?? '').toLowerCase().includes(q)) return false
      return true
    })
  }, [tab, untranslated, overrides, sourceFilter, filter])

  const pageCount = Math.max(1, Math.ceil(rowsAll.length / PAGE))
  const safePage = Math.min(page, pageCount - 1)
  const rows = rowsAll.slice(safePage * PAGE, safePage * PAGE + PAGE)

  const noPath = scanError === 'no-game-path'
  const scannedAt = scan ? new Date(scan.scannedAt).toLocaleString() : null
  // 主内容展示条件：已有扫描结果或已有校准记录（未扫描且无校准时走引导空态）。
  const hasContent = scan !== null || overrides.length > 0

  const scanBtn = (extraClass = ''): JSX.Element => (
    <button className={`btn small primary${extraClass}`} onClick={() => void runScan()} disabled={scanning}>
      {scanning ? t('langworkshop.scanning') : t('langworkshop.scan')}
    </button>
  )

  return (
    <div className="modifier-layout">
      {/* 统计条（复用 coverage-strip）：扫描按钮 / 上次扫描 / 未翻译 / 已校准。 */}
      <div className="coverage-strip lw-strip">
        <div className="coverage-cell lw-scan-cell">{scanBtn()}</div>
        <div className="coverage-cell">
          <span>{t('langworkshop.lastScan')}</span>
          <strong>{scannedAt ?? t('langworkshop.never')}</strong>
        </div>
        <div className="coverage-cell">
          <span>{t('langworkshop.untranslatedCount')}</span>
          <strong className="warn">{untranslated.length.toLocaleString()}</strong>
        </div>
        <div className="coverage-cell">
          <span>{t('langworkshop.calibratedCount')}</span>
          <strong className="good">{overrides.length.toLocaleString()}</strong>
        </div>
      </div>

      {scanError === 'failed' && <div className="lw-error">{t('langworkshop.scanFailed')}</div>}

      {noPath ? (
        <div className="lw-empty">
          <p>{t('langworkshop.empty.noPath')}</p>
          <button className="btn small" onClick={() => setView('settings')}>
            {t('langworkshop.goSettings')}
          </button>
        </div>
      ) : !hasContent ? (
        <div className="lw-empty">
          <p>{t('langworkshop.empty.notScanned')}</p>
          {scanBtn()}
        </div>
      ) : (
        <div>
          <div className="tabs modifier-tabs">
            <button
              className={tab === 'untranslated' ? 'active' : ''}
              onClick={() => {
                setTab('untranslated')
                setPage(0)
              }}
            >
              {t('langworkshop.tab.untranslated')} {untranslated.length.toLocaleString()}
            </button>
            <button
              className={tab === 'calibrated' ? 'active' : ''}
              onClick={() => {
                setTab('calibrated')
                setPage(0)
              }}
            >
              {t('langworkshop.tab.calibrated')} {overrides.length.toLocaleString()}
            </button>
            <div className="lw-source-filter">
              {(['all', 'dat', 'csd'] as const).map((sf) => (
                <button
                  key={sf}
                  className={`seg-btn${sourceFilter === sf ? ' active' : ''}`}
                  aria-pressed={sourceFilter === sf}
                  onClick={() => {
                    setSourceFilter(sf)
                    setPage(0)
                  }}
                >
                  {t(`langworkshop.filter.${sf}`)}
                </button>
              ))}
            </div>
            <input
              className="input modifier-filter"
              placeholder={t('langworkshop.filterPlaceholder')}
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value)
                setPage(0)
              }}
            />
          </div>
          <div className="modifier-pager">
            <span className="modifier-note">{t('langworkshop.count', { n: rowsAll.length.toLocaleString() })}</span>
            <Pager page={safePage} pageCount={pageCount} onPage={setPage} />
          </div>
          <div className="modifier-table">
            <table>
              <thead>
                <tr>
                  <th style={{ width: '34%' }}>{t('langworkshop.th.en')}</th>
                  <th style={{ width: '26%' }}>{t('langworkshop.th.tw')}</th>
                  <th style={{ width: '20%' }}>{t('langworkshop.th.cn')}</th>
                  <th style={{ width: '8%' }}>{t('langworkshop.th.source')}</th>
                  <th>{t('langworkshop.th.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ color: 'var(--muted)', textAlign: 'center', padding: 24 }}>
                      {tab === 'untranslated' ? t('langworkshop.allDone') : t('langworkshop.noMatch')}
                    </td>
                  </tr>
                )}
                {rows.map((r) => (
                  <LangCalibRow
                    key={r.en}
                    en={r.en}
                    source={r.source}
                    override={r.override}
                    onSave={(e) => void save(e)}
                    onRemove={(en) => void remove(en)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 底部说明 + 去汉化页应用：校准仅存本地，需在汉化页开启「用户校准」并应用后进游戏生效。 */}
      <div className="lw-foot">
        <span>{t('langworkshop.foot')}</span>
        <button className="btn small" onClick={() => setView('l10n')}>
          {t('langworkshop.goApply')}
        </button>
      </div>
    </div>
  )
}
