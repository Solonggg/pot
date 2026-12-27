/**
 * 招募与玩家藏身处高亮。仅给未完成状态的原图钉挂接光柱。
 * author: wangjie
 */
import { DEFAULT_BEAM_COLORS, type ConquerorsStaticPatchConfig } from '@shared/atlas-marks'
import { addRecruitVisibility, recruitVisibilityAssets, NAME_AO, type RecruitNameAtlas } from './recruit-beam'
import type { RecruitCell } from '@shared/recruit-beam'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import { matchesTroopTier, normalizeTroopIds, type TroopTier } from '@shared/troop-id'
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
  type StringColumn
} from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'
import { attachBeacon, beamAo, beamMaterials, EGM_CORRUPTED_PIN, EGM_MAP_PIN, filterBeamMat } from './maps'
import { EGM_AREA_OFFSET, WA_ID_COL } from './rumours'

export const CONQ_HIDEOUT_AREA_ID = 'PlayerAtlasHideout'
export const CONQ_RECRUIT_AREA_ID = 'Conquerors_Endgame_Recruit'

/** 默认 T0 追梦藏身处奖励 ID（绯红三星高亮）。 */
export const DEFAULT_T0_HIDEOUT_IDS = new Set([
  'Mageblood',
  'Headhunter',
  'CurrencyDuplicatex1',
  'KalandrasTouch',
  'Astramentis',
  'DreamFragments',
  'Temporalis',
  'OriginalSin'
])

/** 默认 T1 高价值藏身处奖励 ID（锻金一星高亮）。 */
export const DEFAULT_T1_HIDEOUT_IDS = new Set([
  'CurrencyModValuesx10',
  'CurrencyModValuesx5',
  'CurrencyModValuesx3',
  'CurrencyModValuesx1',
  'CurrencyAddEquipmentSocketx10',
  'Ingenuity'
])

export const CONQ_BEAM_SPECS = {
  hideout: {
    areaId: CONQ_HIDEOUT_AREA_ID,
    pinIdMatch: 'PlayerAtlasHideout',
    prefix: 'PotConqHideout',
    aoPath: 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_conq_hideout_beam.ao',
    mats: beamMaterials('pot_conq_hideout_lightbeam')
  },
  recruit: {
    areaId: CONQ_RECRUIT_AREA_ID,
    pinIdMatch: 'Conquerors_Recruit',
    prefix: 'PotConqRecruit',
    aoPath: 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_conq_recruit_beam.ao',
    mats: beamMaterials('pot_conq_recruit_lightbeam')
  }
} as const

export type ConquerorsBeamKind = keyof typeof CONQ_BEAM_SPECS

const PIN_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const MISC_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const MISC_AO_COL: StringColumn = { name: 'AOFile', offset: 8 }
const MISC_HASH = 40
const PIN_STATE_COLS = [8, 24, 40, 56]

const REWARD_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const REWARD_NAME_COL: StringColumn = { name: 'Name', offset: 30, localized: true }
const TROOP_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const TROOP_NAME_COL: StringColumn = { name: 'Name', offset: 29, localized: true }

/** 征服者静态补丁需要提取的 .datc64 路径。 */
export function conquerorsTablePaths(clientLang: string): {
  rewardsEn: string
  rewardsLoc: string
  troopsEn: string
  troopsLoc: string
} {
  const lang = clientLang.trim().toLowerCase()
  const loc = (name: string): string =>
    !lang || lang === 'english' ? `data/balance/${name}.datc64` : `data/balance/${lang}/${name}.datc64`
  return {
    rewardsEn: 'data/balance/endgameplayerhideoutrewards.datc64',
    rewardsLoc: loc('endgameplayerhideoutrewards'),
    troopsEn: 'data/balance/conquerorstrooptypes.datc64',
    troopsLoc: loc('conquerorstrooptypes')
  }
}

const fnv1a = (s: string): number => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0
  return h
}

function offsets(schema?: DatSchemaFile | null) {
  const egmMapPin = schemaColOffset('EndgameMaps', 'MapPin', EGM_MAP_PIN, schema)
  const egmCorruptedPin = schemaColOffset('EndgameMaps', 'CorruptedPin', EGM_CORRUPTED_PIN, schema)
  const egmArea = schemaColOffset('EndgameMaps', 'WorldArea', EGM_AREA_OFFSET, schema)
  const pinIdCol: StringColumn = { name: 'Id', offset: schemaColOffset('EndgameMapPins', 'Id', PIN_ID_COL.offset, schema) }
  const pinStateCols = [
    schemaColOffset('EndgameMapPins', 'UnreachablePin', PIN_STATE_COLS[0], schema),
    schemaColOffset('EndgameMapPins', 'ReachablePin', PIN_STATE_COLS[1], schema),
    schemaColOffset('EndgameMapPins', 'SelectedPin', PIN_STATE_COLS[2], schema),
    schemaColOffset('EndgameMapPins', 'FailedPin', PIN_STATE_COLS[3], schema)
  ]
  const miscIdCol: StringColumn = { name: 'Id', offset: schemaColOffset('MiscAnimated', 'Id', MISC_ID_COL.offset, schema) }
  const miscAoCol: StringColumn = { name: 'AOFile', offset: schemaColOffset('MiscAnimated', 'AOFile', MISC_AO_COL.offset, schema) }
  const miscHash = schemaColOffset('MiscAnimated', 'Hash', MISC_HASH, schema)
  const waIdCol: StringColumn = { name: 'Id', offset: schemaColOffset('WorldAreas', 'Id', WA_ID_COL.offset, schema) }
  return { egmMapPin, egmCorruptedPin, egmBeamCols: [egmMapPin, egmCorruptedPin], egmArea, pinIdCol, pinStateCols, miscIdCol, miscAoCol, miscHash, waIdCol }
}

/** 找出藏身处/招募据点对应的源图钉行号及需要提取的 .ao / .mat 模板路径。 */
export function collectConquerorsBeamSources(
  egmEnBuf: Buffer,
  waEnBuf: Buffer,
  pinsBuf: Buffer,
  miscBuf: Buffer,
  cfg: Pick<ConquerorsStaticPatchConfig, 'hideoutBeam' | 'recruitBeam'>,
  schema?: DatSchemaFile | null
): { byKind: Partial<Record<ConquerorsBeamKind, number[]>>; extractPaths: string[] } {
  const o = offsets(schema)
  const egm = parseDat(egmEnBuf)
  const wa = parseDat(waEnBuf)
  const p = parseDat(pinsBuf)
  const m = parseDat(miscBuf)
  if (schema) {
    assertDatTableCanary('EndgameMaps', egm, schema)
    assertDatTableCanary('WorldAreas', wa, schema)
    assertDatTableCanary('EndgameMapPins', p, schema)
    assertDatTableCanary('MiscAnimated', m, schema)
  }

  const areaByRow = new Map<number, string>()
  for (let r = 0; r < wa.rowCount; r++) areaByRow.set(r, readCellString(wa, r, o.waIdCol))

  const wantedKinds: ConquerorsBeamKind[] = []
  if (cfg.hideoutBeam) wantedKinds.push('hideout')
  if (cfg.recruitBeam) wantedKinds.push('recruit')

  const byKind: Partial<Record<ConquerorsBeamKind, number[]>> = {}
  const extractPaths = new Set<string>()

  for (const kind of wantedKinds) {
    const areaTarget = CONQ_BEAM_SPECS[kind].areaId
    const pinSet = new Set<number>()
    for (let row = 0; row < egm.rowCount; row++) {
      const aRow = readForeignRowId(egm, row, o.egmArea)
      if (aRow === null || areaByRow.get(aRow) !== areaTarget) continue
      for (const col of o.egmBeamCols) {
        const pin = readForeignRowId(egm, row, col)
        if (pin !== null && pin < p.rowCount) pinSet.add(pin)
      }
    }
    if (pinSet.size > 0) {
      byKind[kind] = [...pinSet]
      for (const mat of CONQ_BEAM_SPECS[kind].mats) {
        extractPaths.add(mat.source.toLowerCase())
      }
      for (const pin of pinSet) {
        for (const col of o.pinStateCols) {
          const src = readForeignRowId(p, pin, col)
          if (src !== null && src < m.rowCount) {
            extractPaths.add(readCellString(m, src, o.miscAoCol).toLowerCase())
          }
        }
      }
    }
  }
  return { byKind, extractPaths: [...extractPaths] }
}

/**
 * 为藏身处/招募据点追加独立颜色 3D 垂直光柱图钉，
 * 改写 endgamemaps（支持与关键词地图光柱串联叠加；招募据点按全部或已识别坐标生成材质）。
 */
export function applyConquerorsBeams(params: {
  pinsBuf: Buffer
  miscBuf: Buffer
  egmLocBuf: Buffer
  egmEnBuf: Buffer | null
  waEnBuf: Buffer
  byKind: Partial<Record<ConquerorsBeamKind, number[]>>
  readAsset: (pathLower: string) => Buffer
  recruitCells?: RecruitCell[]
  names?: RecruitNameAtlas
  colors?: typeof DEFAULT_BEAM_COLORS
  schema?: DatSchemaFile | null
}): {
  pins: Buffer
  misc: Buffer
  egmLoc: Buffer
  egmEn: Buffer | null
  additions: { path: string; data: Buffer }[]
} {
  const o = offsets(params.schema)
  const colors = params.colors ?? DEFAULT_BEAM_COLORS
  let p = parseDat(params.pinsBuf)
  let m = parseDat(params.miscBuf)
  const wa = parseDat(params.waEnBuf)
  const areaByRow = new Map<number, string>()
  for (let r = 0; r < wa.rowCount; r++) areaByRow.set(r, readCellString(wa, r, o.waIdCol))

  const hashes = new Set<number>()
  for (let r = 0; r < m.rowCount; r++) hashes.add(m.buffer.readUInt32LE(m.fixedStart + r * m.rowLen + o.miscHash))

  const additions: { path: string; data: Buffer }[] = []
  const addedPaths = new Set<string>()
  const pushAddition = (path: string, data: Buffer): void => {
    const k = path.toLowerCase()
    if (addedPaths.has(k)) return
    addedPaths.add(k)
    additions.push({ path: k, data })
  }
  const areaPinRemap = new Map<string, Map<number, number>>()

  for (const kind of Object.keys(params.byKind) as ConquerorsBeamKind[]) {
    const sourcePins = params.byKind[kind] ?? []
    if (!sourcePins.length) continue
    const spec = CONQ_BEAM_SPECS[kind]
    const cells = kind === 'recruit' ? params.recruitCells : undefined
    if (cells) {
      if (!cells.length) continue
      for (const asset of recruitVisibilityAssets(cells, params.names)) pushAddition(asset.path, asset.data)
    }
    for (const mat of spec.mats) {
      const tinted = filterBeamMat(params.readAsset(mat.source.toLowerCase()), colors[kind], mat.layer)
      pushAddition(mat.target, cells ? addRecruitVisibility(tinted) : tinted)
    }

    pushAddition(spec.aoPath, beamAo(spec.mats))
    const newMisc = new Map<number, number>()
    const pinMap = new Map<number, number>()
    const cloneMisc = (src: number): number => {
      const hit = newMisc.get(src)
      if (hit !== undefined) return hit
      const srcAo = readCellString(m, src, o.miscAoCol)
      const file = srcAo.split('/').pop() ?? ''
      const newAo = `${srcAo.slice(0, srcAo.length - file.length)}pot_${kind}_${file}`
      const built = attachBeacon(params.readAsset(srcAo.toLowerCase()), spec.aoPath)
      pushAddition(newAo, cells && params.names ? attachBeacon(built, NAME_AO) : built)
      const id = `${spec.prefix}${readCellString(m, src, o.miscIdCol)}`
      let hash = fnv1a(id)
      while (hashes.has(hash)) hash = (hash + 1) >>> 0
      hashes.add(hash)
      const row = copyRow(m, src)
      row.writeUInt32LE(hash, o.miscHash)
      const target = m.rowCount
      m = parseDat(appendRow(m, row))
      m = parseDat(
        rewriteCells(m, [
          { row: target, col: o.miscIdCol, newValue: id },
          { row: target, col: o.miscAoCol, newValue: newAo }
        ])
      )
      newMisc.set(src, target)
      return target
    }

    for (const pin of sourcePins) {
      const row = copyRow(p, pin)
      for (const col of o.pinStateCols) {
        const src = readForeignRowId(p, pin, col)
        if (src !== null) setRowForeignId(row, col, cloneMisc(src))
      }
      const target = p.rowCount
      p = parseDat(appendRow(p, row))
      p = parseDat(
        rewriteCells(p, [{ row: target, col: o.pinIdCol, newValue: `${spec.prefix}${readCellString(p, pin, o.pinIdCol)}` }])
      )
      pinMap.set(pin, target)
    }
    areaPinRemap.set(spec.areaId, pinMap)
  }

  const patchEgm = (buf: Buffer): Buffer => {
    const egm = parseDat(buf)
    const edits: { row: number; colOffset: number; id: number }[] = []
    for (let row = 0; row < egm.rowCount; row++) {
      const aRow = readForeignRowId(egm, row, o.egmArea)
      const areaId = aRow === null ? undefined : areaByRow.get(aRow)
      if (!areaId) continue
      const pinMap = areaPinRemap.get(areaId)
      if (!pinMap) continue
      for (const col of o.egmBeamCols) {
        const cur = readForeignRowId(egm, row, col)
        const next = cur === null ? undefined : pinMap.get(cur)
        if (next !== undefined) edits.push({ row, colOffset: col, id: next })
      }
    }
    return edits.length ? rewriteForeignIds(egm, edits) : buf
  }

  return {
    pins: p.buffer,
    misc: m.buffer,
    egmLoc: patchEgm(params.egmLocBuf),
    egmEn: params.egmEnBuf ? patchEgm(params.egmEnBuf) : null,
    additions
  }
}

/**
 * 改写客户端语言版 endgameplayerhideoutrewards.datc64：
 * 为 T0 追梦奖励加绯红三星标签，为 T1 高价值奖励加锻金一星标签（幂等）。
 */
export function highlightHideoutRewardsDat(
  rewardsLocBuf: Buffer,
  rewardsEnBuf: Buffer,
  watchIds: readonly string[] = [],
  muteIds: readonly string[] = []
): Buffer | null {
  const loc = parseDat(rewardsLocBuf)
  const en = parseDat(rewardsEnBuf)
  if (loc.rowCount !== en.rowCount) throw new Error('endgameplayerhideoutrewards 语言表与英文表行数不一致')
  if (loc.rowLen < REWARD_NAME_COL.offset + 8 || en.rowLen < REWARD_ID_COL.offset + 8) {
    throw new Error(`endgameplayerhideoutrewards 行宽异常：${loc.rowLen}`)
  }
  const watch = new Set(watchIds)
  const mute = new Set(muteIds)
  const edits: CellEdit[] = []
  for (let r = 0; r < en.rowCount; r++) {
    const id = readCellString(en, r, REWARD_ID_COL)
    if (!id || mute.has(id)) continue
    const name = readCellString(loc, r, REWARD_NAME_COL)
    if (!name || name.startsWith('<rgb(')) continue
    if (DEFAULT_T0_HIDEOUT_IDS.has(id) || watch.has(id)) {
      edits.push({ row: r, col: REWARD_NAME_COL, newValue: `<rgb(255,77,109)>{★★★ ${name}}` })
    } else if (DEFAULT_T1_HIDEOUT_IDS.has(id)) {
      edits.push({ row: r, col: REWARD_NAME_COL, newValue: `<rgb(255,204,77)>{★ ${name}}` })
    }
  }
  return edits.length ? rewriteCells(loc, edits) : null
}

/**
 * 改写客户端语言版 conquerorstrooptypes.datc64：
 * 为玩家收藏兵种（含基础 / Veteran / Elite）注入亮青/亮金醒目标记（幂等）。
 */
export function highlightTroopTypesDat(
  troopsLocBuf: Buffer,
  troopsEnBuf: Buffer,
  starredTroops: readonly string[],
  minTier: TroopTier = 'basic'
): Buffer | null {
  if (starredTroops.length === 0) return null
  const loc = parseDat(troopsLocBuf)
  const en = parseDat(troopsEnBuf)
  if (loc.rowCount !== en.rowCount) throw new Error('conquerorstrooptypes 语言表与英文表行数不一致')
  if (loc.rowLen < TROOP_NAME_COL.offset + 8 || en.rowLen < TROOP_NAME_COL.offset + 8) {
    throw new Error(`conquerorstrooptypes 行宽异常：${loc.rowLen}`)
  }
  const starred = new Set(normalizeTroopIds(starredTroops))
  const names = new Map<string, string>()
  for (let r = 0; r < en.rowCount; r++) {
    names.set(readCellString(en, r, TROOP_ID_COL), readCellString(en, r, TROOP_NAME_COL))
  }
  const edits: CellEdit[] = []
  for (let r = 0; r < en.rowCount; r++) {
    const id = readCellString(en, r, TROOP_ID_COL)
    const candidate = id.replace(/(?:Veteran|Elite)$/, '')
    const baseId = names.get(candidate) === names.get(id) ? candidate : id
    if (!id || !starred.has(baseId)) continue
    const name = readCellString(loc, r, TROOP_NAME_COL)
    if (!name || name.startsWith('<rgb(')) continue
    const tier = baseId === id ? 'basic' : id.endsWith('Elite') ? 'elite' : 'veteran'
    if (!matchesTroopTier(tier, minTier)) continue
    const isElite = tier === 'elite'
    const rgb = isElite ? '255,215,90' : '56,189,248'
    const prefix = isElite ? '★★ ' : '★ '
    edits.push({ row: r, col: TROOP_NAME_COL, newValue: `<rgb(${rgb})>{${prefix}${name}}` })
  }
  return edits.length ? rewriteCells(loc, edits) : null
}
