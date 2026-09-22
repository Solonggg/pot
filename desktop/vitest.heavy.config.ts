/** 重型测试集（test/heavy，分钟级全量对拍）：默认集用 vitest.config.ts 排除，这里单独跑 */
import { defineConfig } from 'vitest/config'
import { resolve } from 'path'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@main': resolve(__dirname, 'src/main'),
      '@': resolve(__dirname, 'src/renderer/src')
    }
  },
  test: {
    include: ['test/heavy/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 600000
  }
})
