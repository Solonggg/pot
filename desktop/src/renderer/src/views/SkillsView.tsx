/**
 * 技能库视图：宝石浏览器——多列网格（图标 + 名称）。
 * 四分类互斥按钮（技能宝石 / 辅助宝石 / 血脉宝石 / 元技能宝石，对应 fx_gem_detail.kind 的
 * active/support/lineage/meta，默认技能宝石，无「全部」，分段按钮组醒目切换）+ 属性
 * （力/敏/智/精神/其他）chip 标签取交集过滤；
 * 网格内再分组（每组带金色小标题行 + 组内条数）：技能/辅助宝石按解锁等阶分组，桶内按
 * 属性档（力→敏→智→精神→其他）聚类再按解锁等级/名称升序；血脉/元技能按属性档分组。
 * 悬浮弹出还原游戏内的宝石 tooltip（GemTooltip）。纯浏览，无勾选/收藏。
 * 数据源 window.pot.gamefiles.fxGemDetails()，与特效屏蔽页共用宝石详情表。author: wangjie
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { FxGemDetail, FxGemDetails } from '@shared/gamefiles'
import { GemTooltip } from '../components/poe-tooltip/GemTooltip'
import { useT } from '../i18n'
import { useAppStore } from '../store'
import { fxAssetSrc } from '../lib/icon'
import { getFxGemDetails, peekFxGemDetails } from '../lib/gamedataCache'
import type { DisplayLang } from '../modifier/match'
import { compareNumericName, gemAttrRank, parseGemTier, parseGemTierStrict } from '@shared/itemsort'
import { PageTabs } from '../components/PageTabs'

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

/**
 * 一个网格分组：tier 模式（技能/辅助宝石，按解锁等阶）带 tier，attr 模式（血脉/元技能）带 attr。
 * tier=Number.MAX_SAFE_INTEGER 为无解锁键的「其他」组。
 */
type SkillGroup = { key: string; rows: SkillItem[]; tier?: number; attr?: Exclude<AttrFilter, 'all'> }

/** 宝石三语显示名（按当前显示语言优先，回退英文名）。 */
function gemName(detail: FxGemDetail, lang: DisplayLang): string {
  if (lang === 'cn') return detail.cn?.name ?? detail.en.name
  if (lang === 'tw') return detail.tw?.name ?? detail.en.name
  return detail.en.name
}

export function SkillsView(): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)

  // 初始值同步取模块缓存已解析值：缓存命中时首帧即完整网格，消除空白首帧。
  const [gemDetails, setGemDetails] = useState<FxGemDetails>(() => peekFxGemDetails() ?? {})
  const [query, setQuery] = useState('')
  const [attrFilter, setAttrFilter] = useState<AttrFilter>('all')
  const [kindFilter, setKindFilter] = useState<KindFilter>('active')
  const [hover, setHover] = useState<HoverState | null>(null)
  // 悬浮延时句柄（卸载时清理，防止定时器回调操作已卸载组件）。
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // 走模块级缓存：首挂发 IPC，后续复用；缺失或失败均返回空表，不阻塞网格渲染。
    getFxGemDetails().then(setGemDetails).catch(() => {})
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

  // 分组维度按分类切换：
  // - 技能宝石(active)/辅助宝石(support)：按解锁等阶分组。组键用 parseGemTierStrict——只认显式
  //   「Tier: N」属性行，仅有需求等级（如 Requires: Level 65）或两者皆无的宝石返回哨兵
  //   MAX_SAFE_INTEGER 归「其他」组置尾（避免等级回退产生伪「第 65 阶」组）。
  //   等阶桶内用显式比较器重排：属性档聚类（力→敏→智→精神→其他，gemAttrRank）→
  //   解锁阶级/需求等级升序（parseGemTier）→ 显示名 numeric（compareNumericName）。
  // - 血脉宝石(lineage)/元技能宝石(meta)：维持属性档分组（固定组序 str/dex/int/spirit/none），
  //   组内沿用 filtered 的既有序（parseGemTier 含等级回退升序 → 名称 numeric）。
  const groupByTier = kindFilter === 'active' || kindFilter === 'support'
  const groups = useMemo<SkillGroup[]>(() => {
    if (groupByTier) {
      const map = new Map<number, SkillItem[]>()
      for (const it of filtered) {
        const ti = parseGemTierStrict(it.detail.en.lines)
        const arr = map.get(ti)
        if (arr) arr.push(it)
        else map.set(ti, [it])
      }
      // 升序遍历阶级键（哨兵 MAX_SAFE_INTEGER 天然排末 → 「其他」组置尾）；
      // 每桶内先按属性档聚类，再按解锁等级、名称升序（显式完整比较器，不依赖 sort 稳定性继承既有序）。
      return [...map.keys()]
        .sort((a, b) => a - b)
        .map((ti) => ({
          key: `tier-${ti}`,
          tier: ti,
          rows: map.get(ti)!.sort(
            (a, b) =>
              gemAttrRank(a.detail.attr) - gemAttrRank(b.detail.attr) ||
              parseGemTier(a.detail.en.lines) - parseGemTier(b.detail.en.lines) ||
              compareNumericName(gemName(a.detail, lang), gemName(b.detail, lang))
          )
        }))
    }
    return ATTR_GROUP_ORDER.map((attr) => ({
      key: attr,
      attr,
      rows: filtered.filter(({ detail }) => detail.attr === attr)
    })).filter((g) => g.rows.length > 0)
  }, [filtered, groupByTier, lang])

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
  const kindTabs: KindFilter[] = ['active', 'meta', 'support', 'lineage']
  /** 分类页签图标（编年史的未切割宝石；血脉宝石没有未切割版本，用「拉其塔之流」）。 */
  const KIND_ICONS: Record<KindFilter, string> = {
    active: 'item-icons/uncutskillgem.webp',
    support: 'item-icons/uncutsupportgem.webp',
    lineage: 'item-icons/rakiata.webp',
    meta: 'item-icons/uncutskillgembuff.webp'
  }

  return (
    <div className="skills-layout">
      <PageTabs
        ariaLabel={t('skills.kindAria')}
        value={kindFilter}
        onChange={setKindFilter}
        tabs={kindTabs.map((c) => ({ key: c, label: t(`skills.kind.${c}`), icon: KIND_ICONS[c] }))}
      >
        <span className="skills-stats">
          {t('skills.stats', { shown: filtered.length, total: kindItems.length })}
        </span>
        <input
          className="input skills-search"
          type="search"
          value={query}
          placeholder={t('skills.searchPlaceholder')}
          aria-label={t('skills.searchPlaceholder')}
          onChange={(e) => setQuery(e.target.value)}
        />
      </PageTabs>

      {/* 工具栏第二行：属性 chips（全部/力/敏/智/精神/其他），取交集过滤（不影响分组维度） */}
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

      {/* 网格滚动会使悬浮锚点矩形失效，滚动即隐藏 tooltip。属性分组：每组先一整行金色标题（撑满），随后该组卡片。 */}
      <div className="skills-grid" onScroll={onCellLeave}>
        {filtered.length === 0 && <div className="skills-empty">{t('skills.empty')}</div>}
        {groups.map((g) => (
          <Fragment key={g.key}>
            <div className="skills-group-title">
              {g.tier != null
                ? g.tier === Number.MAX_SAFE_INTEGER
                  ? t('skills.attr.none')
                  : t('skills.tier', { n: g.tier })
                : t(`skills.attr.${g.attr}`)}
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
