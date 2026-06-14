import { useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon, groupLabel } from '../lexicon'
import { searchStats, type DisplayLang, type StatSuggestion } from '../lexicon/match'
import { buildSearchString, previewMatch, GAME_SEARCH_LIMIT } from '@shared/regex-tool'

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
      const t = r[col] as string | null
      if (t) out.push(t)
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
          <h4>高亮词缀</h4>
          <div className="hint">物品含任一词缀即被游戏搜索框高亮；支持简中 / 繁中 / English 检索词缀</div>
          <AffixPicker lang={lang} onPick={addTo('hi')} placeholder="搜索要高亮的词缀，如：先祖之灵 / maximum Life" />
          <div className="group-chip-list">
            {highlights.length === 0 && <span className="regex-empty">尚未添加</span>}
            {result.tokens.map((t) => (
              <span key={t.text} className="regex-chip">
                {t.text}
                {t.token && <span className="tk">{t.token}</span>}
                {t.collisions.length > 0 && (
                  <span className="collide" title={`该片段还会高亮：\n${t.collisions.slice(0, 8).join('\n')}${t.collisions.length > 8 ? '\n…' : ''}`}>
                    +{t.collisions.length}
                  </span>
                )}
                <button onClick={() => setHighlights(highlights.filter((x) => x !== t.text))}>×</button>
              </span>
            ))}
          </div>
        </div>

        <div className="regex-panel">
          <h4>排除词缀</h4>
          <div className="hint">含排除词缀的物品不会被高亮（生成 !token）</div>
          <AffixPicker lang={lang} onPick={addTo('ex')} placeholder="搜索要排除的词缀" />
          <div className="group-chip-list">
            {excludes.length === 0 && <span className="regex-empty">尚未添加</span>}
            {result.excludeTokens.map((t) => (
              <span key={t.text} className="regex-chip exclude">
                {t.text}
                {t.token && <span className="tk">!{t.token}</span>}
                <button onClick={() => setExcludes(excludes.filter((x) => x !== t.text))}>×</button>
              </span>
            ))}
          </div>
        </div>

        <div className="regex-panel regex-preview">
          <h4>测试预览</h4>
          <div className="hint">粘贴物品文本（游戏内 Ctrl+C），命中行按游戏内高亮效果显示</div>
          <textarea value={previewText} onChange={(e) => setPreviewText(e.target.value)} placeholder="粘贴物品词缀文本测试匹配效果" />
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
                <div className="preview-excluded">该物品命中排除词缀，游戏内不会被高亮。</div>
              ) : preview.lines.some((l) => l.hit) ? (
                <div className="preview-ok">该物品会被高亮。</div>
              ) : null}
            </>
          )}
        </div>
      </div>

      <aside className="regex-panel regex-output-panel ornate">
        <span className="corner" />
        <h4>游戏搜索串</h4>
        <div className="regex-add-row" style={{ gridTemplateColumns: '90px 1fr', marginBottom: 10 }}>
          <label style={{ alignSelf: 'center', color: 'var(--muted)', fontSize: 12 }}>客户端语言</label>
          <Select
            className="select"
            ariaLabel="客户端语言"
            value={clientLang}
            onChange={(v) => setClientLang(v as ClientLang)}
            options={[
              { value: 'en', label: 'English 客户端' },
              { value: 'tw', label: '繁中客户端' },
            ]}
          />
        </div>
        <div className={`regex-output${result.output ? '' : ' empty'}`}>{result.output || '添加词缀后生成'}</div>
        <div className="regex-meta">
          <span className={`regex-count${result.overLimit ? ' over' : ''}`}>
            <b>{result.length}</b> / {GAME_SEARCH_LIMIT}
            {result.overLimit ? ' 超出游戏上限' : ''}
          </span>
          <button className="btn primary small" disabled={!result.output} onClick={copy}>
            {copied ? '已复制' : '复制'}
          </button>
        </div>
      </aside>
    </div>
  )
}

/** 词缀三语搜索选择器（建议浮层复用市场搜索样式） */
function AffixPicker({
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
  const suggestions = useMemo(() => (text ? searchStats(lexicon.stats, text, lang, 8) : []), [text, lang])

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
