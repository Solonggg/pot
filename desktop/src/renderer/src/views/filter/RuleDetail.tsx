/**
 * 过滤器右栏：选中规则的地面预览、过滤条件、分档组逐项档位、语音。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import {
  COND_KEYS,
  COND_META,
  FILTER_CLASSES,
  OPS,
  PROFILES,
  RARITIES,
  TIERS,
  type Cond,
  type FilterCatalogItem,
  type Rule,
  type RuleOverride,
  type Tier
} from '@shared/filter/model'
import { groupBuckets, ruleCells, ruleConds } from '@shared/filter/generate'
import { Select } from '../../components/Select'
import { fxAssetSrc } from '../../lib/icon'
import type { DisplayLang } from '../../modifier/match'
import {
  className,
  newCond,
  opSym,
  PlayIcon,
  playVoice,
  rarityName,
  resolvedVoice,
  sampleName,
  tierVars,
  tri,
  itemName,
  type Tr
} from './shared'

interface Props {
  rule: Rule
  ov: RuleOverride | undefined
  items: Map<string, FilterCatalogItem>
  lang: DisplayLang
  pack: { name: string; files: string[] } | null
  t: Tr
  onChange(ov: RuleOverride | null): void
}

/** 可移除的值标签。 */
function Token({ label, onRemove, removeLabel }: { label: string; onRemove(): void; removeLabel: string }): JSX.Element {
  return (
    <span className="chip flt-token">
      {label}
      <button type="button" aria-label={removeLabel} onClick={onRemove}>
        ×
      </button>
    </span>
  )
}

/** 基底：按中 / 繁 / 英名搜索 game.db 物品；按名称包含匹配时直接加输入的文字。 */
function BaseAdder({ items, lang, partial, t, onAdd }: { items: Map<string, FilterCatalogItem>; lang: DisplayLang; partial: boolean; t: Tr; onAdd(en: string): void }): JSX.Element {
  const [q, setQ] = useState('')
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s || partial) return []
    const out: FilterCatalogItem[] = []
    for (const it of items.values()) {
      if (it.en.toLowerCase().includes(s) || it.cn.includes(s) || it.tw.includes(s)) out.push(it)
      if (out.length >= 8) break
    }
    return out
  }, [q, items, partial])
  const add = (en: string): void => {
    onAdd(en)
    setQ('')
  }
  return (
    <div className="affix-input-wrap flt-adder">
      <input
        className="input"
        value={q}
        placeholder={t(partial ? 'filter.addText' : 'filter.addItem')}
        aria-label={t(partial ? 'filter.addText' : 'filter.addItem')}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && q.trim()) add(partial ? q.trim() : (hits[0]?.en ?? q.trim()))
        }}
      />
      {hits.length > 0 && (
        <div className="suggestions">
          {hits.map((it) => (
            <button key={it.en} type="button" className="suggestion" onMouseDown={(e) => (e.preventDefault(), add(it.en))}>
              <span className="suggestion-main">
                {lang === 'en' ? it.en : it[lang]}
                {lang !== 'en' && <span className="flt-en">{it.en}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function CondField({ c, items, lang, t, onChange }: { c: Cond; items: Map<string, FilterCatalogItem>; lang: DisplayLang; t: Tr; onChange(c: Cond): void }): JSX.Element {
  const remove = t('filter.remove')
  if (c.key === 'rarity') {
    return (
      <div className="chip-list">
        {RARITIES.map((r) => {
          const on = c.values.includes(r)
          return (
            <button key={r} type="button" className="chip" aria-pressed={on} onClick={() => onChange({ ...c, values: on ? c.values.filter((v) => v !== r) : [...c.values, r] })}>
              {rarityName(r, lang)}
            </button>
          )
        })}
      </div>
    )
  }
  if (c.key === 'class') {
    const rest = Object.keys(FILTER_CLASSES).filter((k) => !c.values.includes(k))
    return (
      <div className="flt-list">
        {c.values.map((v) => (
          <Token key={v} label={className(v, lang)} removeLabel={remove} onRemove={() => onChange({ ...c, values: c.values.filter((x) => x !== v) })} />
        ))}
        <Select ariaLabel={t('filter.addClass')} className="flt-add-select" value="" onChange={(v) => v && onChange({ ...c, values: [...c.values, v] })} options={[{ value: '', label: t('filter.addClass') }, ...rest.map((k) => ({ value: k, label: className(k, lang) }))]} />
      </div>
    )
  }
  if (c.key === 'base' || c.key === 'mods') {
    const partial = c.key === 'mods' || !!c.partial
    return (
      <div className="flt-list">
        {c.key === 'mods' && (
          <span className="flt-inline">
            ≥
            <input
              className="input flt-num"
              type="number"
              min={1}
              max={6}
              value={c.count}
              aria-label={t('filter.cond.modsCount')}
              onChange={(e) => {
                const raw = Number(e.target.value)
                const clamped = Number.isFinite(raw) ? Math.min(6, Math.max(1, Math.trunc(raw))) : 1
                onChange({ ...c, count: clamped })
              }}
            />
          </span>
        )}
        {c.values.map((v) => (
          <Token key={v} label={partial ? v : itemName(v, items, lang)} removeLabel={remove} onRemove={() => onChange({ ...c, values: c.values.filter((x) => x !== v) })} />
        ))}
        <BaseAdder items={items} lang={lang} partial={partial} t={t} onAdd={(en) => !c.values.includes(en) && onChange({ ...c, values: [...c.values, en] })} />
      </div>
    )
  }
  if ('op' in c) {
    const m = COND_META[c.key]
    return (
      <span className="flt-field-val">
        <Select ariaLabel={t('filter.op')} className="flt-op" value={c.op} onChange={(op) => onChange({ ...c, op: op as typeof c.op })} options={OPS.map((o) => ({ value: o, label: opSym(o) }))} />
        <input
          className="input flt-num"
          type="number"
          min={m.min}
          max={m.max}
          value={c.value}
          aria-label={t(`filter.cond.${c.key}`)}
          onChange={(e) => {
            const raw = Number(e.target.value)
            const lo = m.min ?? 0
            const hi = m.max ?? 999999
            const next = Number.isFinite(raw) ? Math.min(hi, Math.max(lo, Math.trunc(raw))) : lo
            onChange({ ...c, value: next })
          }}
        />
      </span>
    )
  }
  if ('values' in c) return <></>
  return (
    <Select
      ariaLabel={t(`filter.cond.${c.key}`)}
      value={c.value ? '1' : '0'}
      onChange={(v) => onChange({ ...c, value: v === '1' })}
      options={[
        { value: '1', label: t(`filter.bool.${c.key}.on`) },
        { value: '0', label: t(`filter.bool.${c.key}.off`) }
      ]}
    />
  )
}

export function RuleDetail({ rule, ov, items, lang, pack, t, onChange }: Props): JSX.Element {
  const conds = ruleConds(rule, ov)
  const cells = ruleCells(rule, ov)
  const files = useMemo(() => new Set(pack?.files ?? []), [pack])
  const patch = (p: Partial<RuleOverride>): void => onChange({ ...ov, ...p })
  const setConds = (next: Cond[]): void => patch({ conds: next })
  const buckets = rule.groups ? groupBuckets(rule, ov) : null
  const topGroupTier = buckets ? TIERS.find((x) => buckets[x].length > 0) : undefined
  const sample = topGroupTier && buckets ? itemName(buckets[topGroupTier][0], items, lang) : sampleName(rule, items, lang)
  const voice = ov?.voice ?? 'auto'
  const playing = resolvedVoice(rule, ov, files)

  return (
    <section className="regex-panel flt-detail">
      <div className="atlas-panel-head">
        <h4>{tri(rule.name, lang)}</h4>
        {ov && (
          <button type="button" className="btn ghost sm" onClick={() => onChange(null)}>
            {t('filter.reset')}
          </button>
        )}
      </div>
      <div className="flt-ground">
        {PROFILES.map((p, i) => {
          const cell = cells[i]
          // 分档组：取当前改后最高可见档的示例物品，低于该阶段显示下限则不显示
          const own = topGroupTier
          const tier =
            cell === 'dim' ? 'dim' : cell === 'hide' || cell === 'off' ? null : buckets ? (own && TIERS.indexOf(own) <= TIERS.indexOf(cell) ? own : null) : (cell as Tier)
          return (
            <div key={p} className="flt-ground-row">
              <span className="flt-ground-name">{t(`filter.profile.${p}`)}</span>
              {tier ? (
                <span className="flt-ground-label" style={tierVars(tier)}>
                  {sample}
                </span>
              ) : (
                <span className="flt-ground-hidden">{t('filter.ground.hidden')}</span>
              )}
            </div>
          )
        })}
      </div>

      <h5 className="flt-sub">{t('filter.detail.conds')}</h5>
      <div className="flt-fields">
        {conds.map((c, i) => (
          <div key={`${c.key}-${i}`} className="flt-field">
            <span className="flt-field-name">{t(c.key === 'base' && 'partial' in c && c.partial ? 'filter.cond.basePartial' : `filter.cond.${c.key}`)}</span>
            <CondField c={c} items={items} lang={lang} t={t} onChange={(nc) => setConds(conds.map((x, j) => (j === i ? nc : x)))} />
            <button type="button" className="btn ghost sm flt-x" aria-label={t('filter.remove')} onClick={() => setConds(conds.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        ))}
      </div>
      <Select
        ariaLabel={t('filter.addCond')}
        className="flt-add-cond"
        value=""
        onChange={(k) => k && setConds([...conds, newCond(k as Cond['key'])])}
        options={[{ value: '', label: t('filter.addCond') }, ...COND_KEYS.map((k) => ({ value: k, label: t(`filter.cond.${k}`) }))]}
      />

      {buckets && (
        <>
          <h5 className="flt-sub">{t('filter.detail.groups')}</h5>
          <div className="flt-group-list">
            {([...TIERS, 'hide'] as const).flatMap((tier) =>
              buckets[tier].map((en) => (
                <div key={en} className="flt-group-item">
                  {items.get(en)?.icon ? <img src={fxAssetSrc(items.get(en)!.icon)} alt="" width={20} height={20} /> : <i className="flt-noicon" />}
                  <span className="flt-group-name">{itemName(en, items, lang)}</span>
                  <Select
                    ariaLabel={itemName(en, items, lang)}
                    className={`flt-tier flt-tier-${tier}`}
                    style={tier === 'hide' ? undefined : tierVars(tier)}
                    value={tier}
                    onChange={(v) => {
                      const preset = TIERS.find((x) => rule.groups?.[x]?.includes(en))
                      const next = { ...ov?.items }
                      if (v === preset) delete next[en]
                      else next[en] = v as Tier | 'hide'
                      // 用户手动改过的物品从 autoItemKeys 移除，确保后续按实时物价重排（保留手改）不再覆盖
                      const nextAuto = (ov?.autoItemKeys ?? []).filter((k) => k !== en)
                      patch({
                        items: Object.keys(next).length ? next : undefined,
                        autoItemKeys: nextAuto.length ? nextAuto : undefined
                      })
                    }}
                    options={[...TIERS.map((x) => ({ value: x, label: `${x} ${t(`filter.tier.${x}`)}` })), { value: 'hide', label: t('filter.cell.hide') }]}
                  />
                </div>
              ))
            )}
          </div>
        </>
      )}

      <h5 className="flt-sub">{t('filter.detail.voice')}</h5>
      <div className="flt-field-val">
        <button type="button" className="btn ghost sm flt-play" aria-label={t('filter.play')} disabled={!playing} onClick={() => void playVoice(pack?.name ?? null, playing)}>
          <PlayIcon />
        </button>
        <Select
          ariaLabel={t('filter.detail.voice')}
          value={voice}
          onChange={(v) => patch({ voice: v === 'auto' ? undefined : v })}
          options={[
            { value: 'auto', label: playing && voice === 'auto' ? `${t('filter.voice.auto')} · ${playing}` : t('filter.voice.auto') },
            { value: 'builtin', label: t('filter.voice.builtin') },
            { value: 'none', label: t('filter.voice.none') },
            ...(pack?.files ?? []).map((f) => ({ value: f, label: f })),
            ...(voice !== 'auto' && voice !== 'builtin' && voice !== 'none' && !files.has(voice) ? [{ value: voice, label: voice }] : [])
          ]}
        />
      </div>
    </section>
  )
}
