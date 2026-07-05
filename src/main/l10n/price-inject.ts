/**
 * 物价注入：通货英文名 → prices 缓存价格 → 拼进 BaseItemTypes 显示名。
 *
 * 价格来源：userData/prices-cache.json（现有结构 PricesCache，见 @shared/prices）。
 *   - currentPrice 以崇高石(Exalted)计；league.divinePrice = 1 Divine 折合多少 Exalted。
 *   - 换算 Divine：div = currentPrice / divinePrice。
 * 展示格式（doc §功能设计）：
 *   - ≥ 1 Divine：`[N.ND]`（保留 1 位小数，D=神圣石）
 *   - < 1 Divine：`[NE]`（取整崇高石，E=崇高石）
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

/** 格式化单价（以 Exalted 计）→ 展示后缀 [N.ND] 或 [NE]。 */
export function formatPrice(priceInExalted: number, divinePrice: number): string {
  if (!(priceInExalted > 0) || !(divinePrice > 0)) return ''
  const div = priceInExalted / divinePrice
  if (div >= 1) {
    // 保留 1 位小数（如 6356.0D 太长——按 doc 示例 [6356D] 用整数更合理；但 <10 时 1 位更有信息量）。
    // 采用：≥10 取整，<10 保留 1 位，统一 D 后缀。
    const shown = div >= 10 ? Math.round(div).toString() : div.toFixed(1)
    return `[${shown}D]`
  }
  // < 1 Divine：以崇高石取整展示。
  return `[${Math.round(priceInExalted)}E]`
}

/** 从缓存取全部通货条目（合并各 currency 分类；同名取价格更高者以防重复）。 */
export function currencyEntries(cache: PricesCache): PriceEntry[] {
  const out = new Map<string, PriceEntry>()
  for (const cat of cache.meta.currency) {
    const key = cacheKey('currency', cat.apiId)
    const list = cache.data[key]
    if (!list) continue
    for (const e of list) {
      const prev = out.get(e.name)
      if (!prev || e.currentPrice > prev.currentPrice) out.set(e.name, e)
    }
  }
  return [...out.values()]
}

/** 当前联盟的 divinePrice（1 Divine = N Exalted）；缺失回退 1（则 div 恒 <1 走 E 分支）。 */
export function divinePriceOf(cache: PricesCache): number {
  const lg =
    cache.meta.leagues.find((l) => l.value === cache.league) ??
    cache.meta.leagues.find((l) => l.isCurrent) ??
    cache.meta.leagues[0]
  return lg && lg.divinePrice > 0 ? lg.divinePrice : 1
}

/**
 * 生成 { 通货英文名 → 价格后缀 } 映射（仅含有效价格）。
 * 供 plan：对 BaseItemTypes 中英文名命中的行，把显示名改为 `显示名 + 后缀`。
 */
export function buildPriceSuffixMap(cache: PricesCache): Map<string, string> {
  const divine = divinePriceOf(cache)
  const map = new Map<string, string>()
  for (const e of currencyEntries(cache)) {
    const suffix = formatPrice(e.currentPrice, divine)
    if (suffix) map.set(e.name, suffix)
  }
  return map
}
