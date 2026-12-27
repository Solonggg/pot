import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { traceHudInput } from './hud-mouse'

interface Position {
  left: number
  top: number
}

interface PanelProps {
  panel: string
  className: string
  label: string
  children: ReactNode
}

function clamp(panel: HTMLElement, { left, top }: Position): Position {
  return {
    left: Math.max(0, Math.min(Math.round(left), window.innerWidth - panel.offsetWidth)),
    top: Math.max(0, Math.min(Math.round(top), window.innerHeight - panel.offsetHeight))
  }
}

function loadPosition(key: string): Position | null {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Number.isFinite(p?.left) && Number.isFinite(p?.top)) return p
  } catch { /* 存储不可用时沿用默认角落 */ }
  return null
}

/** 只移动卡片。整个透明窗口仍与游戏对齐，拖动期间捕获指针，面板边界随位置同步更新。 */
export function DraggableHudPanel({ panel, className, label, children }: PanelProps): JSX.Element {
  const key = 'pot.atlas.hud.' + panel
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const position = useRef<Position | null>(null)
  const nativeDown = useRef(0)
  const bringForward = (): void => {
    const el = ref.current!
    el.parentElement?.querySelector('.ahud-front')?.classList.remove('ahud-front')
    el.classList.add('ahud-front')
  }
  const beginDrag = (id: number, x: number, y: number): void => {
    const el = ref.current!
    const { left, top } = el.getBoundingClientRect()
    el.dataset.dragging = 'true'
    drag.current = { id, x: x - left, y: y - top }
  }
  const place = (point: Position | null): void => {
    const el = ref.current
    if (!el) return
    position.current = point
    // 分辨率缩小时，屏幕外的旧坐标若都夹到右上角，地图会盖住页签。
    // 暂用默认停靠，恢复原尺寸时仍按原记忆摆放。
    if (!point || point.left >= window.innerWidth || point.top >= window.innerHeight) {
      el.style.removeProperty('left')
      el.style.removeProperty('top')
      el.removeAttribute('data-moved')
      return
    }
    const { left, top } = clamp(el, point)
    el.dataset.moved = 'true'
    el.style.left = left + 'px'
    el.style.top = top + 'px'
  }
  const moveDrag = (id: number, x: number, y: number): void => {
    const d = drag.current
    if (d?.id === id) place(clamp(ref.current!, { left: x - d.x, top: y - d.y }))
  }
  const save = (): void => {
    try {
      if (position.current) localStorage.setItem(key, JSON.stringify(position.current))
      else localStorage.removeItem(key)
    } catch { /* 本次会话仍可移动 */ }
  }
  const stopDrag = (id?: number): void => {
    if (!drag.current || (id !== undefined && drag.current.id !== id)) return
    traceHudInput('drag end ' + panel + ' ' + position.current?.left + ',' + position.current?.top)
    drag.current = null
    ref.current?.removeAttribute('data-dragging')
    save()
  }
  useLayoutEffect(() => {
    place(loadPosition(key))
    // 切回游戏后 Chromium 可能只派发 pointerup。以系统按下时命中的拖动条
    // 为准，只有跨过移动阈值才接管。负数 ID 与浏览器 pointerId 分开。
    const el = ref.current!
    let scroll: { id: number; list: HTMLElement; top: number; ratio: number } | null = null
    const reset = (): void => { scroll = null; stopDrag() }
    const off = window.pot?.atlasNav?.onHudDrag?.((sample) => {
      if (!sample || document.hidden) return reset()
      const { down, phase, x, y, endX, endY } = sample
      const id = -down
      if (phase === 'start') {
        if (drag.current || Math.abs(nativeDown.current - down) < 80) return
        const target = document.elementFromPoint(x, y)
        if (!target || !el.contains(target)) return
        const list = target.closest<HTMLElement>('.ahud-match-pop')
        if (list && list.clientHeight && list.scrollHeight > list.clientHeight &&
            x >= list.getBoundingClientRect().left + list.clientWidth) {
          scroll = { id, list, top: list.scrollTop, ratio: list.scrollHeight / list.clientHeight }
          traceHudInput('drag scroll ' + panel)
        } else if (target.closest('.ahud-grip') ||
          (target.closest('.ahud-panel-head') && !target.closest('button'))) {
          bringForward()
          beginDrag(id, x, y)
          traceHudInput('drag start ' + panel + ' ' + x + ',' + y)
        } else return
      }
      if (scroll?.id === id) {
        scroll.list.scrollTop = scroll.top + (endY - y) * scroll.ratio
        if (phase === 'end') scroll = null
      } else {
        moveDrag(id, endX, endY)
        if (phase === 'end') stopDrag(id)
      }
    })
    const onVisibility = (): void => { if (document.hidden) reset() }
    document.addEventListener('visibilitychange', onVisibility)
    const fit = (): void => place(position.current)
    const observer = new ResizeObserver(fit)
    observer.observe(ref.current!)
    window.addEventListener('resize', fit)
    return () => {
      off?.()
      observer.disconnect()
      window.removeEventListener('resize', fit)
      document.removeEventListener('visibilitychange', onVisibility)
      stopDrag()
    }
  }, [key])

  return (
    <div
      className={className + ' ahud-panel'}
      ref={ref}
      onPointerDownCapture={bringForward}
    >
      <button
        className="ahud-grip"
        type="button"
        title={label}
        aria-label={label}
        onPointerDown={(e) => {
          if (e.button !== 0 || drag.current) return
          e.currentTarget.setPointerCapture(e.pointerId)
          nativeDown.current = e.timeStamp > 1e12 ? e.timeStamp : performance.timeOrigin + e.timeStamp
          beginDrag(e.pointerId, e.clientX, e.clientY)
        }}
        onPointerMove={(e) => {
          if (!(e.buttons & 1)) return stopDrag(e.pointerId)
          moveDrag(e.pointerId, e.clientX, e.clientY)
        }}
        onLostPointerCapture={(e) => stopDrag(e.pointerId)}
        onPointerUp={(e) => stopDrag(e.pointerId)}
        onPointerCancel={(e) => stopDrag(e.pointerId)}
        onDoubleClick={() => { place(null); save() }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 1 : 10
          const { left, top } = ref.current!.getBoundingClientRect()
          const point = { left, top }
          switch (e.key) {
            case 'ArrowLeft': point.left -= step; break
            case 'ArrowRight': point.left += step; break
            case 'ArrowUp': point.top -= step; break
            case 'ArrowDown': point.top += step; break
            case 'Home': break
            default: return
          }
          e.preventDefault()
          place(e.key === 'Home' ? null : clamp(ref.current!, point))
          save()
        }}
      />
      {children}
    </div>
  )
}
