import { normalizeExpeditionMarks } from '@shared/atlas-marks'
/**
 * 岛屿传言注释单测：合成 endgamemaps（偏移 0 外键、偏移 227 传言）与 worldareas（Id、Name）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { annotateRumour, injectRumours, rumourTablePaths } from '@main/atlas/rumours'
import { DEFAULT_ATLAS_MARKS, type AtlasMarksConfig, type ExpeditionRumour } from '@shared/atlas-marks'
import { parseDat, readCellString } from '@main/l10n/datc64'
import { buildDat } from '../l10n/fixtures/build-dat'

const RUMOURS: ExpeditionRumour[] = [
  {
    areaId: 'ExpeditionLogBook_Reef',
    rumour: { en: 'Bleak and awful...', tw: '荒涼又糟糕……', cn: '荒凉又糟糕……' },
    map: { en: 'Bleached Shoals', tw: '白化淺灘', cn: '白化浅滩' },
    alias: '褪色浅滩',
    grade: 'D',
    sort: 0
  },
  {
    areaId: 'ExpeditionLogBook_Heath',
    rumour: { en: 'Fallen stars...', tw: '殞落群星……', cn: '殒落群星……' },
    map: { en: 'Moor of Fallen Skies', tw: '殞空荒原', cn: '殒空荒原' },
    alias: '天陨荒原',
    grade: 'S+',
    sort: 1
  }
]

// worldareas：行 0 无关区域，行 1 白化淺灘，行 2 殞空荒原
const WA_EN = buildDat(3, 16, [
  { offset: 0, values: ['G1_1', 'ExpeditionLogBook_Reef', 'ExpeditionLogBook_Heath'] },
  { offset: 8, values: ['The Riverbank', 'Bleached Shoals', 'Moor of Fallen Skies'] }
])
const WA_TW = buildDat(3, 16, [
  { offset: 0, values: ['G1_1', 'ExpeditionLogBook_Reef', 'ExpeditionLogBook_Heath'] },
  { offset: 8, values: ['河岸', '白化淺灘', '殞空荒原'] }
])
// endgamemaps：行 0 普通地图（无传言），行 1 → 白化淺灘，行 2 → 殞空荒原
const EGM_TW = buildDat(
  3,
  240,
  [{ offset: 227, values: ['', '荒涼又糟糕……', '殞落群星……'] }],
  [{ offset: 0, values: [0, 1, 2] }]
)

const cfg = (over: Partial<AtlasMarksConfig['rumour']> = {}): AtlasMarksConfig => ({
  ...DEFAULT_ATLAS_MARKS,
  rumour: { ...DEFAULT_ATLAS_MARKS.rumour, ...over }
})
const rumourAt = (buf: Buffer, row: number): string =>
  readCellString(parseDat(buf), row, { name: 'Rumour', offset: 227 })

describe('annotateRumour', () => {
  it('显示评级与地图名（评级在前、中间不加空格）', () => {
    expect(annotateRumour('荒涼又糟糕……', '白化淺灘', 'D', cfg())).toBe('D白化淺灘')
  })
  it('在单行内优先显示地图、头目和完整方括号', () => {
    const config = cfg()
    config.expedition = { ...normalizeExpeditionMarks(undefined), rumourShowTraits: true }
    expect(annotateRumour('圓環的終點……', '蔓延叢林', 'B', config, '', '梅德偉頭目')).toBe('B蔓延叢林 [梅德偉頭目]')
    const long = annotateRumour('圓環的終點……', '蔓延叢林', 'B', config, '非常非常非常长的备注', '梅德偉頭目')
    expect(long.replace(/[^\x00-\x7f]/gu, 'xx').length).toBeLessThanOrEqual(28)
  })
  it('只显示评级 / 都不显示', () => {
    expect(annotateRumour('荒涼又糟糕……', '白化淺灘', 'D', cfg({ showMap: false }))).toBe('D 荒涼又糟糕……')
    expect(annotateRumour('荒涼又糟糕……', '白化淺灘', 'D', cfg({ showMap: false, showGrade: false }))).toBe('荒涼又糟糕……')
  })
  it('达到变色档位给紧凑注释变色（默认 A 档：S+、S、A+、A）', () => {
    expect(annotateRumour('殞落群星……', '殞空荒原', 'S+', cfg())).toBe('<rgb(77,255,106)>{S+殞空荒原}')
    expect(annotateRumour('堕落的起源……', '幽隱島嶼', 'A', cfg())).toBe('<rgb(77,255,106)>{A幽隱島嶼}')
    expect(annotateRumour('野性自由遊蕩……', '蓊鬱群島', 'B+', cfg())).toBe('B+蓊鬱群島')
    expect(annotateRumour('荒涼又糟糕……', '白化淺灘', 'D', cfg({ colorFrom: 'B' }))).toBe('D白化淺灘')
  })
})

describe('injectRumours', () => {
  it('按区域 Id 注释传言，普通地图行不动', () => {
    const out = injectRumours(EGM_TW, WA_EN, WA_TW, RUMOURS, cfg())!
    expect(rumourAt(out, 0)).toBe('')
    expect(rumourAt(out, 1)).toBe('D白化淺灘')
    expect(rumourAt(out, 2)).toBe('<rgb(77,255,106)>{S+殞空荒原}')
  })

  it('自定义备注接在地图名后，随注释一起变色', () => {
    const config = cfg()
    config.rumour.notes = { ExpeditionLogBook_Heath: 'boss戰', ExpeditionLogBook_Reef: '  ' }
    const out = injectRumours(EGM_TW, WA_EN, WA_TW, RUMOURS, config)!
    expect(rumourAt(out, 2)).toBe('<rgb(77,255,106)>{S+殞空荒原 boss戰}')
    expect(rumourAt(out, 1)).toBe('D白化淺灘')
  })

  it('玩家改过的评级优先', () => {
    const config = cfg()
    config.rumour.grades = { ExpeditionLogBook_Reef: 'S' }
    const out = injectRumours(EGM_TW, WA_EN, WA_TW, RUMOURS, config)!
    expect(rumourAt(out, 1)).toBe('<rgb(77,255,106)>{S白化淺灘}')
  })

  it('列偏移变了（找不到任何已知传言）时报错，由调用方跳过', () => {
    const shifted = buildDat(2, 240, [{ offset: 219, values: ['a', 'b'] }], [{ offset: 0, values: [1, 2] }])
    expect(() => injectRumours(shifted, WA_EN, WA_TW, RUMOURS, cfg())).toThrow(/列偏移/)
  })

  it('按客户端语言选表', () => {
    expect(rumourTablePaths('english').egmLoc).toBe('data/balance/endgamemaps.datc64')
    expect(rumourTablePaths('traditional chinese').waLoc).toBe('data/balance/traditional chinese/worldareas.datc64')
  })
})
