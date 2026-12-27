/**
 * PoeTooltipFrame：PoeTooltipSurface 的悬浮包装——跟随触发单元格 fixed 定位、pointer-events:none、
 * 黑底 + 边框 + 阴影 + 440px 宽。宝石/通货等悬浮 tooltip 用它；ItemCard 物品区则直接内嵌 Surface。
 * 定位交给 usePopupPosition；视觉与内容全部委托给 Surface。author: wangjie
 */
import type { CSSProperties } from 'react'
import { usePopupPosition } from './usePopupPosition'
import { PoeTooltipSurface, type PoeTooltipSurfaceProps, type PoeVariant } from './PoeTooltipSurface'

export type { PoeVariant }

export interface PoeTooltipFrameProps extends PoeTooltipSurfaceProps {
  id?: string
  /** 触发单元格视口矩形，定位用。 */
  anchor: DOMRect
  /** 内容标识：变化时重算弹层高度（见 usePopupPosition）。 */
  recalcKey?: unknown
}

export function PoeTooltipFrame({ id, anchor, recalcKey, ...surface }: PoeTooltipFrameProps): JSX.Element {
  const { ref, pos } = usePopupPosition(anchor, recalcKey)
  const rootStyle: CSSProperties = { left: pos.left, top: pos.top }
  return (
    <div ref={ref} id={id} className="poe-tt" role="tooltip" style={rootStyle}>
      <PoeTooltipSurface {...surface} />
    </div>
  )
}
