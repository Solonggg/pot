/**
 * 重点地图单测：合成 endgamemappins / miscanimated / endgamemaps / worldareas，验证光柱图钉复制与地图行改写。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  attachBeacon,
  BEAM_AO,
  beaconAoSources,
  beaconSourcePins,
  buildBeaconPins,
  buildMechanicBeaconPins,
  clearLeaguePins,
  BEAM_MATS,
  MECH_BEAM_AO,
  MECH_BEAM_MATS,
  tintBeamMat,
  EGM_MAP_PIN,
  markAreaNames,
  markEndgameMaps
} from '@main/atlas/maps'
import { buildAtlasPlan } from '@main/atlas/plan'
import { BEAM_TEMPLATE } from '@main/atlas/filter-beam'
import { mapNameAssets, MECHANIC_VISIBILITY_PATHS, NAME_TEMPLATE, namePlateLayout, recruitNameLayout } from '@main/atlas/recruit-beam'
import { DEFAULT_ATLAS_MARKS } from '@shared/atlas-marks'
import { decodeUtf16, encodeUtf16Bom } from '@main/fx/transforms'
import { parseDat, readCellString, readForeignRowId } from '@main/l10n/datc64'
import { buildDat } from '../l10n/fixtures/build-dat'

// miscanimated（行宽 44：Id 0、AOFile 8、HASH32 40）：普通图钉未到达 / 可到达 / 选中 / 完成，异界塔可到达
const DIR = 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/'
const MISC = buildDat(
  5,
  44,
  [
    {
      offset: 0,
      values: ['EndgameMapPinUnavailable', 'EndgameMapPinAvailable', 'EndgameMapPinActive', 'EndgameMapPinComplete', 'TowerAvailable']
    },
    {
      offset: 8,
      values: [
        ...['inactive', 'available', 'active', 'complete'].map((st) => `${DIR}endgamemap_pin_${st}_01.ao`),
        `${DIR}endgamemap_towerpin_available_01.ao`
      ]
    }
  ],
  [{ offset: 40, values: [11, 22, 33, 44, 55] }]
)
// endgamemappins：行 0 DefaultMap（失败状态与可到达共用同一行，同游戏数据），行 1 DefaultTower，行 2 CorruptedMap
const PINS = buildDat(
  3,
  168,
  [{ offset: 0, values: ['DefaultMap', 'DefaultTower', 'CorruptedMap'] }],
  [
    { offset: 8, values: [0, 4, 0] },
    { offset: 24, values: [1, 4, 1] },
    { offset: 40, values: [2, 4, 2] },
    { offset: 56, values: [1, 4, 1] },
    { offset: 72, values: [3, 4, 3] }
  ]
)
const AO = (name: string): Buffer =>
  encodeUtf16Bom(
    `version 3\r\nextends "Metadata/FmtParent"\r\n\r\nclient\r\n{\r\n\tFixedMesh\r\n\t{\r\n\t\tfixed_mesh = "Art/Models/Terrain/WorldMap/Maps/Decorations/endgamemap_pin_01.fmt"\r\n\t\t\tfixed_endgamemap_pin_01|EGM_MapPin01|EGM_MapPin01Shape = "MapCoin01_${name.includes('available') ? 'Blue' : 'White'}.mat:0"\r\n\t}\r\n}\r\n`
  )
// 光柱材质模板（按游戏原文格式：浮点一律带小数点）：R 主色、G 缓升到 0.5、B 最亮处 0.2
const pts = (vs: string[]): string =>
  '{"points":[' +
  vs.map((v, i) => `{"time":${['0.0', '0.5', '1.0'][i]},"value":${v},"type":"Linear"}`).join(',') +
  '],"variance":0.0}'
const MAT_TEXT =
  '{"version":4,"graphinstances":[{"parent":"ForceAdditive.fxgraph"},{"parent":"Channel_LookUpColor.fxgraph","custom_parameters":[' +
  `{"name":"Color Look Up RGB","parameters":[{"R":${pts(['0.0', '0.85', '1.0'])},"G":${pts(['0.0', '0.25', '0.5'])},` +
  `"B":${pts(['0.0', '0.0', '0.2'])},"A":${pts(['0.0', '1.0', '1.0'])}}]},` +
  '{"name":"Final Color Multiplier","parameters":[{"value":5.0}]},{"name":"HDR Limiter","parameters":[{"value":500.0}]}]}]}'
const MAT = Buffer.from(MAT_TEXT, 'utf16le')
const READ = (p: string): Buffer => (p.endsWith('.mat') ? MAT : AO(p))

// worldareas：行 0 河畔，行 1 残破，行 2 林地，行 3 失落之塔
const WA_EN = buildDat(4, 16, [
  { offset: 0, values: ['MapRiverside', 'MapRupture', 'MapPlantation', 'MapLostTowers'] },
  { offset: 8, values: ['Riverside', 'Rupture', 'Plantation', 'Lost Towers'] }
])
const WA_TW = buildDat(4, 16, [
  { offset: 0, values: ['MapRiverside', 'MapRupture', 'MapPlantation', 'MapLostTowers'] },
  { offset: 8, values: ['河畔', '殘破', '林地', '失落之塔'] }
])
// endgamemaps：行 0 → 林地，行 1 → 河畔，行 2 → 残破，行 3 → 失落之塔（异界塔图钉）
const EGM = buildDat(
  4,
  241,
  [{ offset: 32, values: ['林地描述', '奔騰的水流威脅著要改動地貌。', '', '塔'] }],
  [
    { offset: 0, values: [2, 0, 1, 3] },
    { offset: 60, values: [0, 0, 0, 1] },
    { offset: 108, values: [2, 2, 2, 1] },
    { offset: 132, values: [0, 0, 0, 1] }
  ]
)
const MAPS = new Set(['MapRiverside', 'MapLostTowers'])

describe('光柱图钉', () => {
  it('只处理要加光柱的地图的原图钉，异界塔自带光柱不处理', () => {
    expect(beaconSourcePins(EGM, WA_EN, PINS, MAPS)).toEqual([0, 2])
    expect(beaconAoSources(PINS, MISC, [0])).toEqual([
      ...['inactive', 'available', 'active'].map((st) => `${DIR}endgamemap_pin_${st}_01.ao`.toLowerCase()),
      ...new Set(BEAM_MATS.map((m) => m.source.toLowerCase()))
    ])
  })

  it('复制原图钉，未完成各状态换成挂了光柱的新 .ao，完成状态不动', () => {
    const out = buildBeaconPins(PINS, MISC, [0], READ)
    const pins = parseDat(out.pins)
    const misc = parseDat(out.misc)
    expect([...out.rows]).toEqual([[0, 3]])
    expect(readCellString(pins, 3, { name: 'Id', offset: 0 })).toBe('PotMarkedDefaultMap')
    // 未到达 / 可到达 / 选中 / 失败 → 新行 5 / 6 / 7 / 6，完成仍是 3
    expect([8, 24, 40, 56, 72].map((c) => readForeignRowId(pins, 3, c))).toEqual([5, 6, 7, 6, 3])
    expect(misc.rowCount).toBe(8)
    expect(readCellString(misc, 6, { name: 'Id', offset: 0 })).toBe('PotMarkedEndgameMapPinAvailable')
    expect(readCellString(misc, 6, { name: 'AOFile', offset: 8 })).toBe(`${DIR}pot_marked_endgamemap_pin_available_01.ao`)
    const hashes = [0, 1, 2, 3, 4, 5, 6, 7].map((r) => misc.buffer.readUInt32LE(misc.fixedStart + r * misc.rowLen + 40))
    expect(new Set(hashes).size).toBe(8)
    expect(out.additions.map((x) => x.path)).toEqual([
      BEAM_AO.toLowerCase(),
      ...BEAM_MATS.map((m) => m.target.toLowerCase()),
      ...['inactive', 'available', 'active'].map((st) => `${DIR}pot_marked_endgamemap_pin_${st}_01.ao`.toLowerCase())
    ])
    const beam = decodeUtf16(out.additions[0].data)
    expect(beam).toContain('CitadelPins/pot_filter_beam.fmt')
    expect(beam.match(/pot_marked_lightbeam/g)).toHaveLength(3)
    expect(beam).not.toContain('farudin_midline.ao')
    // 保留地面的原图钉与材质，只叠加光柱，避免高底座或悬空的第二枚硬币。
    const pin = decodeUtf16(out.additions.find((a) => a.path.endsWith('pot_marked_endgamemap_pin_available_01.ao'))!.data)
    expect(pin).toContain('endgamemap_pin_01.fmt')
    expect(pin).not.toContain('pot_filter_beam.fmt')
    expect(pin).toContain('EGM_MapPin01Shape = "MapCoin01_Blue.mat:0"')
    expect(pin).toContain(`attached_object = "<root> ${BEAM_AO}"`)
    expect(beam).toContain('EGM_MapPin01Shape = "Art/Textures/masks/transparentobjectsc.mat:0"')
    expect(beam).toContain('MapPinBase07_04Shape = "Art/Textures/masks/transparentobjectsc.mat:0"')
    expect(buildBeaconPins(PINS, MISC, [], READ).additions).toEqual([])
    // 原有行不受影响
    expect(readCellString(pins, 1, { name: 'Id', offset: 0 })).toBe('DefaultTower')
  })

  it('共用图钉的两张地图分别挂接各自的文字和光柱，未命中地图与完成状态保持原样', () => {
    const layout = namePlateLayout(['抓原神', '乌雷特', '抓原神'])
    const { plates, assets } = mapNameAssets({ ...layout, mesh: Buffer.alloc(1), data: new Uint8Array(layout.width * layout.height * 4) })
    expect(plates.size).toBe(2)
    const one = buildBeaconPins(PINS, MISC, [0, 2], READ, null, undefined, plates.get('抓原神'))
    const two = buildBeaconPins(one.pins, one.misc, [0, 2], READ, null, undefined, plates.get('乌雷特'))
    const first = markEndgameMaps(EGM, WA_EN, new Set(['MapRiverside']), one.rows)!
    const final = parseDat(markEndgameMaps(first, WA_EN, new Set(['MapRupture']), two.rows)!)
    expect([0, 1, 2].map((i) => readForeignRowId(final, i, 60))).toEqual([0, 3, 5])
    expect([0, 1, 2].map((i) => readForeignRowId(final, i, 108))).toEqual([2, 4, 6])
    expect([0, 1, 2].map((i) => readForeignRowId(final, i, 132))).toEqual([0, 0, 0])
    for (const [slot, pin] of [one, two].entries()) {
      const ao = decodeUtf16(pin.additions.find((a) => a.path.endsWith('endgamemap_pin_available_01.ao'))!.data)
      expect(ao).toContain('pot_map_label_beam.ao')
      expect(ao).toContain('pot_map_label_' + slot + '.ao')
      expect(ao).not.toContain('pot_map_label_' + (1 - slot) + '.ao')
      expect(pin.additions.filter((a) => a.path.endsWith('.mat')).every((a) =>
        decodeUtf16(a.data).includes('pot_map_label_gap.fxgraph'))).toBe(true)
      const graph = JSON.parse(decodeUtf16(assets.find((a) => a.path.endsWith('pot_map_label_' + slot + '.fxgraph'))!.data))
      expect(graph.nodes.find((n: { type: string }) => n.type === 'AddConst').parameters[0].value).toBe(slot / 2)
      expect(JSON.stringify(graph)).not.toContain('recruit_visibility')
    }
  })

  it('玩法区域与征服者格子的覆盖图钉置空，先驱者城区与空格子不动', () => {
    const pins = buildDat(6, 168, [
      {
        offset: 0,
        values: ['DefaultMap', 'Ritual', 'Breach', 'PrecursorMap', 'Conquerors_Defend', 'Conquerors_AttackEzomyte']
      }
    ])
    // endgamemapatlas：覆盖图钉在偏移 104；行 6 本来就是空（全 0xFE）
    const atlas = buildDat(7, 120, [], [{ offset: 104, values: [1, 2, 3, 0, 4, 5, 0] }])
    atlas.fill(0xfe, 4 + 6 * 120 + 104, 4 + 6 * 120 + 120)
    const out = parseDat(clearLeaguePins(atlas, pins)!)
    expect([0, 1, 2, 3, 4, 5, 6].map((r) => readForeignRowId(out, r, 104))).toEqual([
      null,
      null,
      3,
      0,
      null,
      null,
      null
    ])
    expect(out.buffer.subarray(4 + 104, 4 + 120).every((b) => b === 0xfe)).toBe(true)
    expect(clearLeaguePins(buildDat(1, 120, [], [{ offset: 104, values: [3] }]), pins)).toBeNull()
  })

  it('attachBeacon：没有挂件块时在 extends 后新建，已有时追加到块尾保留原索引', () => {
    const fresh = decodeUtf16(attachBeacon(encodeUtf16Bom('version 3\r\nextends "Metadata/FmtParent"\r\n\r\nclient\r\n{\r\n}\r\n')))
    expect(fresh).toContain(
      `extends "Metadata/FmtParent"\r\n\r\nAttachedAnimatedObject\r\n{\r\n\tattached_object = "<root> ${BEAM_AO}"`
    )
    const withBlock = encodeUtf16Bom(
      'version 3\r\nextends "Metadata/Parent"\r\n\r\nAttachedAnimatedObject\r\n{\r\n\tattached_object = "<root> a.ao"\r\n}\r\n'
    )
    const attached = attachBeacon(withBlock)
    expect(attachBeacon(attached)).toBe(attached)
    const merged = decodeUtf16(attached)
    expect(merged.match(/AttachedAnimatedObject/g)).toHaveLength(1)
    expect(merged).toContain('attached_object = "<root> a.ao"')
    expect(merged).toContain(`\tattached_object = "<root> ${BEAM_AO}"\r\n}`)
    expect(merged.indexOf('a.ao')).toBeLessThan(merged.indexOf(BEAM_AO))
  })
})

describe('tintBeamMat', () => {
  it('目标色最大的通道用原主色曲线，其余通道用原缓升曲线乘以目标分量', () => {
    const out = JSON.parse(decodeUtf16(tintBeamMat(MAT, [0.3, 1, 0.42])))
    const lookup = out.graphinstances[1].custom_parameters[0].parameters[0]
    const vals = (c: string): number[] => lookup[c].points.map((p: { value: number }) => Math.round(p.value * 100) / 100)
    expect(vals('G')).toEqual([0, 0.85, 1])
    expect(vals('R')).toEqual([0, 0.15, 0.3])
    expect(vals('B')).toEqual([0, 0.21, 0.42])
    expect(vals('A')).toEqual([0, 1, 1])
  })

  it('只改三条曲线的数值，其余原文一字不动，浮点保持带小数点', () => {
    const text = decodeUtf16(tintBeamMat(MAT, [0.3, 1, 0.42]))
    const tail = MAT_TEXT.slice(MAT_TEXT.indexOf(',"A":'))
    expect(text.endsWith(tail)).toBe(true)
    expect(text.startsWith(MAT_TEXT.slice(0, MAT_TEXT.indexOf('"R":')))).toBe(true)
    expect(text).toContain('"value":5.0')
    expect(text).toContain('"value":500.0')
    expect(text.match(/"value":-?\d+[,}]/g)).toBeNull()
  })
})

describe('markEndgameMaps', () => {
  const ROWS = new Map([
    [0, 3],
    [2, 4]
  ])

  it('开光柱的地图换成光柱图钉，已完成图钉与风味文字不动；没有要改的返回 null', () => {
    const t = parseDat(markEndgameMaps(EGM, WA_EN, MAPS, ROWS)!)
    expect([0, 1, 2, 3].map((r) => readForeignRowId(t, r, EGM_MAP_PIN))).toEqual([0, 3, 0, 1])
    // 腐化区域的节点走腐化图钉，也换成光柱图钉
    expect([0, 1, 2, 3].map((r) => readForeignRowId(t, r, 108))).toEqual([2, 4, 2, 1])
    expect([0, 1, 2, 3].map((r) => readForeignRowId(t, r, 132))).toEqual([0, 0, 0, 1])
    expect(readCellString(t, 1, { name: 'FlavourText', offset: 32 })).toBe('奔騰的水流威脅著要改動地貌。')
    expect(markEndgameMaps(EGM, WA_EN, new Set(), ROWS)).toBeNull()
  })
})

describe('markAreaNames', () => {
  it('自定义文字与原名同用 C 档，不改其他地图', () => {
    const filters = new Map([['MapRiverside', { label: '乌特雷boss战' }]])
    const t = parseDat(markAreaNames(WA_TW, WA_EN, MAPS, null, filters)!)
    expect(readCellString(t, 0, { name: 'Name', offset: 8 })).toBe('<rgb(198,91,57)>{★乌特雷boss战 · 河畔}')
    expect(readCellString(t, 3, { name: 'Name', offset: 8 })).toBe('<rgb(198,91,57)>{★失落之塔}')
  })

  it('仅匹配的地图名加星并使用 C 档橙色', () => {
    const t = parseDat(markAreaNames(WA_TW, WA_EN, MAPS)!)
    const name = (r: number): string => readCellString(t, r, { name: 'Name', offset: 8 })
    expect([0, 1, 2, 3].map(name)).toEqual([
      '<rgb(198,91,57)>{★河畔}',
      '殘破',
      '林地',
      '<rgb(198,91,57)>{★失落之塔}'
    ])
  })
})

function fakeNameTemplate(): Buffer {
  const buf = Buffer.alloc(1018)
  buf[0] = 9
  buf.writeUInt32LE(1, 1)
  buf.writeUInt32LE(32, 44)
  buf.writeUInt32LE(25, 48)
  const start = 60 + 32 * 6
  for (let i = 0; i < 25; i++) {
    const x = (i % 5 - 2) * 50
    const y = (Math.floor(i / 5) - 2) * 50
    buf.writeFloatLE(x, start + 24 * i)
    buf.writeFloatLE(y, start + 24 * i + 4)
    buf.writeFloatLE(0, start + 24 * i + 8)
  }
  buf.write('fx_decals_squareShape\0', 864, 'utf16le')
  return buf
}

function fakeBeamTemplate(): Buffer {
  const positions = 92 + 15 * 2
  const names = Buffer.from([
    'EGM_MapPin01Shape', '', 'MapPinBase07_04Shape',
    'loftedSurfaceShape7', 'loftedSurfaceShape8', 'loftedSurfaceShape9'
  ].join('\0'), 'utf16le')
  const src = Buffer.alloc(positions + 15 * 24 + 52)
  src[0] = 9
  src.writeUInt32LE(5, 1)
  src.write('DOLm', 31)
  src[37] = 1
  src.writeUInt16LE(5, 38)
  src.writeUInt32LE(5, 44)
  src.writeUInt32LE(15, 48)
  for (let i = 0; i < 5; i++) {
    src.writeUInt32LE(i * 3, 52 + 8 * i)
    src.writeUInt32LE(3, 56 + 8 * i)
  }
  for (let i = 0; i < 15; i++) {
    src.writeUInt16LE(i, 92 + 2 * i)
    src.writeFloatLE(50, positions + i * 24)
    src.writeFloatLE(i % 3 ? 0 : -4474, positions + i * 24 + 8)
  }
  return Buffer.concat([src, names])
}

describe('异界玩法坐标掩码光柱', () => {
  it('只复制玩法所在区域的原图钉，挂载坐标掩码材质与浮动名牌且不污染未命中区域', () => {
    const cells = [{ gridX: -37, gridY: 182, areaId: 'MapRupture', name: '宏偉之鏡' }]
    const layout = recruitNameLayout(cells)
    const out = buildMechanicBeaconPins(
      PINS,
      MISC,
      [0, 2],
      cells,
      READ,
      null,
      undefined,
      { ...layout, data: new Uint8Array(layout.width * layout.height * 4), mesh: Buffer.alloc(1) }
    )
    const pins = parseDat(out.pins)
    expect(readCellString(pins, 3, { name: 'Id', offset: 0 })).toBe('PotMechDefaultMap')
    expect(readCellString(pins, 4, { name: 'Id', offset: 0 })).toBe('PotMechCorruptedMap')
    expect(readForeignRowId(pins, 3, 72)).toBe(3)
    const ao = decodeUtf16(out.additions.find((a) => a.path.endsWith('pot_mech_endgamemap_pin_available_01.ao'))!.data)
    expect(ao).toContain(MECH_BEAM_AO)
    expect(ao).toContain(MECHANIC_VISIBILITY_PATHS.nameAo)
    for (const mat of MECH_BEAM_MATS) {
      const mText = decodeUtf16(out.additions.find((a) => a.path === mat.target.toLowerCase())!.data)
      expect(mText).toContain(MECHANIC_VISIBILITY_PATHS.graph)
    }
    const egm = parseDat(markEndgameMaps(EGM, WA_EN, new Set(['MapRupture']), out.rows)!)
    expect([0, 1, 2, 3].map((r) => readForeignRowId(egm, r, 60))).toEqual([0, 0, 3, 1])
    expect([0, 1, 2, 3].map((r) => readForeignRowId(egm, r, 108))).toEqual([2, 2, 4, 1])
    expect([0, 1, 2, 3].map((r) => readForeignRowId(egm, r, 132))).toEqual([0, 0, 0, 1])
  }, 15000)

  it('buildAtlasPlan 同时支持地图关键词与异界玩法坐标掩码光柱，不篡改玩法区域 WorldAreas 名称', async () => {
    const pinsWithLeague = buildDat(
      4,
      168,
      [{ offset: 0, values: ['DefaultMap', 'DefaultTower', 'CorruptedMap', 'Delirium'] }],
      [
        { offset: 8, values: [0, 4, 0, 0] },
        { offset: 24, values: [1, 4, 1, 1] },
        { offset: 40, values: [2, 4, 2, 2] },
        { offset: 56, values: [1, 4, 1, 1] },
        { offset: 72, values: [3, 4, 3, 3] }
      ]
    )
    const atlasBuf = buildDat(1, 120, [], [{ offset: 104, values: [3] }])
    const files = new Map<string, Buffer>([
      ['data/balance/endgamemaps.datc64', EGM],
      ['data/balance/traditional chinese/endgamemaps.datc64', EGM],
      ['data/balance/worldareas.datc64', WA_EN],
      ['data/balance/traditional chinese/worldareas.datc64', WA_TW],
      ['data/balance/endgamemappins.datc64', pinsWithLeague],
      ['data/balance/miscanimated.datc64', MISC],
      ['data/balance/endgamemapatlas.datc64', atlasBuf],
      [BEAM_TEMPLATE, fakeBeamTemplate()],
      [NAME_TEMPLATE, fakeNameTemplate()]
    ])
    const written = new Map<string, Buffer>()
    const res = await buildAtlasPlan(
      {
        ...DEFAULT_ATLAS_MARKS,
        rumour: { grades: {}, showMap: false, showGrade: false, colorFrom: null, notes: {} },
        mapKeywords: ['河畔', '宏偉之鏡'],
        mapKeywordLabels: { 河畔: '乌雷特' }
      },
      {
        affixes: [],
        rumours: [],
        maps: [{ areaId: 'MapRiverside', name: { cn: '河畔', tw: '河畔', en: 'Riverside' }, sort: 1 }]
      },
      'traditional chinese',
      {
        mechanicCells: async (filters, excludeAreas) => {
          expect(filters.has('DeliriumGigaMirror')).toBe(true)
          expect(excludeAreas.has('MapRiverside')).toBe(true)
          return [{ gridX: -37, gridY: 182, areaId: 'MapRupture', name: '宏偉之鏡' }]
        },
        renderRecruitNames: async (layout) => new Uint8Array(layout.width * layout.height * 4),
        extract: async (paths) =>
          Object.fromEntries(paths.map((p) => [p, p])),
        readFile: (p) => files.get(p) ?? READ(p),
        writeTemp: (name, data) => {
          written.set(name, data)
          return name
        }
      }
    )
    expect(res.warnings).toEqual([])
    expect(res.mechanicKeys).toEqual(['-37,182'])
    const addPaths = new Set((res.plan.additions ?? []).map((a) => a.path))
    expect(addPaths.has(MECHANIC_VISIBILITY_PATHS.mask.toLowerCase())).toBe(true)
    expect(addPaths.has(MECHANIC_VISIBILITY_PATHS.graph.toLowerCase())).toBe(true)
    expect(addPaths.has(MECHANIC_VISIBILITY_PATHS.nameAo.toLowerCase())).toBe(true)
    expect(addPaths.has(MECH_BEAM_AO.toLowerCase())).toBe(true)
    const waOut = parseDat(written.get('worldareas.datc64')!)
    expect(readCellString(waOut, 0, { name: 'Name', offset: 8 })).toContain('乌雷特')
    // 玩法节点所在区域 MapRupture 不改写 WorldAreas，避免污染其他同图节点名称
    expect(readCellString(waOut, 1, { name: 'Name', offset: 8 })).toBe('殘破')
    const egmOut = parseDat(written.get('endgamemaps.datc64')!)
    // 行 1（河畔）→ 地图光柱行 4；行 2（残破）→ 玩法坐标光柱行 6；行 0（林地）保持原行 0
    expect(readForeignRowId(egmOut, 0, 60)).toBe(0)
    expect(readForeignRowId(egmOut, 1, 60)).not.toBe(0)
    expect(readForeignRowId(egmOut, 2, 60)).not.toBe(0)
    expect(readForeignRowId(egmOut, 1, 60)).not.toBe(readForeignRowId(egmOut, 2, 60))
    expect(written.has('endgamemapatlas.datc64')).toBe(true)

    // 探索缓存无命中玩法点时给出非致命提示并返回空 mechanicKeys
    const empty = await buildAtlasPlan(
      {
        ...DEFAULT_ATLAS_MARKS,
        rumour: { grades: {}, showMap: false, showGrade: false, colorFrom: null, notes: {} },
        mapKeywords: ['宏偉之鏡']
      },
      { affixes: [], rumours: [], maps: [] },
      'traditional chinese',
      {
        mechanicCells: async () => [],
        extract: async () => ({}),
        readFile: () => Buffer.alloc(0),
        writeTemp: (name) => name
      }
    )
    expect(empty.mechanicKeys).toEqual([])
    expect(empty.warnings).toContain('当前探索缓存中没有符合条件的异界玩法点')
  }, 15000)
})
