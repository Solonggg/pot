/**
 * 词缀库「按基底做装」浏览：顶部横排分组选择器（组名 + 组内基底按钮，参照做装 cs2 分组条，
 * 设计 §19.3）→ 前缀/后缀两列（列内按词缀池分类：基础、渎灵、精华、完美精华·合金，再接该基底有的其余池，
 * 分类默认展开）→ 独立词缀块 → tier 表（Tn · ilvl · weight · 数值）；不分前后缀的池（增幅器、瓦尔宝珠、
 * Orb of Sacrifice 等）放在两列下面。
 * 进页默认选中首个可用基底（firstAvailableCode，按分组序）。
 * 数据来自 build-craft 管线 craft.json；块标题用 groupTitle（组内首条三语模板化，区分同家族多词缀）
 * 交互三项（设计 §14）：
 *   1. 三语模糊搜索：顶部搜索框在当前基底内过滤词缀块，匹配块标题 + 组内词缀搜索串（简繁、拼音首字母、英文；normalizeForMatch 归一）
 *   2. ilvl 区间：前后缀两列各 min/max 两输入框独立控制；任一可空，min>max 视为无效不过滤
 *   3. T 阶默认折叠：块默认只显标题行，点击块头展开单块；列头「全部展开/收起」一键切换
 * 搜索/过滤/切基底均重置；块内 0 行则整块隐藏
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import {
  craftClasses, craftClassByCode, CRAFT_GROUPS, groupByMod, groupTitle, modText, modTemplate, modDefenceStats, currencyName,
  variantsFor, isArmourVariantClass, effectiveDefSet, filterModsByCategory, variantShortLabel, groupStripsBasePrefix, classLabel, type CraftMod
} from '../../modifier/craft'
import type { CraftClass, CraftExtraPool } from '@shared/gamedb/types'
import { normalizeForMatch, type DisplayLang } from '../../modifier/match'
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
 * 匹配对象=块标题（当前语言 groupTitle）+ 组内每条词缀的搜索串（简繁、拼音首字母、英文），任一 includes 即命中。
 */
function blockMatches(mods: CraftMod[], lang: DisplayLang, query: string): boolean {
  if (!query) return true
  if (normalizeForMatch(groupTitle(mods, lang)).includes(query)) return true
  return mods.some((m) => m.searchKey.includes(query))
}

/**
 * 单个独立词缀块：默认折叠只显标题行（标题 + tier 数 + ilvl 范围概要 iHi~iLo）；
 * open 时展开 tier 表。搜索/ilvl 过滤后 0 行则整块隐藏（返回 null）。
 */
function FamilyBlock({
  rows,
  lang,
  open,
  weights,
  onToggle
}: {
  rows: CraftMod[]
  lang: DisplayLang
  open: boolean
  /** 基础池才显示权重（其余池权重是占位值） */
  weights: boolean
  onToggle: () => void
}): JSX.Element {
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
                {weights ? m.weight : ''}
              </span>
              <span className="craft-text">{modText(m, lang)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** 精华 / 镶嵌物一条效果：name 为通货英文名 */
interface Effect {
  name: string
  textEn: string
  textCn: string | null
  textTw: string | null
}

/** 精华、增幅器按「去档位名 + 侧」合组（同 iOS groupEffects）：同种各档合一行，组内按档位排 */
const GRADES = ['Lesser ', '', 'Greater ', 'Perfect ']
function gradeStripped(name: string): { base: string; grade: number } {
  for (let i = 0; i < GRADES.length; i++) if (GRADES[i] && name.startsWith(GRADES[i])) return { base: name.slice(GRADES[i].length), grade: i }
  return { base: name, grade: 1 }
}
function groupEffects(list: Effect[]): { key: string; items: Effect[] }[] {
  const byKey = new Map<string, Effect[]>()
  for (const e of list) {
    const key = gradeStripped(e.name).base
    const items = byKey.get(key) ?? []
    if (!items.some((x) => x.name === e.name)) items.push(e)
    byKey.set(key, items)
  }
  return [...byKey].map(([key, items]) => ({ key, items: items.sort((a, b) => gradeStripped(a.name).grade - gradeStripped(b.name).grade) }))
}

const effectText = (e: Effect, lang: DisplayLang): string =>
  (lang === 'cn' ? e.textCn : lang === 'tw' ? e.textTw : null) ?? e.textEn

/** 一组效果命中搜索：效果三语文本与通货名 */
function effectsMatch(items: Effect[], lang: DisplayLang, query: string): boolean {
  if (!query) return true
  return items.some((e) => [e.textEn, e.textCn, e.textTw, currencyName(e.name, lang)].some((s) => s != null && normalizeForMatch(s).includes(query)))
}

/** 精华 / 增幅器一行：效果模板 · 种类名 · n 档，展开列各档（没有物品等级，不受等级区间影响） */
function EffectBlock({ group, lang, open, onToggle }: { group: { key: string; items: Effect[] }; lang: DisplayLang; open: boolean; onToggle: () => void }): JSX.Element {
  const first = group.items[0]
  const kind = currencyName(group.items.length > 1 && currencyName(group.key, lang, false) ? group.key : first.name, lang)
  return (
    <div className={`craft-fam craft-effect${open ? ' open' : ''}`}>
      <button type="button" className="craft-fam-head" onClick={onToggle} aria-expanded={open}>
        <span className="craft-fam-caret" aria-hidden>{open ? '▾' : '▸'}</span>
        <span className="craft-fam-title">{modTemplate(effectText(first, lang).replace(/\n/g, ' / '))}</span>
        <span className="craft-fam-meta">{group.items.length > 1 ? `${kind} · ${t('mods.gradeCount', lang, { n: group.items.length })}` : kind}</span>
      </button>
      {open && (
        <div className="craft-tiers">
          {group.items.map((e) => (
            <div key={e.name} className="craft-effect-row">
              <span className="craft-effect-name">{currencyName(e.name, lang)}</span>
              <span className="craft-text">{effectText(e, lang).replace(/\n/g, ' / ')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** 列内一个分类：某词缀池的词缀块，或精华 / 增幅器的效果组 */
interface Category {
  id: string
  title: string
  fams: { key: string; mods: CraftMod[] }[]
  effects: { key: string; items: Effect[] }[]
  /** 显示权重（只有基础池） */
  weights: boolean
}

/** 一列：列头（条数 + 等级区间 + 全部展开）→ 各分类（默认展开，点分类名收起）→ 词缀块（T 阶默认收起）。flat 时块排两列。 */
function CraftColumn({
  head,
  headClass,
  cats,
  lang,
  query,
  flat = false
}: {
  head: string
  headClass: 'prefix' | 'suffix' | 'flat'
  cats: Category[]
  lang: DisplayLang
  query: string
  flat?: boolean
}): JSX.Element {
  // 该列独立的 ilvl 区间与折叠态；切基底由父组件重挂载重置（见 key）
  const [minRaw, setMinRaw] = useState('')
  const [maxRaw, setMaxRaw] = useState('')
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set()) // 展开的块 key 集合，默认空=全折叠
  const [closedCats, setClosedCats] = useState<Set<string>>(new Set()) // 收起的分类，默认全展开
  const range = parseIlvlRange(minRaw, maxRaw)

  // 经搜索/区间过滤后每个分类实际会渲染的词缀块与效果组（一次过滤供计数、全部展开与渲染共用）
  const filteredCats = useMemo(
    () =>
      cats.map((c) => {
        const fams: { key: string; rows: CraftMod[] }[] = []
        for (const f of c.fams) {
          const rows = filterByIlvl(f.mods, range)
          if (rows.length > 0 && blockMatches(rows, lang, query)) fams.push({ key: f.key, rows })
        }
        const effects = c.effects.filter((g) => effectsMatch(g.items, lang, query))
        const keys = [...fams.map((f) => `${c.id}|${f.key}`), ...effects.map((g) => `${c.id}|${g.key}`)]
        return { cat: c, fams, effects, keys }
      }),
    [cats, range.min, range.max, query, lang]
  )
  const visibleKeys = useMemo(() => filteredCats.flatMap((x) => x.keys), [filteredCats])
  const allExpanded = visibleKeys.length > 0 && visibleKeys.every((k) => openKeys.has(k))

  const toggleAll = (): void => {
    setOpenKeys(allExpanded ? new Set() : new Set(visibleKeys))
  }
  const toggle = (setter: typeof setOpenKeys, key: string): void => {
    setter((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // 不分前后缀区没有可显示的词缀时整块不显示
  if (flat && visibleKeys.length === 0) return <></>

  return (
    <div className="craft-col">
      <div className="craft-col-bar">
        <h5 className={`craft-col-head ${headClass}`}>
          {head}
          <i>{visibleKeys.length}</i>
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
      {filteredCats.map(({ cat: c, fams, effects, keys }) => {
        if (keys.length === 0) return null
        const open = !closedCats.has(c.id)
        return (
          <div key={c.id} className="craft-cat" data-cat={c.id}>
            <button type="button" className="craft-cat-head" onClick={() => toggle(setClosedCats, c.id)} aria-expanded={open}>
              <span className="craft-fam-caret" aria-hidden>{open ? '▾' : '▸'}</span>
              <span className="craft-cat-title">{c.title}</span>
              <i>{keys.length}</i>
            </button>
            {open && (
              <div className={flat ? 'craft-cat-grid' : undefined}>
                {fams.map((f) => (
                  <FamilyBlock
                    key={f.key}
                    rows={f.rows}
                    lang={lang}
                    weights={c.weights}
                    open={openKeys.has(`${c.id}|${f.key}`)}
                    onToggle={() => toggle(setOpenKeys, `${c.id}|${f.key}`)}
                  />
                ))}
                {effects.map((g) => (
                  <EffectBlock key={g.key} group={g} lang={lang} open={openKeys.has(`${c.id}|${g.key}`)} onToggle={() => toggle(setOpenKeys, `${c.id}|${g.key}`)} />
                ))}
              </div>
            )}
          </div>
        )
      })}
      {visibleKeys.length === 0 && <div className="craft-col-empty">{t('mods.noMatch', lang)}</div>}
    </div>
  )
}

/** 合成一个分类显示的池（poe2db 上起源之树分召唤生物、施法两个池） */
const MERGED_POOLS = [['breach_minion', 'breach_caster']]

/** 其余池按合并规则成组；合并组的标题取几个标题开头相同的词（如「起源之树」） */
function extraGroups(extra: CraftExtraPool[], lang: DisplayLang): { id: string; title: string; pools: CraftExtraPool[] }[] {
  const out: { id: string; title: string; pools: CraftExtraPool[] }[] = []
  for (const p of extra) {
    if (out.some((g) => g.pools.includes(p))) continue
    const merge = MERGED_POOLS.find((m) => m.includes(p.pool))
    const pools = merge ? extra.filter((e) => merge.includes(e.pool)) : [p]
    const names = pools.map((e) => (lang === 'cn' ? e.title.cn : lang === 'tw' ? e.title.tw : null) ?? e.title.en)
    const words = names.map((n) => n.split(' '))
    const common: string[] = []
    for (let i = 0; i < words[0].length && words.every((w) => w[i] === words[0][i]); i++) common.push(words[0][i])
    out.push({ id: pools.map((e) => e.pool).join('+'), title: names.length > 1 && common.length ? common.join(' ') : names[0], pools })
  }
  return out
}

/** 当前基底 + 变体的全部分类：前缀列、后缀列与不分前后缀区 */
function buildCategories(cls: CraftClass, allowed: Set<string> | null, lang: DisplayLang): Record<'prefix' | 'suffix' | 'flat', Category[]> {
  const keep = (mods: CraftMod[]): CraftMod[] => (allowed ? filterModsByCategory(mods, allowed) : mods)
  const keepEffect = (textEn: string): boolean =>
    !allowed ||
    /Armour,\s*Evasion and Energy Shield/i.test(textEn) ||
    modDefenceStats(textEn).every((s) => allowed.has(s))
  const modCat = (id: string, title: string, mods: CraftMod[], weights = false): Category => ({ id, title, fams: groupByMod(keep(mods)), effects: [], weights })
  const effCat = (id: string, title: string, list: Effect[]): Category => ({ id, title, fams: [], effects: groupEffects(list.filter((e) => keepEffect(e.textEn))), weights: false })
  const essences = (perfect: boolean, gen: 'prefix' | 'suffix'): Effect[] =>
    cls.essence.filter((e) => e.isPerfect === perfect && e.gen === gen).map((e) => ({ name: e.essenceName, textEn: e.textEn, textCn: e.textCn, textTw: e.textTw }))
  const extras = extraGroups(cls.extra, lang)
  const side = (gen: 'prefix' | 'suffix'): Category[] => [
    modCat(`normal-${gen}`, t('mods.poolNormal', lang), cls[gen], true),
    modCat(`desecrated-${gen}`, t('mods.poolDesecrated', lang), cls.desecrated[gen]),
    effCat(`essence-${gen}`, t('mods.poolEssence', lang), essences(false, gen)),
    effCat(`perfect-${gen}`, t('mods.poolPerfect', lang), essences(true, gen)),
    ...extras.map((g) => modCat(`${g.id}-${gen}`, g.title, g.pools.flatMap((p) => p[gen])))
  ]
  return {
    prefix: side('prefix'),
    suffix: side('suffix'),
    flat: [
      effCat('socket', t('items.cls.Augment', lang), cls.socketable),
      modCat('corrupted', currencyName('Vaal Orb', lang), cls.corrupted),
      ...extras.map((g) => modCat(`${g.id}-implicit`, g.title, g.pools.flatMap((p) => p.implicit)))
    ]
  }
}

/** 首个可用变体：按 CRAFT_GROUPS 分组序取第一个有数据基底的首个变体（进页默认选中，防具族=力变体） */
function firstAvailableVariant(): { code: string; category: string | null } {
  for (const { codes } of CRAFT_GROUPS) {
    for (const c of codes) if (craftClassByCode.has(c)) { const v = variantsFor(c)[0]; return { code: c, category: v.category } }
  }
  const c = craftClasses[0]?.code ?? null
  return { code: c!, category: c ? variantsFor(c)[0].category : null }
}

/** 变体短名（§27 修订：纯文本无着色，字形本身表意）；非变体（category=null）渲染 null */
const VariantShort = ({ category, lang }: { category: string | null; lang: DisplayLang }): JSX.Element | null => {
  const label = variantShortLabel(category, lang)
  return label ? <span className="craft-variant-short">{label}</span> : null
}

export function ModsCraftBrowser({ lang }: { lang: DisplayLang }): JSX.Element {
  const init = firstAvailableVariant()
  const [code, setCode] = useState<string | null>(init.code) // 默认选中首个可用基底
  const [category, setCategory] = useState<string | null>(init.category) // 防具族选中的属性变体
  const [search, setSearch] = useState('') // 三语模糊搜索（当前基底内过滤）
  const [collapsed, setCollapsed] = useState(false) // 分类条折叠态（设计 §25.3，组件内 state）
  const rawSel = code ? craftClassByCode.get(code) ?? null : null

  // 防具族按选中变体过滤防御词缀，独立盾牌按固有防御过滤；复用于表头计数，不再重复跑 filterModsByCategory
  const allowed = rawSel ? effectiveDefSet(rawSel.code, isArmourVariantClass(rawSel.code) ? category : null) : null
  const cats = useMemo(() => (rawSel ? buildCategories(rawSel, allowed, lang) : null), [rawSel, category, lang])
  const normalCount = useMemo(() => {
    if (!cats) return 0
    const countNormal = (list: Category[]): number =>
      list.find((c) => c.id.startsWith('normal-'))?.fams.reduce((s, f) => s + f.mods.length, 0) ?? 0
    return countNormal(cats.prefix) + countNormal(cats.suffix)
  }, [cats])
  const query = normalizeForMatch(search) // 空串归一后仍为空=不过滤

  /** 点分类条变体按钮：同时定 code+category，清空搜索（列内 ilvl/折叠态由 CraftColumn 的 key 重挂载重置） */
  const pickVariant = (c: string, cat: string | null): void => {
    setCode(c)
    setCategory(cat)
    setSearch('')
  }

  // 基底名统一走 classLabel 收口点（EN 驼峰拆词在此生效，两视图/折叠摘要/变体前缀同源）
  const labelOfClass = (c: string): string => {
    const cl = craftClassByCode.get(c)
    return cl ? classLabel(cl, lang) : c
  }
  // 当前选中变体显示名（折叠摘要用）：基底名 + ·变体短名；折叠态无组上下文故保留基底名
  const selVariantLabel = ((): JSX.Element => {
    if (!code) return <></>
    const base = labelOfClass(code)
    const short = isArmourVariantClass(code) && category ? <>·<VariantShort category={category} lang={lang} /></> : null
    return <>{base}{short}</>
  })()

  // 列 key 含 category：切变体也重挂载 CraftColumn（重置 ilvl/折叠）
  const colKey = `${code}|${category ?? ''}`

  return (
    <div className="craft-browser">
      {/* 顶部横排分组选择器（设计 §19.3/§25：防具族变体平铺）：每组一行=组名 + 组内变体按钮横排 */}
      <div className={`craft-base-groups${collapsed ? ' collapsed' : ''}`}>
        {/* 折叠/展开角按钮两态常驻同一枚绝对定位元素（不跳位）；仅文字/data-action 随态切换 */}
        <button type="button" className="craft-collapse-btn craft-collapse-corner"
          data-action={collapsed ? 'expand-setup' : 'collapse-setup'}
          onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? t('mods.expandBases', lang) : t('mods.collapseBases', lang)}
        </button>
        {collapsed ? (
          // 折叠态：一行摘要（当前变体名）；切换按钮为上方常驻角按钮
          <div className="craft-setup-summary" data-testid="mods-setup-summary">
            <span className="craft-summary-base">{selVariantLabel}</span>
          </div>
        ) : (
          <>
            {CRAFT_GROUPS.map(({ group, codes }) => {
              const avail = codes.filter((c) => craftClassByCode.has(c))
              if (!avail.length) return null
              // 单基底组变体按钮去基底名前缀，只显短名；多基底组保留基底名（§27，按组内 class 数判定）
              const stripPrefix = groupStripsBasePrefix(codes)
              return (
                <div key={group} className="craft-base-group">
                  <span className="craft-group-label">{t(`craftGroup.${group}`, lang)}</span>
                  <div className="craft-base-btns">
                    {avail.flatMap((c) => variantsFor(c).map((v) => {
                      const active = code === c && category === v.category
                      const showPrefix = !(stripPrefix && v.category)
                      return (
                        <button key={`${c}|${v.category ?? ''}`} type="button" className={`chip craft-base-btn${active ? ' active' : ''}${v.category ? ' craft-variant-btn' : ''}`} aria-pressed={active} onClick={() => pickVariant(c, v.category)} data-base={c} data-cat={v.category ?? undefined}>
                          {showPrefix && labelOfClass(c)}{v.category && (showPrefix ? <>·<VariantShort category={v.category} lang={lang} /></> : <VariantShort category={v.category} lang={lang} />)}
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
              <span className="craft-head-meta">{t('mods.affixCount', lang, { n: normalCount })}</span>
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
              <CraftColumn key={`${colKey}-prefix`} head={t('mods.prefix', lang)} headClass="prefix" cats={cats!.prefix} lang={lang} query={query} />
              <CraftColumn key={`${colKey}-suffix`} head={t('mods.suffix', lang)} headClass="suffix" cats={cats!.suffix} lang={lang} query={query} />
            </div>
            <div className="craft-flat">
              <CraftColumn key={`${colKey}-flat`} head={t('mods.poolFlat', lang)} headClass="flat" cats={cats!.flat} lang={lang} query={query} flat />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
