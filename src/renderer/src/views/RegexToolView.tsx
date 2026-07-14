import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { modifier } from '../modifier'
import type { DisplayLang, StatSuggestion } from '../modifier/match'
import { buildSearchString, previewMatch, GAME_SEARCH_LIMIT } from '@shared/regex-tool'
import {
  buildVendorRegex,
  composeSearchString,
  quoteVendorFragment,
  VENDOR_CATEGORIES,
  type VendorFilters,
  type VendorRarity
} from '@shared/regex-tool/vendor'
import type { RegexPreset, RegexScene } from '@shared/regex-presets'
import { AffixPicker } from './regex/AffixPicker'
import { t } from '../i18n'

/** 游戏客户端语言（决定语料与生成文本；PoE2 客户端仅英文/繁中） */
type ClientLang = 'en' | 'tw'

/** UI 顶部标签：两个可保存场景 + 公式列表页 */
type SceneTab = RegexScene | 'presets'

const RARITIES: VendorRarity[] = ['normal', 'magic', 'rare']

const newId = (): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/**
 * 正则工具 v2：三场景（通用词缀 / 商店筛选 / 我的公式）为游戏内搜索框生成最短高亮正则。
 * 通用词缀场景与 v1 完全一致（无回归）；商店场景叠加结构化条件；公式场景增删改载入。
 * 参照社区工具 poe2.re 思路，词缀数据来自自建词库（支持三语检索）。
 * author: wangjie
 */
export function RegexToolView({ lang }: { lang: DisplayLang }): JSX.Element {
  const [scene, setScene] = useState<SceneTab>('general')
  const [clientLang, setClientLang] = useState<ClientLang>('en')
  const [highlights, setHighlights] = useState<string[]>([])
  const [excludes, setExcludes] = useState<string[]>([])
  const [vendor, setVendor] = useState<VendorFilters>({})
  const [copied, setCopied] = useState(false)
  const [previewText, setPreviewText] = useState('')
  // 公式存档
  const [presets, setPresets] = useState<RegexPreset[]>([])
  const [saveName, setSaveName] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')

  useEffect(() => {
    window.pot.regexPresets.list().then(setPresets)
  }, [])

  /** 语料：客户端语言下全部词缀显示文本（tw 缺失的词缀不在 tw 客户端出现） */
  const corpus = useMemo(() => {
    const col = clientLang === 'en' ? 2 : 3
    const out: string[] = []
    for (const r of modifier.stats) {
      const txt = r[col] as string | null
      if (txt) out.push(txt)
    }
    return out
  }, [clientLang])

  const affixResult = useMemo(
    () => buildSearchString(highlights, excludes, corpus),
    [highlights, excludes, corpus]
  )

  // vendor 结构化片段（仅 vendor 场景生效），加引号后与词缀串组成完整片段列表
  const vendorFragments = useMemo(
    () => (scene === 'vendor' ? buildVendorRegex(vendor).map(quoteVendorFragment) : []),
    [scene, vendor]
  )

  // 最终片段列表 = vendor 结构化片段 + 词缀高亮组 + 排除项（复用 buildSearchString 的分段）
  const affixParts = useMemo(() => {
    const parts: string[] = []
    const hiTokens = affixResult.tokens.filter((tk) => tk.token).map((tk) => tk.token!)
    if (hiTokens.length) {
      const joined = hiTokens.join('|')
      parts.push(/\s/.test(joined) || hiTokens.length > 1 ? `"${joined}"` : joined)
    }
    for (const e of affixResult.excludeTokens) {
      if (!e.token) continue
      parts.push(/\s/.test(e.token) ? `"!${e.token}"` : `!${e.token}`)
    }
    return parts
  }, [affixResult])

  const compose = useMemo(
    () => composeSearchString([...vendorFragments, ...affixParts]),
    [vendorFragments, affixParts]
  )

  const preview = useMemo(
    () => (previewText.trim() ? previewMatch(previewText, highlights, excludes, corpus) : null),
    [previewText, highlights, excludes, corpus]
  )

  /** 建议项 → 客户端语言文本（tw 客户端但词缀无繁中时回退英文并提示） */
  const pickText = (s: StatSuggestion): string | null => {
    const row = modifier.stats.find((r) => r[0] === s.id && r[2] === s.en)
    if (!row) return null
    return clientLang === 'en' ? row[2] : (row[3] ?? null)
  }

  const addTo = (group: 'hi' | 'ex') => (s: StatSuggestion) => {
    const text = pickText(s)
    if (!text) return // 繁中客户端无此词缀文本
    if (group === 'hi' && !highlights.includes(text)) setHighlights([...highlights, text])
    if (group === 'ex' && !excludes.includes(text)) setExcludes([...excludes, text])
  }

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(compose.output)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  // —— vendor 条件操作 ——
  const toggleCategory = (key: string): void =>
    setVendor((v) => {
      const cur = new Set(v.categories ?? [])
      cur.has(key) ? cur.delete(key) : cur.add(key)
      return { ...v, categories: [...cur] }
    })
  const toggleRarity = (r: VendorRarity): void =>
    setVendor((v) => {
      const cur = new Set(v.rarity ?? [])
      cur.has(r) ? cur.delete(r) : cur.add(r)
      return { ...v, rarity: [...cur] }
    })
  const setNumField = (field: 'quality' | 'sockets', raw: string): void =>
    setVendor((v) => {
      const n = Number(raw)
      if (!raw || isNaN(n) || n <= 0) return { ...v, [field]: undefined }
      return { ...v, [field]: { min: n } }
    })
  const setIlvl = (which: 'min' | 'max', raw: string): void =>
    setVendor((v) => {
      const n = Number(raw)
      const cur = { ...(v.itemLevel ?? {}) }
      if (!raw || isNaN(n) || n <= 0) delete cur[which]
      else cur[which] = n
      const empty = cur.min == null && cur.max == null
      return { ...v, itemLevel: empty ? undefined : cur }
    })

  // —— 公式存档操作 ——
  const doSave = async (): Promise<void> => {
    if (scene === 'presets') return // 公式列表页无保存入口，防御
    const now = Date.now()
    const entry: RegexPreset = {
      id: newId(),
      name: saveName.trim() || t('regex.preset.untitled', lang),
      scene,
      clientLang,
      highlights,
      excludes,
      vendor: scene === 'vendor' ? vendor : undefined,
      output: compose.output,
      createdAt: now,
      updatedAt: now
    }
    const saved = await window.pot.regexPresets.save(entry)
    setPresets((ps) => [saved, ...ps.filter((p) => p.id !== saved.id)])
    setSaveName('')
  }

  const loadPreset = (p: RegexPreset): void => {
    setScene(p.scene)
    setClientLang(p.clientLang)
    setHighlights(p.highlights)
    setExcludes(p.excludes)
    setVendor(p.vendor ?? {})
  }

  const removePreset = async (id: string): Promise<void> => {
    await window.pot.regexPresets.remove(id)
    setPresets((ps) => ps.filter((p) => p.id !== id))
  }

  const commitRename = async (p: RegexPreset): Promise<void> => {
    const name = renameText.trim() || p.name
    const updated: RegexPreset = { ...p, name, updatedAt: Date.now() }
    const saved = await window.pot.regexPresets.save(updated)
    setPresets((ps) => ps.map((x) => (x.id === saved.id ? saved : x)))
    setRenamingId(null)
  }

  const copyPreset = async (p: RegexPreset): Promise<void> => {
    await navigator.clipboard.writeText(p.output)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  // 词缀高亮/排除面板（通用与商店场景共用）
  const affixPanels = (
    <>
      <div className="regex-panel">
        <h4>{t('regex.highlightTitle', lang)}</h4>
        <div className="hint">{t('regex.highlightHint', lang)}</div>
        <AffixPicker lang={lang} onPick={addTo('hi')} placeholder={t('regex.highlightPlaceholder', lang)} />
        <div className="group-chip-list">
          {highlights.length === 0 && <span className="regex-empty">{t('regex.empty', lang)}</span>}
          {affixResult.tokens.map((tk) => (
            <span key={tk.text} className="regex-chip">
              {tk.text}
              {tk.token && <span className="tk">{tk.token}</span>}
              {tk.collisions.length > 0 && (
                <span
                  className="collide"
                  title={`${t('regex.collisionTitle', lang)}\n${tk.collisions.slice(0, 8).join('\n')}${tk.collisions.length > 8 ? '\n…' : ''}`}
                >
                  +{tk.collisions.length}
                </span>
              )}
              <button onClick={() => setHighlights(highlights.filter((x) => x !== tk.text))}>×</button>
            </span>
          ))}
        </div>
      </div>

      <div className="regex-panel">
        <h4>{t('regex.excludeTitle', lang)}</h4>
        <div className="hint">{t('regex.excludeHint', lang)}</div>
        <AffixPicker lang={lang} onPick={addTo('ex')} placeholder={t('regex.excludePlaceholder', lang)} />
        <div className="group-chip-list">
          {excludes.length === 0 && <span className="regex-empty">{t('regex.empty', lang)}</span>}
          {affixResult.excludeTokens.map((tk) => (
            <span key={tk.text} className="regex-chip exclude">
              {tk.text}
              {tk.token && <span className="tk">!{tk.token}</span>}
              <button onClick={() => setExcludes(excludes.filter((x) => x !== tk.text))}>×</button>
            </span>
          ))}
        </div>
      </div>

      <div className="regex-panel regex-preview">
        <h4>{t('regex.previewTitle', lang)}</h4>
        <div className="hint">{t('regex.previewHint', lang)}</div>
        <textarea value={previewText} onChange={(e) => setPreviewText(e.target.value)} placeholder={t('regex.previewPlaceholder', lang)} />
        {preview && (
          <>
            <div className="preview-lines">
              {preview.lines.map((l, i) => (
                <div key={i} className={`preview-line${l.hit ? ' hit' : ''}`}>
                  {l.text}
                </div>
              ))}
            </div>
            {preview.excluded ? (
              <div className="preview-excluded">{t('regex.previewExcluded', lang)}</div>
            ) : preview.lines.some((l) => l.hit) ? (
              <div className="preview-ok">{t('regex.previewOk', lang)}</div>
            ) : null}
          </>
        )}
      </div>
    </>
  )

  // 商店结构化条件面板
  const vendorPanel = (
    <div className="regex-panel regex-vendor">
      <h4>{t('regex.vendor.title', lang)}</h4>
      <div className="hint">{t('regex.vendor.hint', lang)}</div>

      <div className="rv-group">
        <span className="rv-label">{t('regex.vendor.category', lang)}</span>
        <div className="rv-chips">
          {VENDOR_CATEGORIES.map((c) => {
            const on = (vendor.categories ?? []).includes(c.key)
            return (
              <button
                key={c.key}
                type="button"
                className={`rv-chip${on ? ' active' : ''}`}
                onClick={() => toggleCategory(c.key)}
                data-cat={c.key}
              >
                {t(`regex.vendor.cat.${c.key}`, lang)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="rv-group">
        <span className="rv-label">{t('regex.vendor.rarity', lang)}</span>
        <div className="rv-chips">
          {RARITIES.map((r) => {
            const on = (vendor.rarity ?? []).includes(r)
            return (
              <button
                key={r}
                type="button"
                className={`rv-chip${on ? ' active' : ''}`}
                onClick={() => toggleRarity(r)}
                data-rarity={r}
              >
                {t(`regex.vendor.rarity.${r}`, lang)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="rv-nums">
        <label className="rv-num">
          <span>{t('regex.vendor.quality', lang)}</span>
          <input className="input" type="number" min={0} max={100} value={vendor.quality?.min ?? ''} onChange={(e) => setNumField('quality', e.target.value)} />
        </label>
        <label className="rv-num">
          <span>{t('regex.vendor.sockets', lang)}</span>
          <input className="input" type="number" min={0} max={6} value={vendor.sockets?.min ?? ''} onChange={(e) => setNumField('sockets', e.target.value)} />
        </label>
        <label className="rv-num">
          <span>{t('regex.vendor.ilvlMin', lang)}</span>
          <input className="input" type="number" min={0} max={100} value={vendor.itemLevel?.min ?? ''} onChange={(e) => setIlvl('min', e.target.value)} />
        </label>
        <label className="rv-num">
          <span>{t('regex.vendor.ilvlMax', lang)}</span>
          <input className="input" type="number" min={0} max={100} value={vendor.itemLevel?.max ?? ''} onChange={(e) => setIlvl('max', e.target.value)} />
        </label>
      </div>
    </div>
  )

  return (
    <div className="regex-scene-wrap">
      {/* 场景切换分类条（样式参考做装模拟基底组分类条） */}
      <div className="regex-scenebar">
        {(['general', 'vendor', 'presets'] as const).map((sc) => (
          <button
            key={sc}
            type="button"
            className={`regex-scene-btn${scene === sc ? ' active' : ''}`}
            onClick={() => setScene(sc)}
            data-scene={sc}
          >
            {t(`regex.scene.${sc}`, lang)}
          </button>
        ))}
      </div>

      {scene === 'presets' ? (
        <div className="regex-presets-panel regex-panel">
          <h4>{t('regex.preset.title', lang)}</h4>
          {presets.length === 0 && <div className="regex-empty">{t('regex.preset.empty', lang)}</div>}
          <div className="regex-preset-list">
            {presets.map((p) => (
              <div key={p.id} className="regex-preset-item">
                {renamingId === p.id ? (
                  <input
                    className="input regex-preset-rename"
                    value={renameText}
                    autoFocus
                    onChange={(e) => setRenameText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(p)
                      if (e.key === 'Escape') setRenamingId(null)
                    }}
                    onBlur={() => commitRename(p)}
                  />
                ) : (
                  <>
                    <div className="regex-preset-head">
                      <span className={`regex-scene-tag ${p.scene}`}>{t(`regex.scene.${p.scene}`, lang)}</span>
                      <span className="regex-preset-name">{p.name}</span>
                      <span className="regex-preset-len">{p.output.length}</span>
                    </div>
                    <div className="regex-preset-out">{p.output || t('regex.outputEmpty', lang)}</div>
                    <div className="regex-preset-actions">
                      <button className="btn small" onClick={() => loadPreset(p)}>{t('regex.preset.load', lang)}</button>
                      <button className="btn small" onClick={() => copyPreset(p)}>{t('regex.copy', lang)}</button>
                      <button className="btn small" onClick={() => { setRenamingId(p.id); setRenameText(p.name) }}>{t('regex.preset.rename', lang)}</button>
                      <button className="btn small" onClick={() => removePreset(p.id)}>{t('regex.preset.delete', lang)}</button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="regex-layout">
          <div className="regex-left">
            {scene === 'vendor' && vendorPanel}
            {affixPanels}
          </div>

          <aside className="regex-panel regex-output-panel ornate">
            <span className="corner" />
            <h4>{t('regex.outputTitle', lang)}</h4>
            <div className="regex-add-row" style={{ gridTemplateColumns: '90px 1fr', marginBottom: 10 }}>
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
            <div className={`regex-output${compose.output ? '' : ' empty'}`}>{compose.output || t('regex.outputEmpty', lang)}</div>

            {/* 字符预算条：分段着色显示每片段占用，超限标红 + 提示占用最大片段 */}
            {compose.usages.length > 0 && (
              <div className="regex-budget">
                <div className={`regex-budget-bar${compose.overLimit ? ' over' : ''}`}>
                  {compose.usages.map((u, i) => (
                    <span
                      key={i}
                      className="regex-budget-seg"
                      style={{ flexGrow: u.length }}
                      title={`${u.fragment} · ${u.length}`}
                      data-seg={i}
                    />
                  ))}
                  {!compose.overLimit && compose.length < GAME_SEARCH_LIMIT && (
                    <span className="regex-budget-free" style={{ flexGrow: GAME_SEARCH_LIMIT - compose.length }} />
                  )}
                </div>
                {compose.overLimit && compose.largest && (
                  <div className="regex-budget-tip">
                    {t('regex.budget.overTip', lang, { frag: compose.largest.fragment, n: compose.largest.length })}
                  </div>
                )}
              </div>
            )}

            <div className="regex-meta">
              <span className={`regex-count${compose.overLimit ? ' over' : ''}`}>
                <b>{compose.length}</b> / {GAME_SEARCH_LIMIT}
                {compose.overLimit ? t('regex.overLimit', lang) : ''}
              </span>
              <button className="btn primary small" disabled={!compose.output} onClick={copy}>
                {copied ? t('item.copied', lang) : t('regex.copy', lang)}
              </button>
            </div>

            {/* 保存为公式 */}
            <div className="regex-save-row">
              <input
                className="input"
                placeholder={t('regex.preset.namePlaceholder', lang)}
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && compose.output) doSave() }}
              />
              <button className="btn small" disabled={!compose.output} onClick={doSave}>
                {t('regex.preset.save', lang)}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
