/**
 * 词缀三语搜索选择器（建议浮层复用市场搜索样式）
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import { modifier, groupLabel } from '../../modifier'
import { searchStats, type DisplayLang, type StatSuggestion } from '../../modifier/match'

export function AffixPicker({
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
  const suggestions = useMemo(() => (text ? searchStats(modifier.stats, text, lang, 8) : []), [text, lang])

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
