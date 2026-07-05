/**
 * 异界策略 → 官方市场搜索 payload 构造（跳市场联动）。
 * 词缀 stat 条件（statId 为 null 的跳过）+ 物品类别（对应石板/圣物基底），产出 SearchPayload。
 * 纯函数、无 I/O，供 store.applyPrefill 与单测共用。参照 parser/to-query.buildItemQuery 的 payload 形状。
 * author: wangjie
 */
import type { SearchPayload } from './trade'

export interface AtlasQueryAffix {
  statId: string | null
  en: string
}

export interface AtlasQueryResult {
  payload: SearchPayload
  /** 进入查询的词缀数（statId 非空） */
  matched: number
  /** 因 statId 为 null 跳过的词缀原文（UI 标「未联动」） */
  skipped: string[]
}

/**
 * 构造市场搜索 payload：
 * - stats：statId 非空的词缀转 { id, value:{}, disabled:false }（异界词缀不设数值下限，含即命中）
 * - type：baseType 存在则按物品类别精确查（如 "Breach Precursor Tablet"）
 * statId 为 null 的词缀记入 skipped（不进查询）。
 */
export function buildAtlasQuery(affixes: AtlasQueryAffix[], baseType?: string): AtlasQueryResult {
  const filters: Record<string, unknown>[] = []
  const skipped: string[] = []
  for (const a of affixes) {
    if (a.statId) filters.push({ id: a.statId, value: {}, disabled: false })
    else skipped.push(a.en)
  }
  const query: Record<string, unknown> = {
    status: { option: 'online' },
    stats: [{ type: 'and', filters }]
  }
  // 圣物基底名多样（Seal/Amphora/Vase…），泛称 "Relic" 不作精确 type 限制，交由词缀过滤
  if (baseType && baseType !== 'Relic') query['type'] = baseType

  return {
    payload: { query, sort: { price: 'asc' } },
    matched: filters.length,
    skipped
  }
}
