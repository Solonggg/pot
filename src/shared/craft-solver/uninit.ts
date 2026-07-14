/**
 * craft-solver 未初始化守卫（叶子模块，无依赖）——打断 catalog/omens ↔ currencies 循环导入。
 * 派生常量在 initCraftCurrencies 前以 uninitProxy 占位，任何访问都抛带指引错误。
 * author: wangjie
 */

/** 未初始化错误（统一文案，指向注入入口）。 */
export function uninitError(name: string): Error {
  return new Error(
    `craft-solver 未初始化（访问 ${name}）：请先调用 initCraftCurrencies(rows)，rows 来自 game.db craft_currency 表（GameData.craftCurrencies）。`
  )
}

/** 未 init 的派生常量占位：任何属性访问/迭代都抛未初始化错误（对象/数组导出用）。 */
export function uninitProxy<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get() {
      throw uninitError(name)
    }
  })
}
