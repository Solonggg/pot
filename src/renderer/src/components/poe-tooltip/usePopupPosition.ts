/**
 * 悬浮弹层定位 hook：跟随触发单元格 fixed 定位，优先右侧、放不下翻左、仍溢出夹紧视口。
 * 宽度固定（TT_WIDTH），故仅需测得真实高度后按视口边缘校正一次。
 * 从原 GemTooltip 抽出，供 PoeTooltipFrame 复用。author: wangjie
 */
import { useLayoutEffect, useRef, useState } from 'react'

/** tooltip 宽度（与 .poe-tt 一致，用于水平定位计算）。 */
export const TT_WIDTH = 440
/** 与单元格的水平/垂直间隙及视口安全边距。 */
const GAP = 10
const MARGIN = 8

/** 定位结果：ref 挂到弹层根节点（用于测高），pos 为 fixed 的 left/top。 */
export interface PopupPosition {
  ref: React.RefObject<HTMLDivElement>
  pos: { left: number; top: number }
}

/**
 * @param anchor 触发单元格的视口矩形（getBoundingClientRect）。
 * @param recalcKey 内容标识：变化时重算高度（内容行数不同则弹层高度不同）。
 */
export function usePopupPosition(anchor: DOMRect, recalcKey?: unknown): PopupPosition {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({
    // 首帧先按右侧粗放定位，避免闪现在左上角；测得真实高度后再校正。
    left: anchor.right + GAP,
    top: anchor.top
  })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const h = el.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight

    // 水平：优先单元格右侧；放不下则翻到左侧；仍溢出则夹紧到视口内。
    let left = anchor.right + GAP
    if (left + TT_WIDTH + MARGIN > vw) left = anchor.left - GAP - TT_WIDTH
    if (left < MARGIN) left = Math.max(MARGIN, vw - TT_WIDTH - MARGIN)

    // 垂直：与单元格顶部对齐；下方溢出则上移，最终夹紧到视口内。
    let top = anchor.top
    if (top + h + MARGIN > vh) top = vh - h - MARGIN
    if (top < MARGIN) top = MARGIN

    setPos({ left, top })
  }, [anchor, recalcKey])

  return { ref, pos }
}
