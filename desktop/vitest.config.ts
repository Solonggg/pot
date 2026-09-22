import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@main': resolve(__dirname, 'src/main'),
      '@': resolve(__dirname, 'src/renderer/src')
    }
  },
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    // 重型用例（分钟级全量对拍）不进默认集，用 npm run test:heavy 单跑
    exclude: ['node_modules/**', 'test/heavy/**'],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 30000
  }
})
