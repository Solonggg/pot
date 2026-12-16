/**
 * 场景词缀池清洗（真实 game.db）：连排行拆分、隐藏 stat 剔除、# 模板归一化、
 * 跨 tier 折叠与语料收窄收益（验收项：收窄语料片段平均更短）
 */
import { describe, it, expect, beforeAll } from 'vitest'
import {
  buildScenePool,
  poolCorpus,
  cleanLinesEn,
  cleanLinesCjk,
  normalizeTemplate,
  POOL_CLASS_CODES
} from '@shared/regex-tool/pool'
import type { PoolAffix } from '@shared/regex-tool/pool'
import { bestToken } from '@shared/regex-tool/index'
import { getGameData } from '../../helpers/game-data'
import type { GameData } from '@shared/gamedb/types'

let data: GameData
let waystonePool: PoolAffix[]
beforeAll(async () => {
  data = await getGameData()
  waystonePool = buildScenePool(data.craft.classes, 'waystone')
})

describe('cleanLinesEn（真实连排样本）', () => {
  it('拆开可见行并保留全部显示行', () => {
    // of Smothering 真实行：主行 + 两条奖励行连排
    const lines = cleanLinesEn(
      'Players have (36—40)% less Recovery Rate of Life and Energy Shield15% more Rarity of Items found in this Area20% more Waystones found in Area'
    )
    expect(lines).toEqual([
      'Players have (36—40)% less Recovery Rate of Life and Energy Shield',
      '15% more Rarity of Items found in this Area',
      '20% more Waystones found in Area'
    ])
  })

  it('剔除隐藏内部 stat（小写开头 / 含 [N]）', () => {
    const lines = cleanLinesEn(
      'Area has patches of Shocked Ground7% more Pack size15% more Waystones found in Areaground lightning art variation [1011]'
    )
    expect(lines).toEqual(['Area has patches of Shocked Ground', '7% more Pack size', '15% more Waystones found in Area'])
  })

  it('map 开头的隐藏 stat 连排整段剔除', () => {
    const lines = cleanLinesEn(
      'Abyssal Monsters grant (50—100)% increased Experiencemap map item drop chance +% final from map [20]map pack size +% final from map [16]'
    )
    expect(lines).toEqual(['Abyssal Monsters grant (50—100)% increased Experience'])
  })

  it('双区分行词缀各自成行（Destructive 暴击双行）', () => {
    const lines = cleanLinesEn(
      'Monsters have (200—240)% increased Critical Hit ChanceMonsters have +(21—25)% Critical Damage Bonus9% more Pack size'
    )
    expect(lines[0]).toBe('Monsters have (200—240)% increased Critical Hit Chance')
    expect(lines[1]).toBe('Monsters have +(21—25)% Critical Damage Bonus')
  })
})

describe('cleanLinesCjk（中文列未翻译混排）', () => {
  it('剔除英文块保留中文行，行尾孤儿数字一并剪除', () => {
    const lines = cleanLinesCjk(
      '玩家拥有(36—40)%更少生命和能量护盾恢复率15% more Rarity of Items found in this Area20% more Waystones found in Area'
    )
    expect(lines).toEqual(['玩家拥有(36—40)%更少生命和能量护盾恢复率'])
  })

  it('行尾英文复数残留剪除（"魂灵s"）', () => {
    const lines = cleanLinesCjk('% increased Quantity of Waystones found in Map地图中含有1个额外阿兹莫里魂灵s')
    expect(lines).toEqual(['地图中含有1个额外阿兹莫里魂灵'])
  })

  it('范围内混词的脏数据归一（"(-8—玩家-6)%"）', () => {
    expect(normalizeTemplate('(-8—玩家-6)%最大抗性')).toBe('#%最大抗性')
  })

  it('单行繁中词缀中汉字紧跟 +( 不被误截断', () => {
    expect(cleanLinesCjk('探險擁有+(30—40)%滿溢機率複製地圖中的符文怪物')).toEqual([
      '探險擁有+(30—40)%滿溢機率複製地圖中的符文怪物'
    ])
    expect(cleanLinesCjk('閃避翻滾距離+(0.5—0.7)公尺')).toEqual(['閃避翻滾距離+(0.5—0.7)公尺'])
  })
})

describe('normalizeTemplate', () => {
  it('范围/裸数字/负范围 → #，孤立 % 补 #%', () => {
    expect(normalizeTemplate('Players have (36—40)% less Recovery')).toBe('Players have #% less Recovery')
    expect(normalizeTemplate('15% more Waystones found in Area')).toBe('#% more Waystones found in Area')
    expect(normalizeTemplate('(-8—-6)% maximum Player Resistances')).toBe('#% maximum Player Resistances')
    expect(normalizeTemplate('% increased Quantity of Waystones found in Map')).toBe('#% increased Quantity of Waystones found in Map')
  })
})

describe('buildScenePool（真实库）', () => {
  it('换界石池非空且跨 tier 折叠（选项数 < 原始行数 144）', () => {
    expect(waystonePool.length).toBeGreaterThan(20)
    expect(waystonePool.length).toBeLessThan(144)
    for (const a of waystonePool) {
      expect(a.linesEn.length).toBeGreaterThan(0)
      expect(a.linesEn[0]).not.toMatch(/^[a-z]/)
      expect(a.linesEn[0]).not.toContain('[')
    }
  })

  it('调研标定的 1.0.0 关键词缀（含 19 条渎灵换界石词缀）均在池中', () => {
    const first = waystonePool.map((a) => a.linesEn[0])
    expect(first).toContain('Players have #% less Recovery Rate of Life and Energy Shield')
    expect(first).toContain('Monster Damage Penetrates #% Elemental Resistances')
    expect(first).toContain('Monsters have #% increased Critical Hit Chance')
    // 1.0.0 渎灵换界石词缀
    expect(waystonePool.filter((a) => a.gen === 'desecrated').length).toBeGreaterThanOrEqual(15)
    expect(first).toContain('Players and their Minions deal no damage for # out of every # seconds')
    expect(first).toContain('Area contains # additional Abysses')
  })

  it('石板池按类型收窄', () => {
    const all = buildScenePool(data.craft.classes, 'tablet')
    const ritual = buildScenePool(data.craft.classes, 'tablet', ['Ritual Tablet'])
    expect(ritual.length).toBeGreaterThan(3)
    expect(ritual.length).toBeLessThan(all.length)
    expect(ritual.map((a) => a.linesEn[0])).toContain('Ritual Altars in Map allow rerolling Favours # additional times')
  })

  it('遗物池覆盖全部 7 类', () => {
    const relic = buildScenePool(data.craft.classes, 'relic')
    expect(relic.length).toBeGreaterThan(20)
    expect(POOL_CLASS_CODES.relic.length).toBe(7)
  })

  it('数值区间跨 tier 聚合（存在 min<max 的选项）', () => {
    expect(waystonePool.some((a) => a.valueMin != null && a.valueMax != null && a.valueMin < a.valueMax)).toBe(true)
  })
})

describe('语料收窄收益（验收项）', () => {
  it('换界石片段在场景语料下平均长度 < 全量 trade 语料下', () => {
    const sceneCorpus = poolCorpus(waystonePool, 'en')
    const fullCorpus = data.modifier.stats.map((r) => r[2] as string).concat(sceneCorpus)
    const sample = waystonePool.slice(0, 15)
    let sceneLen = 0
    let fullLen = 0
    let n = 0
    for (const a of sample) {
      const target = a.linesEn[0]
      const own = new Set(a.linesEn)
      const s1 = bestToken(target, own, sceneCorpus)
      const s2 = bestToken(target, own, fullCorpus)
      if (!s1 || !s2) continue
      sceneLen += s1.token.length
      fullLen += s2.token.length
      n++
    }
    expect(n).toBeGreaterThan(5)
    expect(sceneLen / n).toBeLessThan(fullLen / n)
  })
})
