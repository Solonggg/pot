/**
 * Vitest 全局 setup：每个测试文件跑测试前，从 resources/game.db 注入 craft_currency 到 craft-solver。
 * solver（catalog/omens 派生常量）现依赖 initCraftCurrencies，众多 solver 测试直接 import 常量而无 beforeAll，
 * 故在此统一注入（复用 helpers/game-data 的 memoize，一文件一次读库）。
 * author: wangjie
 */
import { beforeAll } from 'vitest'
import { initCraftCurrencies } from '@shared/craft-solver'
import { getGameData } from './helpers/game-data'

beforeAll(async () => {
  initCraftCurrencies((await getGameData()).craftCurrencies)
})
