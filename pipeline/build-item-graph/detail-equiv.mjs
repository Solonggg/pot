/**
 * ⚠️ 已完成迁移的一次性脚本，不可对现行库再运行（前提「resources/game.db 为旧 schema」已失效，详见 rebuild.mjs 头注）。
 *
 * 里程碑 C 补充核验（doc/archive/designs/20260714-game-db-redesign.md §9.7 修正 4）：
 * equiv-check.mjs 只对拍 GameData，未覆盖 detail 视图读侧。
 * 本脚本对拍 readItemDetails / readUniqueEntries（src/main/gamefiles/index.ts）的重建结果：
 * 旧 = 旧库 resources/game.db + 现行 name_en 软连接读侧；新 = /tmp/game-new.db + item_id 硬连接读侧（修正 4 后 SQL）。
 * 验收：按 slug 分组、cls 值（含通货 7 子类）、grp（含 cultivated 48）逐项 MATCH。
 * 纯诊断，不改任何生产代码；运行：node pipeline/build-item-graph/detail-equiv.mjs
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const OLD_DB = join(HERE, '../../resources/game.db')
const NEW_DB = '/tmp/game-new.db'
const REPORT = join(HERE, 'detail-equiv-report.json')

const s = (v) => (v == null ? '' : String(v))

/** 组装 currency 侧正文为 GemTooltip（与 gamefiles/index.ts fromCurrency 一致）。 */
function fromCurrency(ttJson, name) {
  const t = JSON.parse(ttJson)
  const g = { name, lines: t.lines }
  if (t.headTag != null) g.headTag = t.headTag
  return g
}

// ============ readItemDetails 旧库重建（严格复刻 gamefiles/index.ts 现行实现） ============
function loadItemDetailsOld(db) {
  const out = {}
  for (const r of db.prepare(
    `SELECT i.slug, i.cls, i.grp, i.icon, i.name_en,
            i.tt_en, i.tt_cn, i.tt_tw,
            c.tt_en AS c_tt_en, c.tt_cn AS c_tt_cn, c.tt_tw AS c_tt_tw, c.name_cn AS c_name_cn, c.name_tw AS c_name_tw
     FROM item_detail i
     LEFT JOIN currency_detail c ON c.name_en = i.name_en`
  ).all()) {
    const slug = s(r.slug)
    const nameEn = s(r.name_en)
    const cls = s(r.cls)
    const grp = s(r.grp)
    let d
    if (r.tt_en != null) {
      d = { cls, grp, en: JSON.parse(r.tt_en) }
      if (r.tt_cn != null) d.cn = JSON.parse(r.tt_cn)
      if (r.tt_tw != null) d.tw = JSON.parse(r.tt_tw)
    } else if (r.c_tt_en != null) {
      d = { cls, grp, en: fromCurrency(r.c_tt_en, nameEn) }
      if (r.c_tt_cn != null) d.cn = fromCurrency(r.c_tt_cn, r.c_name_cn != null ? s(r.c_name_cn) : nameEn)
      if (r.c_tt_tw != null) d.tw = fromCurrency(r.c_tt_tw, r.c_name_tw != null ? s(r.c_name_tw) : nameEn)
    } else {
      continue
    }
    if (r.icon != null) d.icon = s(r.icon)
    out[slug] = d
  }
  return out
}

// ============ readItemDetails 新库重建（修正 4 后 item_id 硬连接 SQL） ============
// 通货侧取值走「本物品若自身即 currency 则直连，否则按 name_en 找同名 currency 物品」——
// 忠实复刻旧库 `c.name_en = i.name_en` 字符串 JOIN 语义：29 个地图碎片/石板/密藏钥匙类 base 物品
// 与通货目录页同名，其 tt_en 本为 NULL，展示内容单源取自通货详情（poe2db 编目既有事实，非本次引入）。
function loadItemDetailsNew(db) {
  const out = {}
  for (const r of db.prepare(
    `SELECT b.slug, b.cls, b.grp, b.icon, i.name_en,
            b.tt_en, b.tt_cn, b.tt_tw,
            c.tt_en AS c_tt_en, c.tt_cn AS c_tt_cn, c.tt_tw AS c_tt_tw,
            ci.name_cn AS ci_name_cn, ci.name_tw AS ci_name_tw
     FROM item_base_detail b
     JOIN item i ON i.id = b.item_id
     LEFT JOIN item ci ON ci.name_en = i.name_en AND ci.kind = 'currency'
     LEFT JOIN item_currency_detail c ON c.item_id = ci.id`
  ).all()) {
    const slug = s(r.slug)
    const nameEn = s(r.name_en)
    const cls = s(r.cls)
    const grp = s(r.grp)
    let d
    if (r.tt_en != null) {
      d = { cls, grp, en: JSON.parse(r.tt_en) }
      if (r.tt_cn != null) d.cn = JSON.parse(r.tt_cn)
      if (r.tt_tw != null) d.tw = JSON.parse(r.tt_tw)
    } else if (r.c_tt_en != null) {
      // 通货显示名（cn/tw）：取通货侧 ci（name_en 同名的 currency 物品）自身的 name_cn/tw，
      // 而非本物品 i 的（本物品 grp≠currency 时通常无三语名，如地图碎片类）。
      d = { cls, grp, en: fromCurrency(r.c_tt_en, nameEn) }
      if (r.c_tt_cn != null) d.cn = fromCurrency(r.c_tt_cn, r.ci_name_cn != null ? s(r.ci_name_cn) : nameEn)
      if (r.c_tt_tw != null) d.tw = fromCurrency(r.c_tt_tw, r.ci_name_tw != null ? s(r.ci_name_tw) : nameEn)
    } else {
      continue
    }
    if (r.icon != null) d.icon = s(r.icon)
    out[slug] = d
  }
  return out
}

// ============ readUniqueEntries 旧库重建 ============
function loadUniqueEntriesOld(db) {
  const out = []
  for (const r of db.prepare(
    `SELECT name_en, name_cn, name_tw, grp, icon, base_en, base_cn, base_tw, tt_en, tt_cn, tt_tw
     FROM unique_detail`
  ).all()) {
    const e = { nameEn: s(r.name_en), grp: s(r.grp), en: JSON.parse(r.tt_en) }
    if (r.name_cn != null) e.nameCn = s(r.name_cn)
    if (r.name_tw != null) e.nameTw = s(r.name_tw)
    if (r.icon != null) e.icon = s(r.icon)
    if (r.base_en != null) e.base = s(r.base_en)
    if (r.base_cn != null) e.baseCn = s(r.base_cn)
    if (r.base_tw != null) e.baseTw = s(r.base_tw)
    if (r.tt_cn != null) e.cn = JSON.parse(r.tt_cn)
    if (r.tt_tw != null) e.tw = JSON.parse(r.tt_tw)
    out.push(e)
  }
  return out
}

// ============ readUniqueEntries 新库重建 ============
function loadUniqueEntriesNew(db) {
  const out = []
  for (const r of db.prepare(
    `SELECT i.name_en, i.name_cn, i.name_tw, u.grp, u.icon, u.base_en, u.base_cn, u.base_tw, u.tt_en, u.tt_cn, u.tt_tw
     FROM item_unique_detail u
     JOIN item i ON i.id = u.item_id AND i.kind = 'unique'`
  ).all()) {
    const e = { nameEn: s(r.name_en), grp: s(r.grp), en: JSON.parse(r.tt_en) }
    if (r.name_cn != null) e.nameCn = s(r.name_cn)
    if (r.name_tw != null) e.nameTw = s(r.name_tw)
    if (r.icon != null) e.icon = s(r.icon)
    if (r.base_en != null) e.base = s(r.base_en)
    if (r.base_cn != null) e.baseCn = s(r.base_cn)
    if (r.base_tw != null) e.baseTw = s(r.base_tw)
    if (r.tt_cn != null) e.cn = JSON.parse(r.tt_cn)
    if (r.tt_tw != null) e.tw = JSON.parse(r.tt_tw)
    out.push(e)
  }
  return out
}

// ============ 对拍工具 ============
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function cmpRecord(label, oldR, newR, N = 10) {
  const ok = Object.keys(oldR), nk = Object.keys(newR)
  const oks = new Set(ok), nks = new Set(nk)
  const onlyOld = ok.filter((k) => !nks.has(k))
  const onlyNew = nk.filter((k) => !oks.has(k))
  const valDiffs = []
  for (const k of ok) if (nks.has(k) && !eq(oldR[k], newR[k]) && valDiffs.length < N) valDiffs.push({ key: k, old: oldR[k], new: newR[k] })
  let valTotal = 0
  for (const k of ok) if (nks.has(k) && !eq(oldR[k], newR[k])) valTotal++
  const status = onlyOld.length === 0 && onlyNew.length === 0 && valTotal === 0 ? 'MATCH' : `DIFF(缺${onlyOld.length}/多${onlyNew.length}/值${valTotal})`
  return { label, oldKeys: ok.length, newKeys: nk.length, onlyOld: onlyOld.slice(0, N), onlyNew: onlyNew.slice(0, N), valDiffCount: valTotal, valSamples: valDiffs, status }
}

function cmpArray(label, oldA, newA, keyFn, N = 10) {
  const byKeyOld = new Map(oldA.map((r) => [keyFn(r), r]))
  const byKeyNew = new Map(newA.map((r) => [keyFn(r), r]))
  return cmpRecord(label, Object.fromEntries(byKeyOld), Object.fromEntries(byKeyNew), N)
}

function main() {
  const oldDb = new DatabaseSync(OLD_DB, { readOnly: true })
  const newDb = new DatabaseSync(NEW_DB, { readOnly: true })

  const idO = loadItemDetailsOld(oldDb)
  const idN = loadItemDetailsNew(newDb)
  const ueO = loadUniqueEntriesOld(oldDb)
  const ueN = loadUniqueEntriesNew(newDb)

  const blocks = {}
  blocks['itemDetails'] = cmpRecord('itemDetails(by slug)', idO, idN)
  blocks['uniqueEntries'] = cmpArray('uniqueEntries(by nameEn)', ueO, ueN, (e) => e.nameEn)

  // 分维度核验：cls 值域（含通货 7 子类）与 grp 值域（含 cultivated）逐项一致
  const clsOfOld = new Map(Object.entries(idO).map(([k, v]) => [k, v.cls]))
  const clsOfNew = new Map(Object.entries(idN).map(([k, v]) => [k, v.cls]))
  blocks['itemDetails.cls'] = cmpRecord('cls(by slug)', Object.fromEntries(clsOfOld), Object.fromEntries(clsOfNew))

  const currencyClsOld = new Set([...clsOfOld.entries()].filter(([, c]) =>
    ['Augment', 'Essence', 'Omen', 'Catalysts', 'Splinter', 'Stackable_Currency', 'Incubators'].includes(c)).map(([k]) => k))
  const currencyClsNew = new Set([...clsOfNew.entries()].filter(([, c]) =>
    ['Augment', 'Essence', 'Omen', 'Catalysts', 'Splinter', 'Stackable_Currency', 'Incubators'].includes(c)).map(([k]) => k))
  blocks['currency7subclasses'] = {
    label: '通货7子类命中 slug 集合',
    oldCount: currencyClsOld.size,
    newCount: currencyClsNew.size,
    status: currencyClsOld.size === currencyClsNew.size && [...currencyClsOld].every((k) => currencyClsNew.has(k)) ? 'MATCH' : 'DIFF'
  }

  const grpOfOld = new Map(ueO.map((e) => [e.nameEn, e.grp]))
  const grpOfNew = new Map(ueN.map((e) => [e.nameEn, e.grp]))
  blocks['uniqueEntries.grp'] = cmpRecord('grp(by nameEn)', Object.fromEntries(grpOfOld), Object.fromEntries(grpOfNew))
  const cultivatedOld = [...grpOfOld.values()].filter((g) => g === 'cultivated').length
  const cultivatedNew = [...grpOfNew.values()].filter((g) => g === 'cultivated').length
  blocks['uniqueEntries.cultivated'] = { label: 'cultivated 分组计数', old: cultivatedOld, new: cultivatedNew, status: cultivatedOld === cultivatedNew ? 'MATCH' : 'DIFF' }

  writeFileSync(REPORT, JSON.stringify(blocks, null, 2))

  console.log('==== detail 读侧对拍摘要（old=旧库+旧读侧 / new=/tmp/game-new.db+修正4读侧） ====')
  for (const [k, b] of Object.entries(blocks)) {
    const d = b.oldKeys != null ? `oldKeys=${b.oldKeys} newKeys=${b.newKeys}` : `old=${b.oldCount ?? b.old} new=${b.newCount ?? b.new}`
    console.log(`  ${k.padEnd(28)} ${String(b.status).padEnd(20)} ${d}`)
  }
  const allMatch = Object.values(blocks).every((b) => b.status === 'MATCH')
  console.log('\n' + (allMatch ? '==== 全部块 MATCH ====' : '==== 存在非 MATCH 块，见上 ===='))
  console.log(`报告已写入 ${REPORT}`)
  oldDb.close(); newDb.close()
  process.exit(allMatch ? 0 : 1)
}

main()
