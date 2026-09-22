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
    // 做装 MDP 已放弃（2026-09-22）：真实数据的大规模求解用例会占满内存与 CPU，不再默认运行
    exclude: ['**/node_modules/**', 'test/shared/craft-solver/mdp/warstaff-real.test.ts', 'test/shared/craft-solver/mdp/explain.test.ts'],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 30000
  }
})
