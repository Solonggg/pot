import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { OverlayRoot } from './OverlayRoot'
import './styles/tokens.css'
import './styles/shell.css'
import './styles/results.css'
import './styles/market.css'
import './styles/overlay.css'

// ?overlay=1 → Overlay 浮层窗口入口；否则主应用
const isOverlay = new URLSearchParams(window.location.search).get('overlay') === '1'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{isOverlay ? <OverlayRoot /> : <App />}</React.StrictMode>
)
