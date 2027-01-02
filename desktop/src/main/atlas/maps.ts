/**
 * 异界地图关键词标记：未完成时加光柱，地图名改为 C 档橙色「★自定义文字 · 地图名」或「★地图名」（提示框标题与放换界石窗口都显示）。
 * 调研：doc/research/game/atlas-map-beacon.md
 *
 * 光柱：按关键词地图原来的「未完成图钉」（偏移 60）和「腐化图钉」（偏移 108，异界上被腐化区域里的节点用）各复制
 * 一份，未完成各状态的 .ao 保留原图钉模型和材质，挂上只有光柱的模型 pot_marked_beam.ao。
 * miscanimated 末尾追加对应行，endgamemappins 末尾追加复制出的
 * 图钉行（完成状态不动）；关键词地图的 60、108 两列指向新行，「已完成图钉」（偏移 132）不动，打完后光柱消失。
 * 异界塔本身未完成时就有光柱，不再处理。
 * 玩法区域（祭祀紫色区域、裂隙、深渊、迷雾、神庙）的节点由布局表 endgamemapatlas 逐格覆盖成所有地图共用的玩法图钉，
 * 不走地图自己的图钉；有光柱时把这些格子的覆盖图钉置空，节点退回地图自己的图钉（玩法主题图钉随之变成普通硬币）。
 * 实测记录（2026-09-27）：直接换成城塞光柱图钉只在未到达时显示淡白光柱；挂异界塔的 TowerAvailable_BeaconFX
 * 不显示（塔的橙色光柱是塔模型自带的网格，这个特效只是塔顶的粒子）；换成城塞白色光柱图钉后，未腐化的节点显示
 * 淡白光柱，腐化区域的节点不变（当时只换了 60，没换 108）。
 * 文字：客户端语言版 worldareas 的地图名（偏移 8）。
 * 以区域 Id 为键（worldareas 偏移 0），不写死行号。
 * author: wangjie
 */
import {
  addRecruitVisibility,
  MAP_GAP_GRAPH,
  MECHANIC_VISIBILITY_PATHS,
  recruitVisibilityAssets,
  type RecruitNameAtlas
} from './recruit-beam'
import type { MechanicCell } from '@shared/recruit-beam'
import { FILTER_BEAM_MESH, beamRgb } from './filter-beam'
import { filterBeamColor } from '@shared/atlas-marks'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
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
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'
import { decodeUtf16, encodeUtf16Bom } from '../fx/transforms'
import { TIER_STYLE } from '@shared/filter/model'
import { EGM_AREA_OFFSET, WA_ID_COL, WA_NAME_COL } from './rumours'

export const EGM_MAP_PIN = 60
/** 腐化后的图钉（异界上被腐化区域里的节点用它，不走 60）。 */
export const EGM_CORRUPTED_PIN = 108
const PIN_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const MISC_ID_COL: StringColumn = { name: 'Id', offset: 0 }
const MISC_AO_COL: StringColumn = { name: 'AOFile', offset: 8 }
const MISC_HASH = 40
/** endgamemappins 的未完成状态列：未到达、可到达、选中、失败（完成状态 72 不动）。 */
const PIN_STATE_COLS = [8, 24, 40, 56]
/** 布局表 endgamemapatlas 的覆盖图钉列（foreignrow → endgamemappins）。 */
const ATLAS_MAP_PIN = 104
/** 玩法区域格子的覆盖图钉：置空后节点退回地图自己的图钉（含 1.0.0 征服者攻防玩法区）。 */
const LEAGUE_PINS = new Set([
  'Ritual',
  'Breach',
  'Abyss',
  'Delirium',
  'Incursion',
  'Conquerors_Defend',
  'Conquerors_AttackEzomyte',
  'Conquerors_AttackMaraketh',
  'Conquerors_AttackKarui',
  'Conquerors_AttackNoFaction'
])
/** 本身已有光柱的图钉（异界塔），不再加。 */
const PINS_WITH_BEACON = new Set(['DefaultTower'])
/** 光柱模型（新增文件），挂到各状态图钉上。 */
export const BEAM_AO = 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_marked_beam.ao'
const TEX = 'Art/Models/Terrain/WorldMap/Maps/Textures/'
const TRANSPARENT_MAT = 'Art/Textures/masks/transparentobjectsc.mat:0'

/** 光柱材质：以青铜城塞的两种光柱材质为模板，只换颜色曲线，作为新文件加入（游戏原材质不动）。 */
export function beamMaterials(prefix: string) {
  const secondary = `${TEX}lightbeam_Farudin_Secondary.mat`
  return [
    { layer: 'halo', source: `${TEX}lightbeam_Farudin.mat`, target: `${TEX}${prefix}.mat` },
    { layer: 'body', source: secondary, target: `${TEX}${prefix}_secondary.mat` },
    { layer: 'core', source: secondary, target: `${TEX}${prefix}_core.mat` }
  ] as const
}
export const BEAM_MATS = beamMaterials('pot_marked_lightbeam')

/**
 * 给光柱材质换颜色：Channel_LookUpColor 的「Color Look Up RGB」按亮度（time）查表输出 RGB。
 * 青铜城塞的曲线里 R 是主色（中段就到 0.85、之后满值），G 是缓升的暖色（最高约 0.48），B 只在最亮处抬一点。
 * 换色时目标颜色里最大的通道用原 R 曲线（主色），其余通道用原 G 曲线（归一化到 0–1）乘以目标分量；
 * 透明度曲线、倍数、贴图都不动。亮绿 (0.30, 1, 0.42) 中段约为 (0.09, 0.85, 0.13)，最亮处乘 HDR 倍数后接近绿白。
 */
export function tintBeamMat(mat: Buffer, rgb: [number, number, number]): Buffer {
  // 只在原文上替换三条曲线的 value 数字，其余字节不动：游戏按浮点读这些参数，
  // 整体 JSON 重新序列化会把 0.0 / 500.0 写成 0 / 500，材质随之失效（2026-09-27 实测光柱消失）。
  const text = decodeUtf16(mat)
  const start = text.indexOf('"Color Look Up RGB"')
  if (start < 0) throw new Error('光柱材质里找不到颜色曲线')
  const block = (ch: 'R' | 'G' | 'B'): { from: number; to: number } => {
    const from = text.indexOf(`"${ch}":{"points":[`, start)
    const to = from < 0 ? -1 : text.indexOf(']', from)
    if (from < 0 || to < 0) throw new Error(`光柱材质的颜色曲线缺 ${ch} 通道`)
    return { from, to }
  }
  const values = (b: { from: number; to: number }): number[] =>
    [...text.slice(b.from, b.to).matchAll(/"value":(-?[0-9.eE+-]+)/g)].map((m) => Number(m[1]))
  const blocks = { R: block('R'), G: block('G'), B: block('B') }
  const main = values(blocks.R)
  const rise = values(blocks.G)
  if (main.length !== rise.length || main.length !== values(blocks.B).length) throw new Error('光柱材质的颜色曲线点数不一致')
  const riseMax = Math.max(...rise) || 1
  const top = Math.max(...rgb)
  const curve = (w: number): number[] => (w >= top ? main : rise.map((v) => (v / riseMax) * (w / top)))
  const float = (n: number): string => {
    const s = String(Number(n.toFixed(6)))
    return /[.eE]/.test(s) ? s : `${s}.0`
  }
  const rewrite = (b: { from: number; to: number }, vs: number[]): string => {
    let i = 0
    return text.slice(b.from, b.to).replace(/"value":(-?[0-9.eE+-]+)/g, () => `"value":${float(vs[i++])}`)
  }
  // 从后往前替换，前面的下标不受影响
  let out = text
  for (const [ch, w] of [
    ['B', rgb[2]],
    ['G', rgb[1]],
    ['R', rgb[0]]
  ] as const) {
    const b = blocks[ch]
    out = out.slice(0, b.from) + rewrite(b, curve(w)) + out.slice(b.to)
  }
  return Buffer.from(out, 'utf16le')
}

/** 外晕保留流动纹理，主体稳定发色，最细的一层混入暖白形成过滤器式亮芯。 */
export function filterBeamMat(mat: Buffer, color: string, layer: typeof BEAM_MATS[number]['layer']): Buffer {
  const rgb = beamRgb(color)
  const tinted = tintBeamMat(mat, rgb).toString('utf16le')
  const start = tinted.indexOf('"Color Look Up RGB"')
  const peak = Math.max(...rgb) || 1
  const channels = ['R', 'G', 'B', 'A']
  const body = tinted.slice(start).replace(/"([RGBA])":\{"points":\[[^\]]+\]/g, (curve, ch: string) => {
    const component = rgb[channels.indexOf(ch)] ?? peak
    const linear = (component / peak) ** 2.2
    const floor = ch === 'A' ? 1 : layer === 'core' ? 0.54 + 0.46 * linear : linear
    const texture = layer === 'halo' ? 0.58 : 0.07
    return curve.replace(/"value":(-?[0-9.eE+-]+)/g, (_, v: string) =>
      `"value":${(floor * (1 - texture) + Number(v) * texture).toFixed(6)}`)
  })
  return Buffer.from(tinted.slice(0, start) + body.replace(
    /("Final Color Multiplier","parameters":\[\{"value":)[0-9.eE+-]+/,
    (_, prefix: string) => prefix + ({ halo: '0.34', body: '2.15', core: '2.8' }[layer])
  ), 'utf16le')
}

/** 只显示三层光柱。模板的硬币位于高底座上，两者都隐藏，地面标记沿用原图钉。 */
export function beamAo(mats: ReturnType<typeof beamMaterials> = BEAM_MATS): Buffer {
  return encodeUtf16Bom(
    [
      'version 3',
      'extends "Metadata/FmtParent"',
      '',
      'client',
      '{',
      '\tFixedMesh',
      '\t{',
      `\t\tfixed_mesh = "${FILTER_BEAM_MESH}"`,
      `\t\tloftedSurfaceShape9 = "${mats[2].target}:0"`,
      `\t\tloftedSurfaceShape8 = "${mats[1].target}:0"`,
      `\t\tloftedSurfaceShape7 = "${mats[0].target}:0"`,
      `\t\tEGM_MapPin01Shape = "${TRANSPARENT_MAT}"`,
      `\t\tMapPinBase07_04Shape = "${TRANSPARENT_MAT}"`,
      '\t}',
      '}',
      ''
    ].join('\r\n')
  )
}

/** 复制出的图钉行 Id 前缀（如 PotMarkedDefaultMap）。 */
export const MARKED_PIN_PREFIX = 'PotMarked'
/** 异界玩法坐标掩码光柱图钉前缀与独立模型/材质路径。 */
export const MECH_PIN_PREFIX = 'PotMech'
export const MECH_BEAM_AO = 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_mech_beam.ao'
export const MECH_BEAM_MATS = beamMaterials('pot_mech_lightbeam')

/** 用到的表路径（英文客户端时语言表即基准表）。 */
export function mapTablePaths(clientLang: string): {
  egmEn: string
  egmLoc: string
  waEn: string
  waLoc: string
  pins: string
  misc: string
  atlas: string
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
    misc: 'data/balance/miscanimated.datc64',
    atlas: 'data/balance/endgamemapatlas.datc64'
  }
}

function mapOffsets(schema?: DatSchemaFile | null) {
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
  const atlasMapPin = schemaColOffset('EndgameMapAtlas', 'OverridePin', ATLAS_MAP_PIN, schema)
  const waIdCol: StringColumn = { name: 'Id', offset: schemaColOffset('WorldAreas', 'Id', WA_ID_COL.offset, schema) }
  const waNameCol: StringColumn = { name: 'Name', offset: schemaColOffset('WorldAreas', 'Name', WA_NAME_COL.offset, schema), localized: true }
  return { egmMapPin, egmCorruptedPin, egmBeamCols: [egmMapPin, egmCorruptedPin], egmArea, pinIdCol, pinStateCols, miscIdCol, miscAoCol, miscHash, atlasMapPin, waIdCol, waNameCol }
}

/** 把玩法区域格子的覆盖图钉置空（全 0xFE 即 NULL），返回新字节；没有这类格子返回 null。 */
export function clearLeaguePins(atlas: Buffer, pins: Buffer, schema?: DatSchemaFile | null): Buffer | null {
  const o = mapOffsets(schema)
  const t = parseDat(atlas)
  const p = parseDat(pins)
  if (schema) {
    assertDatTableCanary('EndgameMapAtlas', t, schema)
    assertDatTableCanary('EndgameMapPins', p, schema)
  }
  if (t.rowLen < o.atlasMapPin + 16) throw new Error(`布局表行宽不符：${t.rowLen}`)
  const out = Buffer.from(t.buffer)
  let n = 0
  for (let row = 0; row < t.rowCount; row++) {
    const pin = readForeignRowId(t, row, o.atlasMapPin)
    if (pin === null || pin >= p.rowCount || !LEAGUE_PINS.has(readCellString(p, pin, o.pinIdCol))) continue
    const at = t.fixedStart + row * t.rowLen + o.atlasMapPin
    out.fill(0xfe, at, at + 16)
    n++
  }
  return n ? out : null
}

/** 区域 Id → worldareas 行号。 */
function areaRows(waEn: DatTable, waIdCol: StringColumn): Map<string, number> {
  const out = new Map<string, number>()
  for (let r = 0; r < waEn.rowCount; r++) out.set(readCellString(waEn, r, waIdCol), r)
  return out
}

/** endgamemaps 里关键词地图的行号（按区域 Id）。 */
function markedEgmRows(
  egm: DatTable,
  waEn: DatTable,
  maps: ReadonlySet<string>,
  egmArea: number,
  waIdCol: StringColumn
): Set<number> {
  const idByRow = new Map<number, string>()
  for (const [id, r] of areaRows(waEn, waIdCol)) idByRow.set(r, id)
  const out = new Set<number>()
  for (let row = 0; row < egm.rowCount; row++) {
    const area = readForeignRowId(egm, row, egmArea)
    const id = area === null ? undefined : idByRow.get(area)
    if (id && maps.has(id)) out.add(row)
  }
  return out
}

/** 要加光柱的地图原来用的未完成图钉与腐化图钉行号（去重；异界塔除外）。 */
export function beaconSourcePins(
  egmEn: Buffer,
  waEn: Buffer,
  pins: Buffer,
  maps: ReadonlySet<string>,
  schema?: DatSchemaFile | null
): number[] {
  const o = mapOffsets(schema)
  const egm = parseDat(egmEn)
  const wa = parseDat(waEn)
  const p = parseDat(pins)
  if (schema) {
    assertDatTableCanary('EndgameMaps', egm, schema)
    assertDatTableCanary('WorldAreas', wa, schema)
    assertDatTableCanary('EndgameMapPins', p, schema)
  }
  const out = new Set<number>()
  for (const row of markedEgmRows(egm, wa, maps, o.egmArea, o.waIdCol)) {
    const main = readForeignRowId(egm, row, o.egmMapPin)
    if (main === null || main >= p.rowCount || PINS_WITH_BEACON.has(readCellString(p, main, o.pinIdCol))) continue
    for (const col of o.egmBeamCols) {
      const pin = readForeignRowId(egm, row, col)
      if (pin !== null && pin < p.rowCount) out.add(pin)
    }
  }
  return [...out]
}

/** 这些图钉未完成各状态的 .ao 与光柱材质模板（index 路径，小写）；应用时先提取，作为光柱图钉的模板。 */
export function beaconAoSources(
  pins: Buffer,
  misc: Buffer,
  sourcePins: number[],
  schema?: DatSchemaFile | null
): string[] {
  const o = mapOffsets(schema)
  const p = parseDat(pins)
  const m = parseDat(misc)
  if (schema) {
    assertDatTableCanary('EndgameMapPins', p, schema)
    assertDatTableCanary('MiscAnimated', m, schema)
  }
  const out = new Set<string>()
  for (const pin of sourcePins) {
    for (const col of o.pinStateCols) {
      const src = readForeignRowId(p, pin, col)
      if (src !== null) out.add(readCellString(m, src, o.miscAoCol).toLowerCase())
    }
  }
  if (out.size) for (const mat of BEAM_MATS) out.add(mat.source.toLowerCase())
  return [...out]
}

/**
 * 在图钉 .ao 里挂上光柱模型：已有 AttachedAnimatedObject 块时追加到块尾（保留原挂件索引顺序），否则在 extends 行后新建一块。
 */
export function attachBeacon(ao: Buffer, beamAoPath = BEAM_AO): Buffer {
  const text = decodeUtf16(ao)
  if (text.includes(beamAoPath)) return ao
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = [`\tattached_object = "<root> ${beamAoPath}"`]
  const block = text.match(/^AttachedAnimatedObject\r?\n\{[\s\S]*?\r?\n\}/m)
  if (block && block.index !== undefined) {
    const closeAt = block.index + block[0].length - 1
    return encodeUtf16Bom(text.slice(0, closeAt) + lines.join(nl) + nl + text.slice(closeAt))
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
 * @param readAo 按 index 路径（小写）取原图钉 .ao 与光柱材质模板。
 */
export function buildBeaconPins(
  pins: Buffer,
  misc: Buffer,
  sourcePins: number[],
  readAo: (path: string) => Buffer,
  schema?: DatSchemaFile | null,
  color = filterBeamColor('C'),
  plate?: { slot: number; ao: string }
): BeaconPins {
  const o = mapOffsets(schema)
  let p = parseDat(pins)
  let m = parseDat(misc)
  if (schema) {
    assertDatTableCanary('EndgameMapPins', p, schema)
    assertDatTableCanary('MiscAnimated', m, schema)
  }
  const hashes = new Set<number>()
  for (let r = 0; r < m.rowCount; r++) hashes.add(m.buffer.readUInt32LE(m.fixedStart + r * m.rowLen + o.miscHash))
  // 不同地图经常共用 DefaultMap / CorruptedMap，按文字分配独立行和挂件。
  const prefix = plate ? 'pot_marked_' + plate.slot + '_' : 'pot_marked_'
  const idPrefix = plate ? MARKED_PIN_PREFIX + plate.slot + '_' : MARKED_PIN_PREFIX
  const beam = plate ? BEAM_AO.replace('marked_beam', 'map_label_beam') : BEAM_AO
  const mats = plate ? beamMaterials('pot_map_label_lightbeam') : BEAM_MATS
  const newMisc = new Map<number, number>()
  const additions: { path: string; data: Buffer }[] = sourcePins.length
    ? [
        { path: beam.toLowerCase(), data: beamAo(mats) },
        ...mats.map((mat) => {
          const tinted = filterBeamMat(readAo(mat.source.toLowerCase()), color, mat.layer)
          return { path: mat.target.toLowerCase(), data: plate ? addRecruitVisibility(tinted, MAP_GAP_GRAPH) : tinted }
        })
      ]
    : []
  const rows = new Map<number, number>()

  const markedMisc = (src: number): number => {
    const done = newMisc.get(src)
    if (done !== undefined) return done
    const srcAo = readCellString(m, src, o.miscAoCol)
    const file = srcAo.split('/').pop() ?? ''
    const newAo = `${srcAo.slice(0, srcAo.length - file.length)}${prefix}${file}`
    const built = attachBeacon(readAo(srcAo.toLowerCase()), beam)
    additions.push({ path: newAo.toLowerCase(), data: plate ? attachBeacon(built, plate.ao) : built })
    const id = `${idPrefix}${readCellString(m, src, o.miscIdCol)}`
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
      if (src !== null) setRowForeignId(row, col, markedMisc(src))
    }
    const target = p.rowCount
    p = parseDat(appendRow(p, row))
    p = parseDat(
      rewriteCells(p, [{ row: target, col: o.pinIdCol, newValue: `${idPrefix}${readCellString(p, pin, o.pinIdCol)}` }])
    )
    rows.set(pin, target)
  }
  return { pins: p.buffer, misc: m.buffer, additions, rows }
}

/**
 * 为异界玩法坐标掩码复制图钉：未完成各状态挂接按网格坐标显隐的 C 档光柱与浮动名牌，
 * 仅命中探索缓存内目标坐标的节点可见，同区域其余节点保持原貌，完成状态不动。
 */
export function buildMechanicBeaconPins(
  pins: Buffer,
  misc: Buffer,
  sourcePins: number[],
  cells: MechanicCell[],
  readAo: (path: string) => Buffer,
  schema?: DatSchemaFile | null,
  color = filterBeamColor('C'),
  names?: RecruitNameAtlas
): BeaconPins {
  const o = mapOffsets(schema)
  let p = parseDat(pins)
  let m = parseDat(misc)
  if (schema) {
    assertDatTableCanary('EndgameMapPins', p, schema)
    assertDatTableCanary('MiscAnimated', m, schema)
  }
  if (!sourcePins.length || !cells.length) {
    return { pins: p.buffer, misc: m.buffer, additions: [], rows: new Map() }
  }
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

  for (const asset of recruitVisibilityAssets(cells, names, MECHANIC_VISIBILITY_PATHS)) {
    pushAddition(asset.path, asset.data)
  }
  pushAddition(MECH_BEAM_AO, beamAo(MECH_BEAM_MATS))
  for (const mat of MECH_BEAM_MATS) {
    const tinted = filterBeamMat(readAo(mat.source.toLowerCase()), color, mat.layer)
    pushAddition(mat.target, addRecruitVisibility(tinted, MECHANIC_VISIBILITY_PATHS.graph))
  }

  const newMisc = new Map<number, number>()
  const rows = new Map<number, number>()
  const cloneMisc = (src: number): number => {
    const done = newMisc.get(src)
    if (done !== undefined) return done
    const srcAo = readCellString(m, src, o.miscAoCol)
    const file = srcAo.split('/').pop() ?? ''
    const newAo = `${srcAo.slice(0, srcAo.length - file.length)}pot_mech_${file}`
    const built = attachBeacon(readAo(srcAo.toLowerCase()), MECH_BEAM_AO)
    pushAddition(newAo, names ? attachBeacon(built, MECHANIC_VISIBILITY_PATHS.nameAo) : built)
    const id = `${MECH_PIN_PREFIX}${readCellString(m, src, o.miscIdCol)}`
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
      rewriteCells(p, [{ row: target, col: o.pinIdCol, newValue: `${MECH_PIN_PREFIX}${readCellString(p, pin, o.pinIdCol)}` }])
    )
    rows.set(pin, target)
  }
  return { pins: p.buffer, misc: m.buffer, additions, rows }
}

/** C 档标记优先显示自定义文字，并保留本地化原名。 */
export const markName = (name: string, label = ''): string =>
  `<rgb(${TIER_STYLE.C.bg.slice(0, 3).join(',')})>{★${label && label !== name ? label + ' · ' : ''}${name}}`

/**
 * 改写 endgamemaps：开光柱的地图把未完成图钉换成复制出的光柱图钉。
 * @param pinRows 原图钉行号 → 光柱图钉行号（buildBeaconPins 的 rows）。
 */
export function markEndgameMaps(
  egmBuf: Buffer,
  waEn: Buffer,
  maps: ReadonlySet<string>,
  pinRows: Map<number, number>,
  schema?: DatSchemaFile | null
): Buffer | null {
  const o = mapOffsets(schema)
  const egm = parseDat(egmBuf)
  const wa = parseDat(waEn)
  if (schema) {
    assertDatTableCanary('EndgameMaps', egm, schema)
    assertDatTableCanary('WorldAreas', wa, schema)
  }
  if (egm.rowLen < Math.max(...o.egmBeamCols) + 16) throw new Error('endgamemaps 行宽不足，列偏移可能已变')
  const edits: { row: number; colOffset: number; id: number }[] = []
  for (const row of markedEgmRows(egm, wa, maps, o.egmArea, o.waIdCol)) {
    for (const col of o.egmBeamCols) {
      const pin = readForeignRowId(egm, row, col)
      const marked = pin === null ? undefined : pinRows.get(pin)
      if (marked !== undefined) edits.push({ row, colOffset: col, id: marked })
    }
  }
  return edits.length ? rewriteForeignIds(egm, edits) : null
}

/** 改写客户端语言版 worldareas：关键词地图名改为 C 档橙色「★自定义文字 · 地图名」或「★地图名」。 */
export function markAreaNames(
  waLoc: Buffer,
  waEn: Buffer,
  maps: ReadonlySet<string>,
  schema?: DatSchemaFile | null,
  filters?: ReadonlyMap<string, { label: string }>
): Buffer | null {
  const o = mapOffsets(schema)
  const waL = parseDat(waLoc)
  const waE = parseDat(waEn)
  if (schema) {
    assertDatTableCanary('WorldAreas', waE, schema)
    if (waLoc !== waEn) assertDatTableCanary('WorldAreas', waL, schema)
  }
  if (waL.rowCount !== waE.rowCount) throw new Error('worldareas 语言表与英文表行数不一致')
  const rows = areaRows(waE, o.waIdCol)
  const edits: CellEdit[] = []
  for (const id of maps) {
    const r = rows.get(id)
    if (r === undefined) continue
    edits.push({ row: r, col: o.waNameCol, newValue: markName(readCellString(waL, r, o.waNameCol), filters?.get(id)?.label) })
  }
  return edits.length ? rewriteCells(waL, edits) : null
}
