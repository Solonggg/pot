/**
 * 词缀条件组编译语义（需求 20260716-regex-v3 验收项 1）：
 * include="a|b" / exclude="!a|b" / 组间空格 AND / gte 数值拼接
 */
import { describe, it, expect } from 'vitest'
import { compileAffix, compileGroup, compileGroups, previewCompiledGroups, previewGroups } from '@shared/regex-tool/groups'
import type { ConditionGroup } from '@shared/regex-tool/groups'

// 人造小语料：可控唯一性
const corpus = [
  '#% increased Movement Speed',
  '#% increased Pack Size',
  '#% increased Rarity of Items found in Map',
  'Monsters have #% increased Critical Hit Chance',
  'Players have #% less Recovery Rate of Life and Energy Shield',
  'Map has # additional random Modifiers'
]

const g = (mode: 'include' | 'exclude', texts: string[]): ConditionGroup => ({
  id: `t-${mode}-${texts.length}`,
  mode,
  affixes: texts.map((text) => ({ text }))
})

describe('compileGroup 语义', () => {
  it('include 单词缀：裸片段（无空格不加引号）', () => {
    const r = compileGroup(g('include', ['#% increased Movement Speed']), corpus)
    expect(r.fragment).toBeTruthy()
    expect(r.fragment).not.toContain('|')
    // 单 token 无空格时不加引号（与 v2 assembleParts 规则一致）
    if (!/\s/.test(r.details[0].token!)) expect(r.fragment!.startsWith('"')).toBe(false)
  })

  it('include 多词缀：一个引号 token，组内 | 或', () => {
    const r = compileGroup(g('include', ['#% increased Movement Speed', '#% increased Pack Size']), corpus)
    expect(r.fragment).toMatch(/^".+\|.+"$/)
  })

  it('exclude 组：! 在引号内首位且只写一次（非(a或b)）', () => {
    const r = compileGroup(
      g('exclude', ['Monsters have #% increased Critical Hit Chance', 'Players have #% less Recovery Rate of Life and Energy Shield']),
      corpus
    )
    expect(r.fragment).toMatch(/^"!.+\|.+"$/)
    expect(r.fragment!.match(/!/g)!.length).toBe(1)
  })

  it('空组不产出片段', () => {
    const r = compileGroup(g('include', []), corpus)
    expect(r.fragment).toBeNull()
  })

  it('组间空格 AND（compileGroups 保序拼片段）', () => {
    const { fragments } = compileGroups(
      [g('include', ['#% increased Movement Speed']), g('exclude', ['#% increased Pack Size'])],
      corpus
    )
    expect(fragments.length).toBe(2)
    expect(fragments[1].startsWith('"!')).toBe(true)
  })
})

describe('compileAffix 数值下限', () => {
  it('文本在前：片段.*数字正则（#% 补 % 锚定）', () => {
    const r = compileAffix({ text: 'Players have #% less Recovery Rate of Life and Energy Shield', gte: 36 }, corpus)
    expect(r.token).toMatch(/\.\*\(3\[6-9\]\|\[4-9\]\\d\|\\d\\d\\d\)%$/)
    // 片段部分在数字前
    expect(r.token!.indexOf('.*')).toBeGreaterThan(0)
  })

  it('# 领头：数字正则 + 紧邻字面量锚定', () => {
    const r = compileAffix({ text: '#% increased Pack Size', gte: 20 }, corpus)
    expect(r.token).toMatch(/^\(\[2-9\]\\d\|\\d\\d\\d\)% increased/)
  })

  it('roundTo10 向下取整省字符', () => {
    const a = compileAffix({ text: '#% increased Pack Size', gte: 36 }, corpus, false)
    const b = compileAffix({ text: '#% increased Pack Size', gte: 36 }, corpus, true)
    expect(b.token!.length).toBeLessThan(a.token!.length)
  })

  it('无 # 模板忽略 gte', () => {
    const r = compileAffix({ text: 'Corrupted', gte: 5 }, ['Corrupted', ...corpus])
    expect(r.token).toBeTruthy()
    expect(r.token).not.toMatch(/\d\]/)
  })

  it('gte 生成的正则可在真实行上命中/拒绝', () => {
    const r = compileAffix({ text: '#% increased Pack Size', gte: 30 }, corpus)
    const re = new RegExp(r.token!, 'i')
    expect(re.test('34% increased Pack Size')).toBe(true)
    expect(re.test('12% increased Pack Size')).toBe(false)
  })
})

describe('previewGroups 按组验证', () => {
  it('include 命中计数 + exclude 淘汰', () => {
    const item = ['34% increased Pack Size', '15% increased Rarity of Items found in Map', 'Players have 40% less Recovery Rate of Life and Energy Shield'].join('\n')
    const groups = [
      g('include', ['#% increased Pack Size']),
      g('include', ['#% increased Movement Speed']),
      g('exclude', ['Players have #% less Recovery Rate of Life and Energy Shield'])
    ]
    const r = previewGroups(item, groups, corpus)
    expect(r.includeTotal).toBe(2)
    expect(r.includeHit).toBe(1)
    expect(r.excluded).toBe(true)
    expect(r.lines.find((l) => l.text.includes('Recovery'))!.excluded).toBe(true)
  })

  it('预览同时纳入结构化片段（含排除如 "!已汙染"）', () => {
    const item = ['換界石（階級 15）', '可用的復活數: 0', '已汙染'].join('\n')
    const r = previewGroups(item, [], corpus)
    expect(r.excluded).toBe(false)
    // 使用 previewCompiledGroups 传入结构化片段
    const { compiled } = compileGroups([], corpus)
    const full = previewCompiledGroups(item, compiled, ['"階級 1[5-6][)）]"', '"!已汙染"'])
    expect(full.includeTotal).toBe(1)
    expect(full.includeHit).toBe(1)
    expect(full.excluded).toBe(true)
  })
})
