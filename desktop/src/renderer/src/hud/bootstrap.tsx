/**
 * 图内开荒导航 HUD（?mode=hud）与 Layer 2 全屏小地图标注层（?mode=minimap-overlay）轻量引导器：
 * 仅加载设计 token、内嵌中文字体与 hud.css，不初始化主窗口 GameData / AppShell。
 * author: wangjie
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/noto-serif-sc'
import '../styles/tokens.css'
import './hud.css'
import { CampaignHud } from './CampaignHud'
import { MinimapOverlay } from './MinimapOverlay'

export function bootstrapHud(): void {
  document.documentElement.classList.add('hud-root')
  document.documentElement.dataset.theme = 'dark'
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <CampaignHud />
    </React.StrictMode>
  )
}

export function bootstrapMinimapOverlay(): void {
  document.documentElement.classList.add('hud-root', 'overlay-root')
  document.documentElement.dataset.theme = 'dark'
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <MinimapOverlay />
    </React.StrictMode>
  )
}
