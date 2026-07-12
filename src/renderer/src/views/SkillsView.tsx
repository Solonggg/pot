/**
 * 技能库视图：宝石浏览器——多列网格（图标 + 名称）。
 * 四分类互斥按钮（技能宝石 / 辅助宝石 / 血脉宝石 / 元技能宝石，对应 fx_gem_detail.kind 的
 * active/support/lineage/meta，默认技能宝石，无「全部」，分段按钮组醒目切换）+ 属性
 * （力/敏/智/精神/其他）chip 标签取交集过滤；
 * 网格内再按属性档分组（每组带金色小标题行 + 组内条数）。
 * 悬浮弹出还原游戏内的宝石 tooltip（GemTooltip）。纯浏览，无勾选/收藏。
 * 数据源 window.pot.gamefiles.fxGemDetails()，与特效屏蔽页共用宝石详情表。author: wangjie
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { FxGemDetail, FxGemDetails } from '@shared/gamefiles'
import { GemTooltip } from '../components/poe-tooltip/GemTooltip'
import { useT } from '../i18n'
import { useAppStore } from '../store'
import { fxAssetSrc } from '../lib/icon'
import type { DisplayLang } from '../lexicon/match'
import { compareNumericName, parseGemTier } from '@shared/itemsort'

/** 悬浮显示延时（ms），避免快速划过时闪现（同 FxView 宝石悬浮）。 */
const HOVER_DELAY = 150

/** 属性过滤：全部 / 力量 / 敏捷 / 智慧 / 精神 / 其他（对应 fx_gem_detail.attr 五档）。 */
type AttrFilter = 'all' | 'str' | 'dex' | 'int' | 'spirit' | 'none'

/** 类型过滤（四分类互斥，无「全部」）：技能宝石（主动+精神） / 辅助宝石 / 血脉宝石 / 元技能宝石（对应 fx_gem_detail.kind）。 */
type KindFilter = 'active' | 'support' | 'lineage' | 'meta'

/** 属性分组渲染顺序（力/敏/智/精神/其他）；空组不渲染。 */
const ATTR_GROUP_ORDER: Exclude<AttrFilter, 'all'>[] = ['str', 'dex', 'int', 'spirit', 'none']

/** 悬浮态：当前展示 tooltip 的宝石详情 + 触发卡片矩形。 */
type HoverState = { detail: FxGemDetail; anchor: DOMRect }

/** 一条技能：gemId + 宝石详情。 */
type SkillItem = { gemId: string; detail: FxGemDetail }

/** 宝石三语显示名（按当前显示语言优先，回退英文名）。 */
function gemName(detail: FxGemDetail, lang: DisplayLang): string {
  if (lang === 'cn') return detail.cn?.name ?? detail.en.name
  if (lang === 'tw') return detail.tw?.name ?? detail.en.name
  return detail.en.name
}

export function SkillsView(): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)

  const [gemDetails, setGemDetails] = useState<FxGemDetails>({})
  const [query, setQuery] = useState('')
  const [attrFilter, setAttrFilter] = useState<AttrFilter>('all')
  const [kindFilter, setKindFilter] = useState<KindFilter>('active')
  const [hover, setHover] = useState<HoverState | null>(null)
  // 悬浮延时句柄（卸载时清理，防止定时器回调操作已卸载组件）。
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // 挂载拉一次宝石详情表，缺失或失败均返回空表，不阻塞网格渲染。
    window.pot.gamefiles.fxGemDetails().then(setGemDetails).catch(() => {})
  }, [])

  // 卸载时清掉悬浮定时器。
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
    }
  }, [])

  // 全量条目：剔除 [DNT] 内部测试宝石（poe2db 带出的未发布数据）。
  // 排序（属性分组内继承此序）：按解锁阶级/需求等级升序 → 显示名 numeric，无解锁键的装备赋予技排组尾。
  const items = useMemo<SkillItem[]>(() => {
    const list = Object.entries(gemDetails)
      .map(([gemId, detail]) => ({ gemId, detail }))
      .filter(({ detail }) => !detail.en.name.startsWith('[DNT]'))
    return list.sort(
      (a, b) =>
        parseGemTier(a.detail.en.lines) - parseGemTier(b.detail.en.lines) ||
        compareNumericName(gemName(a.detail, lang), gemName(b.detail, lang))
    )
  }, [gemDetails, lang])

  // 当前分类标签下的全部条目（仅按 kind 过滤，供 stats 的 total）。
  const kindItems = useMemo(
    () => items.filter(({ detail }) => detail.kind === kindFilter),
    [items, kindFilter]
  )

  // 在分类标签基础上再叠加搜索（三语 name 任一命中）+ 属性档过滤取交集。
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return kindItems.filter(({ detail }) => {
      if (attrFilter !== 'all' && detail.attr !== attrFilter) return false
      if (!q) return true
      return (
        detail.en.name.toLowerCase().includes(q) ||
        (detail.cn?.name ?? '').toLowerCase().includes(q) ||
        (detail.tw?.name ?? '').toLowerCase().includes(q)
      )
    })
  }, [kindItems, query, attrFilter])

  // 按属性档分组（固定组序 str/dex/int/spirit/none，空组自然略过），供网格分组标题渲染。
  const groups = useMemo(
    () =>
      ATTR_GROUP_ORDER.map((attr) => ({
        attr,
        rows: filtered.filter(({ detail }) => detail.attr === attr)
      })).filter((g) => g.rows.length > 0),
    [filtered]
  )

  // 进入卡片：延时 HOVER_DELAY 后弹 tooltip（anchor 取卡片矩形）。
  const onCellEnter = (detail: FxGemDetail, el: HTMLElement): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    const rect = el.getBoundingClientRect()
    hoverTimer.current = setTimeout(() => setHover({ detail, anchor: rect }), HOVER_DELAY)
  }

  // 离开卡片/网格滚动：取消待显示定时器并隐藏（滚动使锚点矩形失效）。
  const onCellLeave = (): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    setHover(null)
  }

  const attrChips: AttrFilter[] = ['all', 'str', 'dex', 'int', 'spirit', 'none']
  const kindTabs: KindFilter[] = ['active', 'support', 'lineage', 'meta']

  return (
    <div className="skills-layout">
      <div className="skills-toolbar">
        <input
          className="input skills-search"
          type="search"
          value={query}
          placeholder={t('skills.searchPlaceholder')}
          aria-label={t('skills.searchPlaceholder')}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="skills-kind-tabs" role="group" aria-label={t('skills.kindAria')}>
          {kindTabs.map((c) => (
            <button
              key={c}
              className="skills-kind-btn"
              aria-pressed={kindFilter === c}
              onClick={() => setKindFilter(c)}
            >
              {t(`skills.kind.${c}`)}
            </button>
          ))}
        </div>
        <div className="skills-attr-filters" role="group" aria-label={t('skills.attrAria')}>
          {attrChips.map((c) => (
            <button
              key={c}
              className="chip"
              aria-pressed={attrFilter === c}
              onClick={() => setAttrFilter(c)}
            >
              {t(`skills.attr.${c}`)}
            </button>
          ))}
        </div>
        <span className="skills-stats">
          {t('skills.stats', { shown: filtered.length, total: kindItems.length })}
        </span>
      </div>

      {/* 网格滚动会使悬浮锚点矩形失效，滚动即隐藏 tooltip。属性分组：每组先一整行金色标题（撑满），随后该组卡片。 */}
      <div className="skills-grid" onScroll={onCellLeave}>
        {filtered.length === 0 && <div className="skills-empty">{t('skills.empty')}</div>}
        {groups.map((g) => (
          <Fragment key={g.attr}>
            <div className="skills-group-title">
              {t(`skills.attr.${g.attr}`)}
              <span className="skills-group-count">{g.rows.length}</span>
            </div>
            {g.rows.map(({ gemId, detail }) => (
              <div
                className="skills-cell"
                key={gemId}
                onMouseEnter={(e) => onCellEnter(detail, e.currentTarget)}
                onMouseLeave={onCellLeave}
              >
                <img className="skills-icon" src={fxAssetSrc(detail.icon)} alt="" loading="lazy" />
                <span className="skills-name">{gemName(detail, lang)}</span>
              </div>
            ))}
          </Fragment>
        ))}
      </div>

      {hover && <GemTooltip detail={hover.detail} lang={lang} anchor={hover.anchor} />}
    </div>
  )
}
