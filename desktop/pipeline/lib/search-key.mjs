/**
 * 搜索串：把一行的各种写法拼成一个字符串存进 search_key 列，两端搜索框只对这一列做包含匹配。
 *
 * 拼进去的写法：英文、简中、简中转繁体、繁中、繁中转简体，以及各简体写法的拼音首字母（多音字最多 8 种）。
 * 每种写法先按 normalizeForMatch 归一，再用「|」连接；搜索输入按同一规则归一后直接包含匹配。
 * 繁简转换出来的写法只用于搜索，界面不显示。
 * 构建管线与应用内同步在写完物品名、物品类别、词缀、词缀目录、精髓与镶嵌物效果后各调一次；缺表时跳过。
 * author: wangjie
 */
import OpenCC from 'opencc-js'
import { pinyin } from 'pinyin-pro'

const toTw = OpenCC.Converter({ from: 'cn', to: 'tw' })
const toCn = OpenCC.Converter({ from: 'tw', to: 'cn' })

/** 与 src/shared/modifier/normalize.ts 的 normalizeForMatch 同规则 */
export function normalizeForMatch(input) {
  const base = input
    .replace(/[\s　]+/g, '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase()
  return base.replace(/[#%+\-–—\d().,:：，。'"]/g, '') || base
}

const HAN = /\p{Script=Han}/u
const MAX_INITIALS = 8
const charInitials = new Map()

/** 单字全部读音的首字母 */
function allInitials(c) {
  if (!charInitials.has(c)) charInitials.set(c, pinyin(c, { pattern: 'first', toneType: 'none', multiple: true, type: 'array' }))
  return charInitials.get(c)
}

/** 简体文本 → 拼音首字母（只取汉字；多音字按读音展开，结合上下文的读音排第一，最多 8 种） */
export function initials(text) {
  const chars = [...text].filter((c) => HAN.test(c))
  if (!chars.length) return []
  const main = pinyin(chars.join(''), { pattern: 'first', toneType: 'none', type: 'array' })
  let out = ['']
  chars.forEach((c, i) => {
    const opts = [...new Set([main[i], ...allInitials(c)])]
    out = out.flatMap((p) => opts.map((o) => p + o)).slice(0, MAX_INITIALS)
  })
  return out
}

/**
 * 英文 + 简中写法 + 繁中写法 → 搜索串
 * @param {string|null} en
 * @param {(string|null)[]} cnList 简中写法（如 poe2db 国服名、交易站简中名）
 * @param {(string|null)[]} twList 繁中写法
 */
export function buildSearchKey(en, cnList, twList) {
  const forms = [en]
  const simplified = []
  for (const cn of cnList) if (cn) simplified.push(cn), forms.push(cn, toTw(cn))
  for (const tw of twList) if (tw) simplified.push(toCn(tw)), forms.push(tw, toCn(tw))
  for (const s of simplified) forms.push(...initials(s))
  return [...new Set(forms.filter(Boolean).map(normalizeForMatch).filter(Boolean))].join('|')
}

const ID = ['id']
const TABLES = [
  ['item', ID, 'name_en, name_cn, name_tw, market_name_cn, market_name_tw', (r) => buildSearchKey(r.name_en, [r.name_cn, r.market_name_cn], [r.name_tw, r.market_name_tw])],
  ['modifier', ID, 'text_en, text_cn, text_tw', (r) => buildSearchKey(r.text_en, [r.text_cn], [r.text_tw])],
  ['item_currency_effect', ID, 'text_en, text_cn, text_tw', (r) => buildSearchKey(r.text_en, [r.text_cn], [r.text_tw])],
  ['item_class', ['code'], 'name_en, name_cn, name_tw', (r) => buildSearchKey(r.name_en, [r.name_cn], [r.name_tw])],
  ['modifier_stat', ['hash', 'text_en', 'translated'], 'text_cn, text_tw', (r) => buildSearchKey(r.text_en, [r.text_cn], [r.text_tw])]
]

/**
 * 重算 item / modifier / item_currency_effect / item_class / modifier_stat 表的 search_key；
 * 传入 tables 时仅重算指定表，避免单域同步时白扫未改动的两万行。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string[]} [tables]
 * @returns {Record<string, number>} 每张表写入的行数
 */
export function fillSearchKeys(db, tables) {
  const present = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name))
  const filter = tables ? new Set(tables) : null
  const counts = {}
  db.exec('BEGIN')
  try {
    for (const [table, pk, cols, key] of TABLES) {
      if (!present.has(table) || (filter && !filter.has(table))) continue
      const up = db.prepare(`UPDATE ${table} SET search_key = ? WHERE ${pk.map((c) => `${c} = ?`).join(' AND ')}`)
      const rows = db.prepare(`SELECT ${[...new Set([...pk, ...cols.split(', ')])].join(', ')} FROM ${table}`).all()
      for (const r of rows) up.run(key(r), ...pk.map((c) => r[c]))
      counts[table] = rows.length
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return counts
}
