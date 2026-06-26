/**
 * 异界策略：搭建地图（换界石）/ 碑牌过滤策略，生成仓库过滤正则供复制到游戏客户端
 * 词缀池取 waystone tag 子集（仓库内只有图/牌，子集语料 → token 更短）；复用 regex-tool 底层
 * 策略本地存档（可建多套、命名、增删词缀、自定义词缀），生成串复制即用
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon, groupLabel } from '../lexicon'
import { searchStats, type DisplayLang, type StatSuggestion, type StatRow } from '../lexicon/match'
import { buildSearchString, GAME_SEARCH_LIMIT } from '@shared/regex-tool'
import type { AtlasStrategy, AtlasMod, AtlasKind } from '@shared/atlas'
import { t } from '../i18n'

/** 游戏客户端语言（PoE2 仅英文 / 繁中） */
type ClientLang = 'en' | 'tw'

/** 异界策略词缀池：地图 / 碑牌词缀（tag 含 waystone） */
const ATLAS_POOL: StatRow[] = lexicon.stats.filter((r) => (r[5] ?? []).includes('waystone'))

const newId = (): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

interface Draft {
  id: string | null
  name: string
  kind: AtlasKind
  highlights: AtlasMod[]
  excludes: AtlasMod[]
}

const emptyDraft = (): Draft => ({ id: null, name: '', kind: 'waystone', highlights: [], excludes: [] })

/** 池内词缀建议选择器（搜索范围限定地图/碑牌词缀池） */
function PoolPicker({
  lang,
  onPick,
  placeholder
}: {
  lang: DisplayLang
  onPick(s: StatSuggestion): void
  placeholder: string
}): JSX.Element {
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const suggestions = useMemo(() => (text ? searchStats(ATLAS_POOL, text, lang, 8) : []), [text, lang])
  return (
    <div className="affix-input-wrap" style={{ marginBottom: 10 }}>
      <input
        className="input"
        placeholder={placeholder}
        value={text}
        onFocus={() => setFocus(true)}
        onBlur={() => window.setTimeout(() => setFocus(false), 150)}
        onChange={(e) => setText(e.target.value)}
      />
      {focus && suggestions.length > 0 && (
        <div className="suggestions">
          {suggestions.map((s) => (
            <button
              key={s.id + s.en}
              className="suggestion"
              onMouseDown={(e) => {
                e.preventDefault()
                onPick(s)
                setText('')
              }}
            >
              <span className="suggestion-main">
                <span className="type-tag">{groupLabel(s.type, lang)}</span>
                {s.display}
                {s.fallback && <span className="en-fallback">EN</span>}
              </span>
              <span className="suggestion-en">{s.en}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function AtlasStrategyView({
  lang,
  strategies,
  onSave,
  onRemove
}: {
  lang: DisplayLang
  strategies: AtlasStrategy[]
  onSave(entry: AtlasStrategy): Promise<void>
  onRemove(id: string): Promise<void>
}): JSX.Element {
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [clientLang, setClientLang] = useState<ClientLang>('en')
  const [custom, setCustom] = useState('')
  const [copied, setCopied] = useState(false)

  /** StatSuggestion → AtlasMod（从池内回查繁中文本，自包含存档） */
  const toMod = (s: StatSuggestion): AtlasMod => {
    const row = ATLAS_POOL.find((r) => r[0] === s.id && r[2] === s.en)
    return { statId: s.id, en: s.en, tw: row?.[3] ?? null }
  }

  const addMod = (group: 'highlights' | 'excludes', mod: AtlasMod): void => {
    setDraft((d) => (d[group].some((m) => m.en === mod.en) ? d : { ...d, [group]: [...d[group], mod] }))
  }
  const removeMod = (group: 'highlights' | 'excludes', en: string): void => {
    setDraft((d) => ({ ...d, [group]: d[group].filter((m) => m.en !== en) }))
  }
  const addCustom = (): void => {
    const txt = custom.trim()
    if (!txt) return
    addMod('highlights', { statId: null, en: txt, tw: txt })
    setCustom('')
  }

  /** 客户端语言语料 + 目标文本（繁中缺失回退英文） */
  const corpus = useMemo(
    () => ATLAS_POOL.map((r) => (clientLang === 'en' ? r[2] : r[3])).filter((x): x is string => !!x),
    [clientLang]
  )
  const modText = (m: AtlasMod): string => (clientLang === 'en' ? m.en : m.tw ?? m.en)
  const result = useMemo(
    () => buildSearchString(draft.highlights.map(modText), draft.excludes.map(modText), corpus),
    [draft.highlights, draft.excludes, corpus]
  )

  const loadStrategy = (s: AtlasStrategy): void => {
    setDraft({ id: s.id, name: s.name, kind: s.kind, highlights: s.highlights, excludes: s.excludes })
  }

  const save = async (): Promise<void> => {
    const now = new Date().toISOString()
    const existed = draft.id ? strategies.find((x) => x.id === draft.id) : null
    const entry: AtlasStrategy = {
      id: draft.id ?? newId(),
      name: draft.name.trim() || t('atlas.untitled', lang),
      kind: draft.kind,
      highlights: draft.highlights,
      excludes: draft.excludes,
      createdAt: existed?.createdAt ?? now,
      updatedAt: now
    }
    await onSave(entry)
    setDraft((d) => ({ ...d, id: entry.id, name: entry.name }))
  }

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(result.output)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  return (
    <div className="atlas-layout">
      <div className="atlas-left">
        <div className="regex-panel atlas-saved">
          <div className="atlas-saved-head">
            <h4>{t('atlas.savedTitle', lang)}</h4>
            <button className="btn small" onClick={() => setDraft(emptyDraft())}>
              {t('atlas.new', lang)}
            </button>
          </div>
          {strategies.length === 0 && <div className="regex-empty">{t('atlas.savedEmpty', lang)}</div>}
          <div className="atlas-saved-list">
            {strategies.map((s) => (
              <div key={s.id} className={`atlas-saved-item${draft.id === s.id ? ' active' : ''}`}>
                <button className="atlas-saved-pick" onClick={() => loadStrategy(s)}>
                  <span className="atlas-kind-tag">{t(`atlas.kind.${s.kind}`, lang)}</span>
                  <span className="atlas-saved-name">{s.name}</span>
                  <span className="atlas-saved-meta">{s.highlights.length + s.excludes.length}</span>
                </button>
                <button className="atlas-saved-del" onClick={() => onRemove(s.id)} aria-label={t('atlas.delete', lang)}>
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="regex-panel">
          <div className="atlas-meta-row">
            <input
              className="input"
              placeholder={t('atlas.namePlaceholder', lang)}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            <Select
              className="select"
              ariaLabel={t('atlas.kindLabel', lang)}
              value={draft.kind}
              onChange={(v) => setDraft({ ...draft, kind: v as AtlasKind })}
              options={[
                { value: 'waystone', label: t('atlas.kind.waystone', lang) },
                { value: 'tablet', label: t('atlas.kind.tablet', lang) }
              ]}
            />
          </div>
        </div>

        <div className="regex-panel">
          <h4>{t('atlas.wantTitle', lang)}</h4>
          <div className="hint">{t('atlas.wantHint', lang)}</div>
          <PoolPicker lang={lang} onPick={(s) => addMod('highlights', toMod(s))} placeholder={t('atlas.wantPlaceholder', lang)} />
          <div className="atlas-custom-row">
            <input
              className="input"
              placeholder={t('atlas.customPlaceholder', lang)}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addCustom()}
            />
            <button className="btn small" onClick={addCustom}>
              {t('atlas.customAdd', lang)}
            </button>
          </div>
          <div className="group-chip-list">
            {draft.highlights.length === 0 && <span className="regex-empty">{t('atlas.empty', lang)}</span>}
            {result.tokens.map((tk) => (
              <span key={tk.text} className="regex-chip">
                {tk.text}
                {tk.token && <span className="tk">{tk.token}</span>}
                {tk.collisions.length > 0 && (
                  <span className="collide" title={`${t('regex.collisionTitle', lang)}\n${tk.collisions.slice(0, 8).join('\n')}`}>
                    +{tk.collisions.length}
                  </span>
                )}
                <button onClick={() => removeMod('highlights', tk.text)}>×</button>
              </span>
            ))}
          </div>
        </div>

        <div className="regex-panel">
          <h4>{t('atlas.excludeTitle', lang)}</h4>
          <div className="hint">{t('atlas.excludeHint', lang)}</div>
          <PoolPicker lang={lang} onPick={(s) => addMod('excludes', toMod(s))} placeholder={t('atlas.excludePlaceholder', lang)} />
          <div className="group-chip-list">
            {draft.excludes.length === 0 && <span className="regex-empty">{t('atlas.empty', lang)}</span>}
            {result.excludeTokens.map((tk) => (
              <span key={tk.text} className="regex-chip exclude">
                {tk.text}
                {tk.token && <span className="tk">!{tk.token}</span>}
                <button onClick={() => removeMod('excludes', tk.text)}>×</button>
              </span>
            ))}
          </div>
        </div>
      </div>

      <aside className="regex-panel regex-output-panel ornate">
        <span className="corner" />
        <h4>{t('atlas.outputTitle', lang)}</h4>
        <div className="hint">{t('atlas.outputHint', lang)}</div>
        <div className="regex-add-row" style={{ gridTemplateColumns: '90px 1fr', margin: '10px 0' }}>
          <label style={{ alignSelf: 'center', color: 'var(--muted)', fontSize: 12 }}>{t('regex.clientLang', lang)}</label>
          <Select
            className="select"
            ariaLabel={t('regex.clientLang', lang)}
            value={clientLang}
            onChange={(v) => setClientLang(v as ClientLang)}
            options={[
              { value: 'en', label: t('regex.clientEn', lang) },
              { value: 'tw', label: t('regex.clientTw', lang) }
            ]}
          />
        </div>
        <div className={`regex-output${result.output ? '' : ' empty'}`}>{result.output || t('atlas.outputEmpty', lang)}</div>
        <div className="regex-meta">
          <span className={`regex-count${result.overLimit ? ' over' : ''}`}>
            <b>{result.length}</b> / {GAME_SEARCH_LIMIT}
            {result.overLimit ? t('regex.overLimit', lang) : ''}
          </span>
          <div className="atlas-actions">
            <button className="btn small" onClick={save}>
              {draft.id ? t('atlas.update', lang) : t('atlas.save', lang)}
            </button>
            <button className="btn primary small" disabled={!result.output} onClick={copy}>
              {copied ? t('item.copied', lang) : t('regex.copy', lang)}
            </button>
          </div>
        </div>
      </aside>
    </div>
  )
}
