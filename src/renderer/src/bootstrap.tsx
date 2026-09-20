/**
 * 渲染挂载（引导序第二段）：仅在 GameData 就绪并 initGameData 后被动态 import，
 * 保证 App / RegexQuickRoot 及其 import 链（store.ts 顶层 LATEST_LEAGUE 等）在数据就绪后才求值。
 * author: wangjie
 */
import React, { useEffect, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { initGameData } from './modifier/init'
// Noto Serif SC 可变字体：为 --font-display 提供内嵌 CJK 衬线字形（官网对 CJK styled 文本用
// Noto Serif JP 同族做法）。101 个按 unicode-range 切片的 woff2，Chromium 按需加载，
// file:// 下同样生效；主窗口与正则速取浮层均经由 bootstrap 挂载，故此一处 import 两窗口通吃。
import '@fontsource-variable/noto-serif-sc'
import App from './App'
import { useAppStore } from './store'
import { RegexQuickRoot } from './RegexQuickRoot'
import './styles/tokens.css'
import './styles/poe2-ui.css'
import './styles/shell.css'

/**
 * 数据代根组件：datasync 换库后重拉全量 GameData → initGameData → key 重挂载整树。
 * modifier/craftClassByCode 等是模块级可变导出，已挂载组件的 useMemo(..., []) 会锁死旧引用，
 * 重挂载是让全部视图一致读到新库数据（无需重启）的最小正确做法；同步为用户显式触发的低频事件，
 * 重挂载成本可接受（视图选择等持久状态在 zustand store / main 设置里，不随组件树丢失）。
 */
function Root({ mode }: { mode: 'app' | 'regexQuick' }): JSX.Element {
  const [dataEpoch, setDataEpoch] = useState(0)
  useEffect(
    () =>
      window.pot.datasync.onChanged(() => {
        void window.pot.gameData().then((data) => {
          initGameData(data)
          // 联盟域同步可能换掉整份联盟清单：主窗口在重挂载前校正选中联盟，
          // 避免下拉落到已不存在的赛季（正则速取浮层不持有联盟选择，跳过）
          if (mode === 'app') useAppStore.getState().reconcileLeagues()
          setDataEpoch((n) => n + 1)
        })
      }),
    [mode]
  )
  if (mode === 'regexQuick') return <RegexQuickRoot key={dataEpoch} />
  return <App key={dataEpoch} />
}

export function bootstrap(): void {
  // ?quick=regex → 正则速取浮层；否则主应用
  const params = new URLSearchParams(window.location.search)
  const mode = params.get('quick') === 'regex' ? 'regexQuick' : 'app'
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <Root mode={mode} />
    </React.StrictMode>
  )
}
