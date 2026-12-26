/**
 * PoE2 1.0 征服者异界游戏原生 3D 光柱与文本着色补丁（100% 实机验证 FixedMesh 光柱 + 原生搜索框 HighlightEPK 光柱）：
 *   1. PlayerAtlasHideout（全异界仅 ~1–5 个玩家藏身处）：
 *      直接替换图钉 FixedMesh 为 WorldMap 原生 4474 高度垂直光柱网格（FarudinCitadelMap_pin_01.fmt，保留原硬币各状态材质），
 *      复用 maps.ts 实机验证的 tintBeamMat 渲染绯红 HDR 垂直光柱（[1.0, 0.12, 0.24]，彻底剥离城塞闪电 farudin_midline.ao 与音效），
 *      未到达/可到达/选中/失败全状态清晰可见，完成后自动恢复普通完成硬币。
 *   2. EndgameMapPins +0x58（HighlightEPK，游戏内搜索框命中时由 0x140DC27C0 挂载、清空时由 0x140DC2700 卸载）：
 *      升级 PlayerAtlasHideout 与 Conquerors_Recruit 的原生 3D 搜索高亮 EPK，挂载 4474 高度天青 HDR 垂直光柱
 *      pot_conq_search_beam.ao（透明硬币与底座 + 官方大号脉冲底圈 highlight_circle_large.ao，零闪电零音效）；
 *      仅游戏内搜索框命中的招募据点/藏身处自动升起通天光柱，未命中或清空搜索框后零残留。
 *   3. 客户端语言版 endgameplayerhideoutrewards.datc64：T0/T1 高价值奖励注入 <rgb(...)> 醒目前缀；
 *   4. 客户端语言版 conquerorstrooptypes.datc64：收藏兵种（基础/老兵/精英全品级）注入 <rgb(...)> 醒目前缀。
 *
 * author: wangjie
 */
import type { ConquerorsStaticPatchConfig } from '@shared/atlas-marks'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import { baseTroopId } from '@shared/atlas-nav'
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
import { decodeUtf16, encodeUtf16Bom } from '../fx/transforms'
import { BEAM_MATS, EGM_CORRUPTED_PIN, EGM_MAP_PIN, tintBeamMat } from './maps'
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

const TEX = 'Art/Models/Terrain/WorldMap/Maps/Textures/'
const BEAM_MESH = 'Art/Models/Terrain/WorldMap/Maps/Decorations/CitadelPins/FarudinCitadelMap_pin_01.fmt'
const TRANSPARENT_MAT = 'Art/Textures/masks/transparentobjectsc.mat:0'

/** 原生搜索框命中高亮（HighlightEPK +0x58）：叠加官方底圈与 4474 高度天青 HDR 3D 垂直光柱，零闪电零音效。 */
const HIGHLIGHT_SMALL_MAT =
  'Metadata/Effects/Environment/EndGame_World_Map/pins_highlight/mat/world_map_pin_highlight_small.mat'
export const HIGHLIGHT_CIRCLE_LARGE_AO =
  'Metadata/Effects/Environment/EndGame_World_Map/pins_highlight/highlight_circle_large.ao'
export const CONQ_SEARCH_BEAM_AO =
  'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_conq_search_beam.ao'
export const CONQ_SEARCH_BEAM_COLOR: [number, number, number] = [0.12, 0.88, 1.0]
export const CONQ_SEARCH_BEAM_MATS = [
  { source: BEAM_MATS[0].source, target: `${TEX}pot_conq_search_lightbeam.mat` },
  { source: BEAM_MATS[1].source, target: `${TEX}pot_conq_search_lightbeam_secondary.mat` }
] as const
export const CONQ_PIN_HIGHLIGHT_EPK =
  'Metadata/Effects/Environment/EndGame_World_Map/pins_highlight/epk/pot_conq_pin_highlight.epk'

export const CONQ_BEAM_SPECS = {
  hideout: {
    areaId: CONQ_HIDEOUT_AREA_ID,
    pinIdMatch: 'PlayerAtlasHideout',
    prefix: 'PotConqHideout',
    aoPath: 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_conq_hideout_beam.ao',
    // T0 绯红垂直 3D 光柱（实机验证 HDR 亮度，无城塞闪电、无音效）
    color: [1.0, 0.12, 0.24] as [number, number, number],
    mats: [
      { source: BEAM_MATS[0].source, target: `${TEX}pot_conq_hideout_lightbeam.mat` },
      { source: BEAM_MATS[1].source, target: `${TEX}pot_conq_hideout_lightbeam_secondary.mat` }
    ]
  },
  recruit: {
    areaId: CONQ_RECRUIT_AREA_ID,
    pinIdMatch: 'Conquerors_Recruit',
    prefix: 'PotConqRecruit',
    aoPath: 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_conq_recruit_beam.ao',
    // 天青垂直 3D 光柱（仅当显式启用 recruitBeam 时使用；UI 默认关闭绝不铺满 677 个普通据点）
    color: [0.16, 0.78, 1.0] as [number, number, number],
    mats: [
      { source: BEAM_MATS[0].source, target: `${TEX}pot_conq_recruit_lightbeam.mat` },
      { source: BEAM_MATS[1].source, target: `${TEX}pot_conq_recruit_lightbeam_secondary.mat` }
    ]
  }
} as const

export type ConquerorsBeamKind = keyof typeof CONQ_BEAM_SPECS

const PIN_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const PIN_HIGHLIGHT_EPK_COL: StringColumn = { name: 'HighlightEPK', offset: 0x58 }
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

/** 构造无城塞闪电、无音效的纯净 3D 垂直光柱图钉 .ao（保留原硬币各状态颜色）。 */
function cleanPillarPinAo(kind: ConquerorsBeamKind, coinMat: string, hideBase = false): Buffer {
  const spec = CONQ_BEAM_SPECS[kind]
  const meshLines = [
    `\t\tfixed_mesh = "${BEAM_MESH}"`,
    `\t\tloftedSurfaceShape9 = "${spec.mats[0].target}:0"`,
    `\t\tloftedSurfaceShape8 = "${spec.mats[1].target}:0"`,
    `\t\tloftedSurfaceShape7 = "${spec.mats[0].target}:0"`,
    `\t\tEGM_MapPin01Shape = "${coinMat}"`
  ]
  if (hideBase) meshLines.push(`\t\tMapPinBase07_04Shape = "${TRANSPARENT_MAT}"`)
  return encodeUtf16Bom(
    [
      'version 3',
      'extends "Metadata/FmtParent"',
      '',
      'client',
      '{',
      '\tFixedMesh',
      '\t{',
      ...meshLines,
      '\t}',
      '}',
      ''
    ].join('\r\n')
  )
}

/** 纯垂直光柱附件模型（硬币与底座透明，供无硬币图钉挂接使用；无闪电、无音效）。 */
export function conquerorsBeamAo(kind: ConquerorsBeamKind): Buffer {
  return cleanPillarPinAo(kind, TRANSPARENT_MAT, true)
}

/**
 * 构造搜索命中专用的 4474 高度天青 HDR 垂直 3D 光柱 .ao（硬币与底座全透明，保留官方大号脉冲底圈，无闪电、无音效）。
 */
export function conquerorsSearchBeamAo(): Buffer {
  return encodeUtf16Bom(
    [
      'version 3',
      'extends "Metadata/FmtParent"',
      '',
      'AttachedAnimatedObject',
      '{',
      `\tattached_object = "<root> ${HIGHLIGHT_CIRCLE_LARGE_AO}"`,
      '}',
      '',
      'client',
      '{',
      '\tFixedMesh',
      '\t{',
      `\t\tfixed_mesh = "${BEAM_MESH}"`,
      `\t\tloftedSurfaceShape9 = "${CONQ_SEARCH_BEAM_MATS[0].target}:0"`,
      `\t\tloftedSurfaceShape8 = "${CONQ_SEARCH_BEAM_MATS[1].target}:0"`,
      `\t\tloftedSurfaceShape7 = "${CONQ_SEARCH_BEAM_MATS[0].target}:0"`,
      `\t\tEGM_MapPin01Shape = "${TRANSPARENT_MAT}"`,
      `\t\tMapPinBase07_04Shape = "${TRANSPARENT_MAT}"`,
      '\t}',
      '}',
      ''
    ].join('\r\n')
  )
}

/**
 * 构造升级版 HighlightEPK（EndgameMapPins +0x58）：
 * 复用官方 world_map_pin_highlight_small.mat 高亮通道，并挂接 4474 高度原生 3D 垂直光柱 pot_conq_search_beam.ao。
 * 游戏内搜索框命中时由 0x140DC27C0 自动挂载、清空搜索框时由 0x140DC2700 自动卸载。
 */
export function conquerorsHighlightEpk(): { path: string; data: Buffer } {
  const epkText = [
    'RenderPasses ',
    '{',
    '    "passes": [',
    '        {',
    '            "is_main": false,',
    '            "type": "StandAlone",',
    `            "filename": "${HIGHLIGHT_SMALL_MAT}"`,
    '        }',
    '    ]',
    '}',
    `AttachedObject "<root>" "${CONQ_SEARCH_BEAM_AO}"`,
    ''
  ].join('\r\n')
  return {
    path: CONQ_PIN_HIGHLIGHT_EPK.toLowerCase(),
    data: encodeUtf16Bom(epkText)
  }
}

/**
 * 为图钉 .ao 施加纯净 3D 垂直光柱：
 * - 带标准硬币材质（MapCoin01_*）的图钉（如 PlayerAtlasHideout 四态）：直接改写为实机验证的
 *   4474 高度 FixedMesh 垂直光柱（保留原硬币各状态颜色，彻底无城塞闪电、无音效）；
 * - 无标准硬币的图钉（如征服者旗帜）：保留原模型，在 <root> 追加纯净光柱模型。
 */
export function buildConquerorsPinAo(ao: Buffer, kind: ConquerorsBeamKind): Buffer {
  const text = decodeUtf16(ao)
  const coin = text.match(/= "([^"]*MapCoin01_[^"]*)"/)
  if (coin) return cleanPillarPinAo(kind, coin[1])
  return attachCustomBeacon(ao, CONQ_BEAM_SPECS[kind].aoPath)
}

/** 把指定路径的自定义光柱模型追加挂进目标图钉 .ao（幂等，保留原挂件索引顺序）。 */
export function attachCustomBeacon(ao: Buffer, beamAoPath: string, scale?: string): Buffer {
  const text = decodeUtf16(ao)
  if (text.includes(beamAoPath)) return ao
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = [`\tattached_object = "<root> ${beamAoPath}"`]
  if (scale) lines.push(`\t\tattached_object_scale = "${scale}"`)
  const block = text.match(/^AttachedAnimatedObject\r?\n\{[\s\S]*?\r?\n\}/m)
  if (block && block.index !== undefined) {
    const closeAt = block.index + block[0].length - 1
    return encodeUtf16Bom(text.slice(0, closeAt) + lines.join(nl) + nl + text.slice(closeAt))
  }
  const ext = text.match(/^extends "[^"]*"\r?\n/m)
  if (!ext || ext.index === undefined) throw new Error('图钉 .ao 缺少 extends 行')
  const at = ext.index + ext[0].length
  return encodeUtf16Bom(text.slice(0, at) + ['', 'AttachedAnimatedObject', '{', ...lines, '}', ''].join(nl) + text.slice(at))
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
  cfg: ConquerorsStaticPatchConfig,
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
 * 为藏身处/招募据点追加独立颜色 3D 垂直光柱图钉，并升级 EndgameMapPins +0x58（HighlightEPK），
 * 改写 endgamemaps（支持与重点地图光柱串联叠加；recruitBeam 关闭时绝不点亮普通招募据点，仅升级其高亮 EPK）。
 */
export function applyConquerorsBeams(params: {
  pinsBuf: Buffer
  miscBuf: Buffer
  egmLocBuf: Buffer
  egmEnBuf: Buffer | null
  waEnBuf: Buffer
  byKind: Partial<Record<ConquerorsBeamKind, number[]>>
  readAsset: (pathLower: string) => Buffer
  enableHighlightEpk?: boolean
  schema?: DatSchemaFile | null
}): {
  pins: Buffer
  misc: Buffer
  egmLoc: Buffer
  egmEn: Buffer | null
  additions: { path: string; data: Buffer }[]
} {
  const o = offsets(params.schema)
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
    for (const mat of spec.mats) {
      pushAddition(mat.target, tintBeamMat(params.readAsset(mat.source.toLowerCase()), spec.color))
    }

    let needBeamAo = false
    const newMisc = new Map<number, number>()
    const pinMap = new Map<number, number>()
    const cloneMisc = (src: number): number => {
      const hit = newMisc.get(src)
      if (hit !== undefined) return hit
      const srcAo = readCellString(m, src, o.miscAoCol)
      const file = srcAo.split('/').pop() ?? ''
      const newAo = `${srcAo.slice(0, srcAo.length - file.length)}pot_${kind}_${file}`
      const built = buildConquerorsPinAo(params.readAsset(srcAo.toLowerCase()), kind)
      if (decodeUtf16(built).includes(spec.aoPath)) needBeamAo = true
      pushAddition(newAo, built)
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
    if (needBeamAo) pushAddition(spec.aoPath, conquerorsBeamAo(kind))
    areaPinRemap.set(spec.areaId, pinMap)
  }

  // 升级 EndgameMapPins +0x58（HighlightEPK）为 4474 高度天青 HDR 3D 垂直光柱高亮（金丝雀校验行宽与 .epk 后缀）
  if (params.enableHighlightEpk && p.rowLen >= PIN_HIGHLIGHT_EPK_COL.offset + 8) {
    const hlEdits: CellEdit[] = []
    for (let r = 0; r < p.rowCount; r++) {
      const id = readCellString(p, r, o.pinIdCol)
      const isTarget =
        id === CONQ_BEAM_SPECS.hideout.pinIdMatch ||
        id.startsWith(CONQ_BEAM_SPECS.hideout.prefix) ||
        id === CONQ_BEAM_SPECS.recruit.pinIdMatch ||
        id.startsWith(CONQ_BEAM_SPECS.recruit.prefix)
      if (!isTarget) continue
      const curEpk = readCellString(p, r, PIN_HIGHLIGHT_EPK_COL)
      if (!curEpk.toLowerCase().endsWith('.epk')) continue
      hlEdits.push({ row: r, col: PIN_HIGHLIGHT_EPK_COL, newValue: CONQ_PIN_HIGHLIGHT_EPK })
    }
    if (hlEdits.length > 0) {
      p = parseDat(rewriteCells(p, hlEdits))
      for (const mat of CONQ_SEARCH_BEAM_MATS) {
        pushAddition(mat.target, tintBeamMat(params.readAsset(mat.source.toLowerCase()), CONQ_SEARCH_BEAM_COLOR))
      }
      pushAddition(CONQ_SEARCH_BEAM_AO, conquerorsSearchBeamAo())
      const epk = conquerorsHighlightEpk()
      pushAddition(epk.path, epk.data)
    }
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
  starredTroops: readonly string[]
): Buffer | null {
  if (starredTroops.length === 0) return null
  const loc = parseDat(troopsLocBuf)
  const en = parseDat(troopsEnBuf)
  if (loc.rowCount !== en.rowCount) throw new Error('conquerorstrooptypes 语言表与英文表行数不一致')
  if (loc.rowLen < TROOP_NAME_COL.offset + 8 || en.rowLen < TROOP_ID_COL.offset + 8) {
    throw new Error(`conquerorstrooptypes 行宽异常：${loc.rowLen}`)
  }
  const starred = new Set(starredTroops.map((id) => baseTroopId(id)))
  const edits: CellEdit[] = []
  for (let r = 0; r < en.rowCount; r++) {
    const id = readCellString(en, r, TROOP_ID_COL)
    if (!id || !starred.has(baseTroopId(id))) continue
    const name = readCellString(loc, r, TROOP_NAME_COL)
    if (!name || name.startsWith('<rgb(')) continue
    const isElite = id.endsWith('Elite')
    const rgb = isElite ? '255,215,90' : '56,189,248'
    const prefix = isElite ? '★★ ' : '★ '
    edits.push({ row: r, col: TROOP_NAME_COL, newValue: `<rgb(${rgb})>{${prefix}${name}}` })
  }
  return edits.length ? rewriteCells(loc, edits) : null
}
