/**
 * 宝石悬浮详情 tooltip：还原 PoE2 游戏内宝石 smart hover，套用 PoeTooltipFrame 基座。
 * 纯展示——按当前语言取三语文案（缺省回退 en），逐行按 k 渲染配色与对齐：
 * property/requirements 左对齐青灰，desc 居中米白斜体带描边，mod/qhead/hint 居中，
 * 分隔线用官方 gem 专属菱心图。定位/头框/字体由 Frame 统一处理。author: wangjie
 */
import type { DisplayLang } from '../../modifier/match'
import type { FxGemDetail, GemTooltip as GemTooltipData, Line } from '@shared/gamefiles'
import { fxAssetSrc } from '../../lib/icon'
import { PoeTooltipFrame } from './PoeTooltipFrame'
import { LineSegs } from './LineSegs'
import { uiAssetSrc, useUiManifest } from './uiManifest'

/** 按显示语言取对应文案，缺省回退英文（en 必备）。 */
function pickTooltip(detail: FxGemDetail, lang: DisplayLang): GemTooltipData {
  if (lang === 'cn') return detail.cn ?? detail.en
  if (lang === 'tw') return detail.tw ?? detail.en
  return detail.en
}

export function GemTooltip({
  detail,
  lang,
  dir,
  anchor
}: {
  detail: FxGemDetail
  lang: DisplayLang
  /** 特效目录，底部小字排查用；纯浏览场景（技能库）不传则不渲染底部。 */
  dir?: string
  /** 触发单元格的视口矩形（getBoundingClientRect）。 */
  anchor: DOMRect
}): JSX.Element {
  const manifest = useUiManifest()
  const tt = pickTooltip(detail, lang)
  // 分隔线用官方 gem 专属菱心图；素材未就绪时回退细线（css 兜底）。
  const dividerSrc = uiAssetSrc(manifest, 'ui_divider_gem_small')

  /** 逐行渲染：sep 为分隔线（背景图内联注入），其余按 k 套类名。 */
  const renderLine = (line: Line, i: number): JSX.Element => {
    if (line.k === 'sep') {
      return (
        <div
          className="poe-tt-sep poe-tt-sep--gem"
          key={i}
          style={dividerSrc ? { backgroundImage: `url(${dividerSrc})` } : undefined}
        />
      )
    }
    // 分段标题：官方 smart hover 页签样式——横向渐隐带上坐一枚圆顶页签，需要双层结构。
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

  return (
    <PoeTooltipFrame
      variant="gem"
      nameLines={[tt.name]}
      headTag={tt.headTag}
      headIcon={fxAssetSrc(detail.icon)}
      bgArt={detail.hoverBg}
      anchor={anchor}
      recalcKey={`${tt.name}|${lang}`}
      footer={dir ? <div className="poe-tt-dir">{dir}</div> : undefined}
    >
      {tt.lines.map(renderLine)}
    </PoeTooltipFrame>
  )
}
