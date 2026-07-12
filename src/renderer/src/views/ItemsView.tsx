/**
 * 物品库视图：基础物品浏览器——双列「左宽右窄」。
 * 右窄栏为分类树（九大组分节 + 传奇分节，组内分类条目带计数，单选高亮金色）；左宽列为工具栏（搜索 + 统计）
 * + 物品网格（图标 + 名称，多列自适应）。搜索为空显示选中分类；搜索非空跨全部分类 + 传奇全局搜（三语 name
 * 任一命中），结果按分类分组带金色标题行。悬浮弹出还原游戏内 tooltip：基础物品走白装 ItemTooltip，
 * 传奇走暗金 UniqueHoverTooltip（复用物价页暗金 tooltip 观感）。
 * 数据源 window.pot.gamefiles.itemDetails()（item_detail 表）+ uniqueDetails()（unique_detail 表）。纯浏览。author: wangjie
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { ItemDetail, ItemDetails, UniqueEntries, UniqueEntry } from '@shared/gamefiles'
import { ITEM_CLASS_GROUPS, ITEM_GROUP_ORDER } from '@shared/items'
import { ItemTooltip } from '../components/poe-tooltip/ItemTooltip'
import { UniqueHoverTooltip, uniqueDisplayName } from '../components/poe-tooltip/UniqueHoverTooltip'
import { useT } from '../i18n'
import { useAppStore } from '../store'
import { fxAssetSrc } from '../lib/icon'
import type { DisplayLang } from '../lexicon/match'

/** 悬浮显示延时（ms），避免快速划过时闪现（同技能库）。 */
const HOVER_DELAY = 150

/** 传奇四分组（与 unique_detail.grp 值域一致，栽培为单值覆盖分类）；伪分类键为 `unique_<grp>`。 */
const UNIQUE_GRPS = ['weapon', 'armour', 'other', 'cultivated'] as const
/** 传奇伪分类键 → grp（如 'unique_weapon' → 'weapon'）；用于分类树选中与搜索分组标题。 */
const uniqueClsKey = (grp: string): string => `unique_${grp}`
/** 判断某分类键是否传奇伪分类。 */
const isUniqueCls = (cls: string | null): boolean => !!cls && cls.startsWith('unique_')

/** 悬浮态：基础物品或传奇 + 触发卡片矩形。 */
type HoverState =
  | { kind: 'item'; detail: ItemDetail; anchor: DOMRect }
  | { kind: 'unique'; entry: UniqueEntry; anchor: DOMRect }

/** 一条物品：slug + 详情。 */
type Item = { slug: string; detail: ItemDetail }

/** 扁平分类序（组序 × 组内序），供默认选中与搜索结果分组遍历。 */
const FLAT_CLASSES: string[] = ITEM_GROUP_ORDER.flatMap((g) => ITEM_CLASS_GROUPS[g])

/** 物品三语显示名（按当前显示语言优先，回退英文名）。 */
function itemName(detail: ItemDetail, lang: DisplayLang): string {
  if (lang === 'cn') return detail.cn?.name ?? detail.en.name
  if (lang === 'tw') return detail.tw?.name ?? detail.en.name
  return detail.en.name
}

export function ItemsView(): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)

  const [details, setDetails] = useState<ItemDetails>({})
  const [uniques, setUniques] = useState<UniqueEntries>([])
  const [query, setQuery] = useState('')
  const [selectedCls, setSelectedCls] = useState<string | null>(null)
  const [hover, setHover] = useState<HoverState | null>(null)
  // 悬浮延时句柄（卸载时清理，防止定时器回调操作已卸载组件）。
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // 挂载拉一次物品详情表 + 传奇详情表，缺失或失败均返回空，不阻塞网格渲染。
    const load = (): void => {
      window.pot.gamefiles.itemDetails().then(setDetails).catch(() => {})
      window.pot.gamefiles.uniqueDetails().then(setUniques).catch(() => {})
    }
    load()
    // datasync 换库后重拉（items / gamedetails 域同步落 userData/game.db 工作副本，主进程缓存已失效）。
    const off = window.pot.datasync.onChanged(() => load())
    return off
  }, [])

  // 卸载时清掉悬浮定时器。
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
    }
  }, [])

  // 全量条目：剔除 [DNT] 内部测试物品（poe2db 带出的未发布数据）。
  const items = useMemo<Item[]>(
    () =>
      Object.entries(details)
        .map(([slug, detail]) => ({ slug, detail }))
        .filter(({ detail }) => !detail.en.name.startsWith('[DNT]')),
    [details]
  )

  // 传奇全量：同样剔除 [DNT]。
  const uniqueItems = useMemo<UniqueEntry[]>(
    () => uniques.filter((u) => !u.nameEn.startsWith('[DNT]')),
    [uniques]
  )

  // 各分类计数（供分类树条目 + 决定空分类隐藏）。
  const countByCls = useMemo(() => {
    const m = new Map<string, number>()
    for (const { detail } of items) m.set(detail.cls, (m.get(detail.cls) ?? 0) + 1)
    return m
  }, [items])

  // 传奇各分组计数（供传奇分节条目 + 决定空分组隐藏）。
  const uniqueCountByGrp = useMemo(() => {
    const m = new Map<string, number>()
    for (const u of uniqueItems) m.set(u.grp, (m.get(u.grp) ?? 0) + 1)
    return m
  }, [uniqueItems])

  // 分类树：按 ITEM_GROUP_ORDER 分节，组内仅保留有数据（count>0）的分类；空组自然略过。
  const tree = useMemo(
    () =>
      ITEM_GROUP_ORDER.map((group) => ({
        group,
        classes: ITEM_CLASS_GROUPS[group].filter((cls) => (countByCls.get(cls) ?? 0) > 0)
      })).filter((sec) => sec.classes.length > 0),
    [countByCls]
  )

  // 传奇分节：四分组仅保留有数据的。
  const uniqueTree = useMemo(
    () => UNIQUE_GRPS.filter((grp) => (uniqueCountByGrp.get(grp) ?? 0) > 0),
    [uniqueCountByGrp]
  )

  // 默认选中：首个有数据的分类（扁平序，通常 weapon 组 Claws）。数据到位后一次性落定。
  useEffect(() => {
    if (selectedCls != null || items.length === 0) return
    const first = FLAT_CLASSES.find((cls) => (countByCls.get(cls) ?? 0) > 0)
    if (first) setSelectedCls(first)
  }, [items, countByCls, selectedCls])

  const q = query.trim().toLowerCase()
  const searching = q.length > 0
  const uniqueSel = isUniqueCls(selectedCls)

  /** 三语 name 任一命中查询（基础物品）。 */
  const hit = (detail: ItemDetail): boolean =>
    detail.en.name.toLowerCase().includes(q) ||
    (detail.cn?.name ?? '').toLowerCase().includes(q) ||
    (detail.tw?.name ?? '').toLowerCase().includes(q)

  /** 三语 name 任一命中查询（传奇）。 */
  const hitUnique = (u: UniqueEntry): boolean =>
    u.nameEn.toLowerCase().includes(q) ||
    (u.nameCn ?? '').toLowerCase().includes(q) ||
    (u.nameTw ?? '').toLowerCase().includes(q)

  // 基础物品搜索池：搜索时为全部，否则为选中分类（传奇分类选中时基础物品池为空）。
  const pool = useMemo(
    () =>
      searching
        ? items
        : uniqueSel
          ? []
          : items.filter(({ detail }) => detail.cls === selectedCls),
    [items, searching, uniqueSel, selectedCls]
  )

  // 基础物品命中集：搜索时过滤，否则即选中分类全量。按当前语言显示名 localeCompare 排序。
  const filtered = useMemo(() => {
    const list = searching ? pool.filter(({ detail }) => hit(detail)) : pool
    return [...list].sort((a, b) => itemName(a.detail, lang).localeCompare(itemName(b.detail, lang)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, searching, q, lang])

  // 传奇命中集：搜索时全量过滤，否则选中传奇分组（非传奇分类时为空）。
  const uniqueFiltered = useMemo(() => {
    const grp = uniqueSel ? (selectedCls as string).slice('unique_'.length) : null
    const list = searching
      ? uniqueItems.filter(hitUnique)
      : grp
        ? uniqueItems.filter((u) => u.grp === grp)
        : []
    return [...list].sort((a, b) => uniqueDisplayName(a, lang).localeCompare(uniqueDisplayName(b, lang)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniqueItems, searching, uniqueSel, selectedCls, q, lang])

  // 搜索结果按分类分组（基础物品扁平分类序 + 传奇四分组，空组略过），供网格分组标题渲染。
  const groups = useMemo(() => {
    if (!searching) return null
    return FLAT_CLASSES.map((cls) => ({
      cls,
      rows: filtered.filter(({ detail }) => detail.cls === cls)
    })).filter((g) => g.rows.length > 0)
  }, [searching, filtered])

  const uniqueGroups = useMemo(() => {
    if (!searching) return null
    return UNIQUE_GRPS.map((grp) => ({
      grp,
      rows: uniqueFiltered.filter((u) => u.grp === grp)
    })).filter((g) => g.rows.length > 0)
  }, [searching, uniqueFiltered])

  // 统计总数（非搜索态区分基础物品池 / 传奇池）与命中数。
  const shownCount = searching ? filtered.length + uniqueFiltered.length : uniqueSel ? uniqueFiltered.length : filtered.length
  const totalCount = searching ? items.length + uniqueItems.length : uniqueSel ? uniqueFiltered.length : pool.length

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

  const gridEmpty = shownCount === 0

  return (
    <div className="items-layout">
      <div className="items-main">
        <div className="items-toolbar">
          <input
            className="input items-search"
            type="search"
            value={query}
            placeholder={t('items.searchPlaceholder')}
            aria-label={t('items.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="items-stats">
            {t('items.stats', { shown: shownCount, total: totalCount })}
          </span>
        </div>

        {/* 网格滚动会使悬浮锚点矩形失效，滚动即隐藏 tooltip。搜索态按分类/传奇分组（金色标题行），否则单组平铺。 */}
        <div className="items-grid" onScroll={onCellLeave}>
          {gridEmpty && <div className="items-empty">{t('items.empty')}</div>}
          {searching ? (
            <>
              {groups?.map((g) => (
                <Fragment key={g.cls}>
                  <div className="items-group-title">
                    {t(`items.cls.${g.cls}`)}
                    <span className="items-group-count">{g.rows.length}</span>
                  </div>
                  {g.rows.map(cell)}
                </Fragment>
              ))}
              {uniqueGroups?.map((g) => (
                <Fragment key={`u-${g.grp}`}>
                  <div className="items-group-title">
                    {t(`items.cls.${uniqueClsKey(g.grp)}`)}
                    <span className="items-group-count">{g.rows.length}</span>
                  </div>
                  {g.rows.map(uniqueCell)}
                </Fragment>
              ))}
            </>
          ) : uniqueSel ? (
            uniqueFiltered.map(uniqueCell)
          ) : (
            filtered.map(cell)
          )}
        </div>
      </div>

      {/* 右窄栏：分类树。九大组各一节 + 传奇一节，组内分类条目带计数，单选高亮金色。窄栏自身滚动。 */}
      <aside className="items-tree">
        {tree.map((sec) => (
          <div className="items-tree-group" key={sec.group}>
            <div className="items-tree-title">{t(`items.group.${sec.group}`)}</div>
            {sec.classes.map((cls) => (
              <button
                key={cls}
                className="items-tree-item"
                aria-pressed={!searching && selectedCls === cls}
                onClick={() => {
                  setSelectedCls(cls)
                  setQuery('')
                }}
              >
                <span className="items-tree-name">{t(`items.cls.${cls}`)}</span>
                <span className="items-tree-count">{countByCls.get(cls) ?? 0}</span>
              </button>
            ))}
          </div>
        ))}
        {uniqueTree.length > 0 && (
          <div className="items-tree-group" key="unique">
            <div className="items-tree-title">{t('items.group.unique')}</div>
            {uniqueTree.map((grp) => {
              const cls = uniqueClsKey(grp)
              return (
                <button
                  key={cls}
                  className="items-tree-item"
                  aria-pressed={!searching && selectedCls === cls}
                  onClick={() => {
                    setSelectedCls(cls)
                    setQuery('')
                  }}
                >
                  <span className="items-tree-name">{t(`items.cls.${cls}`)}</span>
                  <span className="items-tree-count">{uniqueCountByGrp.get(grp) ?? 0}</span>
                </button>
              )
            })}
          </div>
        )}
      </aside>

      {hover &&
        (hover.kind === 'item' ? (
          <ItemTooltip detail={hover.detail} lang={lang} anchor={hover.anchor} />
        ) : (
          <UniqueHoverTooltip entry={hover.entry} lang={lang} anchor={hover.anchor} />
        ))}
    </div>
  )
}
