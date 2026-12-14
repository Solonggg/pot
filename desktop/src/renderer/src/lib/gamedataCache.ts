/**
 * 渲染层游戏数据模块级缓存：对 fxSkills / fxGemDetails 两个跨进程 IPC 结果做 promise 记忆化。
 * FxView / SkillsView 在 App 里条件渲染，切页即卸载重挂，原本每次挂载都重发 IPC——尤其
 * fxGemDetails 约 3.6MB（963 宝石 tooltip），每挂一次就跨进程结构化克隆一遍。此处以模块级
 * 单例缓存 promise 与已解析值：首挂发一次、后续复用；peek* 供 useState 初始化同步取已解析值，
 * 命中时首帧即完整网格，消除空白首帧。
 * 失效：数据同步换库后 main 广播 datasyncChanged，本模块懒订阅（首次使用时注册一次，勿在模块
 * 顶层执行——测试/非 Electron 环境 window.pot 不存在会报错），任意域变更即清空两项缓存，下次
 * 挂载/拉取自动取新库数据。
 * author: wangjie
 */
import type {
  CurrencyDetails,
  FxSkillEntry,
  FxGemDetails,
  ItemDetails,
  UniqueDetails,
  UniqueEntries
} from '@shared/gamefiles'
import type { FilterCatalogItem } from '@shared/filter/model'

/** 记忆化单元：get 复用 promise、peek 同步取已解析值、invalidate 清空。 */
interface Memoized<T> {
  get(): Promise<T>
  peek(): T | null
  invalidate(): void
}

/**
 * 记忆化工厂（不依赖 window，便于纯逻辑单测）：给定 fetcher，首次 get 发一次并缓存 promise
 * 与解析值，后续 get 复用同一 promise；promise reject 时清掉记忆化（下次 get 重试），错误继续
 * 向上抛出（由调用方既有 catch 语义处理）。通过 epoch 守卫避免在途请求完成覆盖 invalidate 后的新缓存。
 */
export function createMemoized<T>(fetcher: () => Promise<T>): Memoized<T> {
  let promise: Promise<T> | null = null
  let value: T | null = null
  let epoch = 0
  return {
    get() {
      if (promise) return promise
      const cur = epoch
      const p = fetcher().then(
        (v) => {
          if (epoch === cur) value = v
          return v
        },
        (err) => {
          // 失败清掉记忆化，下次 get 重试；错误继续抛给调用方（视图既有 catch 处理）。
          if (epoch === cur) promise = null
          throw err
        }
      )
      promise = p
      return p
    },
    peek() {
      return value
    },
    invalidate() {
      epoch++
      promise = null
      value = null
    }
  }
}

const fxSkillsMemo = createMemoized<FxSkillEntry[]>(() => window.pot.gamefiles.fxSkills())
const fxGemDetailsMemo = createMemoized<FxGemDetails>(() => window.pot.gamefiles.fxGemDetails())
const itemDetailsMemo = createMemoized<ItemDetails>(() => window.pot.gamefiles.itemDetails())
const uniqueEntriesMemo = createMemoized<UniqueEntries>(() => window.pot.gamefiles.uniqueDetails())
const pricesCurrencyDetailsMemo = createMemoized<CurrencyDetails>(() => window.pot.prices.currencyDetails())
const pricesUniqueDetailsMemo = createMemoized<UniqueDetails>(() => window.pot.prices.uniqueDetails())
const filterCatalogMemo = createMemoized<FilterCatalogItem[]>(() => window.pot.filter.catalog())

const ALL_MEMOS: Memoized<unknown>[] = [
  fxSkillsMemo,
  fxGemDetailsMemo,
  itemDetailsMemo,
  uniqueEntriesMemo,
  pricesCurrencyDetailsMemo,
  pricesUniqueDetailsMemo,
  filterCatalogMemo
]

// 数据同步失效订阅只注册一次（懒注册，守卫 window.pot 存在，避免测试/非 Electron 环境报错）。
let datasyncBound = false
function ensureDatasyncInvalidation(): void {
  if (datasyncBound) return
  if (typeof window === 'undefined' || !window.pot?.datasync?.onChanged) return
  datasyncBound = true
  // 任意域换库即清空全部渲染层游戏数据缓存，下次挂载/拉取自动取新库数据（订阅存活至进程退出，无需退订）。
  window.pot.datasync.onChanged(() => {
    for (const m of ALL_MEMOS) m.invalidate()
  })
}

/** 取技能特效表：首调发 IPC，后续复用记忆化结果。 */
export function getFxSkills(): Promise<FxSkillEntry[]> {
  ensureDatasyncInvalidation()
  return fxSkillsMemo.get()
}

/** 取宝石详情表：首调发 IPC，后续复用记忆化结果。 */
export function getFxGemDetails(): Promise<FxGemDetails> {
  ensureDatasyncInvalidation()
  return fxGemDetailsMemo.get()
}

/** 同步取已解析的技能特效表（供 useState 初始化，未就绪返回 null）。 */
export function peekFxSkills(): FxSkillEntry[] | null {
  return fxSkillsMemo.peek()
}

/** 同步取已解析的宝石详情表（供 useState 初始化，未就绪返回 null）。 */
export function peekFxGemDetails(): FxGemDetails | null {
  return fxGemDetailsMemo.peek()
}

export function getItemDetails(): Promise<ItemDetails> {
  ensureDatasyncInvalidation()
  return itemDetailsMemo.get()
}
export function peekItemDetails(): ItemDetails | null {
  return itemDetailsMemo.peek()
}

export function getUniqueEntries(): Promise<UniqueEntries> {
  ensureDatasyncInvalidation()
  return uniqueEntriesMemo.get()
}
export function peekUniqueEntries(): UniqueEntries | null {
  return uniqueEntriesMemo.peek()
}

export function getPricesCurrencyDetails(): Promise<CurrencyDetails> {
  ensureDatasyncInvalidation()
  return pricesCurrencyDetailsMemo.get()
}
export function peekPricesCurrencyDetails(): CurrencyDetails | null {
  return pricesCurrencyDetailsMemo.peek()
}

export function getPricesUniqueDetails(): Promise<UniqueDetails> {
  ensureDatasyncInvalidation()
  return pricesUniqueDetailsMemo.get()
}
export function peekPricesUniqueDetails(): UniqueDetails | null {
  return pricesUniqueDetailsMemo.peek()
}

export function getFilterCatalog(): Promise<FilterCatalogItem[]> {
  ensureDatasyncInvalidation()
  return filterCatalogMemo.get()
}
export function peekFilterCatalog(): FilterCatalogItem[] | null {
  return filterCatalogMemo.peek()
}

/** 手动清空全部渲染层游戏数据缓存（供单测隔离与同步后显式重置）。 */
export function invalidateGameDataCache(): void {
  for (const m of ALL_MEMOS) m.invalidate()
}
