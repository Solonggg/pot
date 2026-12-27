/**
 * HUD 以内容区为坐标原点。Windows 会再按窗口 DPI 缩放 setShape 的 DIP，
 * 这里只换算网页缩放，不能重复乘 devicePixelRatio。
 * author: wangjie
 */
import type { BrowserWindow, Rectangle } from 'electron'
import type { AtlasHudRegion } from '@shared/ipc'
import type { AtlasJumpMode } from '@shared/atlas-nav'

export function hudShape(regions: AtlasHudRegion[], { width, height }: Pick<Rectangle, 'width' | 'height'>, zoom: number): Rectangle[] {
  const shape: Rectangle[] = []
  for (const { left, top, right, bottom } of regions) {
    const x = Math.max(0, Math.floor(left * zoom))
    const y = Math.max(0, Math.floor(top * zoom))
    const w = Math.min(width, Math.ceil(right * zoom)) - x
    const h = Math.min(height, Math.ceil(bottom * zoom)) - y
    if (w > 0 && h > 0 && right > left && bottom > top) shape.push({ x, y, width: w, height: h })
  }
  return shape
}

/** 控制窗口形状和穿透的唯一入口。静止的指针也能在跳转结束后立即再点。 */
export class AtlasHudInput {
  private regions: AtlasHudRegion[] = []
  private jumping: AtlasJumpMode | null = null
  private ignoring = true

  constructor(private readonly win: BrowserWindow) {
    win.setIgnoreMouseEvents(true)
  }

  setRegions(regions: AtlasHudRegion[]): void {
    this.regions = regions
    this.refresh()
  }

  setJump(mode: AtlasJumpMode | null): void {
    if (this.jumping === mode) return
    this.jumping = mode
    this.refresh(false)
  }

  refresh(reshape = true): void {
    if (this.win.isDestroyed()) return
    const bounds = this.win.getContentBounds()
    const rects = hudShape(this.regions, bounds, this.win.webContents.getZoomFactor())
    // 空形状在 Electron 中表示整窗，不允许尚未布局的透明窗口拦截游戏。
    if (reshape && rects.length) this.win.setShape(rects)
    // 对应 jumper.rs 中的短拖和安全拖动范围。面板不遮挡时保留页签和停止按钮。
    const { width: w, height: h } = bounds
    const camera = this.jumping === 'camera-write'
    const cx = w / 2
    const cy = h * (camera ? 0.56 : 0.5)
    const dx = camera ? 10 : w * 0.28 + 3
    const dy = camera ? 3 : h * 0.24 + 3
    const ignore = !rects.length || (this.jumping !== null &&
      rects.some(({ x, y, width, height }) =>
        x <= cx + dx && x + width >= cx - dx && y <= cy + dy && y + height >= cy - dy
      ))
    if (ignore === this.ignoring) return
    this.win.setIgnoreMouseEvents(ignore)
    this.ignoring = ignore
  }
}
