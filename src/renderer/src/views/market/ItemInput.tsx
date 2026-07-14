/**
 * 物品名/基底输入：三语建议浮层（与词缀输入同模式），选中即填入官方英文名
 * author: wangjie
 */
import { useState } from 'react'
import { itemRows } from '../../modifier'
import { searchItems, type ItemSuggestion } from '../../modifier/items'
import type { DisplayLang } from '../../modifier/match'

export function ItemInput({
  field,
  lang,
  placeholder,
  value,
  onChange
}: {
  field: 'name' | 'type'
  lang: DisplayLang
  placeholder: string
  value: string
  onChange(v: string): void
}): JSX.Element {
  const [focused, setFocused] = useState(false)
  const [suggestions, setSuggestions] = useState<ItemSuggestion[]>([])

  const refresh = (text: string): void =>
    setSuggestions(text ? searchItems(itemRows, text, lang).filter((s) => s.field === field) : [])

  return (
    <div className="affix-input-wrap">
      <input
        className="input"
        placeholder={placeholder}
        value={value}
        onFocus={() => {
          setFocused(true)
          refresh(value)
        }}
        onBlur={() => window.setTimeout(() => setFocused(false), 150)}
        onChange={(e) => {
          onChange(e.target.value)
          refresh(e.target.value)
        }}
      />
      {focused && suggestions.length > 0 && (
        <div className="suggestions">
          {suggestions.map((s) => (
            <button
              key={s.en}
              className="suggestion"
              onMouseDown={(e) => {
                e.preventDefault()
                // 输入框保留当前语言显示文本；发送时 buildPayload 静默转英文
                onChange(s.display)
                setFocused(false)
              }}
            >
              <span className="suggestion-main">
                {s.display}
                {s.base && <span className="en-fallback">{s.base}</span>}
              </span>
              <span className="suggestion-en">{s.en}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
