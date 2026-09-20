import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Theme } from '@astryxdesign/core/theme'
import { InternationalizationProvider } from '@astryxdesign/core/i18n'
import zhCN from '@astryxdesign/core/locales/zh-CN.json'
import { gothicDenseTheme } from './themes/gothic-dense/gothicDenseTheme'
import './foundation.css'
import Shell from './shell'

const page = new URLSearchParams(location.search).get('page') ?? 'market'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InternationalizationProvider locale="zh-CN" messages={{ 'zh-CN': zhCN }}>
      <Theme theme={gothicDenseTheme} mode="dark">
        <Shell page={page} />
      </Theme>
    </InternationalizationProvider>
  </StrictMode>
)
