/**
 * 重点地图单测：合成 endgamemappins / miscanimated / endgamemaps / worldareas，验证光柱图钉行追加与地图行改写。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { appendBeaconPin, EGM_FLAVOUR_COL, EGM_MAP_PIN, MARKED_PIN_ID, markAreaNames, markEndgameMaps } from '@main/atlas/maps'
import { parseDat, readCellString, readForeignRowId } from '@main/l10n/datc64'
import { buildDat } from '../l10n/fixtures/build-dat'

// miscanimated：行 0 普通图钉，行 1–3 城塞光柱三态
const MISC = buildDat(4, 16, [
  {
    offset: 0,
    values: ['EndgameMapPinAvailable', 'EndgameMapCitadelPinUnavailable', 'EndgameMapCitadelPinAvailable', 'EndgameMapCitadelPinActive']
  }
])
// endgamemappins：行 0 DefaultMap，各状态都指向 miscanimated 行 0
const PINS = buildDat(
  2,
  168,
  [{ offset: 0, values: ['DefaultMap', 'IronCitadel'] }],
  [8, 24, 40, 56, 72].map((offset) => ({ offset, values: [0, 0] }))
)
// worldareas：行 0 河畔，行 1 残破，行 2 林地
const WA_EN = buildDat(3, 16, [
  { offset: 0, values: ['MapRiverside', 'MapRupture', 'MapPlantation'] },
  { offset: 8, values: ['Riverside', 'Rupture', 'Plantation'] }
])
const WA_TW = buildDat(3, 16, [
  { offset: 0, values: ['MapRiverside', 'MapRupture', 'MapPlantation'] },
  { offset: 8, values: ['河畔', '殘破', '林地'] }
])
// endgamemaps：行 0 → 林地，行 1 → 河畔，行 2 → 残破；未完成 / 已完成图钉都是行 0（DefaultMap）
const EGM = buildDat(
  3,
  241,
  [{ offset: 32, values: ['林地描述', '奔騰的水流威脅著要改動地貌。', ''] }],
  [
    { offset: 0, values: [2, 0, 1] },
    { offset: 60, values: [0, 0, 0] },
    { offset: 132, values: [0, 0, 0] }
  ]
)
const MAPS = { MapRiverside: { beam: true, note: '抓猿神' }, MapRupture: { beam: false, note: '抓猿神' } }

describe('appendBeaconPin', () => {
  it('复制 DefaultMap 追加一行，三态换成城塞光柱，其余沿用', () => {
    const { buffer, row } = appendBeaconPin(PINS, MISC)
    const t = parseDat(buffer)
    expect(row).toBe(2)
    expect(t.rowCount).toBe(3)
    expect(readCellString(t, 2, { name: 'Id', offset: 0 })).toBe(MARKED_PIN_ID)
    expect([8, 24, 40, 56, 72].map((c) => readForeignRowId(t, 2, c))).toEqual([1, 2, 3, 0, 0])
    // 原有行不受影响
    expect(readCellString(t, 1, { name: 'Id', offset: 0 })).toBe('IronCitadel')
  })
})

describe('markEndgameMaps', () => {
  it('开光柱的地图换未完成图钉，已完成图钉不动；备注插在风味文字前', () => {
    const out = markEndgameMaps(EGM, WA_EN, MAPS, 2, true)!
    const t = parseDat(out)
    expect([0, 1, 2].map((r) => readForeignRowId(t, r, EGM_MAP_PIN))).toEqual([0, 2, 0])
    expect([0, 1, 2].map((r) => readForeignRowId(t, r, 132))).toEqual([0, 0, 0])
    expect(readCellString(t, 1, EGM_FLAVOUR_COL)).toBe('<rgb(77,255,106)>{抓猿神}\n奔騰的水流威脅著要改動地貌。')
    expect(readCellString(t, 2, EGM_FLAVOUR_COL)).toBe('<rgb(77,255,106)>{抓猿神}')
    expect(readCellString(t, 0, EGM_FLAVOUR_COL)).toBe('林地描述')
  })

  it('英文基准表只换图钉不加备注；没有要改的返回 null', () => {
    const t = parseDat(markEndgameMaps(EGM, WA_EN, MAPS, 2, false)!)
    expect(readForeignRowId(t, 1, EGM_MAP_PIN)).toBe(2)
    expect(readCellString(t, 1, EGM_FLAVOUR_COL)).toBe('奔騰的水流威脅著要改動地貌。')
    expect(markEndgameMaps(EGM, WA_EN, { MapPlantation: { beam: false, note: ' ' } }, null, true)).toBeNull()
  })
})

describe('markAreaNames', () => {
  it('重点地图名 ★ + 亮绿，其余不变', () => {
    const t = parseDat(markAreaNames(WA_TW, WA_EN, MAPS)!)
    const name = (r: number): string => readCellString(t, r, { name: 'Name', offset: 8 })
    expect([name(0), name(1), name(2)]).toEqual(['<rgb(77,255,106)>{★河畔}', '<rgb(77,255,106)>{★殘破}', '林地'])
  })
})
