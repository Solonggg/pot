import { useEffect, useRef, useState } from 'react'

export interface SelectOption {
  value: string
  label: string
}

/**
 * 自绘下拉框：原生 select 的弹出菜单是系统菜单（macOS 上 option 样式完全不生效），
 * 全应用统一用此组件。视觉沿用词缀建议浮层（.suggestions）的语言，样式见 tokens.css 的 .ui-select 段。
 */
export function Select({
  value,
  options,
  onChange,
  className,
  ariaLabel,
  style,
  disabled,
}: {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  className?: string
  ariaLabel?: string
  style?: React.CSSProperties
  disabled?: boolean
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const current = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    const onDocDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [open])

  useEffect(() => {
    if (open) setActive(options.findIndex((o) => o.value === value))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open && active >= 0)
      listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const commit = (idx: number): void => {
    const o = options[idx]
    if (o) onChange(o.value)
    setOpen(false)
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (!open) {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault()
        setOpen(true)
      }
      return
    }
    if (e.key === 'Escape' || e.key === 'Tab') setOpen(false)
    else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(options.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      commit(active)
    }
  }

  return (
    <div ref={rootRef} className={`ui-select${className ? ` ${className}` : ''}`} style={style}>
      <button
        type="button"
        className="ui-select-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open && !disabled}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((o) => !o)
        }}
        onKeyDown={(e) => {
          if (!disabled) onKeyDown(e)
        }}
      >
        <span className="ui-select-label">{current?.label ?? ''}</span>
        {/* 明确的下拉视觉：真实 DOM caret（CSS 三角），与文本输入框区分 */}
        <span className="ui-select-caret" aria-hidden="true" data-open={open || undefined} />
      </button>
      {open && !disabled && (
        <ul ref={listRef} role="listbox" className="ui-select-pop">
          {options.map((o, i) => (
            <li
              key={o.value || `__empty_${i}`}
              role="option"
              aria-selected={o.value === value}
              data-active={i === active || undefined}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                commit(i)
              }}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
