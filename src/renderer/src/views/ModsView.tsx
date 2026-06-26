/**
 * 词缀库：本地离线词缀手册（替代编年史在线查阅，访问即时）
 * 多级下钻：属性组（随机/固有/已工艺…）→ tag 分类（抗性/攻击/生命…）→ 词缀条目（三语 + stat id）
 * 顶部全局搜索可跳过层级；一期纯只读浏览，tier/权重待数据管线（二期）补齐
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import { lexicon, groupLabel, tagLabel } from '../lexicon'
import { pick } from '../lexicon/labels'
import { searchStats, type DisplayLang, type StatRow } from '../lexicon/match'
import { ModsCraftBrowser } from './mods/ModsCraftBrowser'
import { t } from '../i18n'

/** 浏览模式：按属性组（全词库）/ 按基底做装（craft.json） */
type ModsMode = 'group' | 'craft'

/** 行 → 三语展示与 en 副标题 */
function rowText(r: StatRow, lang: DisplayLang): { display: string; en: string } {
  const en = r[2]
  return { display: pick(lang, en, r[3] ?? null, r[4] ?? null), en }
}

export function ModsView({ lang }: { lang: DisplayLang }): JSX.Element {
  const [mode, setMode] = useState<ModsMode>('group')
  const [group, setGroup] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  /** 各属性组词缀数（侧栏徽标） */
  const countByGroup = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of lexicon.stats) m.set(r[1], (m.get(r[1]) ?? 0) + 1)
    return m
  }, [])

  /** 全局搜索命中（非空时优先展示，跳过层级） */
  const searchHits = useMemo(
    () => (query.trim() ? searchStats(lexicon.stats, query, lang, 80) : null),
    [query, lang]
  )

  const groupRows = useMemo(() => (group ? lexicon.stats.filter((r) => r[1] === group) : []), [group])

  /** 当前组内 tag 分类（按词缀数降序） */
  const tags = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of groupRows) for (const tg of r[5] ?? []) m.set(tg, (m.get(tg) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [groupRows])

  const rows = useMemo(
    () => (tag ? groupRows.filter((r) => (r[5] ?? []).includes(tag)) : groupRows),
    [groupRows, tag]
  )

  const pickGroup = (id: string): void => {
    setGroup(id)
    setTag(null)
    setQuery('')
  }

  return (
    <div className="mods-wrap">
      <div className="mods-tabs">
        <button className={`mods-tab-btn${mode === 'group' ? ' active' : ''}`} onClick={() => setMode('group')}>
          {t('mods.tab.byGroup', lang)}
        </button>
        <button className={`mods-tab-btn${mode === 'craft' ? ' active' : ''}`} onClick={() => setMode('craft')}>
          {t('mods.tab.byBase', lang)}
        </button>
      </div>
      {mode === 'craft' ? (
        <ModsCraftBrowser lang={lang} />
      ) : (
        <div className="mods-layout">
          <aside className="mods-groups">
        <div className="mods-side-label">{t('mods.groups', lang)}</div>
        {lexicon.statGroups.map((g) => (
          <button
            key={g.id}
            className={`mods-group-btn${group === g.id ? ' active' : ''}`}
            onClick={() => pickGroup(g.id)}
          >
            <span>{groupLabel(g.id, lang)}</span>
            <span className="mods-count">{countByGroup.get(g.id) ?? 0}</span>
          </button>
        ))}
      </aside>

      <div className="mods-main">
        <div className="mods-search">
          <input
            className="input"
            placeholder={t('mods.searchPlaceholder', lang)}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="mods-clear" onClick={() => setQuery('')}>
              ×
            </button>
          )}
        </div>

        {searchHits ? (
          <div className="mods-list">
            <div className="mods-bc">{t('mods.searchResult', lang, { n: searchHits.length })}</div>
            {searchHits.map((s) => (
              <div key={s.id + s.en} className="mods-row">
                <span className="type-tag">{groupLabel(s.type, lang)}</span>
                <div className="mods-row-text">
                  <span className="mods-disp">
                    {s.display}
                    {s.fallback && <span className="en-fallback">EN</span>}
                  </span>
                  <span className="mods-en">{s.en}</span>
                </div>
              </div>
            ))}
            {searchHits.length === 0 && <div className="mods-empty">{t('mods.noHit', lang)}</div>}
          </div>
        ) : !group ? (
          <div className="mods-cards">
            {lexicon.statGroups.map((g) => (
              <button key={g.id} className="mods-card" onClick={() => pickGroup(g.id)}>
                <strong>{groupLabel(g.id, lang)}</strong>
                <span>{t('mods.modCount', lang, { n: countByGroup.get(g.id) ?? 0 })}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="mods-bc">
              <button className="mods-bc-link" onClick={() => setGroup(null)}>
                {t('mods.all', lang)}
              </button>
              <span className="mods-bc-sep">/</span>
              <button className={`mods-bc-link${!tag ? ' on' : ''}`} onClick={() => setTag(null)}>
                {groupLabel(group, lang)}
              </button>
              {tag && (
                <>
                  <span className="mods-bc-sep">/</span>
                  <span className="mods-bc-cur">{tagLabel(tag, lang)}</span>
                </>
              )}
            </div>

            <div className="mods-tags">
              <button className={`mods-tag${!tag ? ' active' : ''}`} onClick={() => setTag(null)}>
                {t('mods.allTags', lang)}
              </button>
              {tags.map(([tg, n]) => (
                <button key={tg} className={`mods-tag${tag === tg ? ' active' : ''}`} onClick={() => setTag(tg)}>
                  {tagLabel(tg, lang)} <i>{n}</i>
                </button>
              ))}
            </div>

            <div className="mods-list">
              {rows.map((r) => {
                const txt = rowText(r, lang)
                return (
                  <div key={r[0] + r[2]} className="mods-row">
                    <div className="mods-row-text">
                      <span className="mods-disp">{txt.display}</span>
                      <span className="mods-en">{txt.en}</span>
                    </div>
                    <div className="mods-row-tags">
                      {(r[5] ?? []).map((tg) => (
                        <span key={tg} className="mods-chip">
                          {tagLabel(tg, lang)}
                        </span>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
          </div>
        </div>
      )}
    </div>
  )
}
