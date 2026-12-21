/**
 * 实操做装 HUD（?mode=craft-hud）独立引导器：
 * 加载 gameData（用于精准 T 阶词缀匹配与 42 套 BD 歪货雷达）后渲染透明置顶 CraftHud。
 * author: wangjie
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/noto-serif-sc'
import '../styles/tokens.css'
import '../styles/craftsim.css'
import './hud.css'
import { initGameData } from '../modifier/init'
import { CraftHud } from './CraftHud'

export async function bootstrapCraftHud(): Promise<void> {
  document.documentElement.classList.add('hud-root')
  document.documentElement.dataset.theme = 'dark'
  try {
    const data = await window.pot.gameData()
    initGameData(data)
  } catch {
    /* 兜底允许无词库纯展示 */
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <CraftHud />
    </React.StrictMode>
  )
}
