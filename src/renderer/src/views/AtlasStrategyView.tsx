/**
 * 异界策略 v2：八机制页签（裂隙/深渊/祭坛/迷雾/混沌试炼/探险/神庙/丝克玛试炼）。
 * 每机制：概览卡 + 推荐组合卡（词缀 chips + 理由 + 套用/跳市场/生成过滤正则）+ 天赋清单（社区整理）
 * + 自定义组合区（沿用现有存档模型，语料 = 该机制词缀池 + waystone 池）+ 仓库过滤正则输出（能力平移）。
 * 无石板机制（混沌试炼/丝克玛）走攻略说明卡；丝克玛右侧自定义组合搜圣物。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon, groupLabel } from '../lexicon'
import { atlasData } from '../lexicon/atlas'
import { searchStats, type DisplayLang, type StatSuggestion, type StatRow } from '../lexicon/match'
import { buildSearchString, GAME_SEARCH_LIMIT } from '@shared/regex-tool'
import { buildAtlasQuery } from '@shared/atlas-query'
import type { SearchPayload } from '@shared/trade'
import type { AtlasStrategy, AtlasMod, AtlasKind, MechanicKey, MechanicStrategy, StrategyAffix, StrategyPreset } from '@shared/atlas'
import { t } from '../i18n'

/** 游戏客户端语言（PoE2 仅英文 / 繁中） */
type ClientLang = 'en' | 'tw'

/** 换界石词缀池（tag 含 waystone）——自定义组合语料并入此池 */
const WAYSTONE_POOL: StatRow[] = lexicon.stats.filter((r) => (r[5] ?? []).includes('waystone'))

const newId = (): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** 三语取文本（tw 缺失回退 en） */
const tri = (v: { cn: string; tw: string; en: string }, lang: DisplayLang): string => v[lang] ?? v.en

interface Draft {
  id: string | null
  name: string
  kind: AtlasKind
  mechanic: MechanicKey
  highlights: AtlasMod[]
  excludes: AtlasMod[]
}

const emptyDraft = (mechanic: MechanicKey, kind: AtlasKind): Draft => ({
  id: null,
  name: '',
  kind,
  mechanic,
  highlights: [],
  excludes: []
})

/** 池内词缀建议选择器（搜索范围限定给定词缀行池） */
function PoolPicker({
  pool,
  lang,
  onPick,
  placeholder
}: {
  pool: StatRow[]
  lang: DisplayLang
  onPick(s: StatSuggestion): void
  placeholder: string
}): JSX.Element {
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const suggestions = useMemo(() => (text ? searchStats(pool, text, lang, 8) : []), [pool, text, lang])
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

/** 推荐组合卡：词缀 chips + 理由 + 套用/跳市场/生成过滤正则 */
function PresetCard({
  preset,
  mech,
  lang,
  onApply,
  onJumpMarket,
  onGenRegex
}: {
  preset: StrategyPreset
  mech: MechanicStrategy
  lang: DisplayLang
  onApply(): void
  onJumpMarket(): void
  onGenRegex(): void
}): JSX.Element {
  // 预设引用的 en → 池内词缀（取 tw + statId）
  const affixes = preset.affixes
    .map((en) => mech.affixPool.find((a) => a.en === en))
    .filter((a): a is StrategyAffix => !!a)
  return (
    <div className="atlas-preset-card">
      <div className="atlas-preset-head">
        <span className="atlas-preset-name">{tri(preset.name, lang)}</span>
      </div>
      <div className="atlas-preset-chips">
        {affixes.map((a) => (
          <span key={a.en} className={`atlas-affix-chip${a.statId ? '' : ' unlinked'}`} title={a.en}>
            {lang === 'en' ? a.en : a.tw ?? a.en}
            {!a.statId && <span className="atlas-unlinked-tag">{t('atlas.unlinked', lang)}</span>}
          </span>
        ))}
      </div>
      <div className="atlas-preset-rationale">{tri(preset.rationale, lang)}</div>
      <div className="atlas-preset-actions">
        <button className="btn small" onClick={onApply}>
          {t('atlas.applyToCustom', lang)}
        </button>
        <button className="btn small" onClick={onGenRegex}>
          {t('atlas.genRegex', lang)}
        </button>
        <button className="btn primary small" onClick={onJumpMarket}>
          {t('atlas.jumpMarket', lang)}
        </button>
      </div>
    </div>
  )
}

/** 天赋推荐折叠卡（priority 排序 + 徽标 + 社区整理标注） */
function PassivesCard({ mech, lang }: { mech: MechanicStrategy; lang: DisplayLang }): JSX.Element | null {
  const [open, setOpen] = useState(false)
  if (!mech.passives.length) return null
  const sorted = [...mech.passives].sort((a, b) => a.priority - b.priority)
  return (
    <div className="regex-panel atlas-passives">
      <button className="atlas-collapse-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>{t('atlas.passivesTitle', lang)}</span>
        <span className="atlas-community-tag">{t('atlas.community', lang)}</span>
        <span className="atlas-collapse-caret">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="atlas-passives-list">
          {sorted.map((p) => (
            <div key={p.name} className="atlas-passive-item">
              <div className="atlas-passive-top">
                <span className={`atlas-passive-badge ${p.tag}`}>{t(`atlas.passive.${p.tag}`, lang)}</span>
                <span className="atlas-passive-name">{p.name}</span>
              </div>
              <div className="atlas-passive-desc">{tri(p.desc, lang)}</div>
            </div>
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
  onRemove,
  onJumpMarket
}: {
  lang: DisplayLang
  strategies: AtlasStrategy[]
  onSave(entry: AtlasStrategy): Promise<void>
  onRemove(id: string): Promise<void>
  onJumpMarket(payload: SearchPayload): void
}): JSX.Element {
  const mechanics = atlasData.mechanics
  const [activeKey, setActiveKey] = useState<MechanicKey>(mechanics[0]?.key ?? 'breach')
  const mech = mechanics.find((m) => m.key === activeKey) ?? mechanics[0]
  const mechKind: AtlasKind = mech?.kind ?? 'tablet'

  const [draft, setDraft] = useState<Draft>(() => emptyDraft(activeKey, mechKind))
  const [clientLang, setClientLang] = useState<ClientLang>('en')
  const [custom, setCustom] = useState('')
  const [copied, setCopied] = useState(false)

  // 自定义组合语料：该机制词缀池（转 StatRow 形状）+ waystone 池
  const pool: StatRow[] = useMemo(() => {
    if (!mech) return WAYSTONE_POOL
    const mechRows: StatRow[] = mech.affixPool.map(
      (a) => [a.statId ?? `atlas:${a.en}`, mech.kind === 'relic' ? 'sanctum' : 'explicit', a.en, a.tw, null, ['waystone']] as StatRow
    )
    // 机制词缀在前，waystone 通用池在后；按 en 去重
    const seen = new Set<string>()
    const merged: StatRow[] = []
    for (const r of [...mechRows, ...WAYSTONE_POOL]) {
      if (seen.has(r[2])) continue
      seen.add(r[2])
      merged.push(r)
    }
    return merged
  }, [mech])

  /** 切换机制：重置草稿为该机制空白（未保存的编辑会丢弃，符合分机制建站直觉） */
  const switchMechanic = (key: MechanicKey): void => {
    const m = mechanics.find((x) => x.key === key)
    setActiveKey(key)
    setDraft(emptyDraft(key, m?.kind ?? 'tablet'))
  }

  /** StatSuggestion → AtlasMod（从池内回查繁中文本，自包含存档；atlas: 前缀视为无 statId） */
  const toMod = (s: StatSuggestion): AtlasMod => {
    const row = pool.find((r) => r[0] === s.id && r[2] === s.en)
    const statId = s.id.startsWith('atlas:') ? null : s.id
    return { statId, en: s.en, tw: row?.[3] ?? null }
  }

  const addMod = (group: 'highlights' | 'excludes', modItem: AtlasMod): void => {
    setDraft((d) => (d[group].some((m) => m.en === modItem.en) ? d : { ...d, [group]: [...d[group], modItem] }))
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
    () => pool.map((r) => (clientLang === 'en' ? r[2] : r[3])).filter((x): x is string => !!x),
    [pool, clientLang]
  )
  const modText = (m: AtlasMod): string => (clientLang === 'en' ? m.en : m.tw ?? m.en)
  const result = useMemo(
    () => buildSearchString(draft.highlights.map(modText), draft.excludes.map(modText), corpus),
    [draft.highlights, draft.excludes, corpus]
  )

  const loadStrategy = (s: AtlasStrategy): void => {
    setDraft({
      id: s.id,
      name: s.name,
      kind: s.kind,
      mechanic: s.mechanic ?? activeKey,
      highlights: s.highlights,
      excludes: s.excludes
    })
  }

  const save = async (): Promise<void> => {
    const now = new Date().toISOString()
    const existed = draft.id ? strategies.find((x) => x.id === draft.id) : null
    const entry: AtlasStrategy = {
      id: draft.id ?? newId(),
      name: draft.name.trim() || t('atlas.untitled', lang),
      kind: draft.kind,
      mechanic: draft.mechanic,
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

  // —— 推荐组合三动作 ——
  /** 套用到自定义：把预设词缀灌入 draft 高亮组 */
  const applyPreset = (preset: StrategyPreset): void => {
    if (!mech) return
    const mods: AtlasMod[] = preset.affixes
      .map((en) => mech.affixPool.find((a) => a.en === en))
      .filter((a): a is StrategyAffix => !!a)
      .map((a) => ({ statId: a.statId, en: a.en, tw: a.tw }))
    setDraft((d) => ({ ...d, mechanic: activeKey, kind: mechKind, highlights: mods, excludes: [] }))
  }
  /** 跳市场：预设词缀 stat 条件 → payload → applyPrefill */
  const jumpMarket = (preset: StrategyPreset): void => {
    if (!mech) return
    const affixes = preset.affixes
      .map((en) => mech.affixPool.find((a) => a.en === en))
      .filter((a): a is StrategyAffix => !!a)
      .map((a) => ({ statId: a.statId, en: a.en }))
    const { payload } = buildAtlasQuery(affixes, mech.baseType)
    onJumpMarket(payload)
  }
  /** 生成过滤正则：套用到自定义（触发右侧输出实时计算） */
  const genRegex = (preset: StrategyPreset): void => applyPreset(preset)

  if (!mech) {
    return <div className="atlas-layout" style={{ padding: 24 }}>{t('atlas.noData', lang)}</div>
  }

  const isGuideOnly = mech.affixPool.length === 0 // 混沌试炼：无词缀，仅攻略卡

  // 该机制下的已存策略（旧存档无 mechanic 归「通用」，仅在裂隙页显示，避免丢失）
  const mechStrategies = strategies.filter(
    (s) => s.mechanic === activeKey || (!s.mechanic && activeKey === mechanics[0]?.key)
  )

  return (
    <div className="atlas-view">
      {/* 机制页签条 */}
      <div className="atlas-tabs" role="tablist" aria-label={t('atlas.mechanicsLabel', lang)}>
        {mechanics.map((m) => (
          <button
            key={m.key}
            role="tab"
            aria-selected={m.key === activeKey}
            className={`atlas-tab${m.key === activeKey ? ' active' : ''}`}
            onClick={() => switchMechanic(m.key)}
          >
            {tri(m.name, lang)}
          </button>
        ))}
      </div>

      <div className="atlas-layout">
        <div className="atlas-left">
          {/* 概览卡 */}
          <div className="regex-panel atlas-overview">
            <div className="atlas-overview-head">
              <h4>{tri(mech.name, lang)}</h4>
              <span className="atlas-version-badge">{atlasData.version}</span>
            </div>
            <div className="atlas-overview-body">{tri(mech.overview, lang)}</div>
            {mech.notes && <div className="atlas-notes">{tri(mech.notes, lang)}</div>}
          </div>

          {/* 攻略说明卡（无石板机制） */}
          {mech.guide && mech.guide.length > 0 && (
            <div className="regex-panel atlas-guide">
              <h4>{t('atlas.guideTitle', lang)}</h4>
              {mech.guide.map((g, i) => (
                <div key={i} className="atlas-guide-section">
                  <div className="atlas-guide-title">{tri(g.title, lang)}</div>
                  <div className="atlas-guide-body">{tri(g.body, lang)}</div>
                </div>
              ))}
            </div>
          )}

          {/* 推荐组合卡列表 */}
          {mech.presets.length > 0 && (
            <div className="regex-panel">
              <h4>{t('atlas.presetsTitle', lang)}</h4>
              <div className="atlas-preset-list">
                {mech.presets.map((p) => (
                  <PresetCard
                    key={p.key}
                    preset={p}
                    mech={mech}
                    lang={lang}
                    onApply={() => applyPreset(p)}
                    onJumpMarket={() => jumpMarket(p)}
                    onGenRegex={() => genRegex(p)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* 天赋推荐折叠卡 */}
          <PassivesCard mech={mech} lang={lang} />
        </div>

        {/* 右栏：自定义组合 + 过滤正则输出（有词缀池的机制才显示） */}
        {!isGuideOnly ? (
          <aside className="atlas-right">
            <div className="regex-panel atlas-saved">
              <div className="atlas-saved-head">
                <h4>{t('atlas.savedTitle', lang)}</h4>
                <button className="btn small" onClick={() => setDraft(emptyDraft(activeKey, mechKind))}>
                  {t('atlas.new', lang)}
                </button>
              </div>
              {mechStrategies.length === 0 && <div className="regex-empty">{t('atlas.savedEmpty', lang)}</div>}
              <div className="atlas-saved-list">
                {mechStrategies.map((s) => (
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
              <input
                className="input"
                placeholder={t('atlas.namePlaceholder', lang)}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>

            <div className="regex-panel">
              <h4>{t('atlas.wantTitle', lang)}</h4>
              <div className="hint">{t('atlas.wantHint', lang)}</div>
              <PoolPicker pool={pool} lang={lang} onPick={(s) => addMod('highlights', toMod(s))} placeholder={t('atlas.wantPlaceholder', lang)} />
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
              <PoolPicker pool={pool} lang={lang} onPick={(s) => addMod('excludes', toMod(s))} placeholder={t('atlas.excludePlaceholder', lang)} />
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

            <div className="regex-panel regex-output-panel ornate">
              <span className="corner" />
              <h4>{t('atlas.outputTitle', lang)}</h4>
              <div className="hint">{t('atlas.outputHint', lang)}</div>
              <div className="regex-add-row" style={{ gridTemplateColumns: '90px 1fr', margin: '10px 0' }}>
                <label style={{ alignSelf: 'center', color: 'var(--fg-2)', fontSize: 12 }}>{t('regex.clientLang', lang)}</label>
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
            </div>
          </aside>
        ) : (
          <aside className="atlas-right">
            <div className="regex-panel atlas-guide-aside">
              <div className="hint">{t('atlas.noTablet', lang)}</div>
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
