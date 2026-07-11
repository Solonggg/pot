/**
 * PoeTooltipFrame：PoE2 物品/宝石 tooltip 的通用基座——440px 黑底容器 + variant 头框
 * （三段切片背景，宝石用专属 gemhover_title 标题条）。仅服务 tooltip，不做通用弹层抽象。
 * 纯展示：pointer-events 由 CSS 关掉，定位交给 usePopupPosition。
 * 头框资产逻辑名经 UI manifest 解析为实际文件；缺素材时布局不塌、仅无背景。
 * author: wangjie
 */
import type { CSSProperties, ReactNode } from 'react'
import { fxAssetSrc } from '../../lib/icon'
import { usePopupPosition } from './usePopupPosition'
import { uiAssetSrc, useUiManifest, type UiManifest } from './uiManifest'

/** tooltip 稀有度/类别 variant，决定头框切片组、分隔线图与名字颜色。 */
export type PoeVariant = 'normal' | 'magic' | 'rare' | 'unique' | 'gem' | 'currency'

/** variant → 名字/头部文字色（游戏标准色，落 --poe-* token）。 */
const HEAD_COLOR: Record<PoeVariant, string> = {
  normal: 'var(--poe-normal)',
  magic: 'var(--poe-magic)',
  rare: 'var(--poe-rare)',
  unique: 'var(--poe-unique)',
  gem: 'var(--poe-gem)',
  currency: 'var(--poe-currency)'
}

/** 头框布局种类：宝石专属条 / 单行 / 双行。 */
type HeadKind = 'gem' | 'single' | 'double'

/** 由 variant 与名字行数决定头框种类（仅 rare/unique 有双行头，宝石恒为专属条）。 */
function headKind(variant: PoeVariant, lines: number): HeadKind {
  if (variant === 'gem') return 'gem'
  if ((variant === 'rare' || variant === 'unique') && lines >= 2) return 'double'
  return 'single'
}

/** 三段切片头框的逻辑名前缀（normal/magic/currency 无单双之分，rare/unique 分单双）。 */
function headBase(variant: PoeVariant, kind: HeadKind): string {
  if (variant === 'normal' || variant === 'magic' || variant === 'currency') {
    return `ui_header_${variant}`
  }
  return kind === 'double' ? `ui_header_double_${variant}` : `ui_header_single_${variant}`
}

/** 构造头框背景 inline style；素材未就绪返回空对象（不塌布局）。 */
function headBackground(
  manifest: UiManifest | null,
  variant: PoeVariant,
  kind: HeadKind
): CSSProperties {
  if (kind === 'gem') {
    // 宝石专属标题条：单张全幅图，左对齐、高度撑满、自然宽度。
    const bar = uiAssetSrc(manifest, 'ui_gemhover_title')
    if (!bar) return {}
    return {
      backgroundImage: `url(${bar})`,
      backgroundPosition: 'left top',
      backgroundRepeat: 'no-repeat',
      backgroundSize: 'auto 100%'
    }
  }
  // 三段切片：左右端点 no-repeat + 中段 repeat-x；端点显示宽双行 46px / 单行 29px（官网实测）。
  const base = headBase(variant, kind)
  const l = uiAssetSrc(manifest, `${base}_left`)
  const m = uiAssetSrc(manifest, `${base}_middle`)
  const r = uiAssetSrc(manifest, `${base}_right`)
  if (!l || !m || !r) return {}
  const end = kind === 'double' ? 46 : 29
  return {
    backgroundImage: `url(${l}), url(${r}), url(${m})`,
    backgroundPosition: 'left top, right top, center top',
    backgroundRepeat: 'no-repeat, no-repeat, repeat-x',
    backgroundSize: `${end}px 100%, ${end}px 100%, auto 100%`
  }
}

export interface PoeTooltipFrameProps {
  variant: PoeVariant
  /** 名字行（1 行或 2 行；rare/unique 两行触发双行头框）。 */
  nameLines: string[]
  /** 头部副标签行（宝石类别「法术，闪电，持续」等），紧随名字。 */
  headTag?: string
  /** 右上淡淡衬的艺术底图：resources/fx-assets 相对路径（宝石 hoverBg）。 */
  bgArt?: string
  /** 触发单元格视口矩形，定位用。 */
  anchor: DOMRect
  /** 内容标识：变化时重算弹层高度（见 usePopupPosition）。 */
  recalcKey?: unknown
  /** 底部附加行（如宝石 dir 排查行）。 */
  footer?: ReactNode
  /** 内容行。 */
  children?: ReactNode
}

export function PoeTooltipFrame({
  variant,
  nameLines,
  headTag,
  bgArt,
  anchor,
  recalcKey,
  footer,
  children
}: PoeTooltipFrameProps): JSX.Element {
  const manifest = useUiManifest()
  const { ref, pos } = usePopupPosition(anchor, recalcKey)

  const kind = headKind(variant, nameLines.length)
  const headStyle: CSSProperties = { color: HEAD_COLOR[variant], ...headBackground(manifest, variant, kind) }
  const artSrc = bgArt ? fxAssetSrc(bgArt) : undefined
  const rootStyle: CSSProperties = {
    left: pos.left,
    top: pos.top,
    ...(artSrc ? { backgroundImage: `url(${artSrc})` } : {})
  }

  return (
    <div ref={ref} className={`poe-tt poe-tt--${variant}`} role="tooltip" style={rootStyle}>
      <div className={`poe-tt-head poe-tt-head--${kind}`} style={headStyle}>
        {nameLines.map((ln, i) => (
          <div className="poe-tt-head-name" key={i}>
            {ln}
          </div>
        ))}
        {headTag && <div className="poe-tt-head-tag">{headTag}</div>}
      </div>
      <div className="poe-tt-body">{children}</div>
      {footer}
    </div>
  )
}
