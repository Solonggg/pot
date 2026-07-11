/**
 * PoeTooltipSurface：PoE2 物品/宝石 tooltip 的纯视觉壳——variant 头框（三段切片或宝石专属条）
 * + 名行 + 内容区。参与常规布局，不含定位，可内嵌（ItemCard 物品区）或被 PoeTooltipFrame
 * 悬浮包装（通货/宝石）。头框资产逻辑名经 UI manifest 解析为实际文件；缺素材时布局不塌、仅无背景。
 * 黑底/边框/阴影由外层容器（frame 或 item-card）提供，本壳只负责头框、字体与内容配色。
 * author: wangjie
 */
import type { CSSProperties, ReactNode } from 'react'
import { fxAssetSrc } from '../../lib/icon'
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
  // 三段切片：左右端点 no-repeat + 中段 repeat-x。端点官方规则 `top left/46px auto`（双行）
  // / `29px auto`（单行）——横 46/29px、高按原图比例（非拉伸），故 backgroundSize 用 `Npx auto`；
  // 中段 `auto 100%` 按容器高等比后横向平铺填满（官网实测）。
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
    backgroundSize: `${end}px auto, ${end}px auto, auto 100%`
  }
}

/** variant → 分隔线资产逻辑名（宝石菱心专属；magic/rare 与 normal 同款；unique/currency 各自）。 */
export function sepLogical(variant: PoeVariant): string {
  if (variant === 'gem') return 'ui_divider_gem_small'
  if (variant === 'unique') return 'ui_sep_unique'
  if (variant === 'currency') return 'ui_sep_currency'
  return 'ui_sep_normal'
}

/** 官方分隔线：按 variant 取切片经内联注入 background-image；素材未就绪时为 8px 间隔（css 兜底）。 */
export function PoeSeparator({ variant }: { variant: PoeVariant }): JSX.Element {
  const manifest = useUiManifest()
  const src = uiAssetSrc(manifest, sepLogical(variant))
  return (
    <div
      className={`poe-tt-sep poe-tt-sep--${variant}`}
      style={src ? { backgroundImage: `url(${src})` } : undefined}
    />
  )
}

export interface PoeTooltipSurfaceProps {
  variant: PoeVariant
  /** 名字行（1 行或 2 行；rare/unique 两行触发双行头框）。 */
  nameLines: string[]
  /** 头部副标签行（宝石类别「法术，闪电，持续」等），紧随名字。 */
  headTag?: string
  /** 头部技能图标（仅 gem variant 用）：已解析的 pot-icon src；缺失时布局不塌。 */
  headIcon?: string
  /** 右上淡淡衬的艺术底图：resources/fx-assets 相对路径（宝石 hoverBg）。 */
  bgArt?: string
  /** 底部附加行（如宝石 dir 排查行）。 */
  footer?: ReactNode
  /** 追加类名（内嵌场景微调用）。 */
  className?: string
  /** 内容行。 */
  children?: ReactNode
}

/** 纯视觉壳：头框 + 名行 + 内容区（+ 可选 footer），不含定位。 */
export function PoeTooltipSurface({
  variant,
  nameLines,
  headTag,
  headIcon,
  bgArt,
  footer,
  className,
  children
}: PoeTooltipSurfaceProps): JSX.Element {
  const manifest = useUiManifest()
  const kind = headKind(variant, nameLines.length)
  const headStyle: CSSProperties = {
    color: HEAD_COLOR[variant],
    ...headBackground(manifest, variant, kind)
  }
  const artSrc = bgArt ? fxAssetSrc(bgArt) : undefined
  const surfaceStyle: CSSProperties | undefined = artSrc
    ? { backgroundImage: `url(${artSrc})` }
    : undefined

  return (
    <div
      className={`poe-tt-surface poe-tt-surface--${variant}${className ? ` ${className}` : ''}`}
      style={surfaceStyle}
    >
      <div className={`poe-tt-head poe-tt-head--${kind}`} style={headStyle}>
        {kind === 'gem' ? (
          // 宝石头：横向布局——左端技能图标（可缺失），右侧名称/类别列纵向堆叠、左对齐。
          <>
            {headIcon && (
              <img className="poe-tt-head-icon" src={headIcon} alt="" />
            )}
            <div className="poe-tt-head-text">
              {nameLines.map((ln, i) => (
                <div className="poe-tt-head-name" key={i}>
                  {ln}
                </div>
              ))}
              {headTag && <div className="poe-tt-head-tag">{headTag}</div>}
            </div>
          </>
        ) : (
          <>
            {nameLines.map((ln, i) => (
              <div className="poe-tt-head-name" key={i}>
                {ln}
              </div>
            ))}
            {headTag && <div className="poe-tt-head-tag">{headTag}</div>}
          </>
        )}
      </div>
      <div className="poe-tt-body">{children}</div>
      {footer}
    </div>
  )
}
