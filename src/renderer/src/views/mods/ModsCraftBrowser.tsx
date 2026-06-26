/**
 * 词缀库「按基底做装」浏览：类别 → 前缀/后缀 → family → tier 表（Tn · ilvl · weight · 数值）
 * 数据来自 build-craft 管线 craft.json；family 标题用 statId 回查 lexicon 取三语
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import { lexicon } from '../../lexicon'
import { pick } from '../../lexicon/labels'
import { craftClasses, craftClassByCode, CRAFT_GROUPS, groupByFamily, type CraftMod } from '../../lexicon/craft'
import type { DisplayLang } from '../../lexicon/match'
import { t } from '../../i18n'

/** stat id → 三语模板（family 标题用） */
const statById = new Map<string, { en: string; tw: string | null; cn: string | null }>()
for (const r of lexicon.stats) if (!statById.has(r[0])) statById.set(r[0], { en: r[2], tw: r[3] ?? null, cn: r[4] ?? null })

function FamilyBlock({ mods, lang }: { mods: CraftMod[]; lang: DisplayLang }): JSX.Element {
  // 标题取该 family 任一条的 statId → lexicon 三语；无则回退英文文本
  const withStat = mods.find((m) => m.statId)
  const st = withStat?.statId ? statById.get(withStat.statId) : null
  const title = st ? pick(lang, st.en, st.tw, st.cn) : mods[0].textEn
  return (
    <div className="craft-fam">
      <div className="craft-fam-head">
        <span className="craft-fam-title">{title}</span>
        <span className="craft-fam-count">{t('mods.tierCount', lang, { n: mods.length })}</span>
      </div>
      <div className="craft-tiers">
        {mods.map((m) => (
          <div key={m.tier + m.name} className="craft-tier-row">
            <span className="craft-tier">T{m.tier}</span>
            <span className="craft-ilvl" title={t('mods.ilvl', lang)}>i{m.ilvl}</span>
            <span className="craft-weight" title={t('mods.weight', lang)}>{m.weight}</span>
            <span className="craft-text">{m.textEn}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ModsCraftBrowser({ lang }: { lang: DisplayLang }): JSX.Element {
  const [code, setCode] = useState<string | null>(null)
  const sel = code ? craftClassByCode.get(code) ?? null : null

  const prefixFams = useMemo(() => (sel ? groupByFamily(sel.prefix) : []), [sel])
  const suffixFams = useMemo(() => (sel ? groupByFamily(sel.suffix) : []), [sel])

  const classLabel = (c: string): string => {
    const cl = craftClassByCode.get(c)
    return cl ? pick(lang, cl.label.en, cl.label.tw, cl.label.cn) : c
  }

  return (
    <div className="craft-browser">
      <aside className="craft-classes">
        {CRAFT_GROUPS.map(({ group, codes }) => {
          const avail = codes.filter((c) => craftClassByCode.has(c))
          if (!avail.length) return null
          return (
            <div key={group}>
              <div className="mods-side-label">{t(`mods.craftGroup.${group}`, lang)}</div>
              {avail.map((c) => (
                <button key={c} className={`mods-group-btn${code === c ? ' active' : ''}`} onClick={() => setCode(c)}>
                  <span>{classLabel(c)}</span>
                  <span className="mods-count">{(craftClassByCode.get(c)!.prefix.length + craftClassByCode.get(c)!.suffix.length)}</span>
                </button>
              ))}
            </div>
          )
        })}
      </aside>

      <div className="craft-main">
        {!sel ? (
          <div className="craft-cards">
            {craftClasses.map((c) => (
              <button key={c.code} className="mods-card" onClick={() => setCode(c.code)}>
                <strong>{pick(lang, c.label.en, c.label.tw, c.label.cn)}</strong>
                <span>{t('mods.affixCount', lang, { n: c.prefix.length + c.suffix.length })}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="craft-head">
              <h4>{pick(lang, sel.label.en, sel.label.tw, sel.label.cn)}</h4>
              <span className="craft-head-meta">{t('mods.affixCount', lang, { n: sel.prefix.length + sel.suffix.length })}</span>
            </div>
            <div className="craft-cols">
              <div className="craft-col">
                <h5 className="craft-col-head prefix">{t('mods.prefix', lang)}<i>{sel.prefix.length}</i></h5>
                {prefixFams.map((f) => (
                  <FamilyBlock key={f.family} mods={f.mods} lang={lang} />
                ))}
              </div>
              <div className="craft-col">
                <h5 className="craft-col-head suffix">{t('mods.suffix', lang)}<i>{sel.suffix.length}</i></h5>
                {suffixFams.map((f) => (
                  <FamilyBlock key={f.family} mods={f.mods} lang={lang} />
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
