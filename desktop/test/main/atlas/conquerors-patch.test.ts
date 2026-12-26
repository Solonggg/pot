/**
 * 征服者 1.0 零内存 Bundles2 静态兜底补丁单测：
 *   - 藏身处（锻金）与招募据点（天青）独立 3D 光柱图钉追加与 endgamemaps 改写；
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
const AO = encodeUtf16Bom('version 3\r\nextends "Metadata/FmtParent"\r\n\r\nclient\r\n{\r\n}\r\n')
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

describe('conquerors-patch 零内存 Bundles2 静态兜底', () => {
  it('为藏身处与招募据点分别追加独立颜色光柱图钉且不动完成态', () => {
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
      readAsset: (p) => (p.endsWith('.mat') ? MAT : AO)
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

    const hideoutAo = out.additions.find((a) => a.path.endsWith('pot_hideout_hideout_idle.ao'))
    expect(hideoutAo).toBeDefined()
    expect(decodeUtf16(hideoutAo!.data)).toContain(CONQ_BEAM_SPECS.hideout.aoPath)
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
