import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import stylex from '@stylexjs/unplugin'

// StyleX 插件必须排在 React 前，官方模板里的 stylex.create() 样式才会被编译
export default defineConfig({
  plugins: [stylex.vite(), react(), tailwindcss()],
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
})
