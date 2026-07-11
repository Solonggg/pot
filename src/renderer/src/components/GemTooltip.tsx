/**
 * 宝石悬浮详情 tooltip：还原 PoE2 游戏内宝石 smart hover。
 * 纯展示组件——按当前语言取三语文案（缺省回退 en），逐行按 k 渲染配色，
 * fixed 跟随触发单元格定位（优先右侧，视口边缘翻转/夹紧）。pointer-events 由 css 关掉。
 * author: wangjie
 */
import { useLayoutEffect, useRef, useState } from 'react'
import type { DisplayLang } from '../lexicon/match'
import type { FxGemDetail, GemTooltip as GemTooltipData, Line } from '@shared/gamefiles'
import { fxAssetSrc } from '../lib/icon'

/** tooltip 宽度（与 css .gem-tt 一致，用于定位计算）。 */
const TT_WIDTH = 440
/** 与单元格的水平/垂直间隙及视口安全边距。 */
const GAP = 10
const MARGIN = 8

/** 按显示语言取对应文案，缺省回退英文（en 必备）。 */
function pickTooltip(detail: FxGemDetail, lang: DisplayLang): GemTooltipData {
  if (lang === 'cn') return detail.cn ?? detail.en
  if (lang === 'tw') return detail.tw ?? detail.en
  return detail.en
}

/** 单行片段：拼接文本，hl 段套 .hl（具体高亮色由行类型 css 决定）。 */
function LineSegs({ line }: { line: Line }): JSX.Element {
  return (
    <>
      {(line.s ?? []).map((seg, i) =>
        seg.hl ? (
          <span className="hl" key={i}>
            {seg.t}
          </span>
        ) : (
          <span key={i}>{seg.t}</span>
        )
      )}
    </>
  )
}

/** 逐行渲染：sep 为纯分隔线（无文本），其余按 k 套类名。 */
function renderLine(line: Line, i: number): JSX.Element {
  if (line.k === 'sep') return <div className="gem-tt-sep" key={i} />
  return (
    <div className={`gem-tt-line gem-tt-${line.k}`} key={i}>
      <LineSegs line={line} />
    </div>
  )
}

export function GemTooltip({
  detail,
  lang,
  dir,
  anchor
}: {
  detail: FxGemDetail
  lang: DisplayLang
  /** 特效目录，底部小字排查用。 */
  dir: string
  /** 触发单元格的视口矩形（getBoundingClientRect）。 */
  anchor: DOMRect
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({
    // 首帧先按右侧粗放定位，避免闪现在左上角；测得真实高度后再校正。
    left: anchor.right + GAP,
    top: anchor.top
  })

  // 测得 tooltip 真实高度后按视口边缘翻转/夹紧（宽度固定，故仅需高度）。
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
  }, [anchor, detail, lang])

  const tt = pickTooltip(detail, lang)
  const bg = detail.hoverBg
    ? { backgroundImage: `url(${fxAssetSrc(detail.hoverBg)})` }
    : undefined

  return (
    <div
      ref={ref}
      className="gem-tt"
      role="tooltip"
      style={{ left: pos.left, top: pos.top, ...bg }}
    >
      <div className="gem-tt-head">
        <div className="gem-tt-name">{tt.name}</div>
        {tt.headTag && <div className="gem-tt-tag">{tt.headTag}</div>}
      </div>
      <div className="gem-tt-body">{tt.lines.map(renderLine)}</div>
      <div className="gem-tt-dir">{dir}</div>
    </div>
  )
}
