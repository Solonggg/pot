/**
 * 物价注入：物品英文名 → prices 缓存价格 → 拼进游戏表显示名。
 *   - 通货（kind='currency'）→ BaseItemTypes.Name；
 *   - 暗金（kind='unique'）→ Words.Text（暗金显示名所在表，2026-07-18 真实数据探针校准）。
 *
 * 价格来源：userData/prices-cache.json（现有结构 PricesCache，见 @shared/prices）。
 *   - currentPrice 以崇高石(Exalted)计；league.divinePrice = 1 Divine 折合多少 Exalted。
 *   - 换算 Divine：div = currentPrice / divinePrice。
 * 展示格式（2026-07-18 用户确认去掉方括号，直接显示裸价格）：
 *   - ≥ 1 Divine：`N.ND`（≥10 取整，<10 保留 1 位小数，D=神圣石）
 *   - < 1 Divine：`NE`（取整崇高石，E=崇高石）
 *
 * 覆盖范围：prices 缓存里 kind='currency' 的全部条目，其 en 名与 BaseItemTypes 的英文名匹配。
 * 产出 = { baseItemEnName → 追加了 [价格] 的新显示名 } 供 plan 生成替换。
 *
 * 注意：注入落在 BaseItemTypes 的**当前显示文本**上（繁中原文或简中转换后文本，由 plan 决定
 * 传入哪一份），即在其后追加 [价格] 后缀，不改原名主体。
 *
 * author: wangjie
 */
import type { PriceEntry, PricesCache } from '@shared/prices'
import { cacheKey } from '@shared/prices'

/** 格式化单价（以 Exalted 计）→ 展示后缀 N.ND 或 NE（裸价格，无包裹符号）。 */
export function formatPrice(priceInExalted: number, divinePrice: number): string {
  if (!(priceInExalted > 0) || !(divinePrice > 0)) return ''
  const div = priceInExalted / divinePrice
  if (div >= 1) {
    // ≥10 取整（6356.0D 太长），<10 保留 1 位小数更有信息量，统一 D 后缀。
    const shown = div >= 10 ? Math.round(div).toString() : div.toFixed(1)
    return `${shown}D`
  }
  // < 1 Divine：以崇高石取整展示；不足 0.5 崇高不注入 "0E"
  const ex = Math.round(priceInExalted)
  return ex > 0 ? `${ex}E` : ''
}

/** 是否为符文锻造/师匠特殊变体底材（poe.ninja 会与常规底材拆行报价）。 */
const RUNE_VARIANT_BASE_RE = /^Rune(?:forged|mastered)\s+/i

/** 从缓存取某 kind 的全部条目（合并 meta 注册分类与 data 中同前缀全部键）。
 *  - 同名多变体时取价格更高者（如 Grand Spectrum 蓝/红/绿珠宝取最高价，避免误卖高价变体）；
 *  - 暗金同名同时存在常规底材与 Runeforged/Runemastered 特殊底材时，优先取常规底材报价，
 *    避免因极少数 Runemastered 高价单导致普通同名暗金在 Words.Text 中被误标高价。 */
function entriesOf(cache: PricesCache, kind: 'currency' | 'unique'): PriceEntry[] {
  const byName = new Map<string, PriceEntry[]>()
  const visitedKeys = new Set<string>()
  const consume = (key: string): void => {
    if (visitedKeys.has(key)) return
    visitedKeys.add(key)
    const list = cache.data[key]
    if (!list) return
    for (const e of list) {
      let arr = byName.get(e.name)
      if (!arr) {
        arr = []
        byName.set(e.name, arr)
      }
      arr.push(e)
    }
  }
  for (const cat of cache.meta[kind]) consume(cacheKey(kind, cat.apiId))
  const prefix = `${kind}|`
  for (const key of Object.keys(cache.data)) {
    if (key.startsWith(prefix)) consume(key)
  }
  const out: PriceEntry[] = []
  for (const group of byName.values()) {
    let candidates = group
    if (kind === 'unique' && group.length > 1) {
      const standard = group.filter((e) => !RUNE_VARIANT_BASE_RE.test(e.baseType ?? ''))
      if (standard.length > 0) candidates = standard
    }
    let best = candidates[0]
    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i].currentPrice > best.currentPrice) best = candidates[i]
    }
    out.push(best)
  }
  return out
}

/** 从缓存取全部通货条目（合并各 currency 分类；同名取价格更高者以防重复）。 */
export function currencyEntries(cache: PricesCache): PriceEntry[] {
  return entriesOf(cache, 'currency')
}

/** 从缓存取全部暗金条目（合并各 unique 分类；同名取价格更高者）。 */
export function uniqueEntries(cache: PricesCache): PriceEntry[] {
  return entriesOf(cache, 'unique')
}

/** 当前联盟的 divinePrice（1 Divine = N Exalted）；缺失返回 0（formatPrice 跳过注入，避免误把崇高标成神圣）。 */
export function divinePriceOf(cache: PricesCache): number {
  const lg =
    cache.meta.leagues.find((l) => l.value === cache.league) ??
    cache.meta.leagues.find((l) => l.isCurrent) ??
    cache.meta.leagues[0]
  return lg && lg.divinePrice > 0 ? lg.divinePrice : 0
}

function toSuffixMap(cache: PricesCache, entries: PriceEntry[]): Map<string, string> {
  const divine = divinePriceOf(cache)
  const map = new Map<string, string>()
  for (const e of entries) {
    const suffix = formatPrice(e.currentPrice, divine)
    if (suffix) map.set(e.name, suffix)
  }
  return map
}

/**
 * 生成 { 通货英文名 → 价格后缀 } 映射（仅含有效价格）。
 * 供 plan：对 BaseItemTypes 中英文名命中的行，把显示名改为 `显示名 + 后缀`。
 */
export function buildPriceSuffixMap(cache: PricesCache): Map<string, string> {
  return toSuffixMap(cache, currencyEntries(cache))
}

/**
 * 生成 { 暗金英文名 → 价格后缀 } 映射（仅含有效价格）。
 * 供 plan：对 Words 中英文名命中的行，把显示名改为 `显示名 + 后缀`。
 */
export function buildUniquePriceSuffixMap(cache: PricesCache): Map<string, string> {
  return toSuffixMap(cache, uniqueEntries(cache))
}
