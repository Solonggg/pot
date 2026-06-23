import { defineConfig } from 'vite'
import { resolve } from 'path'

// 预加载脚本：输出 .vite/build/preload.js
export default defineConfig({
  resolve: {
    alias: { '@shared': resolve(__dirname, 'src/shared') }
  },
  build: {
    rollupOptions: {
      output: { entryFileNames: 'preload.js' }
    }
  }
})
