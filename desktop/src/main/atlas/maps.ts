/**
 * 异界地图重点标记：未完成时加光柱，提示框标题变亮绿并加 ★，风味文字前插入备注。
 * 调研：doc/research/game/atlas-map-beacon.md
 *
 * 光柱：按重点地图原来的图钉（普通地图、传奇地图、隐藏地图各有各的图钉）复制一份：未完成各状态的 .ao 挂上
 * 异界塔的橙色光柱特效（TowerAvailable_BeaconFX.ao），作为新文件加入；miscanimated 末尾追加对应行，
 * endgamemappins 末尾追加复制出的图钉行（完成状态不动）；重点地图在 endgamemaps 的「未完成图钉」（偏移 60）
 * 指向新行，「已完成图钉」（偏移 132）不动，打完后光柱消失。异界塔本身未完成时就有光柱，不再处理。
 * （城塞光柱图钉只在未到达时生效，可到达 / 选中时不显示，2026-09-27 实测后改为此法。）
 * 文字：客户端语言版 worldareas 的地图名（偏移 8）、endgamemaps 的风味文字（偏移 32）。
 * 以区域 Id 为键（worldareas 偏移 0），不写死行号。
 * author: wangjie
 */
import type { MapMark } from '@shared/atlas-marks'
import {
  appendRow,
  copyRow,
  parseDat,
  readCellString,
  readForeignRowId,
  rewriteCells,
  rewriteForeignIds,
  setRowForeignId,
  type CellEdit,
  type DatTable,
  type StringColumn
} from '../l10n/datc64'
import { decodeUtf16, encodeUtf16Bom } from '../fx/transforms'
import { MARK_RGB } from './marks-csd'
import { EGM_AREA_OFFSET, WA_ID_COL, WA_NAME_COL } from './rumours'

export const EGM_MAP_PIN = 60
export const EGM_FLAVOUR_COL: StringColumn = { name: 'FlavourText', offset: 32, localized: true }
const PIN_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const MISC_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const MISC_AO_COL: StringColumn = { name: 'AOFile', offset: 8 }
const MISC_HASH = 40
/** endgamemappins 的未完成状态列：未到达、可到达、选中、失败（完成状态 72 不动）。 */
const PIN_STATE_COLS = [8, 24, 40, 56]
/** 本身已有光柱的图钉（异界塔），不再加。 */
const PINS_WITH_BEACON = new Set(['DefaultTower'])
/** 挂在图钉上的光柱特效（异界塔未完成时的橙色光柱）。 */
export const BEACON_FX = 'Metadata/Effects/Environment/EndGame_World_Map/Tower/TowerAvailable_BeaconFX.ao'
/** 塔的光柱从塔顶（约 1230 高）起，图钉贴地，整体下移。 */
const BEACON_OFFSET = '0 0 1100'
/** 复制出的图钉行 Id 前缀（如 PotMarkedDefaultMap）。 */
export const MARKED_PIN_PREFIX = 'PotMarked'

/** 用到的表路径（英文客户端时语言表即基准表）。 */
export function mapTablePaths(clientLang: string): {
  egmEn: string
  egmLoc: string
  waEn: string
  waLoc: string
  pins: string
  misc: string
} {
  const lang = clientLang.trim().toLowerCase()
  const loc = (name: string): string =>
    !lang || lang === 'english' ? `data/balance/${name}.datc64` : `data/balance/${lang}/${name}.datc64`
  return {
    egmEn: 'data/balance/endgamemaps.datc64',
    egmLoc: loc('endgamemaps'),
    waEn: 'data/balance/worldareas.datc64',
    waLoc: loc('worldareas'),
    pins: 'data/balance/endgamemappins.datc64',
    misc: 'data/balance/miscanimated.datc64'
  }
}

/** 区域 Id → worldareas 行号。 */
function areaRows(waEn: DatTable): Map<string, number> {
  const out = new Map<string, number>()
  for (let r = 0; r < waEn.rowCount; r++) out.set(readCellString(waEn, r, WA_ID_COL), r)
  return out
}

/** endgamemaps 里重点地图的行号（按区域 Id）。 */
function markedEgmRows(egm: DatTable, waEn: DatTable, maps: Record<string, MapMark>): Map<number, MapMark> {
  const idByRow = new Map<number, string>()
  for (const [id, r] of areaRows(waEn)) idByRow.set(r, id)
  const out = new Map<number, MapMark>()
  for (let row = 0; row < egm.rowCount; row++) {
    const area = readForeignRowId(egm, row, EGM_AREA_OFFSET)
    const id = area === null ? undefined : idByRow.get(area)
    if (id && maps[id]) out.set(row, maps[id])
  }
  return out
}

/** 要加光柱的地图原来用的图钉行号（去重；异界塔除外）。 */
export function beaconSourcePins(egmEn: Buffer, waEn: Buffer, pins: Buffer, maps: Record<string, MapMark>): number[] {
  const egm = parseDat(egmEn)
  const p = parseDat(pins)
  const out = new Set<number>()
  for (const [row, m] of markedEgmRows(egm, parseDat(waEn), maps)) {
    if (!m.beam) continue
    const pin = readForeignRowId(egm, row, EGM_MAP_PIN)
    if (pin === null || pin >= p.rowCount || PINS_WITH_BEACON.has(readCellString(p, pin, PIN_ID_COL))) continue
    out.add(pin)
  }
  return [...out]
}

/** 这些图钉未完成各状态的 .ao（index 路径，小写）；应用时先提取，作为光柱图钉的模板。 */
export function beaconAoSources(pins: Buffer, misc: Buffer, sourcePins: number[]): string[] {
  const p = parseDat(pins)
  const m = parseDat(misc)
  const out = new Set<string>()
  for (const pin of sourcePins) {
    for (const col of PIN_STATE_COLS) {
      const src = readForeignRowId(p, pin, col)
      if (src !== null) out.add(readCellString(m, src, MISC_AO_COL).toLowerCase())
    }
  }
  return [...out]
}

/**
 * 在图钉 .ao 里挂上光柱特效：已有 AttachedAnimatedObject 块时加进块里，否则在 extends 行后新建一块。
 */
export function attachBeacon(ao: Buffer): Buffer {
  const text = decodeUtf16(ao)
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = [`\tattached_object = "<root> ${BEACON_FX}"`, `\t\tattached_object_translation = "${BEACON_OFFSET}"`]
  const block = text.match(/^AttachedAnimatedObject\r?\n\{\r?\n/m)
  if (block && block.index !== undefined) {
    const at = block.index + block[0].length
    return encodeUtf16Bom(text.slice(0, at) + lines.join(nl) + nl + text.slice(at))
  }
  const ext = text.match(/^extends "[^"]*"\r?\n/m)
  if (!ext || ext.index === undefined) throw new Error('图钉 .ao 里找不到 extends 行')
  const at = ext.index + ext[0].length
  return encodeUtf16Bom(text.slice(0, at) + ['', 'AttachedAnimatedObject', '{', ...lines, '}', ''].join(nl) + text.slice(at))
}

const fnv1a = (s: string): number => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0
  return h
}

export interface BeaconPins {
  pins: Buffer
  misc: Buffer
  /** 新增的光柱图钉 .ao（index 路径 → 内容）。 */
  additions: { path: string; data: Buffer }[]
  /** 原图钉行号 → 复制出的光柱图钉行号。 */
  rows: Map<number, number>
}

/**
 * 按原图钉复制光柱图钉：新 .ao、miscanimated 新行（同一 .ao 只复制一次）、endgamemappins 新行。
 * @param readAo 按 index 路径（小写）取原图钉 .ao。
 */
export function buildBeaconPins(
  pins: Buffer,
  misc: Buffer,
  sourcePins: number[],
  readAo: (path: string) => Buffer
): BeaconPins {
  let p = parseDat(pins)
  let m = parseDat(misc)
  const hashes = new Set<number>()
  for (let r = 0; r < m.rowCount; r++) hashes.add(m.buffer.readUInt32LE(m.fixedStart + r * m.rowLen + MISC_HASH))
  const newMisc = new Map<number, number>()
  const additions: { path: string; data: Buffer }[] = []
  const rows = new Map<number, number>()

  const markedMisc = (src: number): number => {
    const done = newMisc.get(src)
    if (done !== undefined) return done
    const srcAo = readCellString(m, src, MISC_AO_COL)
    const file = srcAo.split('/').pop() ?? ''
    const newAo = `${srcAo.slice(0, srcAo.length - file.length)}pot_marked_${file}`
    additions.push({ path: newAo.toLowerCase(), data: attachBeacon(readAo(srcAo.toLowerCase())) })
    const id = `${MARKED_PIN_PREFIX}${readCellString(m, src, MISC_ID_COL)}`
    let hash = fnv1a(id)
    while (hashes.has(hash)) hash = (hash + 1) >>> 0
    hashes.add(hash)
    const row = copyRow(m, src)
    row.writeUInt32LE(hash, MISC_HASH)
    const target = m.rowCount
    m = parseDat(appendRow(m, row))
    m = parseDat(
      rewriteCells(m, [
        { row: target, col: MISC_ID_COL, newValue: id },
        { row: target, col: MISC_AO_COL, newValue: newAo }
      ])
    )
    newMisc.set(src, target)
    return target
  }

  for (const pin of sourcePins) {
    const row = copyRow(p, pin)
    for (const col of PIN_STATE_COLS) {
      const src = readForeignRowId(p, pin, col)
      if (src !== null) setRowForeignId(row, col, markedMisc(src))
    }
    const target = p.rowCount
    p = parseDat(appendRow(p, row))
    p = parseDat(
      rewriteCells(p, [{ row: target, col: PIN_ID_COL, newValue: `${MARKED_PIN_PREFIX}${readCellString(p, pin, PIN_ID_COL)}` }])
    )
    rows.set(pin, target)
  }
  return { pins: p.buffer, misc: m.buffer, additions, rows }
}

/** 风味文字前插入备注（亮绿，单独一行）。 */
export const noteFlavour = (note: string, flavour: string): string =>
  flavour ? `<rgb(${MARK_RGB})>{${note}}\n${flavour}` : `<rgb(${MARK_RGB})>{${note}}`

/** 地图名：★ + 亮绿。 */
export const markName = (name: string): string => `<rgb(${MARK_RGB})>{★${name}}`

/**
 * 改写 endgamemaps：开光柱的地图把未完成图钉换成复制出的光柱图钉；有备注的地图（仅语言表）插入备注。
 * @param pinRows 原图钉行号 → 光柱图钉行号（buildBeaconPins 的 rows）。
 * @param withNote 是否插入备注（英文基准表在非英文客户端只改图钉）。
 */
export function markEndgameMaps(
  egmBuf: Buffer,
  waEn: Buffer,
  maps: Record<string, MapMark>,
  pinRows: Map<number, number>,
  withNote: boolean
): Buffer | null {
  const egm = parseDat(egmBuf)
  if (egm.rowLen < EGM_MAP_PIN + 16) throw new Error('endgamemaps 行宽不足，列偏移可能已变')
  const pinEdits: { row: number; colOffset: number; id: number }[] = []
  const textEdits: CellEdit[] = []
  for (const [row, m] of markedEgmRows(egm, parseDat(waEn), maps)) {
    const pin = readForeignRowId(egm, row, EGM_MAP_PIN)
    const marked = pin === null ? undefined : pinRows.get(pin)
    if (m.beam && marked !== undefined) pinEdits.push({ row, colOffset: EGM_MAP_PIN, id: marked })
    const note = m.note.trim()
    if (withNote && note) {
      textEdits.push({ row, col: EGM_FLAVOUR_COL, newValue: noteFlavour(note, readCellString(egm, row, EGM_FLAVOUR_COL)) })
    }
  }
  if (!pinEdits.length && !textEdits.length) return null
  const withPins = pinEdits.length ? rewriteForeignIds(egm, pinEdits) : egmBuf
  return textEdits.length ? rewriteCells(parseDat(withPins), textEdits) : withPins
}

/** 改写客户端语言版 worldareas：重点地图名 ★ + 亮绿。 */
export function markAreaNames(waLoc: Buffer, waEn: Buffer, maps: Record<string, MapMark>): Buffer | null {
  const waL = parseDat(waLoc)
  const waE = parseDat(waEn)
  if (waL.rowCount !== waE.rowCount) throw new Error('worldareas 语言表与英文表行数不一致')
  const rows = areaRows(waE)
  const edits: CellEdit[] = []
  for (const id of Object.keys(maps)) {
    const r = rows.get(id)
    if (r === undefined) continue
    edits.push({ row: r, col: WA_NAME_COL, newValue: markName(readCellString(waL, r, WA_NAME_COL)) })
  }
  return edits.length ? rewriteCells(waL, edits) : null
}
