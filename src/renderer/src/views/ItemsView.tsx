/**
 * 物品库视图：基础物品浏览器——双列「左宽右窄」。
 * 右窄栏为分类树（九大组分节，组内分类条目带计数，单选高亮金色）；左宽列为工具栏（搜索 + 统计）
 * + 物品网格（图标 + 名称，多列自适应）。搜索为空显示选中分类；搜索非空跨全部分类全局搜（三语 name
 * 任一命中），结果按分类分组带金色标题行。悬浮弹出还原游戏内白装 tooltip（ItemTooltip）。
 * 数据源 window.pot.gamefiles.itemDetails()（game.db item_detail 表）。纯浏览，无勾选/收藏。author: wangjie
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { ItemDetail, ItemDetails } from '@shared/gamefiles'
import { ITEM_CLASS_GROUPS, ITEM_GROUP_ORDER } from '@shared/items'
import { ItemTooltip } from '../components/poe-tooltip/ItemTooltip'
import { useT } from '../i18n'
import { useAppStore } from '../store'
import { fxAssetSrc } from '../lib/icon'
import type { DisplayLang } from '../lexicon/match'

/** 悬浮显示延时（ms），避免快速划过时闪现（同技能库）。 */
const HOVER_DELAY = 150

/** 悬浮态：当前展示 tooltip 的物品详情 + 触发卡片矩形。 */
type HoverState = { detail: ItemDetail; anchor: DOMRect }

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
  const [query, setQuery] = useState('')
  const [selectedCls, setSelectedCls] = useState<string | null>(null)
  const [hover, setHover] = useState<HoverState | null>(null)
  // 悬浮延时句柄（卸载时清理，防止定时器回调操作已卸载组件）。
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // 挂载拉一次物品详情表，缺失或失败均返回空表，不阻塞网格渲染。
    window.pot.gamefiles.itemDetails().then(setDetails).catch(() => {})
    // datasync 换库后重拉（items 域同步落 userData/game.db 工作副本，主进程缓存已失效）。
    const off = window.pot.datasync.onChanged(() => {
      window.pot.gamefiles.itemDetails().then(setDetails).catch(() => {})
    })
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

  // 各分类计数（供分类树条目 + 决定空分类隐藏）。
  const countByCls = useMemo(() => {
    const m = new Map<string, number>()
    for (const { detail } of items) m.set(detail.cls, (m.get(detail.cls) ?? 0) + 1)
    return m
  }, [items])

  // 分类树：按 ITEM_GROUP_ORDER 分节，组内仅保留有数据（count>0）的分类；空组自然略过。
  const tree = useMemo(
    () =>
      ITEM_GROUP_ORDER.map((group) => ({
        group,
        classes: ITEM_CLASS_GROUPS[group].filter((cls) => (countByCls.get(cls) ?? 0) > 0)
      })).filter((sec) => sec.classes.length > 0),
    [countByCls]
  )

  // 默认选中：首个有数据的分类（扁平序，通常 weapon 组 Claws）。数据到位后一次性落定。
  useEffect(() => {
    if (selectedCls != null || items.length === 0) return
    const first = FLAT_CLASSES.find((cls) => (countByCls.get(cls) ?? 0) > 0)
    if (first) setSelectedCls(first)
  }, [items, countByCls, selectedCls])

  const q = query.trim().toLowerCase()
  const searching = q.length > 0

  /** 三语 name 任一命中查询。 */
  const hit = (detail: ItemDetail): boolean =>
    detail.en.name.toLowerCase().includes(q) ||
    (detail.cn?.name ?? '').toLowerCase().includes(q) ||
    (detail.tw?.name ?? '').toLowerCase().includes(q)

  // 搜索池：搜索时为全部条目，否则为选中分类条目（供统计 total）。
  const pool = useMemo(
    () => (searching ? items : items.filter(({ detail }) => detail.cls === selectedCls)),
    [items, searching, selectedCls]
  )

  // 命中集：搜索时过滤，否则即选中分类全量。按当前语言显示名 localeCompare 排序。
  const filtered = useMemo(() => {
    const list = searching ? pool.filter(({ detail }) => hit(detail)) : pool
    return [...list].sort((a, b) => itemName(a.detail, lang).localeCompare(itemName(b.detail, lang)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, searching, q, lang])

  // 搜索结果按分类分组（扁平分类序，空组略过），供网格分组标题渲染；非搜索态为单组无标题。
  const groups = useMemo(() => {
    if (!searching) return null
    return FLAT_CLASSES.map((cls) => ({
      cls,
      rows: filtered.filter(({ detail }) => detail.cls === cls)
    })).filter((g) => g.rows.length > 0)
  }, [searching, filtered])

  // 进入卡片：延时 HOVER_DELAY 后弹 tooltip（anchor 取卡片矩形）。
  const onCellEnter = (detail: ItemDetail, el: HTMLElement): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    const rect = el.getBoundingClientRect()
    hoverTimer.current = setTimeout(() => setHover({ detail, anchor: rect }), HOVER_DELAY)
  }

  // 离开卡片/网格滚动：取消待显示定时器并隐藏（滚动使锚点矩形失效）。
  const onCellLeave = (): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    setHover(null)
  }

  /** 单张物品卡。 */
  const cell = ({ slug, detail }: Item): JSX.Element => (
    <div
      className="items-cell"
      key={slug}
      onMouseEnter={(e) => onCellEnter(detail, e.currentTarget)}
      onMouseLeave={onCellLeave}
    >
      {detail.icon && (
        <img className="items-icon" src={fxAssetSrc(detail.icon)} alt="" loading="lazy" />
      )}
      <span className="items-name">{itemName(detail, lang)}</span>
    </div>
  )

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
            {t('items.stats', { shown: filtered.length, total: pool.length })}
          </span>
        </div>

        {/* 网格滚动会使悬浮锚点矩形失效，滚动即隐藏 tooltip。搜索态按分类分组（金色标题行），否则单组平铺。 */}
        <div className="items-grid" onScroll={onCellLeave}>
          {filtered.length === 0 && <div className="items-empty">{t('items.empty')}</div>}
          {groups
            ? groups.map((g) => (
                <Fragment key={g.cls}>
                  <div className="items-group-title">
                    {t(`items.cls.${g.cls}`)}
                    <span className="items-group-count">{g.rows.length}</span>
                  </div>
                  {g.rows.map(cell)}
                </Fragment>
              ))
            : filtered.map(cell)}
        </div>
      </div>

      {/* 右窄栏：分类树。九大组各一节，组内分类条目带计数，单选高亮金色。窄栏自身滚动。 */}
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
      </aside>

      {hover && <ItemTooltip detail={hover.detail} lang={lang} anchor={hover.anchor} />}
    </div>
  )
}
