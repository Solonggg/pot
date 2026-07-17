/**
 * 石板（Precursor Tablet）筛选正则：类型 + 剩余次数 → 游戏搜索片段内容（未加引号，视图统一 quote）。
 * 类型缩写与次数 token 移植自 poe2.re TabletResult.ts（0.5 已验证）：
 * 类型匹配物品名行（rra/tual/liri/eac/byss/empl/eer + 本地补 xped），次数匹配 "N us(es remaining)"。
 * 词缀部分统一走条件组（groups.ts）。纯函数、零依赖。
 * author: wangjie
 */

/** 石板结构化条件 */
export interface TabletFilters {
  /** 类型（item_class code 多选=OR；空/全选=不筛） */
  types?: string[]
  /** 剩余使用次数 ≥N（1-18） */
  usesRemaining?: number
}

/** item_class code → 物品名行缩写（poe2.re 验证片段；Expedition 竞品缺失，按同法取最短区分段） */
export const TABLET_TYPE_ABBR: Record<string, string> = {
  'Irradiated Tablet': 'rra',
  'Ritual Tablet': 'tual',
  'Delirium Tablet': 'liri',
  'Breach Tablet': 'eac',
  'Abyss Tablet': 'byss',
  'Temple Tablet': 'empl',
  'Overseer Tablet': 'eer',
  'Expedition Tablet': 'xped'
}

/** 类型片段：单选 `rra` / 多选 `(rra|tual)`；空或全选（8 类）=不筛 */
export function tabletTypeToken(types: string[] | undefined): string | null {
  if (!types || types.length === 0) return null
  const abbrs = types.map((t) => TABLET_TYPE_ABBR[t]).filter((a): a is string => !!a)
  if (abbrs.length === 0 || abbrs.length >= Object.keys(TABLET_TYPE_ABBR).length) return null
  return abbrs.length === 1 ? abbrs[0] : `(${abbrs.join('|')})`
}

/** 剩余次数 ≥N 片段：`(N-9|1[0-8]) us`（上限 18，poe2.re 格式，比通用 numberGte 更紧） */
export function usesToken(n: number | undefined): string | null {
  if (n == null || n < 1 || n > 18) return null
  if (n < 10) return `(${n === 9 ? '9' : `[${n}-9]`}|1[0-8]) us`
  return n === 18 ? '18 us' : `1[${n % 10}-8] us`
}

/** 编译石板结构化条件为片段内容数组（不含词缀条件组） */
export function buildTabletRegex(f: TabletFilters): string[] {
  return [tabletTypeToken(f.types), usesToken(f.usesRemaining)].filter((s): s is string => s !== null)
}
