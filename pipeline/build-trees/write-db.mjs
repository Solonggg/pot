/**
 * 天赋树 / 异界树 payload writer → game.db。
 * 表 tree_payload(tree TEXT PRIMARY KEY, json TEXT NOT NULL)，两行：'passive' / 'atlas'。
 * 每行整份 TreePayload 序列化为 JSON 文本列（含预计算坐标 / 三语 name-stats / 邻接 / 素材清单）。
 * DROP + CREATE + 单事务，可重复运行，与既有 writer 同风格（build-fx-skills/write-db.mjs）。
 * author: wangjie
 */

/**
 * 写入双树 payload。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{passive:object, atlas:object}} payloads
 * @returns {number} 写入行数
 */
export function writeTreePayloads(db, { passive, atlas }) {
  db.exec('DROP TABLE IF EXISTS tree_payload')
  db.exec(`
    CREATE TABLE tree_payload (
      tree TEXT PRIMARY KEY,   -- 'passive'（角色天赋树）/ 'atlas'（异界技能树）
      json TEXT NOT NULL       -- 整份 TreePayload JSON（classes/groups/nodes/constants/points/…/spriteAssets）
    ) WITHOUT ROWID
  `)
  const ins = db.prepare('INSERT OR REPLACE INTO tree_payload (tree, json) VALUES (?,?)')
  let n = 0
  db.exec('BEGIN')
  for (const [tree, payload] of [
    ['passive', passive],
    ['atlas', atlas]
  ]) {
    const info = ins.run(tree, JSON.stringify(payload))
    if (info.changes) n++
  }
  db.exec('COMMIT')
  return n
}
