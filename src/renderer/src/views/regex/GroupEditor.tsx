/**
 * 词缀条件组编辑器（全场景共用）：组卡片列表 + 组内 chips（含 ≥N 内联数值）+
 * 组 token 徽标 + 自然语言逻辑摘要行。语义与游戏搜索一一对应：
 * 组间=且（每组一个引号 token）/ include 组内=或 / exclude 组="!a|b"（非）。
 * 词缀选择器由场景经 renderPicker 注入（通用/商店=词库三语搜索，池场景=family 浏览）。
 * author: wangjie
 */
import { useMemo, type ReactNode } from 'react'
import { compileGroups, type ConditionGroup } from '@shared/regex-tool/groups'
import type { DisplayLang } from '../../modifier/match'
import { t } from '../../i18n'

const newId = (): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** 逻辑摘要用的词缀短名（模板去 # 占位并截断） */
function shortName(text: string): string {
  const s = text.replace(/#%?/g, '').replace(/\s+/g, ' ').trim()
  return s.length > 16 ? `${s.slice(0, 16)}…` : s
}

export function GroupEditor({
  lang,
  groups,
  onChange,
  corpus,
  roundTo10,
  renderPicker
}: {
  lang: DisplayLang
  groups: ConditionGroup[]
  onChange(groups: ConditionGroup[]): void
  corpus: string[]
  roundTo10?: boolean
  /** 场景注入的词缀选择器（onPick 收到客户端语言模板文本） */
  renderPicker(onPick: (text: string) => void): ReactNode
}): JSX.Element {
  const compiled = useMemo(() => compileGroups(groups, corpus, roundTo10 ?? false), [groups, corpus, roundTo10])

  const addGroup = (mode: 'include' | 'exclude'): void => onChange([...groups, { id: newId(), mode, affixes: [] }])
  const removeGroup = (id: string): void => onChange(groups.filter((g) => g.id !== id))
  const addAffix = (id: string, text: string): void =>
    onChange(groups.map((g) => (g.id === id && !g.affixes.some((a) => a.text === text) ? { ...g, affixes: [...g.affixes, { text }] } : g)))
  const removeAffix = (id: string, text: string): void =>
    onChange(groups.map((g) => (g.id === id ? { ...g, affixes: g.affixes.filter((a) => a.text !== text) } : g)))
  const setGte = (id: string, text: string, raw: string): void =>
    onChange(
      groups.map((g) => {
        if (g.id !== id) return g
        const n = Number(raw)
        return {
          ...g,
          affixes: g.affixes.map((a) => (a.text === text ? { ...a, gte: !raw || isNaN(n) || n <= 0 ? undefined : n } : a))
        }
      })
    )

  // 逻辑摘要：（A 或 B）且 非（C 或 D）
  const logic = useMemo(() => {
    const parts: ReactNode[] = []
    let n = 0
    for (const g of groups) {
      if (g.affixes.length === 0) continue
      const inner = g.affixes
        .map((a) => shortName(a.text) + (a.gte ? `≥${a.gte}` : ''))
        .join(` ${t('regex.logic.or', lang)} `)
      if (n > 0) parts.push(<span key={`and-${g.id}`} className="cg-and"> {t('regex.logic.and', lang)} </span>)
      parts.push(
        <span key={g.id}>
          {g.mode === 'exclude' && <span className="cg-not">{t('regex.logic.not', lang)}</span>}（{inner}）
        </span>
      )
      n++
    }
    return n > 0 ? parts : null
  }, [groups, lang])

  return (
    <div className="regex-groups">
      {groups.length === 0 && <div className="regex-empty">{t('regex.group.empty', lang)}</div>}
      {groups.map((g, i) => {
        const c = compiled.compiled.find((x) => x.id === g.id)
        return (
          <div key={g.id} className={`cg-card${g.mode === 'exclude' ? ' exclude' : ''}`} data-group={g.mode}>
            <div className="cg-head">
              <span className="cg-kind">{t(g.mode === 'exclude' ? 'regex.group.exclude' : 'regex.group.include', lang)}</span>
              <span className="cg-title">
                {g.mode === 'exclude'
                  ? t('regex.group.excludeTitle', lang)
                  : t('regex.group.includeTitle', lang, { n: i + 1 })}
              </span>
              {c?.fragment && (
                <span className="cg-token" title={c.fragment}>
                  {c.fragment}
                </span>
              )}
              <button className="cg-del" title={t('regex.group.remove', lang)} onClick={() => removeGroup(g.id)}>
                ✕
              </button>
            </div>
            <div className="cg-body">
              <div className="cg-chips">
                {g.affixes.length === 0 && <span className="regex-empty">{t('regex.empty', lang)}</span>}
                {g.affixes.map((a, ai) => {
                  const d = c?.details[ai]
                  return (
                    <span key={a.text} className={`regex-chip${g.mode === 'exclude' ? ' exclude' : ''}`}>
                      {ai > 0 && <span className="cg-or-sep">{t('regex.logic.or', lang)}</span>}
                      {a.text}
                      {a.text.includes('#') && (
                        <span className="chip-num">
                          ≥
                          <input
                            aria-label={t('regex.group.gte', lang)}
                            value={a.gte ?? ''}
                            onChange={(e) => setGte(g.id, a.text, e.target.value)}
                          />
                        </span>
                      )}
                      {d?.token && <span className="tk">{d.token}</span>}
                      {d && d.collisions.length > 0 && (
                        <span
                          className="collide"
                          title={`${t('regex.collisionTitle', lang)}\n${d.collisions.slice(0, 8).join('\n')}${d.collisions.length > 8 ? '\n…' : ''}`}
                        >
                          +{d.collisions.length}
                        </span>
                      )}
                      <button onClick={() => removeAffix(g.id, a.text)}>×</button>
                    </span>
                  )
                })}
              </div>
              <div className="cg-add">{renderPicker((text) => addAffix(g.id, text))}</div>
            </div>
          </div>
        )
      })}
      <div className="cg-actions">
        <button className="btn small" data-add="include" onClick={() => addGroup('include')}>
          {t('regex.group.addInclude', lang)}
        </button>
        <button className="btn small" data-add="exclude" onClick={() => addGroup('exclude')}>
          {t('regex.group.addExclude', lang)}
        </button>
      </div>
      {logic && (
        <div className="cg-logic">
          {t('regex.group.logicLabel', lang)}
          {logic}
        </div>
      )}
    </div>
  )
}
