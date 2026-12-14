/**
 * 物品库视图：单栏——工具栏（搜索 + 十个大组分段按钮 + 统计）+ 子分类 chip 行 + 物品网格。
 * 交互与技能库统一：第一行十个大组分段按钮（九物品组 + 传奇，复用 items.group.* / items.group.unique），
 * 第二行为当前大组的子分类 chip（首位「全部」+ 各分类带计数，金色选中）。默认大组 weapon、子分类「全部」，
 * 切大组时子分类重置为「全部」。子分类「全部」= 整组按分类分组标题展示；选单个分类 = 平铺无标题。
 * 搜索非空时跨全部大组全局搜（决定见下），三语 name 任一命中，结果按分类分组标题展示。
 * 悬浮弹出还原游戏内 tooltip：基础物品走白装 ItemTooltip，传奇走暗金 UniqueHoverTooltip。
 * 数据源 window.pot.gamefiles.itemDetails()（item_detail 表）+ uniqueDetails()（unique_detail 表）。纯浏览。
 *
 * 组内排序（规则见 @shared/itemsort）：基础物品分类桶内按需求等级升序 → 显示名（numeric 感知，修 Tier 序）；
 * 传奇分组桶内先按基底类型（映射回 poe2db 分类）的扁平分类 rank → 同类型内需求等级升序 → 显示名 numeric。
 * 搜索态结果同规则（分类/分组分桶由后续 FLAT 序 filter 完成，桶内序即命中数组序）。
 *
 * 交互决定（写明）：搜索为全局搜（跨全部大组），与技能库「搜索仍受分类限制」不同——物品分类多达 50+，
 * 全局搜更实用；因此搜索态下大组按钮/子分类 chip 不参与过滤。点击大组/子分类会顺带清空搜索框（退出搜索、
 * 回到该分类浏览），保证两套交互互不打架。author: wangjie
 */
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import type { ItemDetail, ItemDetails, UniqueEntries, UniqueEntry } from '@shared/gamefiles'
import { ITEM_CLASS_GROUPS, ITEM_GROUP_ORDER } from '@shared/items'
import {
  FLAT_ITEM_CLASSES,
  classRank,
  compareNumericName,
  parseReqLevel
} from '@shared/itemsort'
import { ItemTooltip } from '../components/poe-tooltip/ItemTooltip'
import { UniqueHoverTooltip, uniqueDisplayName } from '../components/poe-tooltip/UniqueHoverTooltip'
import { useT } from '../i18n'
import { useAppStore } from '../store'
import { fxAssetSrc } from '../lib/icon'
import {
  getItemDetails,
  getUniqueEntries,
  peekItemDetails,
  peekUniqueEntries
} from '../lib/gamedataCache'
import { normalizeForMatch, type DisplayLang } from '../modifier/match'
import { itemSearchKey } from '../modifier/craft'
import { PageTabs } from '../components/PageTabs'

/** 悬浮显示延时（ms），避免快速划过时闪现（同技能库）。 */
const HOVER_DELAY = 150

/** 传奇伪大组键（大组分段按钮的第十项，与九物品组并列）。 */
const UNIQUE_GROUP = 'unique'

/** 十个大组顺序（分段按钮渲染序）：九物品组 + 传奇。 */
const GROUP_ORDER: string[] = [...ITEM_GROUP_ORDER, UNIQUE_GROUP]
/** 大组页签图标（游戏物品图标）。 */
const GROUP_ICONS: Record<string, string> = {
  weapon: 'item-icons/1hsword01.webp',
  offhand: 'item-icons/buckler01.webp',
  armour: 'item-icons/bodystr01.webp',
  jewellery: 'item-icons/goldamulet.webp',
  flask: 'item-icons/flasklife01.webp',
  jewel: 'item-icons/emeraldjewel.webp',
  currency: 'item-icons/currencyaddmodtorare.webp',
  map: 'item-icons/endgamemap1.webp',
  other: 'item-icons/relicbase1x2.webp',
  [UNIQUE_GROUP]: 'unique-icons/mageblood.webp'
}

/** 传奇四分组（与 unique_detail.grp 值域一致，栽培为单值覆盖分类）；伪分类键为 `unique_<grp>`。 */
const UNIQUE_GRPS = ['weapon', 'armour', 'other', 'cultivated'] as const
/** 传奇伪分类键 → grp（如 'unique_weapon' → 'weapon'）；用于子分类 chip 与搜索分组标题。 */
const uniqueClsKey = (grp: string): string => `unique_${grp}`
/** 判断某分类键是否传奇伪分类。 */
const isUniqueCls = (cls: string): boolean => cls.startsWith('unique_')
/** 传奇伪分类键 → grp（去前缀）。 */
const uniqueClsGrp = (cls: string): string => cls.slice('unique_'.length)

/** 悬浮态：基础物品或传奇 + 触发卡片矩形。 */
type HoverState =
  | { kind: 'item'; detail: ItemDetail; anchor: DOMRect }
  | { kind: 'unique'; entry: UniqueEntry; anchor: DOMRect }

/** 一条物品：slug + 详情 + 预计算需求等级（避免排序比较器内重复扫描 tooltip）。 */
type Item = { slug: string; detail: ItemDetail; reqLevel: number }

/** 物品三语显示名（按当前显示语言优先，回退英文名）。 */
function itemName(detail: ItemDetail, lang: DisplayLang): string {
  if (lang === 'cn') return detail.cn?.name ?? detail.en.name
  if (lang === 'tw') return detail.tw?.name ?? detail.en.name
  return detail.en.name
}

export function ItemsView(): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)

  const [details, setDetails] = useState<ItemDetails>(() => peekItemDetails() ?? {})
  const [uniques, setUniques] = useState<UniqueEntries>(() => peekUniqueEntries() ?? [])
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  // 当前大组（GROUP_ORDER 之一，默认 weapon）与子分类（null = 该组「全部」；非空为具体分类/传奇伪分类）。
  const [selectedGroup, setSelectedGroup] = useState<string>('weapon')
  const [selectedCls, setSelectedCls] = useState<string | null>(null)
  const [hover, setHover] = useState<HoverState | null>(null)
  // 悬浮延时句柄（卸载时清理，防止定时器回调操作已卸载组件）。
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // 走渲染层记忆化缓存：切页复用，datasync 换库时 gamedataCache 自动失效且 Root 重挂载。
    let alive = true
    getItemDetails()
      .then((d) => {
        if (alive) setDetails(d)
      })
      .catch(() => {})
    getUniqueEntries()
      .then((u) => {
        if (alive) setUniques(u)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // 卸载时清掉悬浮定时器。
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
    }
  }, [])

  // 全量条目：剔除 [DNT] 内部测试物品，并一次性预解析 reqLevel（避免 O(N log N) 重复正则扫描）。
  const items = useMemo<Item[]>(
    () =>
      Object.entries(details)
        .filter(([, detail]) => !detail.en.name.startsWith('[DNT]'))
        .map(([slug, detail]) => ({ slug, detail, reqLevel: parseReqLevel(detail.en.lines) })),
    [details]
  )

  // 传奇全量：同样剔除 [DNT] 并预计算需求等级映射。
  const uniqueItems = useMemo<UniqueEntry[]>(
    () => uniques.filter((u) => !u.nameEn.startsWith('[DNT]')),
    [uniques]
  )
  const uniqueReqLevel = useMemo(() => {
    const m = new Map<UniqueEntry, number>()
    for (const u of uniqueItems) m.set(u, parseReqLevel(u.en.lines))
    return m
  }, [uniqueItems])

  // 传奇基底名 → poe2db 分类 slug 映射（detail.en.name → detail.cls，覆盖全部基础物品）。
  // 供传奇分组桶按基底类型排序：u.base 是英文基底名，查此表得其分类再取 classRank。
  const baseClsByName = useMemo(() => {
    const m = new Map<string, string>()
    for (const { detail } of items) m.set(detail.en.name, detail.cls)
    return m
  }, [items])

  // 各分类计数（供子分类 chip 计数 + 决定空分类隐藏）。
  const countByCls = useMemo(() => {
    const m = new Map<string, number>()
    for (const { detail } of items) m.set(detail.cls, (m.get(detail.cls) ?? 0) + 1)
    return m
  }, [items])

  // 传奇各分组计数（供传奇子分类 chip 计数 + 决定空分组隐藏）。
  const uniqueCountByGrp = useMemo(() => {
    const m = new Map<string, number>()
    for (const u of uniqueItems) m.set(u.grp, (m.get(u.grp) ?? 0) + 1)
    return m
  }, [uniqueItems])

  // 基础物品按分类分桶，桶内按需求等级升序 → 显示名 numeric（供整组「全部」分组渲染与单分类平铺）。
  const baseByCls = useMemo(() => {
    const m = new Map<string, Item[]>()
    for (const it of items) {
      const arr = m.get(it.detail.cls)
      if (arr) arr.push(it)
      else m.set(it.detail.cls, [it])
    }
    for (const arr of m.values())
      arr.sort((a, b) => a.reqLevel - b.reqLevel || compareNumericName(itemName(a.detail, lang), itemName(b.detail, lang)))
    return m
  }, [items, lang])

  // 传奇按分组分桶，桶内先按基底类型（映射回分类）rank → 同类型内需求等级升序 → 显示名 numeric。
  const uniqueByGrp = useMemo(() => {
    const m = new Map<string, UniqueEntry[]>()
    for (const u of uniqueItems) {
      const arr = m.get(u.grp)
      if (arr) arr.push(u)
      else m.set(u.grp, [u])
    }
    for (const arr of m.values())
      arr.sort(
        (a, b) =>
          classRank(baseClsByName.get(a.base ?? '')) - classRank(baseClsByName.get(b.base ?? '')) ||
          (uniqueReqLevel.get(a) ?? 0) - (uniqueReqLevel.get(b) ?? 0) ||
          compareNumericName(uniqueDisplayName(a, lang), uniqueDisplayName(b, lang))
      )
    return m
  }, [uniqueItems, uniqueReqLevel, lang, baseClsByName])

  /** 某大组的总条数（决定大组按钮是否显示；空组不出按钮）。 */
  const groupCount = (group: string): number =>
    group === UNIQUE_GROUP
      ? uniqueItems.length
      : ITEM_CLASS_GROUPS[group].reduce((s, cls) => s + (countByCls.get(cls) ?? 0), 0)

  /** 某子分类（含传奇伪分类）的条数。 */
  const clsCount = (cls: string): number =>
    isUniqueCls(cls) ? (uniqueCountByGrp.get(uniqueClsGrp(cls)) ?? 0) : (countByCls.get(cls) ?? 0)

  // 可见大组：仅保留有数据的（十个中通常全有，空组自动略过）。
  const visibleGroups = useMemo(
    () => GROUP_ORDER.filter((g) => groupCount(g) > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [countByCls, uniqueItems]
  )

  // 数据到位后若当前大组无数据（异常态），落到首个可见大组。
  useEffect(() => {
    if (visibleGroups.length === 0) return
    if (!visibleGroups.includes(selectedGroup)) {
      setSelectedGroup(visibleGroups[0])
      setSelectedCls(null)
    }
  }, [visibleGroups, selectedGroup])

  // 当前大组的子分类列表（仅有数据的）：传奇组为四伪分类，普通组为组内分类。
  const subClasses = useMemo(() => {
    if (selectedGroup === UNIQUE_GROUP)
      return UNIQUE_GRPS.filter((grp) => (uniqueCountByGrp.get(grp) ?? 0) > 0).map(uniqueClsKey)
    return ITEM_CLASS_GROUPS[selectedGroup].filter((cls) => (countByCls.get(cls) ?? 0) > 0)
  }, [selectedGroup, countByCls, uniqueCountByGrp])

  const q = normalizeForMatch(deferredQuery)
  const searching = q.length > 0

  /** 搜索串命中查询（简繁、拼音首字母、英文任一写法，基础物品）。 */
  const hit = (detail: ItemDetail): boolean => itemSearchKey(detail.en.name).includes(q)

  /** 搜索串命中查询（传奇）。 */
  const hitUnique = (u: UniqueEntry): boolean => itemSearchKey(u.nameEn).includes(q)

  // 搜索命中集（全局跨组）：基础物品 + 传奇，各按当前语言显示名排序。
  const searchBase = useMemo(() => {
    if (!searching) return []
    // 与 baseByCls 同规则：等级升序 → 显示名 numeric（分类分桶由 searchBaseGroups 的 FLAT 序 filter 完成）。
    return items
      .filter(({ detail }) => hit(detail))
      .sort(
        (a, b) =>
          parseReqLevel(a.detail.en.lines) - parseReqLevel(b.detail.en.lines) ||
          compareNumericName(itemName(a.detail, lang), itemName(b.detail, lang))
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, searching, q, lang])

  const searchUnique = useMemo(() => {
    if (!searching) return []
    // 与 uniqueByGrp 同规则：基底类型 rank → 等级升序 → 显示名 numeric（grp 分桶由 searchUniqueGroups filter 完成）。
    return uniqueItems
      .filter(hitUnique)
      .sort(
        (a, b) =>
          classRank(baseClsByName.get(a.base ?? '')) - classRank(baseClsByName.get(b.base ?? '')) ||
          parseReqLevel(a.en.lines) - parseReqLevel(b.en.lines) ||
          compareNumericName(uniqueDisplayName(a, lang), uniqueDisplayName(b, lang))
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniqueItems, searching, q, lang, baseClsByName])

  // 搜索结果按分类分组（基础物品扁平分类序 + 传奇四分组，空组略过），供网格分组标题渲染。
  const searchBaseGroups = useMemo(() => {
    if (!searching) return null
    return FLAT_ITEM_CLASSES.map((cls) => ({
      cls,
      rows: searchBase.filter(({ detail }) => detail.cls === cls)
    })).filter((g) => g.rows.length > 0)
  }, [searching, searchBase])

  const searchUniqueGroups = useMemo(() => {
    if (!searching) return null
    return UNIQUE_GRPS.map((grp) => ({
      grp,
      rows: searchUnique.filter((u) => u.grp === grp)
    })).filter((g) => g.rows.length > 0)
  }, [searching, searchUnique])

  // 统计显示数/总数。搜索态：命中 / 全库；浏览态：当前大组或单分类的条数（无额外过滤，显示=总数）。
  const browseCount =
    selectedCls != null ? clsCount(selectedCls) : groupCount(selectedGroup)
  const shownCount = searching ? searchBase.length + searchUnique.length : browseCount
  const totalCount = searching ? items.length + uniqueItems.length : browseCount

  // 进入基础物品卡：延时 HOVER_DELAY 后弹 ItemTooltip（anchor 取卡片矩形）。
  const onItemEnter = (detail: ItemDetail, el: HTMLElement): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    const rect = el.getBoundingClientRect()
    hoverTimer.current = setTimeout(() => setHover({ kind: 'item', detail, anchor: rect }), HOVER_DELAY)
  }

  // 进入传奇卡：延时后弹 UniqueHoverTooltip。
  const onUniqueEnter = (entry: UniqueEntry, el: HTMLElement): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    const rect = el.getBoundingClientRect()
    hoverTimer.current = setTimeout(() => setHover({ kind: 'unique', entry, anchor: rect }), HOVER_DELAY)
  }

  // 离开卡片/网格滚动：取消待显示定时器并隐藏（滚动使锚点矩形失效）。
  const onCellLeave = (): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    setHover(null)
  }

  // 切大组：重置子分类为「全部」并清空搜索（回到该组浏览）。
  const selectGroup = (group: string): void => {
    setSelectedGroup(group)
    setSelectedCls(null)
    setQuery('')
  }

  // 选子分类（null = 全部）并清空搜索。
  const selectCls = (cls: string | null): void => {
    setSelectedCls(cls)
    setQuery('')
  }

  /** 单张基础物品卡。 */
  const cell = ({ slug, detail }: Item): JSX.Element => (
    <div
      className="items-cell"
      key={slug}
      onMouseEnter={(e) => onItemEnter(detail, e.currentTarget)}
      onMouseLeave={onCellLeave}
    >
      {detail.icon && (
        <img className="items-icon" src={fxAssetSrc(detail.icon)} alt="" loading="lazy" />
      )}
      <span className="items-name">{itemName(detail, lang)}</span>
    </div>
  )

  /** 单张传奇卡（金色名，与游戏内暗金色一致由 CSS 处理；此处只渲染结构）。 */
  const uniqueCell = (u: UniqueEntry): JSX.Element => (
    <div
      className="items-cell items-cell--unique"
      key={u.nameEn}
      onMouseEnter={(e) => onUniqueEnter(u, e.currentTarget)}
      onMouseLeave={onCellLeave}
    >
      {u.icon && <img className="items-icon" src={fxAssetSrc(u.icon)} alt="" loading="lazy" />}
      <span className="items-name">{uniqueDisplayName(u, lang)}</span>
    </div>
  )

  /** 分组标题行（金色 + 计数）。 */
  const groupTitle = (labelKey: string, count: number, key: string): JSX.Element => (
    <div className="items-group-title" key={key}>
      {t(labelKey)}
      <span className="items-group-count">{count}</span>
    </div>
  )

  const gridEmpty = shownCount === 0
  const isUniqueGroup = selectedGroup === UNIQUE_GROUP

  return (
    <div className="items-layout">
      <PageTabs
        ariaLabel={t('items.groupAria')}
        value={searching ? null : selectedGroup}
        onChange={selectGroup}
        tabs={visibleGroups.map((g) => ({
          key: g,
          label: t(g === UNIQUE_GROUP ? 'items.group.unique' : `items.group.${g}`),
          icon: GROUP_ICONS[g]
        }))}
      >
        <span className="items-stats">
          {t('items.stats', { shown: shownCount, total: totalCount })}
        </span>
        <input
          className="input items-search"
          type="search"
          value={query}
          placeholder={t('items.searchPlaceholder')}
          aria-label={t('items.searchPlaceholder')}
          onChange={(e) => setQuery(e.target.value)}
        />
      </PageTabs>

      {/* 工具栏第二行：当前大组的子分类 chip 行——首位「全部」+ 各分类（带计数，金色选中） */}
      <div className="items-cls-row" role="group" aria-label={t('items.clsAria')}>
        <button
          className="chip"
          aria-pressed={!searching && selectedCls === null}
          onClick={() => selectCls(null)}
        >
          {t('items.all')}
        </button>
        {subClasses.map((cls) => (
          <button
            key={cls}
            className="chip"
            aria-pressed={!searching && selectedCls === cls}
            onClick={() => selectCls(cls)}
          >
            {t(`items.cls.${cls}`)}
            <span className="items-cls-count">{clsCount(cls)}</span>
          </button>
        ))}
      </div>

      {/* 网格滚动会使悬浮锚点矩形失效，滚动即隐藏 tooltip。
          搜索态：跨组全局搜，按分类/传奇分组（金色标题行）；
          浏览态「全部」：按分类分组标题展示；浏览态单分类：平铺无标题。 */}
      <div className="items-grid" onScroll={onCellLeave}>
        {gridEmpty && <div className="items-empty">{t('items.empty')}</div>}
        {searching ? (
          <>
            {searchBaseGroups?.map((g) => (
              <Fragment key={g.cls}>
                {groupTitle(`items.cls.${g.cls}`, g.rows.length, `t-${g.cls}`)}
                {g.rows.map(cell)}
              </Fragment>
            ))}
            {searchUniqueGroups?.map((g) => (
              <Fragment key={`u-${g.grp}`}>
                {groupTitle(`items.cls.${uniqueClsKey(g.grp)}`, g.rows.length, `ut-${g.grp}`)}
                {g.rows.map(uniqueCell)}
              </Fragment>
            ))}
          </>
        ) : selectedCls != null ? (
          // 单分类平铺（无标题）
          isUniqueCls(selectedCls) ? (
            (uniqueByGrp.get(uniqueClsGrp(selectedCls)) ?? []).map(uniqueCell)
          ) : (
            (baseByCls.get(selectedCls) ?? []).map(cell)
          )
        ) : isUniqueGroup ? (
          // 传奇组「全部」：按四分组标题展示
          subClasses.map((cls) => {
            const grp = uniqueClsGrp(cls)
            const rows = uniqueByGrp.get(grp) ?? []
            return (
              <Fragment key={cls}>
                {groupTitle(`items.cls.${cls}`, rows.length, `g-${cls}`)}
                {rows.map(uniqueCell)}
              </Fragment>
            )
          })
        ) : (
          // 普通组「全部」：按分类标题展示
          subClasses.map((cls) => {
            const rows = baseByCls.get(cls) ?? []
            return (
              <Fragment key={cls}>
                {groupTitle(`items.cls.${cls}`, rows.length, `g-${cls}`)}
                {rows.map(cell)}
              </Fragment>
            )
          })
        )}
      </div>

      {hover &&
        (hover.kind === 'item' ? (
          <ItemTooltip detail={hover.detail} lang={lang} anchor={hover.anchor} />
        ) : (
          <UniqueHoverTooltip entry={hover.entry} lang={lang} anchor={hover.anchor} />
        ))}
    </div>
  )
}
