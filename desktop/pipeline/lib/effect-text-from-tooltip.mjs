/**
 * 精髓 / 镶嵌物效果译文取自 poe2db：item_currency_effect 的 text_cn / text_tw 一律用同一物品
 * item_currency_detail 三语 tooltip（poe2db 详情页，游戏内原文）的对应行，不用词缀模板套译。
 *
 * tooltip 效果行形如「Martial Weapon: 16% increased Physical Damage」「战斗武器: 物理伤害提高 16%」，
 * 三语行序一致；去掉「部位: 」前缀后按英文正文匹配效果 text_en（多条效果在 poe2db 里或换行、或用「, 」相连）。
 * 对不上的行译文置空（界面回退英文），不保留套译结果。
 * 构建管线与应用内同步在写完效果表、写完通货详情后各调一次；两张表缺一张时不做事。
 * author: wangjie
 */

/** 统一连接号与行内空白（保留换行），便于英文正文比较 */
const norm = (s) => s.replace(/[–—]/g, '-').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim()

/** tooltip JSON → 效果行正文（去掉「部位: 」前缀）；羁绊标题等空正文行保留占位以对齐行序 */
function modBodies(tt) {
  if (!tt) return []
  return JSON.parse(tt).lines
    .filter((l) => l.k === 'mod')
    .map((l) => (l.s ?? []).map((s) => s.t).join('').replace(/^[^:：]*[:：]\s*/, '').trim())
}

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {{matched:number, cleared:number}} 取到 poe2db 原文的效果条数、对不上而置空的条数
 */
export function fillEffectTextsFromTooltip(db) {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name))
  if (!tables.has('item_currency_effect') || !tables.has('item_currency_detail')) return { matched: 0, cleared: 0 }
  const rows = db
    .prepare(
      `SELECT e.id, e.text_en, d.tt_en, d.tt_cn, d.tt_tw
       FROM item_currency_effect e LEFT JOIN item_currency_detail d ON d.item_id = e.item_id`
    )
    .all()
  const up = db.prepare('UPDATE item_currency_effect SET text_cn = ?, text_tw = ? WHERE id = ?')
  const parsed = new Map()
  const bodies = (tt) => {
    if (!parsed.has(tt)) parsed.set(tt, modBodies(tt))
    return parsed.get(tt)
  }
  let matched = 0
  let cleared = 0
  db.exec('BEGIN')
  for (const r of rows) {
    // 多条效果在 poe2db 里或换行、或用「, 」连成一行
    const keys = [norm(r.text_en), norm(r.text_en.replace(/\n/g, ', '))]
    const i = bodies(r.tt_en).findIndex((b) => b && keys.includes(norm(b)))
    const pick = (tt) => {
      const b = i < 0 ? null : bodies(tt)[i]
      return b ? b.replace(/–/g, '—') : null
    }
    const cn = pick(r.tt_cn)
    const tw = pick(r.tt_tw)
    up.run(cn, tw, r.id)
    if (i < 0) cleared++
    else matched++
  }
  db.exec('COMMIT')
  return { matched, cleared }
}
