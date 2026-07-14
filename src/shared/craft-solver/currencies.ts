/**
 * 做装通货机制参数注入点（game.db craft_currency 表 → solver 运行时唯一数据源）。
 * catalog（崇高/混沌缩池、遗骨变体）与 omens（定向预兆）的派生常量由 initCraftCurrencies 一次算出；
 * 未 init 就访问派生常量/getter → 抛带指引的明确错误（防静默用空数据求解）。
 *
 * 注入时机：main 无 solver 调用（不 init）；renderer 引导序 initGameData 一次；
 * mdp.worker 每次求解前用 Request.rows 一次（worker 无状态残留）。
 * author: wangjie
 */
import type { CraftCurrencyRow } from '@shared/gamedb/types'
import { initCatalog } from './catalog'
import { initOmens } from './omens'
import { uninitError } from './uninit'

let store: CraftCurrencyRow[] | null = null

/** 注入 craft_currency 全部行并重算 catalog/omens 派生常量（幂等，可重复 init）。 */
export function initCraftCurrencies(rows: CraftCurrencyRow[]): void {
  store = rows
  initCatalog(rows)
  initOmens(rows)
}

/** 取已注入行；未 init 抛带指引错误（worker 投递 rows / renderer 引导注入用）。 */
export function craftCurrencyRows(): CraftCurrencyRow[] {
  if (!store) throw uninitError('craftCurrencyRows')
  return store
}
