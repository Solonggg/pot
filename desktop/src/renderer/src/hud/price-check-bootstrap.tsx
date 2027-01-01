/**
 * 快捷键查价浮窗（?mode=price-check）独立引导器。
 * 无需加载全量做装/BD 数据，直接经 priceCheck.catalog() 取查价词典秒启渲染。
 * author: wangjie
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/noto-serif-sc'
import '../styles/tokens.css'
import '../styles/controls.css'
import '../styles/price-check.css'
import { PriceCheckHud } from './PriceCheckHud'

export function bootstrapPriceCheckHud(): void {
  document.documentElement.classList.add('hud-root')
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <PriceCheckHud />
    </React.StrictMode>
  )
}
