/**
 * 渲染引导序（游戏数据 SQLite 化 · 设计 §5.3）：
 * await window.pot.gameData() → initGameData(data) → 动态 import bootstrap 再挂载。
 * App/store 顶层消费 modifier.leagues 的时序由「数据就绪后才 import 挂载模块」保证。
 * IPC 失败渲染可见错误文案而非白屏。
 * author: wangjie
 */
import { initGameData } from './modifier/init'

async function main(): Promise<void> {
  // 图内开荒导航置顶浮窗（?mode=hud）与实操做装置顶浮窗（?mode=craft-hud）
  const mode = new URLSearchParams(window.location.search).get('mode')
  if (mode === 'hud') {
    const { bootstrapHud } = await import('./hud/bootstrap')
    bootstrapHud()
    return
  }
  if (mode === 'craft-hud') {
    const { bootstrapCraftHud } = await import('./hud/craft-bootstrap')
    await bootstrapCraftHud()
    return
  }
  if (mode === 'atlas-hud') {
    const { bootstrapAtlasHud } = await import('./hud/atlas-bootstrap')
    bootstrapAtlasHud()
    return
  }
  if (mode === 'price-check') {
    const { bootstrapPriceCheckHud } = await import('./hud/price-check-bootstrap')
    bootstrapPriceCheckHud()
    return
  }
  try {
    const data = await window.pot.gameData()
    initGameData(data)
    const { bootstrap } = await import('./bootstrap')
    bootstrap()
  } catch (err) {
    console.error('[renderer] 游戏数据加载失败：', err)
    const root = document.getElementById('root')
    if (root) {
      root.innerHTML =
        '<div style="display:flex;align-items:center;justify-content:center;height:100vh;color:#e6d9c2;font-size:14px;text-align:center;padding:24px;-webkit-app-region:drag">' +
        '游戏数据加载失败，请重启应用。若持续出现，请检查 shared/data/game.db 是否完整。' +
        '</div>'
    }
  }
}

void main()
