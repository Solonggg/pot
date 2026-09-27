/**
 * 异界地图重点标记：未完成时加光柱，提示框标题变亮绿并加 ★，风味文字前插入备注。
 * 调研：doc/research/game/atlas-map-beacon.md
 *
 * 光柱：endgamemappins 末尾追加一行（复制 DefaultMap，未到达 / 可到达 / 选中三态换成城塞光柱图钉），
 * 把重点地图在 endgamemaps 的「未完成图钉」（偏移 60）指向新行；「已完成图钉」（偏移 132）不动，打完后光柱消失。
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
import { MARK_RGB } from './marks-csd'
import { EGM_AREA_OFFSET, WA_ID_COL, WA_NAME_COL } from './rumours'

export const EGM_MAP_PIN = 60
export const EGM_FLAVOUR_COL: StringColumn = { name: 'FlavourText', offset: 32, localized: true }
const PIN_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const MISC_ID_COL: StringColumn = { name: 'Id', offset: 0 }
/** endgamemappins 各状态列 → 城塞光柱图钉的 miscanimated Id。 */
const BEACON_STATES: [number, string][] = [
  [8, 'EndgameMapCitadelPinUnavailable'],
  [24, 'EndgameMapCitadelPinAvailable'],
  [40, 'EndgameMapCitadelPinActive']
]
/** 新图钉行的 Id。 */
export const MARKED_PIN_ID = 'PotMarkedMap'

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

const findRow = (t: DatTable, col: StringColumn, value: string): number => {
  for (let r = 0; r < t.rowCount; r++) if (readCellString(t, r, col) === value) return r
  return -1
}

/** 追加光柱图钉行，返回新表字节与新行号。 */
export function appendBeaconPin(pins: Buffer, misc: Buffer): { buffer: Buffer; row: number } {
  const p = parseDat(pins)
  const m = parseDat(misc)
  const base = findRow(p, PIN_ID_COL, 'DefaultMap')
  if (base < 0) throw new Error('endgamemappins 里找不到 DefaultMap')
  const row = copyRow(p, base)
  for (const [col, id] of BEACON_STATES) {
    const r = findRow(m, MISC_ID_COL, id)
    if (r < 0) throw new Error(`miscanimated 里找不到 ${id}`)
    setRowForeignId(row, col, r)
  }
  const appended = parseDat(appendRow(p, row))
  return {
    buffer: rewriteCells(appended, [{ row: p.rowCount, col: PIN_ID_COL, newValue: MARKED_PIN_ID }]),
    row: p.rowCount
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

/** 风味文字前插入备注（亮绿，单独一行）。 */
export const noteFlavour = (note: string, flavour: string): string =>
  flavour ? `<rgb(${MARK_RGB})>{${note}}\n${flavour}` : `<rgb(${MARK_RGB})>{${note}}`

/** 地图名：★ + 亮绿。 */
export const markName = (name: string): string => `<rgb(${MARK_RGB})>{★${name}}`

/**
 * 改写 endgamemaps：开光柱的地图换未完成图钉；有备注的地图（仅语言表）插入备注。
 * @param pinRow 光柱图钉行号；null = 不改图钉。
 * @param withNote 是否插入备注（英文基准表在非英文客户端只改图钉）。
 */
export function markEndgameMaps(
  egmBuf: Buffer,
  waEn: Buffer,
  maps: Record<string, MapMark>,
  pinRow: number | null,
  withNote: boolean
): Buffer | null {
  const egm = parseDat(egmBuf)
  if (egm.rowLen < EGM_MAP_PIN + 16) throw new Error('endgamemaps 行宽不足，列偏移可能已变')
  const rows = markedEgmRows(egm, parseDat(waEn), maps)
  const pinEdits: { row: number; colOffset: number; id: number }[] = []
  const textEdits: CellEdit[] = []
  for (const [row, m] of rows) {
    if (m.beam && pinRow !== null) pinEdits.push({ row, colOffset: EGM_MAP_PIN, id: pinRow })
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
