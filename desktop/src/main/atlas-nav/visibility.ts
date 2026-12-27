import type { AtlasHudRegion } from '@shared/ipc'

export function cursorOverHud(
  regions: AtlasHudRegion[],
  cursor: { x: number; y: number },
  bounds: { x: number; y: number },
  zoom: number
): boolean {
  const x = (cursor.x - bounds.x) / zoom
  const y = (cursor.y - bounds.y) / zoom
  return regions.some((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom)
}

/** 状态事件会去重。单次关闭信号也必须能到期，后续帧只能取消，不能续期。 */
export class AtlasVisibility {
  open = false
  private pending?: ReturnType<typeof setTimeout>

  private moving = false
  private closedDuringJump = false

  jumping(moving: boolean): void {
    this.moving = moving
    if (moving && this.pending) {
      clearTimeout(this.pending)
      this.pending = undefined
      this.closedDuringJump = true
    }
    if (!moving && this.closedDuringJump) this.update(true, false)
  }

  constructor(private readonly onClose: () => void) {}

  update(attached: boolean, open: boolean): void {
    if (!attached) this.moving = false
    this.closedDuringJump = this.moving && attached && !open
    if (this.closedDuringJump) return
    if (!attached || open) {
      clearTimeout(this.pending)
      this.pending = undefined
      const closed = this.open && !attached
      this.open = attached && open
      if (closed) this.onClose()
    } else if (this.open && !this.pending) {
      this.pending = setTimeout(() => this.update(false, false), 800)
    }
  }
}
