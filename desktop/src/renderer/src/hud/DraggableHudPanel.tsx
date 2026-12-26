import { useLayoutEffect, useRef, type ReactNode } from 'react'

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

/** 只移动卡片。整个透明窗口仍与游戏对齐，拖动期间捕获指针，松手后恢复穿透。 */
export function DraggableHudPanel({ panel, className, label, children }: PanelProps): JSX.Element {
  const key = 'pot.atlas.hud.' + panel
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const position = useRef<Position | null>(null)
  const interactive = (active: boolean): void => window.pot?.atlasNav?.setInteractive(active || panel === 'full')
  const place = (point: Position | null): void => {
    const el = ref.current
    if (!el) return
    position.current = point
    if (!point) {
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
  const save = (): void => {
    try {
      if (position.current) localStorage.setItem(key, JSON.stringify(position.current))
      else localStorage.removeItem(key)
    } catch { /* 本次会话仍可移动 */ }
  }
  useLayoutEffect(() => {
    place(loadPosition(key))
    const fit = (): void => place(position.current)
    const observer = new ResizeObserver(fit)
    observer.observe(ref.current!)
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
      drag.current = null
    }
  }, [key])

  return (
    <div
      className={className + ' ahud-panel'}
      ref={ref}
      onPointerDownCapture={(e) => {
        const parent = e.currentTarget.parentElement
        parent?.querySelector('.ahud-front')?.classList.remove('ahud-front')
        e.currentTarget.classList.add('ahud-front')
      }}
      onMouseEnter={() => interactive(true)}
      onMouseLeave={() => { if (!drag.current) interactive(false) }}
    >
      <button
        className="ahud-grip"
        type="button"
        title={label}
        aria-label={label}
        onPointerDown={(e) => {
          if (e.button !== 0 || drag.current) return
          const { left, top } = ref.current!.getBoundingClientRect()
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { id: e.pointerId, x: e.clientX - left, y: e.clientY - top }
          interactive(true)
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (d?.id !== e.pointerId) return
          place(clamp(ref.current!, { left: e.clientX - d.x, top: e.clientY - d.y }))
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.id !== e.pointerId) return
          drag.current = null
          save()
          interactive(!!document.elementFromPoint(e.clientX, e.clientY)?.closest('.ahud-panel,.ahud-fs-backdrop'))
        }}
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
