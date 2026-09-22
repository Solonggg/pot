/**
 * 词库运行时数据（游戏数据 SQLite 化：由 main 经 IPC 传入 GameData 后 initModifier 注入）。
 * export let + init 赋值：ESM live binding，消费方 import 语句不变；
 * 引导序保证 App 及其 import 链求值前 initModifier 已执行（main.tsx）。
 * author: wangjie
 */
import type { StatRow } from './match'
import { parseItemRows, type ItemRow } from './items'
import type { FilterDef, CurrencyDef, LeagueDef, StatGroupDef } from './types'
import type { ModifierData } from '@shared/gamedb/types'

export interface Modifier {
  version: string
  statGroups: StatGroupDef[]
  stats: StatRow[]
  filters: FilterDef[]
  currencies: CurrencyDef[]
  items: (string | number | null)[][]
  leagues: LeagueDef[]
}

/** 词库数据（initModifier 前为占位空结构，避免顶层解构 undefined） */
export let modifier: Modifier = {
  version: '',
  statGroups: [],
  stats: [],
  filters: [],
  currencies: [],
  items: [],
  leagues: []
}

/** 物品名/基底三语行（init 时解析一次） */
export let itemRows: ItemRow[] = []

/** 注入词库数据（main 经 IPC 传入的 GameData.modifier）；App 挂载前调用 */
export function initModifier(data: ModifierData): void {
  modifier = data as unknown as Modifier
  itemRows = parseItemRows(modifier.items ?? [])
}
