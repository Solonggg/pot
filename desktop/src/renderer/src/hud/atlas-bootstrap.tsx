/**
 * 游戏内异界导航透明置顶 HUD（?mode=atlas-hud）轻量引导器。
 * author: wangjie
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/noto-serif-sc'
import '../styles/tokens.css'
import './atlas-hud.css'
import { AtlasHud } from './AtlasHud'

export function bootstrapAtlasHud(): void {
  document.documentElement.classList.add('hud-root')
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <AtlasHud />
    </React.StrictMode>
  )
}
