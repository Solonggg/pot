/**
 * 征服者 1.0 零内存 Bundles2 静态兜底补丁单测：
 *   - 藏身处与招募据点独立 3D 光柱图钉追加与 endgamemaps 改写；
 *   - endgameplayerhideoutrewards.datc64 T0/T1 文本着色（含 watch/mute 与幂等性）；
 *   - conquerorstrooptypes.datc64 收藏兵种（基础/老兵/精英全品级）文本着色与幂等性。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import {
  applyConquerorsBeams,
  collectConquerorsBeamSources,
  CONQ_BEAM_SPECS,
  CONQ_PIN_HIGHLIGHT_EPK,
  highlightHideoutRewardsDat,
  highlightTroopTypesDat
} from '@main/atlas/conquerors-patch'
import { CONQ_SEARCH_BEAM_AO, searchBeamAssets, SEARCH_SOURCES } from '@main/atlas/search-beam'
import { FILTER_BEAM_HEIGHT } from '@main/atlas/filter-beam'
import { decodeUtf16, encodeUtf16Bom } from '@main/fx/transforms'
import { parseDat, readCellString, readForeignRowId } from '@main/l10n/datc64'
import { buildDat } from '../l10n/fixtures/build-dat'

function searchAsset(p: string): Buffer {
  if (p === SEARCH_SOURCES[0]) return encodeUtf16Bom('particle = "' + SEARCH_SOURCES[1] + '"')
  if (p === SEARCH_SOURCES[1]) return encodeUtf16Bom(
    'version 5\r\n0\r\n{"gpu_emitters":[{"particle_mesh":"x/mp_ringUV_LOD00.fmt","render_passes":[{"render_material":"x/pin_circle_regular_R.mat"}]}]}'
  )
  if (p !== SEARCH_SOURCES[2]) return p.endsWith('.mat') ? MAT : AO_COIN
  const mesh = Buffer.alloc(1020 + 105 * 24)
  mesh[0] = 9
  mesh.writeUInt32LE(1, 1)
  mesh.write('DOLm', 31)
  mesh[37] = 1
  mesh.writeUInt16LE(1, 38)
  mesh.writeUInt32LE(56, 40)
  mesh.writeUInt32LE(160, 44)
  mesh.writeUInt32LE(105, 48)
  for (let i = 0; i < 105; i++) {
    mesh.writeFloatLE(100, 1020 + 24 * i)
    mesh.writeFloatLE(-25 * (i % 5), 1028 + 24 * i)
  }
  return mesh
}

const DIR = 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/'
const MISC = buildDat(
  4,
  44,
  [
    { offset: 0, values: ['HideoutIdle', 'HideoutDone', 'RecruitIdle', 'RecruitDone'] },
    {
      offset: 8,
      values: [
        `${DIR}hideout_idle.ao`,
        `${DIR}hideout_done.ao`,
        `${DIR}recruit_idle.ao`,
        `${DIR}recruit_done.ao`
      ]
    }
  ],
  [{ offset: 40, values: [101, 102, 201, 202] }]
)
const PINS = buildDat(
  2,
  168,
  [{ offset: 0, values: ['PlayerAtlasHideout', 'Conquerors_Recruit'] }],
  [
    { offset: 8, values: [0, 2] },
    { offset: 24, values: [0, 2] },
    { offset: 40, values: [0, 2] },
    { offset: 56, values: [0, 2] },
    { offset: 72, values: [1, 3] }
  ]
)
const WA_EN = buildDat(3, 16, [
  { offset: 0, values: ['MapRiverside', 'PlayerAtlasHideout', 'Conquerors_Endgame_Recruit'] },
  { offset: 8, values: ['Riverside', 'Player Hideout', 'Recruitment Outpost'] }
])
const EGM = buildDat(
  3,
  241,
  [{ offset: 32, values: ['', '', ''] }],
  [
    { offset: 0, values: [0, 1, 2] },
    { offset: 60, values: [0, 0, 1] },
    { offset: 108, values: [0, 0, 1] },
    { offset: 132, values: [0, 0, 1] }
  ]
)
const AO_COIN = encodeUtf16Bom(
  'version 3\r\nextends "Metadata/FmtParent"\r\n\r\nclient\r\n{\r\n\tFixedMesh\r\n\t{\r\n\t\tfixed_mesh = "Art/Models/Terrain/WorldMap/Maps/Decorations/endgamemap_pin_01.fmt"\r\n\t\t\tfixed_endgamemap_pin_01|EGM_MapPin01|EGM_MapPin01Shape = "Art/Models/Terrain/WorldMap/Maps/Textures/MapCoin01_Blue.mat:0"\r\n\t}\r\n}\r\n'
)
const AO_BANNER = encodeUtf16Bom(
  'version 3\r\nextends "Metadata/FmtParent"\r\n\r\nAttachedAnimatedObject\r\n{\r\n\tattached_object = "<root> Metadata/Banner.ao"\r\n}\r\n\r\nclient\r\n{\r\n}\r\n'
)
const pts = (vs: string[]): string =>
  '{"points":[' +
  vs.map((v, i) => `{"time":${['0.0', '0.5', '1.0'][i]},"value":${v},"type":"Linear"}`).join(',') +
  '],"variance":0.0}'
const MAT = Buffer.from(
  '{"version":4,"graphinstances":[{"parent":"Channel_LookUpColor.fxgraph","custom_parameters":[' +
    `{"name":"Color Look Up RGB","parameters":[{"R":${pts(['0.0', '0.85', '1.0'])},"G":${pts(['0.0', '0.25', '0.5'])},` +
    `"B":${pts(['0.0', '0.0', '0.2'])},"A":${pts(['0.0', '1.0', '1.0'])}}]}]}]}`,
  'utf16le'
)

describe('conquerors-patch 原生 3D 图钉光柱与文本着色', () => {
  it('藏身处标准硬币图钉使用短光柱、招募旗帜图钉挂接光柱，且不动完成态', () => {
    const cfg = {
      hideoutBeam: true,
      recruitBeam: true,
      highlightRewards: false,
      highlightTroops: false,
      starredTroops: [],
      watchRewardIds: [],
      muteRewardIds: []
    }
    const src = collectConquerorsBeamSources(EGM, WA_EN, PINS, MISC, cfg)
    expect(src.byKind.hideout).toEqual([0])
    expect(src.byKind.recruit).toEqual([1])

    const out = applyConquerorsBeams({
      pinsBuf: PINS,
      miscBuf: MISC,
      egmLocBuf: EGM,
      egmEnBuf: null,
      waEnBuf: WA_EN,
      byKind: src.byKind,
      readAsset: (p) => (p.endsWith('.mat') ? MAT : p.includes('hideout') ? AO_COIN : AO_BANNER)
    })

    const nextPins = parseDat(out.pins)
    const nextEgm = parseDat(out.egmLoc)
    expect(nextPins.rowCount).toBe(4)
    expect(readCellString(nextPins, 2, { name: 'Id', offset: 0 })).toBe('PotConqHideoutPlayerAtlasHideout')
    expect(readCellString(nextPins, 3, { name: 'Id', offset: 0 })).toBe('PotConqRecruitConquerors_Recruit')
    // 藏身处行 1 与招募行 2 的未完成列指向新图钉 2 / 3，普通地图行 0 与完成列 132 不变
    expect(readForeignRowId(nextEgm, 0, 60)).toBe(0)
    expect(readForeignRowId(nextEgm, 1, 60)).toBe(2)
    expect(readForeignRowId(nextEgm, 2, 60)).toBe(3)
    expect(readForeignRowId(nextEgm, 1, 132)).toBe(0)
    expect(readForeignRowId(nextEgm, 2, 132)).toBe(1)

    // PlayerAtlasHideout → 直接替换 FixedMesh 为 短款绯红纯净垂直光柱（保留完整原硬币材质路径，彻底无城塞闪电与音效）
    const hideoutAo = out.additions.find((a) => a.path.endsWith('pot_hideout_hideout_idle.ao'))
    expect(hideoutAo).toBeDefined()
    const hideoutText = decodeUtf16(hideoutAo!.data)
    expect(hideoutText).toContain('EGM_MapPin01Shape = "Art/Models/Terrain/WorldMap/Maps/Textures/MapCoin01_Blue.mat:0"')
    expect(hideoutText).toContain('pot_filter_beam.fmt')
    expect(hideoutText).toContain('pot_conq_hideout_lightbeam.mat:0')
    expect(hideoutText).not.toContain('farudin_midline')
    expect(hideoutText).not.toContain('SoundEvents')

    const hideoutMat = out.additions.find((a) => a.path.endsWith('pot_conq_hideout_lightbeam.mat'))
    expect(hideoutMat).toBeDefined()
    expect(decodeUtf16(hideoutMat!.data)).toContain('"Color Look Up RGB"')

    // Conquerors_Endgame_Recruit → 保留原旗帜并追加挂接短光柱（索引顺序不变、无闪电）
    const recruitAo = out.additions.find((a) => a.path.endsWith('pot_recruit_recruit_idle.ao'))
    expect(recruitAo).toBeDefined()
    const recruitText = decodeUtf16(recruitAo!.data)
    expect(recruitText).toContain('Metadata/Banner.ao')
    expect(recruitText).toContain(CONQ_BEAM_SPECS.recruit.aoPath)
    expect(recruitText.indexOf('Metadata/Banner.ao')).toBeLessThan(recruitText.indexOf(CONQ_BEAM_SPECS.recruit.aoPath))

    const recruitBeam = out.additions.find((a) => a.path === CONQ_BEAM_SPECS.recruit.aoPath.toLowerCase())
    expect(recruitBeam).toBeDefined()
    expect(decodeUtf16(recruitBeam!.data)).toContain('pot_conq_recruit_lightbeam.mat:0')
    expect(decodeUtf16(recruitBeam!.data)).not.toContain('farudin_midline')
  })

  it('开启原生高亮时自动为 EndgameMapPins +0x58 HighlightEPK 增加粒子短柱且不铺满普通招募点', () => {
    const PINS_WITH_HL = buildDat(
      2,
      200,
      [
        { offset: 0, values: ['PlayerAtlasHideout', 'Conquerors_Recruit'] },
        {
          offset: 0x58,
          values: [
            'Metadata/Effects/Environment/EndGame_World_Map/pins_highlight/epk/pin_highlight_small.epk',
            'Metadata/Effects/Environment/EndGame_World_Map/pins_highlight/epk/pin_highlight_small.epk'
          ]
        }
      ],
      [
        { offset: 8, values: [0, 2] },
        { offset: 24, values: [0, 2] },
        { offset: 40, values: [0, 2] },
        { offset: 56, values: [0, 2] },
        { offset: 72, values: [1, 3] }
      ]
    )
    const cfg = {
      hideoutBeam: true,
      recruitBeam: false,
      highlightRewards: false,
      highlightTroops: true,
      starredTroops: ['Vampire/ExecratusSpear'],
      watchRewardIds: [],
      muteRewardIds: []
    }
    const src = collectConquerorsBeamSources(EGM, WA_EN, PINS_WITH_HL, MISC, cfg)
    expect(src.byKind.hideout).toEqual([0])
    expect(src.byKind.recruit).toBeUndefined()

    const out = applyConquerorsBeams({
      pinsBuf: PINS_WITH_HL,
      miscBuf: MISC,
      egmLocBuf: EGM,
      egmEnBuf: null,
      waEnBuf: WA_EN,
      byKind: src.byKind,
      readAsset: searchAsset,
      enableHighlightEpk: true
    })

    const nextPins = parseDat(out.pins)
    const nextEgm = parseDat(out.egmLoc)
    // 仅藏身处追加常驻绯红柱图钉行（row 2），招募据点（egm row 2）绝不被铺满常驻光柱
    expect(nextPins.rowCount).toBe(3)
    expect(readForeignRowId(nextEgm, 1, 60)).toBe(2)
    expect(readForeignRowId(nextEgm, 2, 60)).toBe(1)

    // HighlightEPK (+0x58) 全部升级为 带底圈原生 3D 垂直光柱搜索高亮 EPK
    const hlCol = { name: 'HighlightEPK', offset: 0x58 }
    expect(readCellString(nextPins, 0, hlCol)).toBe(CONQ_PIN_HIGHLIGHT_EPK)
    expect(readCellString(nextPins, 2, hlCol)).toBe(CONQ_PIN_HIGHLIGHT_EPK)
    expect(readCellString(nextPins, 1, hlCol)).toBe(CONQ_PIN_HIGHLIGHT_EPK)

    const hlEpk = out.additions.find((a) => a.path === CONQ_PIN_HIGHLIGHT_EPK.toLowerCase())
    expect(hlEpk).toBeDefined()
    expect(decodeUtf16(hlEpk!.data)).toContain(CONQ_SEARCH_BEAM_AO)

    const searchBeamAo = out.additions.find((a) => a.path === CONQ_SEARCH_BEAM_AO.toLowerCase())
    expect(searchBeamAo).toBeDefined()
    const searchBeamText = decodeUtf16(searchBeamAo!.data)
    expect(searchBeamText).toContain('pot_conq_search_beam.pet')
    const pet = decodeUtf16(out.additions.find((a) => a.path.endsWith('pot_conq_search_beam.pet'))!.data)
    const emitters = JSON.parse(pet.slice(pet.indexOf('{'))).gpu_emitters
    expect(emitters).toHaveLength(2)
    expect(emitters[0].particle_mesh).toBe('x/mp_ringUV_LOD00.fmt')
    expect(emitters[1].particle_mesh).toContain('pot_search_column.fmt')
    expect(emitters[1].render_passes[0].render_material).toContain('pot_conq_search_lightbeam.mat')
    const mesh = out.additions.find((a) => a.path.endsWith('pot_search_column.fmt'))!.data
    expect(mesh.readFloatLE(1028 + 4 * 24)).toBe(-FILTER_BEAM_HEIGHT)
    // 五圈均匀收尖，防止中间三圈又变成等宽直筒。
    const radii = [0, 1, 2, 3, 4].map((i) => mesh.readFloatLE(1020 + i * 24))
    expect(radii).toEqual([34, 25.875, 17.75, 9.625, 1.5])
    expect(searchBeamText).not.toContain('farudin_midline')
    expect(searchBeamText).not.toContain('SoundEvents')

    const searchMat = out.additions.find((a) => a.path.endsWith('pot_conq_search_lightbeam.mat'))
    expect(searchMat).toBeDefined()
    expect(decodeUtf16(searchMat!.data)).toContain('"Color Look Up RGB"')
  })

  it.each([
    ['#ff0000', [1, 0, 0, 1]],
    ['#0000ff', [0, 0, 1, 1]]
  ] as const)('搜索光柱按 %s 写入无 BOM 的 UTF-16LE 浮点颜色曲线', (color, rgba) => {
    const mat = searchBeamAssets(searchAsset, color).find((a) => a.path.endsWith('.mat'))!.data
    const source = mat.toString('utf16le')
    expect(source[0]).toBe('{')
    const params = JSON.parse(source).graphinstances.at(-1).custom_parameters
    const curves = params.find((p: { name: string }) => p.name === 'Color Look Up RGB').parameters[0]
    for (const [i, key] of ['R', 'G', 'B', 'A'].entries()) {
      expect(curves[key].points.map((p: { value: number }) => p.value)).toEqual([rgba[i], rgba[i]])
    }
    expect(source.match(/"value":[01]\.000000,/g)).toHaveLength(8)
  })

  it('游戏底圈或粒子网格结构改变时拒绝生成搜索光柱', () => {
    const broken = (path: string) => (p: string) => p === path ? Buffer.alloc(0) : searchAsset(p)
    expect(() => searchBeamAssets(broken(SEARCH_SOURCES[1]), '#ff0000')).toThrow('底圈模板不匹配')
    expect(() => searchBeamAssets(broken(SEARCH_SOURCES[2]), '#ff0000')).toThrow('粒子模型格式已变')
  })

  it('高价值藏身处奖励按 T0/T1/自定义关注/屏蔽正确着色且幂等', () => {
    const rwEn = buildDat(4, 75, [
      { offset: 0, values: ['Mageblood', 'CurrencyModValuesx5', 'CustomChase', 'JunkReward'] },
      { offset: 30, values: ['Mageblood', '5x Divine Orb', 'Custom Chase', 'Junk Reward'] }
    ])
    const rwTw = buildDat(4, 75, [
      { offset: 0, values: ['Mageblood', 'CurrencyModValuesx5', 'CustomChase', 'JunkReward'] },
      { offset: 30, values: ['魔血', '5x 神聖石', '自訂追夢', '普通獎勵'] }
    ])

    const patched = highlightHideoutRewardsDat(rwTw, rwEn, ['CustomChase'], ['CurrencyModValuesx5'])
    expect(patched).not.toBeNull()
    const t = parseDat(patched!)
    const col = { name: 'Name', offset: 30 }
    expect(readCellString(t, 0, col)).toBe('<rgb(255,77,109)>{★★★ 魔血}')
    expect(readCellString(t, 1, col)).toBe('5x 神聖石') // 被静音跳过
    expect(readCellString(t, 2, col)).toBe('<rgb(255,77,109)>{★★★ 自訂追夢}')
    expect(readCellString(t, 3, col)).toBe('普通獎勵')
    // 再次执行返回 null（幂等）
    expect(highlightHideoutRewardsDat(patched!, rwEn, ['CustomChase'], ['CurrencyModValuesx5'])).toBeNull()
  })

  it('基础 ID 含 Elite 的龙蜥只在真正精英档标双星，独立兵种不混色', () => {
    const ids = ['Vampire/ChimeraElite', 'Vampire/ChimeraEliteVeteran', 'Vampire/ChimeraEliteElite',
      'Maraketh/SerpentClan', 'Maraketh/SerpentClanElite']
    const tr = buildDat(ids.length, 120, [
      { offset: 0, values: ids },
      { offset: 29, values: ['Sanguar Chimera', 'Sanguar Chimera', 'Sanguar Chimera', 'Serpent', 'Bewitching Serpent'] }
    ])
    const patched = parseDat(highlightTroopTypesDat(tr, tr, ['Vampire/Chimera', 'Maraketh/SerpentClanElite'])!)
    const names = ids.map((_, i) => readCellString(patched, i, { name: 'Name', offset: 29 }))
    expect(names).toEqual([
      '<rgb(56,189,248)>{★ Sanguar Chimera}', '<rgb(56,189,248)>{★ Sanguar Chimera}',
      '<rgb(255,215,90)>{★★ Sanguar Chimera}', 'Serpent', '<rgb(56,189,248)>{★ Bewitching Serpent}'
    ])
  })

  it('收藏兵种自动覆盖普通/老兵/精英全品级并区分色标且幂等', () => {
    const trEn = buildDat(4, 120, [
      {
        offset: 0,
        values: [
          'Vampire/ExecratusSpear',
          'Vampire/ExecratusSpearVeteran',
          'Vampire/ExecratusSpearElite',
          'Karui/OtherTroop'
        ]
      },
      { offset: 29, values: ['Execratus Poleaxe', 'Execratus Poleaxe', 'Execratus Poleaxe', 'Other Troop'] }
    ])
    const trTw = buildDat(4, 120, [
      {
        offset: 0,
        values: [
          'Vampire/ExecratusSpear',
          'Vampire/ExecratusSpearVeteran',
          'Vampire/ExecratusSpearElite',
          'Karui/OtherTroop'
        ]
      },
      { offset: 29, values: ['詛咒黎明教團．戟兵', '詛咒黎明教團．戟兵', '詛咒黎明教團．戟兵', '其他兵種'] }
    ])

    const patched = highlightTroopTypesDat(trTw, trEn, ['Vampire/ExecratusSpear'])
    expect(patched).not.toBeNull()
    const t = parseDat(patched!)
    const col = { name: 'Name', offset: 29 }
    expect(readCellString(t, 0, col)).toBe('<rgb(56,189,248)>{★ 詛咒黎明教團．戟兵}')
    expect(readCellString(t, 1, col)).toBe('<rgb(56,189,248)>{★ 詛咒黎明教團．戟兵}')
    expect(readCellString(t, 2, col)).toBe('<rgb(255,215,90)>{★★ 詛咒黎明教團．戟兵}')
    expect(readCellString(t, 3, col)).toBe('其他兵種')
    expect(highlightTroopTypesDat(patched!, trEn, ['Vampire/ExecratusSpear'])).toBeNull()
  })
})
