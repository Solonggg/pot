/**
 * 词缀库「按基底做装」浏览：类别 → 前缀/后缀 → 独立词缀块 → tier 表（Tn · ilvl · weight · 数值）
 * 数据来自 build-craft 管线 craft.json；块标题用 groupTitle（组内首条三语模板化，区分同家族多词缀）
 * 前后缀两列各带 ilvl 过滤输入框：只显示 mod.ilvl ≤ 输入值的 tier 行，块内实时过滤
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import { pick } from '../../lexicon/labels'
import { craftClasses, craftClassByCode, CRAFT_GROUPS, groupByMod, groupTitle, type CraftMod } from '../../lexicon/craft'
import type { DisplayLang } from '../../lexicon/match'
import { t } from '../../i18n'

/** ilvl 过滤：null=不过滤；否则只留 mod.ilvl ≤ maxIlvl 的行 */
function FamilyBlock({ mods, lang, maxIlvl }: { mods: CraftMod[]; lang: DisplayLang; maxIlvl: number | null }): JSX.Element | null {
  const title = groupTitle(mods, lang)
  const rows = maxIlvl == null ? mods : mods.filter((m) => m.ilvl <= maxIlvl)
  if (!rows.length) return null // 该块无满足 ilvl 的 tier，整块隐藏
  return (
    <div className="craft-fam">
      <div className="craft-fam-head">
        <span className="craft-fam-title">{title}</span>
        <span className="craft-fam-count">{t('mods.tierCount', lang, { n: rows.length })}</span>
      </div>
      <div className="craft-tiers">
        {rows.map((m) => (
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

/** ilvl 过滤输入框：空串→null（不过滤）；解析为非负整数，负数/非法忽略回退 null */
function parseIlvl(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  const n = Number(s)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.floor(n)
}

export function ModsCraftBrowser({ lang }: { lang: DisplayLang }): JSX.Element {
  const [code, setCode] = useState<string | null>(null)
  // 前/后缀两列各自独立的 ilvl 过滤输入（保留原始串，渲染时解析）
  const [prefixIlvl, setPrefixIlvl] = useState('')
  const [suffixIlvl, setSuffixIlvl] = useState('')
  const sel = code ? craftClassByCode.get(code) ?? null : null

  const prefixFams = useMemo(() => (sel ? groupByMod(sel.prefix) : []), [sel])
  const suffixFams = useMemo(() => (sel ? groupByMod(sel.suffix) : []), [sel])
  const prefixMax = parseIlvl(prefixIlvl)
  const suffixMax = parseIlvl(suffixIlvl)

  /** 切换基底类别时重置两列 ilvl 过滤 */
  const pickCode = (c: string): void => {
    setCode(c)
    setPrefixIlvl('')
    setSuffixIlvl('')
  }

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
                <button key={c} className={`mods-group-btn${code === c ? ' active' : ''}`} onClick={() => pickCode(c)}>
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
              <button key={c.code} className="mods-card" onClick={() => pickCode(c.code)}>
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
                <div className="craft-col-bar">
                  <h5 className="craft-col-head prefix">{t('mods.prefix', lang)}<i>{sel.prefix.length}</i></h5>
                  <input
                    type="number"
                    min={0}
                    className="input craft-ilvl-filter"
                    placeholder={t('mods.ilvlFilter', lang)}
                    value={prefixIlvl}
                    onChange={(e) => setPrefixIlvl(e.target.value)}
                    aria-label={t('mods.ilvlFilter', lang)}
                  />
                </div>
                {prefixFams.map((f) => (
                  <FamilyBlock key={f.key} mods={f.mods} lang={lang} maxIlvl={prefixMax} />
                ))}
              </div>
              <div className="craft-col">
                <div className="craft-col-bar">
                  <h5 className="craft-col-head suffix">{t('mods.suffix', lang)}<i>{sel.suffix.length}</i></h5>
                  <input
                    type="number"
                    min={0}
                    className="input craft-ilvl-filter"
                    placeholder={t('mods.ilvlFilter', lang)}
                    value={suffixIlvl}
                    onChange={(e) => setSuffixIlvl(e.target.value)}
                    aria-label={t('mods.ilvlFilter', lang)}
                  />
                </div>
                {suffixFams.map((f) => (
                  <FamilyBlock key={f.key} mods={f.mods} lang={lang} maxIlvl={suffixMax} />
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
