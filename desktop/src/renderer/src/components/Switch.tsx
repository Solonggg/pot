/**
 * 金色纪律开关滑块（替代复选框）：轨道/滑块取 tokens.css 金色系 token，无饱和红绿蓝。
 * 语义按钮 role="switch"，键盘可达；受控由 checked/onChange 驱动。
 * 全应用布尔选项统一用本组件（设置页 / 汉化页 / 特效页），样式见 controls.css。
 * author: wangjie
 */
export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled
}: {
  checked: boolean
  onChange(next: boolean): void
  label: string
  hint?: string
  disabled?: boolean
}): JSX.Element {
  return (
    <div className="switch-row">
      <span className="switch-text">
        <strong>{label}</strong>
        {hint && <span>{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={`switch${checked ? ' on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-thumb" />
      </button>
    </div>
  )
}
