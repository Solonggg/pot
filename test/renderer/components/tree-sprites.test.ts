/**
 * 图集键映射 / 连线分类 / 职业底图 slug 单测（sprites.ts）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { TreeNode } from '@shared/trees'
import type { SpriteSheet } from '../../../src/renderer/src/components/tree/frames'
import {
  lookupIconFrame,
  classifyLine,
  classBgSlug
} from '../../../src/renderer/src/components/tree/sprites'

const sheet = (keys: string[]): SpriteSheet => ({
  frames: Object.fromEntries(keys.map((k) => [k, { frame: { x: 1, y: 2, w: 3, h: 4 } }])),
  meta: { image: 'x.webp', size: { w: 100, h: 100 } }
})

const node = (p: Partial<TreeNode>): Pick<TreeNode, 'kind' | 'iconPath'> => ({
  kind: p.kind ?? 'normal',
  iconPath: p.iconPath
})

describe('sprites.lookupIconFrame', () => {
  const path = 'Art/2DArt/SkillIcons/passives/Foo.png'

  it('normal 节点亮态命中 normalActive: 前缀', () => {
    const s = sheet([`normalActive:${path}`])
    const hit = lookupIconFrame(node({ kind: 'normal', iconPath: path }), s, 'active')
    expect(hit?.key).toBe(`normalActive:${path}`)
    expect(hit?.frame).toEqual({ x: 1, y: 2, w: 3, h: 4 })
  })

  it('notable 节点暗态命中 notableInactive: 前缀', () => {
    const s = sheet([`notableInactive:${path}`])
    const hit = lookupIconFrame(node({ kind: 'notable', iconPath: path }), s, 'inactive')
    expect(hit?.key).toBe(`notableInactive:${path}`)
  })

  it('前缀兜底：kind 前缀缺失时回退遍历三前缀', () => {
    const s = sheet([`keystoneActive:${path}`])
    const hit = lookupIconFrame(node({ kind: 'jewel', iconPath: path }), s, 'active')
    expect(hit?.key).toBe(`keystoneActive:${path}`)
  })

  it('无 iconPath / 无 sheet / 全未命中 → null（回退逐图）', () => {
    expect(lookupIconFrame(node({ kind: 'normal' }), sheet([`normalActive:${path}`]), 'active')).toBeNull()
    expect(lookupIconFrame(node({ kind: 'normal', iconPath: path }), null, 'active')).toBeNull()
    expect(lookupIconFrame(node({ kind: 'mastery', iconPath: 'x.png' }), sheet([`normalActive:${path}`]), 'active')).toBeNull()
  })
})

describe('sprites.classifyLine', () => {
  it('双端已分配 → allocated', () => {
    expect(classifyLine(true, true, false, false)).toBe('allocated')
  })
  it('一端已分配、另一端可分配 → canAllocate', () => {
    expect(classifyLine(true, false, false, true)).toBe('canAllocate')
    expect(classifyLine(false, true, true, false)).toBe('canAllocate')
  })
  it('其它 → base', () => {
    expect(classifyLine(false, false, false, false)).toBe('base')
    expect(classifyLine(true, false, false, false)).toBe('base') // 单端已分配但对端不可达
    expect(classifyLine(false, false, true, true)).toBe('base') // 两端可达但都未分配
  })
})

describe('sprites.classBgSlug', () => {
  it('英文职业名小写去空白', () => {
    expect(classBgSlug('Monk')).toBe('monk')
    expect(classBgSlug('  Sorceress ')).toBe('sorceress')
    expect(classBgSlug(undefined)).toBe('')
  })
})
