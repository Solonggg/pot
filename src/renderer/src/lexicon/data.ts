/**
 * 词库加载（G2 管线产物 lexicon.json，构建期打包进 renderer）
 * author: wangjie
 */
import raw from '../assets/lexicon.json'
import type { StatRow } from './match'
import { parseItemRows, type ItemRow } from './items'
import type { FilterDef, CurrencyDef, LeagueDef, StatGroupDef } from './types'

export const lexicon = raw as unknown as {
  version: string
  statGroups: StatGroupDef[]
  stats: StatRow[]
  filters: FilterDef[]
  currencies: CurrencyDef[]
  items: (string | number | null)[][]
  leagues: LeagueDef[]
}

/** 物品名/基底三语行（懒解析一次） */
export const itemRows: ItemRow[] = parseItemRows(lexicon.items ?? [])
