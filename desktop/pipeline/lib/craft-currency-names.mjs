/**
 * 本地维护的通货名三语词典（pipeline/lib/data/currency-names-local.json）——
 * 供 writeModifierDb 的 currency_alias craft-data/manual 来源使用（构建期读入）。
 * 词典内容是官方通货的中/繁习惯译名，属本地词典而非外部数据源；
 * 原 build-craft/data/craft-currency 社区快照已随数据源治理删除，本词典由其存量译名导出而来。
 * author: wangjie
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DICT_PATH = resolve(dirname(fileURLToPath(import.meta.url)), 'data/currency-names-local.json')

/** @returns {Record<string,{cn:string,tw:string}>} en → {cn,tw}（缺失回退英文） */
export function loadCraftCurrencyNames() {
  const j = JSON.parse(readFileSync(DICT_PATH, 'utf8'))
  const out = {}
  for (const [en, v] of Object.entries(j.names ?? {})) {
    out[en] = { cn: v.cn || en, tw: v.tw || en }
  }
  return out
}
