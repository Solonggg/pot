/**
 * HUD 以内容区为坐标原点。Windows 会再按窗口 DPI 缩放 setShape 的 DIP，
 * 这里只换算网页缩放，不能重复乘 devicePixelRatio。
 * author: wangjie
 */
import type { BrowserWindow, Rectangle } from 'electron'
import type { AtlasHudClick, AtlasHudRegion } from '@shared/ipc'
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
  private shownAt = 0

  constructor(private readonly win: BrowserWindow) {
    win.setIgnoreMouseEvents(true)
  }

  shown(): void {
    this.shownAt = Date.now()
    this.refresh()
  }

  toHudInput(raw: AtlasHudClick & { dpi: number }, dragging = false): AtlasHudClick | null {
    if (this.ignoring || this.win.isDestroyed() || !this.win.isVisible() || !this.shownAt ||
        raw.down < this.shownAt || raw.up < raw.down || Date.now() - raw.up > 400 ||
        !Object.values(raw).every(Number.isFinite) || raw.dpi <= 0) return null
    const scale = 96 / raw.dpi / this.win.webContents.getZoomFactor()
    const { down, up } = raw
    const x = raw.x * scale, y = raw.y * scale, endX = raw.endX * scale, endY = raw.endY * scale
    const inside = this.regions.some(({ left, top, right, bottom }) =>
      x >= left && x < right && y >= top && y < bottom &&
      (dragging || (endX >= left && endX < right && endY >= top && endY < bottom)))
    return inside ? { down, up, x, y, endX, endY } : null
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
    // 直跳不占用系统光标。仅在真实拖动路径与面板重叠时需要临时穿透。
    const { width: w, height: h } = bounds
    const cx = w / 2
    const cy = h / 2
    const dx = w * 0.28 + 3
    const dy = h * 0.24 + 3
    const ignore = !rects.length || (this.jumping === 'safe-drag' &&
      rects.some(({ x, y, width, height }) =>
        x <= cx + dx && x + width >= cx - dx && y <= cy + dy && y + height >= cy - dy
      ))
    if (ignore === this.ignoring) return
    this.win.setIgnoreMouseEvents(ignore)
    this.ignoring = ignore
  }
}
