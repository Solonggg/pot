/**
 * 词缀库「按基底做装」浏览：顶部横排分组选择器（组名 + 组内基底按钮，参照做装 cs2 分组条，
 * 设计 §19.3）→ 前缀/后缀两列 → 独立词缀块 → tier 表（Tn · ilvl · weight · 数值）。
 * 进页默认选中首个可用基底（firstAvailableCode，按分组序）。
 * 数据来自 build-craft 管线 craft.json；块标题用 groupTitle（组内首条三语模板化，区分同家族多词缀）
 * 交互三项（设计 §14）：
 *   1. 三语模糊搜索：顶部搜索框在当前基底内过滤词缀块，匹配块标题 + 组内词缀三语文本（normalizeForMatch 归一）
 *   2. ilvl 区间：前后缀两列各 min/max 两输入框独立控制；任一可空，min>max 视为无效不过滤
 *   3. T 阶默认折叠：块默认只显标题行，点击块头展开单块；列头「全部展开/收起」一键切换
 * 搜索/过滤/切基底均重置；块内 0 行则整块隐藏
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import { pick } from '../../lexicon/labels'
import {
  craftClasses, craftClassByCode, CRAFT_GROUPS, groupByMod, groupTitle, modText,
  variantsFor, isArmourVariantClass, categoryDefSet, filterModsByCategory, variantShortSegs, groupStripsBasePrefix, type CraftMod
} from '../../lexicon/craft'
import { normalizeForMatch, type DisplayLang } from '../../lexicon/match'
import { t } from '../../i18n'

/** ilvl 区间：min/max 各可空；均为 null 时不过滤该端 */
interface IlvlRange {
  min: number | null
  max: number | null
}

/**
 * 解析 min/max 两输入框为区间。空串/非法/负数→该端 null（不过滤）。
 * 两端均填且 min>max 时该区间视为无效——整体退化为不过滤（min=max=null）。
 */
function parseIlvlRange(minRaw: string, maxRaw: string): IlvlRange {
  const min = parseIlvl(minRaw)
  const max = parseIlvl(maxRaw)
  if (min != null && max != null && min > max) return { min: null, max: null } // 无效区间：不过滤
  return { min, max }
}

/** 单个 ilvl 输入解析：空串/非法/负数→null；否则向下取整非负整数 */
function parseIlvl(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  const n = Number(s)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.floor(n)
}

/** 按 ilvl 区间过滤词缀行；range 两端 null 即该端不限 */
function filterByIlvl(mods: CraftMod[], range: IlvlRange): CraftMod[] {
  const { min, max } = range
  if (min == null && max == null) return mods
  return mods.filter((m) => (min == null || m.ilvl >= min) && (max == null || m.ilvl <= max))
}

/**
 * 块的搜索命中判定：query 已归一（空=不过滤，命中 true）。
 * 匹配对象=块标题（当前语言 groupTitle）+ 组内每条词缀三语文本，任一 includes 即命中。
 */
function blockMatches(mods: CraftMod[], lang: DisplayLang, query: string): boolean {
  if (!query) return true
  if (normalizeForMatch(groupTitle(mods, lang)).includes(query)) return true
  return mods.some(
    (m) =>
      normalizeForMatch(m.textEn).includes(query) ||
      (m.textCn != null && normalizeForMatch(m.textCn).includes(query)) ||
      (m.textTw != null && normalizeForMatch(m.textTw).includes(query))
  )
}

/**
 * 单个独立词缀块：默认折叠只显标题行（标题 + tier 数 + ilvl 范围概要 iHi~iLo）；
 * open 时展开 tier 表。搜索/ilvl 过滤后 0 行则整块隐藏（返回 null）。
 */
function FamilyBlock({
  mods,
  lang,
  range,
  query,
  open,
  onToggle
}: {
  mods: CraftMod[]
  lang: DisplayLang
  range: IlvlRange
  query: string
  open: boolean
  onToggle: () => void
}): JSX.Element | null {
  const rows = filterByIlvl(mods, range)
  if (!rows.length) return null // ilvl 过滤后无行，整块隐藏
  if (!blockMatches(rows, lang, query)) return null // 搜索未命中（对过滤后仍在的行判定），整块隐藏
  const title = groupTitle(rows, lang)
  const hi = rows[0].ilvl // 组内按 tier 升序，T1 ilvl 最高
  const lo = rows[rows.length - 1].ilvl
  return (
    <div className={`craft-fam${open ? ' open' : ''}`}>
      <button type="button" className="craft-fam-head" onClick={onToggle} aria-expanded={open}>
        <span className="craft-fam-caret" aria-hidden>
          {open ? '▾' : '▸'}
        </span>
        <span className="craft-fam-title">{title}</span>
        <span className="craft-fam-meta">
          {t('mods.tierCount', lang, { n: rows.length })}
          <span className="craft-fam-ilvl-range">
            {' '}
            i{hi}~i{lo}
          </span>
        </span>
      </button>
      {open && (
        <div className="craft-tiers">
          {rows.map((m) => (
            <div key={m.tier + m.name} className="craft-tier-row">
              <span className="craft-tier">T{m.tier}</span>
              <span className="craft-ilvl" title={t('mods.ilvl', lang)}>
                i{m.ilvl}
              </span>
              <span className="craft-weight" title={t('mods.weight', lang)}>
                {m.weight}
              </span>
              <span className="craft-text">{modText(m, lang)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** 前缀/后缀单列：搜索/区间过滤 + 折叠状态自持（每列独立） */
function CraftColumn({
  head,
  count,
  headClass,
  fams,
  lang,
  query
}: {
  head: string
  count: number
  headClass: 'prefix' | 'suffix'
  fams: { key: string; mods: CraftMod[] }[]
  lang: DisplayLang
  query: string
}): JSX.Element {
  // 该列独立的 ilvl 区间与折叠态；切基底由父组件重挂载重置（见 key）
  const [minRaw, setMinRaw] = useState('')
  const [maxRaw, setMaxRaw] = useState('')
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set()) // 展开的块 key 集合，默认空=全折叠
  const range = parseIlvlRange(minRaw, maxRaw)

  // 经搜索/区间过滤后实际会渲染的块 key（供「全部展开」精确覆盖可见块）
  const visibleKeys = useMemo(
    () => fams.filter((f) => filterByIlvl(f.mods, range).length > 0 && blockMatches(filterByIlvl(f.mods, range), lang, query)).map((f) => f.key),
    [fams, range.min, range.max, query, lang]
  )
  const allExpanded = visibleKeys.length > 0 && visibleKeys.every((k) => openKeys.has(k))

  const toggleAll = (): void => {
    setOpenKeys(allExpanded ? new Set() : new Set(visibleKeys))
  }
  const toggleOne = (key: string): void => {
    setOpenKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <div className="craft-col">
      <div className="craft-col-bar">
        <h5 className={`craft-col-head ${headClass}`}>
          {head}
          <i>{count}</i>
        </h5>
        <div className="craft-col-ilvl">
          <input
            type="number"
            min={0}
            className="input craft-ilvl-filter"
            placeholder={t('mods.ilvlMin', lang)}
            value={minRaw}
            onChange={(e) => setMinRaw(e.target.value)}
            aria-label={t('mods.ilvlMin', lang)}
          />
          <span className="craft-ilvl-sep">~</span>
          <input
            type="number"
            min={0}
            className="input craft-ilvl-filter"
            placeholder={t('mods.ilvlMax', lang)}
            value={maxRaw}
            onChange={(e) => setMaxRaw(e.target.value)}
            aria-label={t('mods.ilvlMax', lang)}
          />
        </div>
        <button type="button" className="craft-toggle-all" onClick={toggleAll}>
          {t(allExpanded ? 'mods.collapseAll' : 'mods.expandAll', lang)}
        </button>
      </div>
      {fams.map((f) => (
        <FamilyBlock
          key={f.key}
          mods={f.mods}
          lang={lang}
          range={range}
          query={query}
          open={openKeys.has(f.key)}
          onToggle={() => toggleOne(f.key)}
        />
      ))}
    </div>
  )
}

/** 首个可用变体：按 CRAFT_GROUPS 分组序取第一个有数据基底的首个变体（进页默认选中，防具族=力变体） */
function firstAvailableVariant(): { code: string; category: string | null } {
  for (const { codes } of CRAFT_GROUPS) {
    for (const c of codes) if (craftClassByCode.has(c)) { const v = variantsFor(c)[0]; return { code: c, category: v.category } }
  }
  const c = craftClasses[0]?.code ?? null
  return { code: c!, category: c ? variantsFor(c)[0].category : null }
}

/** 变体短名逐字着色（§27：力=红/敏=绿/智=蓝，per-char span）；非变体（category=null）渲染 null */
const VariantShort = ({ category, lang }: { category: string | null; lang: DisplayLang }): JSX.Element | null => {
  const segs = variantShortSegs(category, lang)
  if (!segs.length) return null
  return (
    <span className="craft-variant-short">
      {segs.map((s, i) => (
        <span key={i} className={s.attr ? `attr-${s.attr}` : undefined}>{s.text}</span>
      ))}
    </span>
  )
}

export function ModsCraftBrowser({ lang }: { lang: DisplayLang }): JSX.Element {
  const init = firstAvailableVariant()
  const [code, setCode] = useState<string | null>(init.code) // 默认选中首个可用基底
  const [category, setCategory] = useState<string | null>(init.category) // 防具族选中的属性变体
  const [search, setSearch] = useState('') // 三语模糊搜索（当前基底内过滤）
  const [collapsed, setCollapsed] = useState(false) // 分类条折叠态（设计 §25.3，组件内 state）
  const rawSel = code ? craftClassByCode.get(code) ?? null : null

  // 防具族按选中变体的属性类别过滤防御词缀（filterModsByCategory）；其余类目不过滤
  const allowed = rawSel && isArmourVariantClass(rawSel.code) ? categoryDefSet(category) : null
  const prefixMods = useMemo(() => (rawSel ? (allowed ? filterModsByCategory(rawSel.prefix, allowed) : rawSel.prefix) : []), [rawSel, category])
  const suffixMods = useMemo(() => (rawSel ? (allowed ? filterModsByCategory(rawSel.suffix, allowed) : rawSel.suffix) : []), [rawSel, category])
  const prefixFams = useMemo(() => groupByMod(prefixMods), [prefixMods])
  const suffixFams = useMemo(() => groupByMod(suffixMods), [suffixMods])
  const query = normalizeForMatch(search) // 空串归一后仍为空=不过滤

  /** 点分类条变体按钮：同时定 code+category，清空搜索（列内 ilvl/折叠态由 CraftColumn 的 key 重挂载重置） */
  const pickVariant = (c: string, cat: string | null): void => {
    setCode(c)
    setCategory(cat)
    setSearch('')
  }

  const classLabel = (c: string): string => {
    const cl = craftClassByCode.get(c)
    return cl ? pick(lang, cl.label.en, cl.label.tw, cl.label.cn) : c
  }
  // 当前选中变体显示名（折叠摘要用）：基底名 + ·变体短名（逐字着色）；折叠态无组上下文故保留基底名
  const selVariantLabel = ((): JSX.Element => {
    if (!code) return <></>
    const base = classLabel(code)
    const short = isArmourVariantClass(code) && category ? <>·<VariantShort category={category} lang={lang} /></> : null
    return <>{base}{short}</>
  })()

  // 列 key 含 category：切变体也重挂载 CraftColumn（重置 ilvl/折叠）
  const colKey = `${code}|${category ?? ''}`

  return (
    <div className="craft-browser">
      {/* 顶部横排分组选择器（设计 §19.3/§25：防具族变体平铺）：每组一行=组名 + 组内变体按钮横排 */}
      <div className={`craft-base-groups${collapsed ? ' collapsed' : ''}`}>
        {collapsed ? (
          // 折叠态：一行摘要（当前变体名）+ 展开按钮
          <div className="craft-setup-summary" data-testid="mods-setup-summary">
            <span className="craft-summary-base">{selVariantLabel}</span>
            <button type="button" className="craft-collapse-btn" data-action="expand-setup" onClick={() => setCollapsed(false)}>
              {t('mods.expandBases', lang)}
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="craft-collapse-btn craft-collapse-corner" data-action="collapse-setup" onClick={() => setCollapsed(true)}>
              {t('mods.collapseBases', lang)}
            </button>
            {CRAFT_GROUPS.map(({ group, codes }) => {
              const avail = codes.filter((c) => craftClassByCode.has(c))
              if (!avail.length) return null
              // 单基底组变体按钮去基底名前缀，只显着色短名；多基底组保留基底名（§27，按组内 class 数判定）
              const stripPrefix = groupStripsBasePrefix(codes)
              return (
                <div key={group} className="craft-base-group">
                  <span className="craft-group-label">{t(`mods.craftGroup.${group}`, lang)}</span>
                  <div className="craft-base-btns">
                    {avail.flatMap((c) => variantsFor(c).map((v) => {
                      const active = code === c && category === v.category
                      const showPrefix = !(stripPrefix && v.category)
                      return (
                        <button key={`${c}|${v.category ?? ''}`} type="button" className={`craft-base-btn${active ? ' active' : ''}${v.category ? ' craft-variant-btn' : ''}`} onClick={() => pickVariant(c, v.category)} data-base={c} data-cat={v.category ?? undefined}>
                          {showPrefix && classLabel(c)}{v.category && (showPrefix ? <>·<VariantShort category={v.category} lang={lang} /></> : <VariantShort category={v.category} lang={lang} />)}
                        </button>
                      )
                    }))}
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>

      <div className="craft-main">
        {rawSel && (
          <>
            <div className="craft-head">
              <h4>{selVariantLabel}</h4>
              <span className="craft-head-meta">{t('mods.affixCount', lang, { n: prefixMods.length + suffixMods.length })}</span>
              <input
                type="search"
                className="input craft-search"
                placeholder={t('mods.searchPlaceholder', lang)}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={t('mods.searchPlaceholder', lang)}
              />
            </div>
            <div className="craft-cols">
              <CraftColumn
                key={`${colKey}-prefix`}
                head={t('mods.prefix', lang)}
                count={prefixMods.length}
                headClass="prefix"
                fams={prefixFams}
                lang={lang}
                query={query}
              />
              <CraftColumn
                key={`${colKey}-suffix`}
                head={t('mods.suffix', lang)}
                count={suffixMods.length}
                headClass="suffix"
                fams={suffixFams}
                lang={lang}
                query={query}
              />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
