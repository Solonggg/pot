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
  keywordAreas, normalizeMapKeywords, filterBeamColor, resolveMapFilters, resolveMechanicFilters, cleanMapLabel,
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
  it('只接受内置配色，升级旧补丁后提醒清理旧资源', () => {
    const saved = normalizeConquerorsPatch({ beamColors: { hideout: '#123abc', recruit: filterBeamColor('B') } })
    expect(saved.beamColors).toEqual({ ...DEFAULT_BEAM_COLORS, recruit: filterBeamColor('B') })
    const current = cfg({ conquerors: normalizeConquerorsPatch({ hideoutBeam: true }) })
    const old = { ...current, mapKeywords: undefined, maps: {} }
    expect(countPendingChanges(DATA, current, old as unknown as AtlasMarksConfig)).toBe(1)
  })

  it('多语关键词按或匹配，去重后按地图统计', () => {
    const maps = [
      { areaId: 'r', name: { cn: '河畔', tw: '河畔', en: 'Riverside' }, sort: 1 },
      { areaId: 'j', name: { cn: '丛林', tw: '叢林', en: 'Jungle' }, sort: 2 }
    ]
    const mapKeywords = normalizeMapKeywords([' 河、RIVER，叢林 | river', 'ＲＩＶＥＲ'])
    expect(mapKeywords).toEqual(['河', 'RIVER', '叢林'])
    expect(keywordAreas(maps, mapKeywords)).toEqual(new Set(['r', 'j']))
    expect(countPendingChanges({ ...DATA, maps }, cfg({ mapKeywords }), cfg())).toBe(2)
  })

  it('自定义过滤按三语全名和最长词选择文字，改名只计一次，旧配置可继续使用', () => {
    const maps = [{ areaId: 'MapCrypt', name: { cn: '静谧陵墓', tw: '靜謐陵墓', en: 'Crypt' }, sort: 1 }]
    const mapKeywords = ['墓', '静谧陵', 'ＣＲＹＰＴ']
    const mapKeywordLabels = { 墓: '通用', 静谧陵: '详细', crypt: '乌特雷boss战' }
    const current = normalizeAtlasMarks({ mapKeywords, mapKeywordLabels })
    expect(resolveMapFilters(maps, mapKeywords, mapKeywordLabels).get('MapCrypt')?.label).toBe('乌特雷boss战')
    expect(resolveMapFilters(maps, mapKeywords.slice(0, 2), mapKeywordLabels).get('MapCrypt')?.label).toBe('详细')
    expect(countPendingChanges({ ...DATA, maps }, current, cfg({ mapKeywords }), atlasSnapshot(DATA, current))).toBe(1)
    expect(countPendingChanges({ ...DATA, maps }, current, cfg({ mapKeywords, mapKeywordLabels }), atlasSnapshot(DATA, current))).toBe(0)
    expect(normalizeAtlasMarks({ mapKeywords: ['墓'], mapKeywordLabels }).mapKeywordLabels).toEqual({ 墓: '通用' })
    expect(cleanMapLabel('  <字>{符}\r\n\0控制  ')).toBe('字符 控制')
    expect(cleanMapLabel('长'.repeat(90))).toHaveLength(40)
    expect(resolveMapFilters(maps, ['靜謐']).get('MapCrypt')?.label).toBe('')

    // 玩法关键词支持中繁英与常用别名，参与坐标掩码光柱补丁待应用计数，且旧快照缺 mechanicKeys 时提醒重应用一次
    const mech = resolveMechanicFilters(['宏伟之境', '能量地脉'], { 宏伟之境: '大镜' })
    expect(mech.get('DeliriumGigaMirror')?.label).toBe('大镜')
    expect(mech.get('TabletDoubleEffect')?.name.cn).toBe('能量地脉')
    const mechCfg = cfg({ mapKeywords: ['宏伟之镜'] })
    const mechLabeled = cfg({ mapKeywords: ['宏伟之镜'], mapKeywordLabels: { 宏伟之镜: '大镜' } })
    expect(countPendingChanges({ ...DATA, maps }, mechCfg, cfg(), atlasSnapshot(DATA, cfg()))).toBe(1)
    expect(countPendingChanges({ ...DATA, maps }, mechLabeled, mechCfg, atlasSnapshot(DATA, mechCfg))).toBe(1)
    expect(countPendingChanges({ ...DATA, maps }, mechCfg, mechCfg, atlasSnapshot(DATA, mechCfg))).toBe(0)
    // 已有玩法关键词但快照尚未包含 mechanicKeys（旧版本补丁）时提示重新应用
    expect(countPendingChanges({ ...DATA, maps }, mechCfg, mechCfg, { ...atlasSnapshot(DATA, cfg()) })).toBe(1)
  })

  it('从未应用：每条生效标记与开启的传言注释都算改动', () => {
    const data: AtlasMarksData = { ...DATA, rumours: [] }
    expect(countPendingChanges(data, cfg(), null)).toBe(2 + 3)
  })

  it('旧光柱合并提示一次，应用新模型后清零，其他改动不重复计数', () => {
    const data = { ...DATA, maps: [{ areaId: 'r', name: { cn: '河畔', tw: '河畔', en: 'Riverside' }, sort: 1 }] }
    const old = { marks: resolveMarks(data.affixes, cfg()), grades: {} }
    const all = cfg({ mapKeywords: ['河'], conquerors: normalizeConquerorsPatch({ hideoutBeam: true, recruitBeam: true }) })
    for (const base of [
      all,
      cfg({ mapKeywords: ['河'] }),
      cfg({ conquerors: normalizeConquerorsPatch({ hideoutBeam: true }) }),
      cfg({ conquerors: normalizeConquerorsPatch({ recruitBeam: true }) })
    ]) {
      expect(countPendingChanges(data, base, base, old)).toBe(1)
      expect(countPendingChanges(data, base, base, null)).toBe(1)
      expect(countPendingChanges(data, base, base, atlasSnapshot(data, base))).toBe(0)
    }
    expect(countPendingChanges(data, { ...all, presetOff: ['tablet:mods'] }, all, old)).toBe(1)
    expect(countPendingChanges(data, all, null)).toBe(countPendingChanges(data, cfg(), null) + 3)
  })

  it('无匹配地图、仅文字或指定兵种没有实际光柱时，不提示模型更新', () => {
    const old = { marks: resolveMarks(DATA.affixes, cfg()), grades: {} }
    const text = cfg({ mapKeywords: ['河'], conquerors: normalizeConquerorsPatch({ highlightRewards: true, highlightTroops: true }) })
    expect(countPendingChanges(DATA, text, text, old)).toBe(0)
    const selected = cfg({ conquerors: normalizeConquerorsPatch({ selectedRecruitBeam: true, beamTroops: ['Faction/Scout'] }) })
    expect(countPendingChanges(DATA, selected, selected, old)).toBe(0)
    const recruitKeys = ['1,2']
    expect(countPendingChanges(DATA, selected, selected, { ...old, recruitKeys })).toBe(1)
    expect(countPendingChanges(DATA, selected, selected, { ...atlasSnapshot(DATA, selected), recruitKeys })).toBe(0)
    const mechOnly = cfg({ mapKeywords: ['宏伟之镜'] })
    expect(countPendingChanges(DATA, mechOnly, mechOnly, { ...old, mechanicKeys: ['-37,182'] })).toBe(1)
    expect(countPendingChanges(DATA, mechOnly, mechOnly, { ...atlasSnapshot(DATA, mechOnly), mechanicKeys: ['-37,182'] })).toBe(0)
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
      text: 'D白化淺灘',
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
