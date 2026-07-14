/**
 * 传奇（暗金）悬浮详情 tooltip：还原 PoE2 游戏内暗金 hover，套 PoeTooltipFrame 基座（variant='unique'）。
 * 供物品页传奇分组网格悬浮使用；与实时物价页暗金 tooltip 同款渲染（暗金头框 + 暗金分隔线 + 逐行 LineSegs）。
 * 头框第一行取三语显示名（缺省回退英文名），有基底则第二行三语基底（触发暗金双行头）。纯展示。
 * author: wangjie
 */
import type { DisplayLang } from '../../modifier/match'
import type { Line, UniqueEntry, UniqueTooltip } from '@shared/gamefiles'
import { PoeTooltipFrame } from './PoeTooltipFrame'
import { PoeSeparator } from './PoeTooltipSurface'
import { LineSegs } from './LineSegs'

/** 按显示语言取暗金正文，缺省回退英文（en 必备）。 */
function pickTooltip(entry: UniqueEntry, lang: DisplayLang): UniqueTooltip {
  if (lang === 'cn') return entry.cn ?? entry.en
  if (lang === 'tw') return entry.tw ?? entry.en
  return entry.en
}

/** 三语显示名（缺省回退英文名）。 */
export function uniqueDisplayName(entry: UniqueEntry, lang: DisplayLang): string {
  if (lang === 'cn') return entry.nameCn ?? entry.nameEn
  if (lang === 'tw') return entry.nameTw ?? entry.nameEn
  return entry.nameEn
}

/** 三语基底名（缺省回退英文基底）。 */
function baseName(entry: UniqueEntry, lang: DisplayLang): string | undefined {
  if (lang === 'cn') return entry.baseCn ?? entry.base
  if (lang === 'tw') return entry.baseTw ?? entry.base
  return entry.base
}

/** 逐行渲染：sep 走暗金分隔线，其余按 k 套类名 + LineSegs（与物价页暗金 tooltip 一致）。 */
function renderLine(line: Line, i: number): JSX.Element {
  if (line.k === 'sep') return <PoeSeparator variant="unique" key={i} />
  return (
    <div className={`poe-tt-line poe-tt-${line.k}`} key={i}>
      <LineSegs line={line} />
    </div>
  )
}

export function UniqueHoverTooltip({
  entry,
  lang,
  anchor
}: {
  entry: UniqueEntry
  lang: DisplayLang
  /** 触发单元格的视口矩形（getBoundingClientRect）。 */
  anchor: DOMRect
}): JSX.Element {
  const tt = pickTooltip(entry, lang)
  const name = uniqueDisplayName(entry, lang)
  const base = baseName(entry, lang)
  return (
    <PoeTooltipFrame
      variant="unique"
      nameLines={base ? [name, base] : [name]}
      anchor={anchor}
      recalcKey={`${entry.nameEn}|${lang}`}
    >
      {tt.lines.map(renderLine)}
    </PoeTooltipFrame>
  )
}
