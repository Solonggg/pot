/**
 * 图内开荒导航 HUD 轻量引导器（?mode=hud）：
 * 仅加载设计 token、内嵌中文字体与 hud.css，不初始化主窗口 GameData / AppShell。
 * author: wangjie
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/noto-serif-sc'
import '../styles/tokens.css'
import './hud.css'
import { CampaignHud } from './CampaignHud'

export function bootstrapHud(): void {
  document.documentElement.classList.add('hud-root')
  document.documentElement.dataset.theme = 'dark'
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <CampaignHud />
    </React.StrictMode>
  )
}
