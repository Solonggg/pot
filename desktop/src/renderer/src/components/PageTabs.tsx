/**
 * 页面第一层页签（同异界策略）：底光页签，可带 22px 游戏图标；
 * children 放在同一行右侧（搜索框、同步按钮、统计等），省出单独的工具栏行。
 * author: wangjie
 */
import type { ReactNode } from 'react'
import { fxAssetSrc } from '../lib/icon'

export interface PageTab<K extends string> {
  key: K
  label: string
  /** shared/assets 下的图标相对路径，如 item-icons/endgamemap1.webp。 */
  icon?: string
}

export function PageTabs<K extends string>({
  tabs,
  value,
  onChange,
  ariaLabel,
  children
}: {
  tabs: PageTab<NoInfer<K>>[]
  value: K | null
  onChange(key: NoInfer<K>): void
  ariaLabel: string
  children?: ReactNode
}): JSX.Element {
  return (
    <div className="tabs page-tabs" role="tablist" aria-label={ariaLabel}>
      {tabs.map((x) => (
        <button
          key={x.key}
          type="button"
          role="tab"
          className={`tab-icon${value === x.key ? ' active' : ''}`}
          aria-selected={value === x.key}
          data-tab={x.key}
          onClick={() => onChange(x.key)}
        >
          {x.icon && <img src={fxAssetSrc(x.icon)} alt="" width={22} height={22} />}
          {x.label}
        </button>
      ))}
      {children && <div className="page-tabs-extra">{children}</div>}
    </div>
  )
}
