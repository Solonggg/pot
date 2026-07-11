/**
 * 技能库视图：主动技能 / 精神 / 辅助宝石的浏览器——多列网格（图标 + 名称），
 * 类型（技能/辅助）+ 属性（力/敏/智/精神/其他）两组 chip 取交集过滤；
 * 悬浮弹出还原游戏内的宝石 tooltip（GemTooltip）。纯浏览，无勾选/收藏。
 * 数据源 window.pot.gamefiles.fxGemDetails()，与特效屏蔽页共用宝石详情表。author: wangjie
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FxGemDetail, FxGemDetails } from '@shared/gamefiles'
import { GemTooltip } from '../components/poe-tooltip/GemTooltip'
import { useT } from '../i18n'
import { useAppStore } from '../store'
import { fxAssetSrc } from '../lib/icon'
import type { DisplayLang } from '../lexicon/match'

/** 悬浮显示延时（ms），避免快速划过时闪现（同 FxView 宝石悬浮）。 */
const HOVER_DELAY = 150

/** 属性过滤：全部 / 力量 / 敏捷 / 智慧 / 精神 / 其他（对应 fx_gem_detail.attr 五档）。 */
type AttrFilter = 'all' | 'str' | 'dex' | 'int' | 'spirit' | 'none'

/** 类型过滤：全部 / 技能（主动+精神） / 辅助（对应 fx_gem_detail.kind）。 */
type KindFilter = 'all' | 'active' | 'support'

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
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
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

  // 全量条目：剔除 [DNT] 内部测试宝石（poe2db 带出的未发布数据），按当前语言显示名 localeCompare 排序。
  const items = useMemo<SkillItem[]>(() => {
    const list = Object.entries(gemDetails)
      .map(([gemId, detail]) => ({ gemId, detail }))
      .filter(({ detail }) => !detail.en.name.startsWith('[DNT]'))
    return list.sort((a, b) => gemName(a.detail, lang).localeCompare(gemName(b.detail, lang)))
  }, [gemDetails, lang])

  // 搜索（三语 name 任一命中）+ 类型档 + 属性档过滤取交集叠加。
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter(({ detail }) => {
      if (kindFilter !== 'all' && detail.kind !== kindFilter) return false
      if (attrFilter !== 'all' && detail.attr !== attrFilter) return false
      if (!q) return true
      return (
        detail.en.name.toLowerCase().includes(q) ||
        (detail.cn?.name ?? '').toLowerCase().includes(q) ||
        (detail.tw?.name ?? '').toLowerCase().includes(q)
      )
    })
  }, [items, query, attrFilter, kindFilter])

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
  const kindChips: KindFilter[] = ['all', 'active', 'support']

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
        <div className="skills-kind-filters" role="group" aria-label={t('skills.kindAria')}>
          {kindChips.map((c) => (
            <button
              key={c}
              className="chip"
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
          {t('skills.stats', { shown: filtered.length, total: items.length })}
        </span>
      </div>

      {/* 网格滚动会使悬浮锚点矩形失效，滚动即隐藏 tooltip。 */}
      <div className="skills-grid" onScroll={onCellLeave}>
        {filtered.length === 0 && <div className="skills-empty">{t('skills.empty')}</div>}
        {filtered.map(({ gemId, detail }) => (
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
      </div>

      {hover && <GemTooltip detail={hover.detail} lang={lang} anchor={hover.anchor} />}
    </div>
  )
}
