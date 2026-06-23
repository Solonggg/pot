import { defineConfig } from 'vite'
import { resolve } from 'path'

// 主进程：输出 .vite/build/main.js（固定文件名，避免与 preload 的 index 撞名）
export default defineConfig({
  resolve: {
    alias: { '@shared': resolve(__dirname, 'src/shared') }
  },
  build: {
    rollupOptions: {
      output: { entryFileNames: 'main.js' }
    }
  }
})
