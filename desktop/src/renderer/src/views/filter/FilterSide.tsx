/**
 * 过滤器右栏：语音包选择、应用到游戏。
 * author: wangjie
 */
import { useState } from 'react'
import type { ItemFilterStatus } from '@shared/filter/model'
import { Select } from '../../components/Select'
import type { Tr } from './shared'

export function VoicePackPanel({
  status,
  value,
  matched,
  total,
  t,
  onChange
}: {
  status: ItemFilterStatus | null
  value: string | null
  matched: number
  total: number
  t: Tr
  onChange(pack: string | null): void
}): JSX.Element {
  const packs = status?.packs ?? []
  return (
    <section className="regex-panel">
      <h4>{t('filter.pack.title')}</h4>
      <div className="flt-pack">
        <Select
          ariaLabel={t('filter.pack.title')}
          value={value ?? ''}
          onChange={(v) => onChange(v || null)}
          options={[{ value: '', label: t('filter.pack.none') }, ...packs.map((p) => ({ value: p.name, label: p.name }))]}
        />
        {value && <span className="flt-pack-count">{t('filter.pack.matched', { n: matched, total })}</span>}
      </div>
    </section>
  )
}

export function FilterApplyPanel({
  status,
  busy,
  error,
  t,
  onApply,
  onRemove
}: {
  status: ItemFilterStatus | null
  busy: boolean
  error: string | null
  t: Tr
  onApply(): void
  onRemove(): void
}): JSX.Element {
  const [copied, setCopied] = useState<string | null>(null)
  const files = status?.files ?? []
  const written = files.filter((f) => f.state !== 'none').length
  const pending = files.some((f) => f.state === 'stale')
  const copy = (file: string): void => {
    void navigator.clipboard.writeText(`/itemfilter ${file}`)
    setCopied(file)
    setTimeout(() => setCopied(null), 1500)
  }
  return (
    <section className="regex-panel">
      <h4>{t('filter.apply.title')}</h4>
      <div className="gp-status-head">
        {pending ? (
          <span className="gp-badge warn">
            <i className="state-dot" />
            {t('filter.apply.pending')}
          </span>
        ) : (
          <span className={`gp-badge${written ? ' on' : ''}`}>
            <i className="state-dot" />
            {written ? t('filter.apply.applied') : t('filter.apply.none')}
          </span>
        )}
      </div>
      {status && !status.dirExists && <div className="gp-restore-hint">{t('filter.apply.noDir')}</div>}
      <ul className="flt-files">
        {files.map((f) => (
          <li key={f.profile}>
            <span className="flt-file">{f.file}.filter</span>
            <button type="button" className="btn ghost sm" disabled={f.state === 'none'} onClick={() => copy(f.file)}>
              {copied === f.file ? t('filter.apply.copied') : t('filter.apply.copy')}
            </button>
          </li>
        ))}
      </ul>
      <div className="gp-actions">
        <div className="gp-buttons">
          <button type="button" className="btn primary" disabled={busy || !status?.dirExists} onClick={onApply}>
            {t('filter.apply.apply')}
          </button>
          <button type="button" className="btn" disabled={busy || written === 0} onClick={onRemove}>
            {t('filter.apply.remove')}
          </button>
        </div>
      </div>
      {error && <div className="gp-restore-hint">{error}</div>}
    </section>
  )
}
