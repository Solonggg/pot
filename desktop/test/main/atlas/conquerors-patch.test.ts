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
  highlightHideoutRewardsDat,
  highlightTroopTypesDat
} from '@main/atlas/conquerors-patch'
import { NAME_AO, recruitNameLayout } from '@main/atlas/recruit-beam'
import { decodeUtf16, encodeUtf16Bom } from '@main/fx/transforms'
import { parseDat, readCellString, readForeignRowId } from '@main/l10n/datc64'
import { buildDat } from '../l10n/fixtures/build-dat'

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
  '{"version":4,"graphinstances":[{"parent":"Channels/Channel_LookUpColor.fxgraph","custom_parameters":[' +
    `{"name":"Color Look Up RGB","parameters":[{"R":${pts(['0.0', '0.85', '1.0'])},"G":${pts(['0.0', '0.25', '0.5'])},` +
    `"B":${pts(['0.0', '0.0', '0.2'])},"A":${pts(['0.0', '1.0', '1.0'])}}]}]}]}`,
  'utf16le'
)

describe('conquerors-patch 原生 3D 图钉光柱与文本着色', () => {
  it('藏身处与招募保留地面图钉，各自挂接无底座的三层光柱，不动完成态', () => {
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
    expect(readForeignRowId(nextPins, 2, 72)).toBe(1)
    expect(readForeignRowId(nextPins, 3, 72)).toBe(3)

    const hideoutAo = out.additions.find((a) => a.path.endsWith('pot_hideout_hideout_idle.ao'))
    expect(hideoutAo).toBeDefined()
    const hideoutText = decodeUtf16(hideoutAo!.data)
    expect(hideoutText).toContain('EGM_MapPin01Shape = "Art/Models/Terrain/WorldMap/Maps/Textures/MapCoin01_Blue.mat:0"')
    expect(hideoutText).toContain('endgamemap_pin_01.fmt')
    expect(hideoutText).not.toContain('pot_filter_beam.fmt')
    expect(hideoutText).toContain(`attached_object = "<root> ${CONQ_BEAM_SPECS.hideout.aoPath}"`)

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

    for (const spec of Object.values(CONQ_BEAM_SPECS)) {
      const attachments = out.additions.filter((a) => a.path === spec.aoPath.toLowerCase())
      expect(attachments).toHaveLength(1)
      const beam = decodeUtf16(attachments[0].data)
      expect(beam).toContain('pot_filter_beam.fmt')
      for (const [i, mat] of spec.mats.entries()) {
        expect(beam).toContain(`loftedSurfaceShape${7 + i} = "${mat.target}:0"`)
      }
      expect(beam).toContain('EGM_MapPin01Shape = "Art/Textures/masks/transparentobjectsc.mat:0"')
      expect(beam).toContain('MapPinBase07_04Shape = "Art/Textures/masks/transparentobjectsc.mat:0"')
      expect(beam).not.toContain('farudin_midline')
      expect(beam).not.toContain('SoundEvents')
    }
  })

  it('指定兵种时在原旗帜之后依次挂接光柱、名称，三层光柱都保留坐标过滤', () => {
    const recruitCells = [{ gridX: 1, gridY: 2, name: '弓兵' }]
    const layout = recruitNameLayout(recruitCells)
    const out = applyConquerorsBeams({
      pinsBuf: PINS,
      miscBuf: MISC,
      egmLocBuf: EGM,
      egmEnBuf: null,
      waEnBuf: WA_EN,
      byKind: { recruit: [1] },
      readAsset: (p) => p.endsWith('.mat') ? MAT : AO_BANNER,
      recruitCells,
      names: { ...layout, data: Buffer.alloc(layout.width * layout.height * 4), mesh: Buffer.alloc(0) }
    })
    const asset = (path: string) => decodeUtf16(out.additions.find((a) => a.path === path.toLowerCase())!.data)
    const pin = asset(`${DIR}pot_recruit_recruit_idle.ao`)
    expect(pin.match(/AttachedAnimatedObject/g)).toHaveLength(1)
    expect([...pin.matchAll(/attached_object = "<root> ([^"]+)"/g)].map((m) => m[1])).toEqual([
      'Metadata/Banner.ao', CONQ_BEAM_SPECS.recruit.aoPath, NAME_AO
    ])
    expect(asset(NAME_AO)).toContain('pot_recruit_name.fmt')
    for (const mat of CONQ_BEAM_SPECS.recruit.mats) expect(asset(mat.target)).toContain('pot_recruit_visibility.fxgraph')
  }, 15000)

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
    const elite = parseDat(highlightTroopTypesDat(tr, tr, ['Vampire/Chimera', 'Maraketh/SerpentClanElite'], 'elite')!)
    expect(ids.map((_, i) => readCellString(elite, i, { name: 'Name', offset: 29 }).startsWith('<rgb(')))
      .toEqual([false, false, true, false, false])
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
