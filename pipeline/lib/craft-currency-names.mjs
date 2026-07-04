/**
 * 从 src/shared/craft-data 的 6 个 JSON 派生 currencyNames（管线侧 ESM 版）——
 * 等价于 src/shared/craft-data/index.ts 的 currencyNames 导出，供 writeLexiconDb 的
 * currency_alias craft-data 来源使用（本阶段不改 craft-data，只读其 JSON）。
 * author: wangjie
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CRAFT_DATA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/shared/craft-data')

const CRAFT_DATA_FILES = ['orbs', 'essences', 'omens', 'bones', 'runes', 'special']

/** @returns {Record<string,{cn:string,tw:string}>} en → {cn,tw}（缺失回退英文，与 index.ts 一致） */
export function loadCraftCurrencyNames() {
  const out = {}
  for (const f of CRAFT_DATA_FILES) {
    const j = JSON.parse(readFileSync(resolve(CRAFT_DATA_DIR, `${f}.json`), 'utf8'))
    for (const c of j.currencies ?? []) {
      if (!c.name_en) continue
      // Object.fromEntries 语义：后出现的覆盖先出现的；此处按文件顺序 later-wins
      out[c.name_en] = { cn: c.name_cn || c.name_en, tw: c.name_tw || c.name_en }
    }
  }
  return out
}

/**
 * 通货游戏内表述（poe2db_effect_en/cn/tw）汇入。无 effect 的条目跳过（三字段皆空即跳过）。
 * @returns {Record<string,{en:string|null,cn:string|null,tw:string|null,source:string}>} en → 三语 effect + 来源文件
 */
export function loadCraftCurrencyEffects() {
  const out = {}
  for (const f of CRAFT_DATA_FILES) {
    const j = JSON.parse(readFileSync(resolve(CRAFT_DATA_DIR, `${f}.json`), 'utf8'))
    for (const c of j.currencies ?? []) {
      if (!c.name_en) continue
      const en = c.poe2db_effect_en ?? null
      const cn = c.poe2db_effect_cn ?? null
      const tw = c.poe2db_effect_tw ?? null
      if (en == null && cn == null && tw == null) continue // 无 effect 条目跳过
      // 后出现的覆盖先出现的（与 name 一致 later-wins）
      out[c.name_en] = { en, cn, tw, source: f }
    }
  }
  return out
}
