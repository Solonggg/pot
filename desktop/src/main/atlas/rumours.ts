/**
 * 探险日志岛屿传言注释：在「未知海域 › 島嶼傳言」的传言文本后追加真实地图名与评级，高评级整条变色。
 * 调研：doc/research/game/expedition-rumours.md
 *
 * 数据关系（以区域 Id 为键，不写死行号）：
 *   endgamemaps 偏移 227 = 传言文本；偏移 0 = worldareas 外键；worldareas 偏移 0 = 区域 Id、偏移 8 = 地图名。
 * 赛季更新可能改列偏移：只改「外键指向已知区域、且文本与已知传言原文（繁中或英文）一致」的行；
 * 一行都对不上时抛错，由调用方跳过传言注释而不中断其他补丁。
 * author: wangjie
 */
import type { AtlasMarksConfig, ExpeditionRumour, RumourGrade } from '@shared/atlas-marks'
import { annotateRumourText, islandTraitText, rumourGrade } from '@shared/atlas-marks'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import { MARK_RGB } from './marks-csd'
import {
  parseDat,
  readCellString,
  readForeignRowId,
  rewriteCells,
  type CellEdit,
  type StringColumn
} from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'

export const EGM_RUMOUR_COL: StringColumn = { name: 'Rumour', offset: 227, localized: true }
export const EGM_AREA_OFFSET = 0
export const WA_ID_COL: StringColumn = { name: 'Id', offset: 0 }
export const WA_NAME_COL: StringColumn = { name: 'Name', offset: 8, localized: true }


/** 客户端语言对应的表路径（英文客户端即基准表）。 */
export function rumourTablePaths(clientLang: string): {
  egmEn: string
  egmLoc: string
  waEn: string
  waLoc: string
} {
  const lang = clientLang.trim().toLowerCase()
  const loc = (name: string): string =>
    !lang || lang === 'english' ? `data/balance/${name}.datc64` : `data/balance/${lang}/${name}.datc64`
  return {
    egmEn: 'data/balance/endgamemaps.datc64',
    egmLoc: loc('endgamemaps'),
    waEn: 'data/balance/worldareas.datc64',
    waLoc: loc('worldareas')
  }
}

/** 拼注释后的传言文本（达到变色档位整条包 <rgb>）。 */
export function annotateRumour(
  text: string,
  mapName: string,
  grade: RumourGrade,
  config: AtlasMarksConfig,
  remark = '',
  trait = ''
): string {
  const out = annotateRumourText(text, mapName, grade, config, remark, trait)
  return out.highlight ? `${text} <rgb(${MARK_RGB})>{${out.note}}` : out.text
}

/**
 * 改写客户端语言版 endgamemaps 的传言列。
 * @param egmLoc 客户端语言版 endgamemaps（改写对象）。
 * @param waEn 英文 worldareas（取区域 Id）。
 * @param waLoc 客户端语言版 worldareas（取地图名）。
 * @param rumours 已知传言清单（game.db；决定评级，也用于校验列偏移）。
 * @param clientLang 客户端语言（决定岛屿特色特性标签语言；缺省按繁中处理）。
 * @returns 改写后的字节；无改动返回 null。
 */
export function injectRumours(
  egmLoc: Buffer,
  waEn: Buffer,
  waLoc: Buffer,
  rumours: ExpeditionRumour[],
  config: AtlasMarksConfig,
  schema?: DatSchemaFile | null,
  clientLang = 'traditional chinese'
): Buffer | null {
  const rumourCol: StringColumn = {
    name: 'Rumour',
    offset: schemaColOffset('EndgameMaps', 'Rumour', EGM_RUMOUR_COL.offset, schema),
    localized: true
  }
  const areaOff = schemaColOffset('EndgameMaps', 'WorldArea', EGM_AREA_OFFSET, schema)
  const waIdCol: StringColumn = { name: 'Id', offset: schemaColOffset('WorldAreas', 'Id', WA_ID_COL.offset, schema) }
  const waNameCol: StringColumn = {
    name: 'Name',
    offset: schemaColOffset('WorldAreas', 'Name', WA_NAME_COL.offset, schema),
    localized: true
  }
  const egm = parseDat(egmLoc)
  const waE = parseDat(waEn)
  const waL = parseDat(waLoc)
  if (schema) {
    assertDatTableCanary('EndgameMaps', egm, schema)
    assertDatTableCanary('WorldAreas', waE, schema)
    if (waLoc !== waEn) assertDatTableCanary('WorldAreas', waL, schema)
  }
  if (waE.rowCount !== waL.rowCount) throw new Error('岛屿传言：worldareas 语言表与英文表行数不一致')
  if (egm.rowLen < rumourCol.offset + 8) throw new Error('岛屿传言：endgamemaps 行宽不足，列偏移可能已变')
  const known = new Map(rumours.map((r) => [r.areaId, r]))
  const edits: CellEdit[] = []
  let seen = 0
  for (let row = 0; row < egm.rowCount; row++) {
    const text = readCellString(egm, row, rumourCol)
    if (!text) continue
    const areaRow = readForeignRowId(egm, row, areaOff)
    if (areaRow === null || areaRow >= waE.rowCount) continue
    const rumour = known.get(readCellString(waE, areaRow, waIdCol))
    if (!rumour || (text !== rumour.rumour.tw && text !== rumour.rumour.en)) continue
    seen++
    const l = clientLang.trim().toLowerCase()
    const traitLang = !l || l === 'english' ? 'en' : l === 'simplified chinese' ? 'cn' : 'tw'
    const next = annotateRumour(
      text,
      readCellString(waL, areaRow, waNameCol),
      rumourGrade(rumour, config),
      config,
      config.rumour.notes[rumour.areaId],
      islandTraitText(rumour.areaId, traitLang)
    )
    if (next !== text) edits.push({ row, col: rumourCol, newValue: next })
  }
  if (rumours.length > 0 && seen === 0) {
    throw new Error('岛屿传言：endgamemaps 里没有找到已知传言，列偏移可能已变')
  }
  return edits.length ? rewriteCells(egm, edits) : null
}
