/**
 * 场景词缀池选择器（换界石/石板/遗物）：三语搜索 + family 分组下拉浏览，
 * 列表项展示 family 标签、显示行与 tier/数值区间提示（建议浮层复用市场搜索样式）。
 * 繁中客户端下缺繁中文本的词缀不可选（该客户端不出现此行，token 无法匹配）。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import type { PoolAffix } from '@shared/regex-tool/pool'
import { poolAffixText } from '@shared/regex-tool/pool'
import { familyLabel } from '../../modifier/craft'
import type { DisplayLang } from '../../modifier/match'
import { t } from '../../i18n'

/** 池选项按 UI 语言取显示行（cn→tw→en 回退链） */
function displayLine(a: PoolAffix, lang: DisplayLang): string {
  if (lang === 'cn') return a.linesCn[0] ?? a.linesTw[0] ?? a.linesEn[0]
  if (lang === 'tw') return a.linesTw[0] ?? a.linesEn[0]
  return a.linesEn[0]
}

export function PoolAffixPicker({
  lang,
  clientLang,
  pool,
  placeholder,
  onPick
}: {
  lang: DisplayLang
  clientLang: 'en' | 'tw'
  pool: PoolAffix[]
  placeholder: string
  onPick(text: string): void
}): JSX.Element {
  const [text, setText] = useState('')
  const [family, setFamily] = useState('')
  const [focus, setFocus] = useState(false)

  const families = useMemo(() => {
    const seen = new Set<string>()
    const out: { key: string; label: string }[] = []
    for (const a of pool) {
      if (seen.has(a.family)) continue
      seen.add(a.family)
      out.push({ key: a.family, label: familyLabel(a.family, lang) ?? a.family })
    }
    return out.sort((x, y) => x.label.localeCompare(y.label))
  }, [pool, lang])

  const suggestions = useMemo(() => {
    const q = text.trim().toLowerCase()
    const out: PoolAffix[] = []
    for (const a of pool) {
      if (family && a.family !== family) continue
      if (q) {
        const hay = [a.linesEn[0], a.linesCn[0], a.linesTw[0], a.name].filter(Boolean).join('\n').toLowerCase()
        if (!hay.includes(q)) continue
      }
      out.push(a)
      if (out.length >= 8) break
    }
    return out
  }, [pool, text, family])

  return (
    <div className="affix-input-wrap regex-pool-picker">
      <div className="regex-pool-picker-row">
        <input
          className="input"
          placeholder={placeholder}
          value={text}
          onFocus={() => setFocus(true)}
          onBlur={() => window.setTimeout(() => setFocus(false), 150)}
          onChange={(e) => setText(e.target.value)}
        />
        <select className="select" aria-label={t('regex.group.family', lang)} value={family} onChange={(e) => setFamily(e.target.value)}>
          <option value="">{t('regex.group.family.all', lang)}</option>
          {families.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      {focus && suggestions.length > 0 && (
        <div className="suggestions">
          {suggestions.map((a) => {
            const pickText = poolAffixText(a, clientLang)
            return (
              <button
                key={a.key}
                className={`suggestion${pickText ? '' : ' disabled'}`}
                disabled={!pickText}
                title={pickText ? a.linesEn[0] : t('regex.pool.noTw', lang)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  if (!pickText) return
                  onPick(pickText)
                  setText('')
                }}
              >
                <span className="suggestion-main">
                  <span className="type-tag">{familyLabel(a.family, lang) ?? a.family}</span>
                  {displayLine(a, lang)}
                </span>
                <span className="suggestion-en">
                  T×{a.tiers}
                  {a.valueMin != null && a.valueMax != null ? ` · ${a.valueMin}~${a.valueMax}` : ''}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
