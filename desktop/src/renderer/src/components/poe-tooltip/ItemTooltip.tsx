/**
 * 基础物品悬浮详情 tooltip：还原 PoE2 游戏内白装 hover，套 PoeTooltipFrame 基座（variant='normal' 白色头框）。
 * 纯展示——按当前语言取三语文案（缺省回退 en），逐行按 k 复用既有渲染件：sep 走官方分隔线
 * PoeSeparator（normal 切片），title 双层页签，其余行 LineSegs（prop/req/implicit/explicit/enchant/
 * corrupted/desc/flavour 与宝石/暗金共用同一管线）。定位/头框/字体由 Frame 统一处理。author: wangjie
 */
import type { DisplayLang } from '../../modifier/match'
import type { GemTooltip as ItemTooltipData, ItemDetail, Line } from '@shared/gamefiles'
import { PoeTooltipFrame } from './PoeTooltipFrame'
import { PoeSeparator } from './PoeTooltipSurface'
import { LineSegs } from './LineSegs'

/** 按显示语言取对应文案，缺省回退英文（en 必备）。 */
function pickTooltip(detail: ItemDetail, lang: DisplayLang): ItemTooltipData {
  if (lang === 'cn') return detail.cn ?? detail.en
  if (lang === 'tw') return detail.tw ?? detail.en
  return detail.en
}

/** 逐行渲染：sep 走官方 normal 分隔线，title 双层页签，其余按 k 套类名 + LineSegs。 */
function renderLine(line: Line, i: number): JSX.Element {
  if (line.k === 'sep') return <PoeSeparator variant="normal" key={i} />
  if (line.k === 'title') {
    return (
      <div className="poe-tt-title-row" key={i}>
        <div className="poe-tt-title">
          <LineSegs line={line} />
        </div>
      </div>
    )
  }
  return (
    <div className={`poe-tt-line poe-tt-${line.k}`} key={i}>
      <LineSegs line={line} />
    </div>
  )
}

export function ItemTooltip({
  detail,
  lang,
  anchor
}: {
  detail: ItemDetail
  lang: DisplayLang
  /** 触发单元格的视口矩形（getBoundingClientRect）。 */
  anchor: DOMRect
}): JSX.Element {
  const tt = pickTooltip(detail, lang)
  return (
    <PoeTooltipFrame
      variant="normal"
      nameLines={[tt.name]}
      anchor={anchor}
      recalcKey={`${tt.name}|${lang}`}
    >
      {tt.lines.map(renderLine)}
    </PoeTooltipFrame>
  )
}
