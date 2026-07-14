/**
 * 物品名三语检索：传奇名（query.name）与基底/宝石（query.type）输入建议 + 发送前中文→英文转换
 * 数据来自 modifier.json items（官方 EN 列表 × poe2db 官方简中/繁中词典，G2 管线产出）
 * author: wangjie
 */
import type { DisplayLang } from './match'
import { normalizeForMatch } from './match'

export interface ItemRow {
  category: string
  typeEn: string
  nameEn: string | null
  typeTw: string | null
  typeCn: string | null
  nameTw: string | null
  nameCn: string | null
  unique: boolean
}

export interface ItemSuggestion {
  /** 该建议对应官方查询的哪个字段：name=传奇名 / type=基底类型 */
  field: 'name' | 'type'
  /** 发送给官方接口的英文值 */
  en: string
  /** 当前语言显示文本 */
  display: string
  /** 传奇附带的基底英文（建议浮层补充展示） */
  base: string | null
  category: string
}

/** modifier.json 紧凑数组 → ItemRow */
export function parseItemRows(raw: (string | number | null)[][]): ItemRow[] {
  return raw.map((r) => ({
    category: r[0] as string,
    typeEn: r[1] as string,
    nameEn: (r[2] as string) ?? null,
    typeTw: (r[3] as string) ?? null,
    typeCn: (r[4] as string) ?? null,
    nameTw: (r[5] as string) ?? null,
    nameCn: (r[6] as string) ?? null,
    unique: r[7] === 1
  }))
}

interface Indexed {
  row: ItemRow
  field: 'name' | 'type'
  en: string
  /** 预归一化的 [cn, tw, en] 匹配文本 */
  texts: [string | null, string | null, string]
}

const indexCache = new WeakMap<ItemRow[], Indexed[]>()

function getIndex(rows: ItemRow[]): Indexed[] {
  let idx = indexCache.get(rows)
  if (idx) return idx
  idx = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (row.nameEn) {
      if (!seen.has(`n:${row.nameEn}`)) {
        seen.add(`n:${row.nameEn}`)
        idx.push({
          row,
          field: 'name',
          en: row.nameEn,
          texts: [
            row.nameCn ? normalizeForMatch(row.nameCn) : null,
            row.nameTw ? normalizeForMatch(row.nameTw) : null,
            normalizeForMatch(row.nameEn)
          ]
        })
      }
    } else if (!seen.has(`t:${row.typeEn}`)) {
      seen.add(`t:${row.typeEn}`)
      idx.push({
        row,
        field: 'type',
        en: row.typeEn,
        texts: [
          row.typeCn ? normalizeForMatch(row.typeCn) : null,
          row.typeTw ? normalizeForMatch(row.typeTw) : null,
          normalizeForMatch(row.typeEn)
        ]
      })
    }
  }
  indexCache.set(rows, idx)
  return idx
}

function display(e: Indexed, lang: DisplayLang): string {
  const { row } = e
  const cn = e.field === 'name' ? row.nameCn : row.typeCn
  const tw = e.field === 'name' ? row.nameTw : row.typeTw
  if (lang === 'cn' && cn) return cn
  if (lang === 'tw' && tw) return tw
  if (lang === 'cn' && tw) return tw // 简中缺失回退繁中再回退英文
  return e.en
}

/** 三语包含匹配 + 前缀加权，返回输入建议 */
export function searchItems(rows: ItemRow[], input: string, lang: DisplayLang, limit = 8): ItemSuggestion[] {
  const q = normalizeForMatch(input)
  if (!q) return []
  const scored: { e: Indexed; score: number }[] = []
  for (const e of getIndex(rows)) {
    let best = -1
    for (const t of e.texts) {
      if (!t) continue
      const pos = t.indexOf(q)
      if (pos < 0) continue
      // 前缀命中最优；越靠前越优；完全相等再加权
      const score = (pos === 0 ? 1000 : 100 - Math.min(pos, 50)) + (t === q ? 500 : 0)
      if (score > best) best = score
    }
    if (best >= 0) scored.push({ e, score: best })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit).map(({ e }) => ({
    field: e.field,
    en: e.en,
    display: display(e, lang),
    base: e.field === 'name' ? e.row.typeEn : null,
    category: e.row.category
  }))
}

function exactLookup(rows: ItemRow[], input: string, field: 'name' | 'type'): string | null {
  const q = normalizeForMatch(input)
  if (!q) return null
  for (const e of getIndex(rows)) {
    if (e.field !== field) continue
    if (e.texts.some((t) => t === q)) return e.en
  }
  return null
}

/** 传奇名精确转英文（cn/tw/en 任一语言；大小写与空格不敏感），未命中 null */
export function translateNameInput(rows: ItemRow[], input: string): string | null {
  return exactLookup(rows, input, 'name')
}

/** 基底/宝石精确转英文，未命中 null */
export function translateTypeInput(rows: ItemRow[], input: string): string | null {
  return exactLookup(rows, input, 'type')
}

const displayCache = new WeakMap<ItemRow[], { name: Map<string, ItemRow>; type: Map<string, ItemRow> }>()
function displayMaps(rows: ItemRow[]): { name: Map<string, ItemRow>; type: Map<string, ItemRow> } {
  let maps = displayCache.get(rows)
  if (maps) return maps
  maps = { name: new Map(), type: new Map() }
  for (const r of rows) {
    if (r.nameEn && !maps.name.has(r.nameEn)) maps.name.set(r.nameEn, r)
    if (!maps.type.has(r.typeEn)) maps.type.set(r.typeEn, r)
  }
  displayCache.set(rows, maps)
  return maps
}

/** 结果展示：英文传奇名 → 当前语言（普通装名称即基底名，名称字典未命中时回退基底字典） */
export function displayItemName(rows: ItemRow[], en: string, lang: DisplayLang): string {
  if (lang === 'en') return en
  const r = displayMaps(rows).name.get(en)
  if (!r) return displayItemType(rows, en, lang)
  return (lang === 'cn' ? (r.nameCn ?? r.nameTw) : r.nameTw) ?? en
}

/** 结果展示：英文基底/宝石 → 当前语言（缺译回退英文） */
export function displayItemType(rows: ItemRow[], en: string, lang: DisplayLang): string {
  if (lang === 'en') return en
  const r = displayMaps(rows).type.get(en)
  if (!r) return en
  return (lang === 'cn' ? (r.typeCn ?? r.typeTw) : r.typeTw) ?? en
}
