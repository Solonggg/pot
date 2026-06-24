import { useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon } from '../lexicon'
import type { DisplayLang, StatSuggestion } from '../lexicon/match'
import { buildSearchString, previewMatch, GAME_SEARCH_LIMIT } from '@shared/regex-tool'
import { AffixPicker } from './regex/AffixPicker'
import { t } from '../i18n'

/** 游戏客户端语言（决定语料与生成文本；PoE2 客户端仅英文/繁中） */
type ClientLang = 'en' | 'tw'

/**
 * 正则工具：为游戏内商店/市场/仓库搜索框生成最短高亮正则
 * 参照社区工具 poe2.re 思路，词缀数据来自自建词库（支持三语检索）
 */
export function RegexToolView({ lang }: { lang: DisplayLang }): JSX.Element {
  const [clientLang, setClientLang] = useState<ClientLang>('en')
  const [highlights, setHighlights] = useState<string[]>([])
  const [excludes, setExcludes] = useState<string[]>([])
  const [copied, setCopied] = useState(false)
  const [previewText, setPreviewText] = useState('')

  /** 语料：客户端语言下全部词缀显示文本（tw 缺失的词缀不在 tw 客户端出现） */
  const corpus = useMemo(() => {
    const col = clientLang === 'en' ? 2 : 3
    const out: string[] = []
    for (const r of lexicon.stats) {
      const txt = r[col] as string | null
      if (txt) out.push(txt)
    }
    return out
  }, [clientLang])

  const result = useMemo(
    () => buildSearchString(highlights, excludes, corpus),
    [highlights, excludes, corpus]
  )
  const preview = useMemo(
    () => (previewText.trim() ? previewMatch(previewText, highlights, excludes, corpus) : null),
    [previewText, highlights, excludes, corpus]
  )

  /** 建议项 → 客户端语言文本（tw 客户端但词缀无繁中时回退英文并提示） */
  const pickText = (s: StatSuggestion): string | null => {
    const row = lexicon.stats.find((r) => r[0] === s.id && r[2] === s.en)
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
    await navigator.clipboard.writeText(result.output)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  return (
    <div className="regex-layout">
      <div className="regex-left">
        <div className="regex-panel">
          <h4>{t('regex.highlightTitle', lang)}</h4>
          <div className="hint">{t('regex.highlightHint', lang)}</div>
          <AffixPicker lang={lang} onPick={addTo('hi')} placeholder={t('regex.highlightPlaceholder', lang)} />
          <div className="group-chip-list">
            {highlights.length === 0 && <span className="regex-empty">{t('regex.empty', lang)}</span>}
            {result.tokens.map((tk) => (
              <span key={tk.text} className="regex-chip">
                {tk.text}
                {tk.token && <span className="tk">{tk.token}</span>}
                {tk.collisions.length > 0 && (
                  <span className="collide" title={`${t('regex.collisionTitle', lang)}\n${tk.collisions.slice(0, 8).join('\n')}${tk.collisions.length > 8 ? '\n…' : ''}`}>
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
            {result.excludeTokens.map((tk) => (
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
              { value: 'tw', label: t('regex.clientTw', lang) },
            ]}
          />
        </div>
        <div className={`regex-output${result.output ? '' : ' empty'}`}>{result.output || t('regex.outputEmpty', lang)}</div>
        <div className="regex-meta">
          <span className={`regex-count${result.overLimit ? ' over' : ''}`}>
            <b>{result.length}</b> / {GAME_SEARCH_LIMIT}
            {result.overLimit ? t('regex.overLimit', lang) : ''}
          </span>
          <button className="btn primary small" disabled={!result.output} onClick={copy}>
            {copied ? t('item.copied', lang) : t('regex.copy', lang)}
          </button>
        </div>
      </aside>
    </div>
  )
}
