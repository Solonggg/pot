/**
 * 异界标记共享逻辑单测：生效清单、改动计数、传言注释文本、评级档位。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  annotateRumourText,
  atlasSnapshot,
  countPendingChanges,
  DEFAULT_ATLAS_MARKS,
  DEFAULT_BEAM_COLORS,
  normalizeConquerorsPatch,
  gradeReaches,
  normalizeAtlasMarks,
  resolveMarks,
  type AtlasMarkAffix,
  type AtlasMarksConfig,
  type AtlasMarksData
} from '@shared/atlas-marks'

const affix = (over: Partial<AtlasMarkAffix>): AtlasMarkAffix => ({
  key: 'tablet:x',
  target: 'tablet',
  statId: 'x',
  kinds: ['common'],
  gen: 'prefix',
  modIds: [],
  rangeMin: 1,
  rangeMax: 2,
  text: { en: '# x', tw: '# x', cn: '# x' },
  preset: false,
  presetMin: null,
  sort: 0,
  valueScale: 1,
  ...over
})

const PITS = affix({ key: 'waystone:pits', target: 'waystone', statId: 'pits', preset: true, presetMin: 3, rangeMin: 2, rangeMax: 3 })
const MODS = affix({ key: 'tablet:mods', statId: 'mods', preset: true })
const FREE = affix({ key: 'tablet:free', statId: 'free' })
const DATA: AtlasMarksData = { affixes: [PITS, MODS, FREE], rumours: [], maps: [] }
const cfg = (over: Partial<AtlasMarksConfig> = {}): AtlasMarksConfig => ({ ...normalizeAtlasMarks(null), ...over })

describe('resolveMarks', () => {
  it('下限按显示值填写，写入游戏前换算成原始值（取反 / 除以 100）', () => {
    const neg = affix({ key: 'tablet:neg', statId: 'neg', preset: true, presetMin: 27, rangeMin: -30, rangeMax: -20, valueScale: -1 })
    const pct = affix({ key: 'tablet:pct', statId: 'pct', preset: true, presetMin: 5, rangeMin: 300, rangeMax: 600, valueScale: 100 })
    const marks = resolveMarks([neg, pct], cfg())
    expect(marks.map((m) => [m.min, m.range])).toEqual([
      [-27, [-30, -20]],
      [500, [300, 600]]
    ])
  })

  it('默认：全部预设生效，下限取预设值；未添加的自定义词缀不生效', () => {
    expect(resolveMarks(DATA.affixes, cfg())).toEqual([
      { key: 'waystone:pits', target: 'waystone', statId: 'pits', min: 3, range: [2, 3] },
      { key: 'tablet:mods', target: 'tablet', statId: 'mods', min: null, range: [1, 2] }
    ])
  })

  it('关闭预设、改下限（null = 任意数值）、添加与关闭自定义', () => {
    const out = resolveMarks(
      DATA.affixes,
      cfg({ presetOff: ['tablet:mods'], presetMin: { 'waystone:pits': null }, custom: { 'tablet:free': { min: 2 } } })
    )
    expect(out.map((m) => [m.key, m.min])).toEqual([
      ['waystone:pits', null],
      ['tablet:free', 2]
    ])
    expect(resolveMarks(DATA.affixes, cfg({ custom: { 'tablet:free': { min: 2, off: true } } })).map((m) => m.key)).not.toContain('tablet:free')
  })
})

describe('countPendingChanges', () => {
  it('旧版保持搜索高亮，新版可独立关闭，非法或纯黑颜色回退默认值', () => {
    const old = normalizeConquerorsPatch({ highlightTroops: true })
    expect(old.searchBeam).toBe(true)
    expect(normalizeConquerorsPatch({}).searchBeam).toBe(false)
    const saved = normalizeConquerorsPatch({
      ...old, searchBeam: false,
      beamColors: { hideout: '#123ABC', search: '#000000', recruit: 'red', map: '#fff' }
    })
    expect(saved.searchBeam).toBe(false)
    expect(saved.beamColors).toEqual({ ...DEFAULT_BEAM_COLORS, hideout: '#123abc' })
  })

  it('只计算已启用光柱的颜色变化，开启搜索不启用全部招募', () => {
    const base = normalizeConquerorsPatch({ searchBeam: true })
    const change = (colors: Partial<typeof DEFAULT_BEAM_COLORS>) => cfg({
      conquerors: { ...base, beamColors: { ...base.beamColors, ...colors } }
    })
    expect(base.recruitBeam).toBe(false)
    expect(countPendingChanges(DATA, change({ search: '#445566' }), change({}))).toBe(1)
    expect(countPendingChanges(DATA, change({ recruit: '#445566', map: '#555555' }), change({}))).toBe(0)
    const maps = { MapRiverside: { beam: true, note: '' } }
    expect(countPendingChanges(DATA, { ...change({ map: '#445566' }), maps }, { ...change({}), maps })).toBe(1)
  })

  it('从未应用：每条生效标记与开启的传言注释都算改动', () => {
    const data: AtlasMarksData = { ...DATA, rumours: [] }
    expect(countPendingChanges(data, cfg(), null)).toBe(2 + 3)
  })

  it('与上次应用一致时为 0；改下限、关预设各算一项', () => {
    const base = cfg()
    expect(countPendingChanges(DATA, base, base)).toBe(0)
    expect(countPendingChanges(DATA, cfg({ presetMin: { 'waystone:pits': 2 } }), base)).toBe(1)
    expect(countPendingChanges(DATA, cfg({ presetOff: ['tablet:mods'] }), base)).toBe(1)
    expect(countPendingChanges(DATA, cfg({ style: { withLabel: false } }), base)).toBe(1)
  })

  it('预设数据更新：配置未变，但新增预设、预设下限或传言评级变化都算改动', () => {
    const rumour = { areaId: 'A1', rumour: { en: 'r', tw: 'r', cn: 'r' }, map: { en: 'm', tw: 'm', cn: 'm' }, alias: '', grade: 'B' as const, sort: 0 }
    const before: AtlasMarksData = { affixes: [PITS, FREE], rumours: [rumour], maps: [] }
    const snap = atlasSnapshot(before, cfg())
    expect(countPendingChanges(before, cfg(), cfg(), snap)).toBe(0)
    const after: AtlasMarksData = {
      affixes: [{ ...PITS, presetMin: 2 }, MODS, FREE],
      rumours: [{ ...rumour, grade: 'S' }],
      maps: []
    }
    expect(countPendingChanges(after, cfg(), cfg(), snap)).toBe(3)
    // 旧记录没有快照：按当前数据推算，看不出数据变化
    expect(countPendingChanges(after, cfg(), cfg())).toBe(0)
  })
})

describe('传言注释', () => {
  it('annotateRumourText：评级 + 地图名，达到档位高亮', () => {
    expect(annotateRumourText('荒涼又糟糕……', '白化淺灘', 'D', DEFAULT_ATLAS_MARKS)).toEqual({
      text: '荒涼又糟糕…… D白化淺灘',
      note: 'D白化淺灘',
      highlight: false
    })
    expect(annotateRumourText('殞落群星……', '殞空荒原', 'S+', DEFAULT_ATLAS_MARKS).highlight).toBe(true)
  })

  it('gradeReaches：S 档含 S+，A 档含 S 与 A+，关闭时不变色', () => {
    expect(gradeReaches('S+', 'S')).toBe(true)
    expect(gradeReaches('A+', 'S')).toBe(false)
    expect(gradeReaches('S', 'A')).toBe(true)
    expect(gradeReaches('B+', 'B')).toBe(true)
    expect(gradeReaches('C', 'B')).toBe(false)
    expect(gradeReaches('S+', null)).toBe(false)
  })
})
