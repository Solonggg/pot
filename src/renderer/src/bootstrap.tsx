/**
 * 渲染挂载（引导序第二段）：仅在 GameData 就绪并 initGameData 后被动态 import，
 * 保证 App / OverlayRoot 及其 import 链（store.ts 顶层 LATEST_LEAGUE 等）在数据就绪后才求值。
 * author: wangjie
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { OverlayRoot } from './OverlayRoot'
import './styles/tokens.css'
import './styles/shell.css'
import './styles/results.css'
import './styles/market.css'
import './styles/overlay.css'

export function bootstrap(): void {
  // ?overlay=1 → Overlay 浮层窗口入口；否则主应用
  const isOverlay = new URLSearchParams(window.location.search).get('overlay') === '1'
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>{isOverlay ? <OverlayRoot /> : <App />}</React.StrictMode>
  )
}
