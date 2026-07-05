/**
 * 测试用游戏数据加载器（进程内 memoize）：sql.js 读 resources/game.db（wasmBinary 从 resources 读）
 * → loadGameData → initLexicon/initCraft，供全部迁移测试复用（替代旧 @/assets/*.json 直接 import）。
 *
 * 暴露：
 *   getGameData()  → 全量 GameData（读取器组装）
 *   getLexicon()   → 词库对象（等价旧 lexicon.json）
 *   getCraftJson() → 旧 craft.json 同形状 { classes: { <code>: { prefix:Row[], ... } } }，供 solver 测试消费
 *   initRenderer() → 注入 initLexicon/initCraft（渲染层测试渲染组件/调 craft 模块前调用）
 * author: wangjie
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import { loadGameData } from '@shared/gamedb/load'
import type { GameData, CraftClass } from '@shared/gamedb/types'
import type { AtlasStrategyData } from '@shared/atlas'
import { initLexicon } from '@/lexicon/data'
import { initCraft } from '@/lexicon/craft'

const RES = resolve(__dirname, '../../resources')

let cache: GameData | null = null
let rendererInited = false

/** 全量 GameData（首次同步加载后 memoize） */
export async function getGameData(): Promise<GameData> {
  if (cache) return cache
  const wasmBinary = readFileSync(resolve(RES, 'sql-wasm.wasm'))
  const SQL = await initSqlJs({ wasmBinary })
  const db = new SQL.Database(readFileSync(resolve(RES, 'game.db')))
  const atlas = JSON.parse(readFileSync(resolve(RES, 'atlas-strategies.json'), 'utf8')) as AtlasStrategyData
  try {
    cache = loadGameData(db, atlas)
  } finally {
    db.close()
  }
  return cache
}

/** 词库对象（等价旧 lexicon.json 各段） */
export async function getLexicon(): Promise<GameData['lexicon']> {
  return (await getGameData()).lexicon
}

/** 旧 craft.json 同形状：classes map + 紧凑行数组（供 craft-sim / mdp / e2e solver 测试） */
type Row = [string, string, number, number, number, string, string | null]
type EssRow = [string, string, string, string | null, number, number]
type SocRow = [string, string, string | null]
interface RawClass {
  label: { en: string; cn: string; tw: string }
  prefix: Row[]
  suffix: Row[]
  desecrated: { prefix: Row[]; suffix: Row[] }
  corrupted: Row[]
  essence: EssRow[]
  socketable: SocRow[]
}

const modRow = (m: CraftClass['prefix'][number]): Row => [m.family, m.name, m.tier, m.ilvl, m.weight, m.textEn, m.statId]
const essRow = (e: CraftClass['essence'][number]): EssRow => [
  e.gen === 'prefix' ? 'p' : 's',
  e.essenceName,
  e.textEn,
  e.statId,
  e.isPerfect ? 1 : 0,
  e.removes ? 1 : 0
]
const socRow = (s: CraftClass['socketable'][number]): SocRow => [s.name, s.textEn, s.statId]

export async function getCraftJson(): Promise<{ version: string; classes: Record<string, RawClass> }> {
  const { craft } = await getGameData()
  const classes: Record<string, RawClass> = {}
  for (const c of craft.classes) {
    classes[c.code] = {
      label: c.label,
      prefix: c.prefix.map(modRow),
      suffix: c.suffix.map(modRow),
      desecrated: { prefix: c.desecrated.prefix.map(modRow), suffix: c.desecrated.suffix.map(modRow) },
      corrupted: c.corrupted.map(modRow),
      essence: c.essence.map(essRow),
      socketable: c.socketable.map(socRow)
    }
  }
  return { version: craft.version, classes }
}

/** 注入 renderer lexicon/craft 模块（渲染组件或调 craft 模块函数前调用一次） */
export async function initRenderer(): Promise<GameData> {
  const data = await getGameData()
  if (!rendererInited) {
    initLexicon(data.lexicon)
    initCraft(data.craft)
    rendererInited = true
  }
  return data
}
