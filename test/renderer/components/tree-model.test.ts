/**
 * 技能树加点算法单测（model.ts）：邻接组装 / 职业起点索引 / 最短路径 / 断链清理 / 可达集。
 * 用小型合成树验证照搬 p2db 的分配逻辑，含 mastery 只作端点不作通行、跨升华屏蔽等关键规则。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { TreePayload, TreeNode } from '@shared/trees'
import {
  buildModel,
  baseHashes,
  shortestPath,
  removeBrokenHashes,
  reachableSet,
  isClickable,
  isPassable,
  shouldSkipEdge,
  connectKey
} from '../../../src/renderer/src/components/tree/model'

/** 合成链：s(classStart,idx0) - n1 - n2 - n3(notable)，n2 另挂 mastery m。 */
function node(partial: Partial<TreeNode> & Pick<TreeNode, 'kind'>): TreeNode {
  return {
    group: 0,
    orbit: 0,
    orbitIndex: 0,
    x: 0,
    y: 0,
    out: [],
    name: { en: '' },
    stats: { en: [] },
    ...partial
  }
}

function makePayload(): TreePayload {
  const nodes: Record<string, TreeNode> = {
    s: node({ skill: 1, kind: 'classStart', classStartIndex: 0, out: [{ id: 'n1', orbit: 0 }] }),
    n1: node({ skill: 11, kind: 'normal', out: [{ id: 'n2', orbit: 0 }], stats: { en: ['+10 Strength'] } }),
    n2: node({
      skill: 12,
      kind: 'normal',
      out: [
        { id: 'n3', orbit: 0 },
        { id: 'm', orbit: 0 }
      ],
      stats: { en: ['+5 Life'] }
    }),
    n3: node({ skill: 13, kind: 'notable', out: [], stats: { en: ['Notable A'] } }),
    m: node({ skill: 14, kind: 'mastery', out: [] })
  }
  return {
    classes: [],
    groups: {},
    nodes,
    constants: { skillsPerOrbit: [1], orbitRadii: [0] },
    points: { totalPoints: 123, ascendancyPoints: 8 },
    jewelSlots: [],
    min_x: 0,
    min_y: 0,
    max_x: 0,
    max_y: 0,
    imageZoomLevels: [],
    spriteAssets: null
  }
}

describe('tree model', () => {
  const model = buildModel(makePayload())

  it('无向邻接双向组装', () => {
    expect(new Set(model.inOut.get('n2'))).toEqual(new Set(['n1', 'n3', 'm']))
    expect(model.inOut.get('n1')).toContain('s')
    expect(model.inOut.get('s')).toContain('n1')
  })

  it('职业起点索引', () => {
    expect(model.classStart.get(0)).toBe('s')
    expect(baseHashes(model, { tree: 'passive', classIndex: 0 })).toEqual(new Set(['s']))
  })

  it('可点 / 可通行判定（mastery 官网不可点，renderer-spec §4/§8）', () => {
    const n = makePayload().nodes
    expect(isClickable(n.s)).toBe(false) // classStart 不可点
    expect(isClickable(n.m)).toBe(false) // mastery 不可点（官网不渲染图标/不可 hover）
    expect(isPassable(n.m)).toBe(false) // mastery 不可通行
    expect(isClickable(n.n3)).toBe(true)
    expect(isPassable(n.n2)).toBe(true)
  })

  it('最短路径：从起点连到远端 notable', () => {
    const path = shortestPath(model, 'n3', new Set(['s']))
    expect(new Set(path)).toEqual(new Set(['n1', 'n2', 'n3']))
    expect(path[0]).toBe('n3') // target 在首
  })

  it('mastery 不可作路径终点：点 m 无路（不可点 → 最短路径空）', () => {
    const path = shortestPath(model, 'm', new Set(['s', 'n1', 'n2', 'n3']))
    expect(path).toEqual([])
  })

  it('断链清理：取消 n1 后 n2/n3 因断链被剔除', () => {
    const kept = removeBrokenHashes(model, new Set(['s']), new Set(['n2', 'n3']))
    expect(kept.size).toBe(0)
  })

  it('断链清理：保留仍连通的分支', () => {
    const kept = removeBrokenHashes(model, new Set(['s']), new Set(['n1', 'n2']))
    expect(kept).toEqual(new Set(['n1', 'n2']))
  })

  it('可达集：起点邻接的可点未分配节点', () => {
    expect(reachableSet(model, new Set(['s']))).toEqual(new Set(['n1']))
  })

  it('连线跳过规则不影响 inOut 拓扑（classStart 边不绘制但邻接完整）', () => {
    // s(classStart)→n1：from 为 classStart → 绘制跳过；但 inOut 双向仍在。
    expect(model.edgeGeom.has(connectKey('s', 'n1'))).toBe(false)
    expect(model.inOut.get('s')).toContain('n1')
    expect(model.inOut.get('n1')).toContain('s')
    // n2→m：mastery 端不产生几何，但邻接仍在（供加点算法）。
    expect(model.edgeGeom.has(connectKey('n2', 'm'))).toBe(false)
    expect(model.inOut.get('n2')).toContain('m')
    // 常规边 n1↔n2 / n2↔n3 有几何。
    expect(model.edgeGeom.has(connectKey('n1', 'n2'))).toBe(true)
    expect(model.edgeGeom.has(connectKey('n2', 'n3'))).toBe(true)
  })
})

describe('shouldSkipEdge（renderer-spec §3.1）', () => {
  const mk = (p: Partial<TreeNode> & Pick<TreeNode, 'kind'>): TreeNode => node(p)
  it('from 为 classStart → 跳过', () => {
    expect(shouldSkipEdge(mk({ kind: 'classStart' }), mk({ kind: 'normal' }))).toBe(true)
  })
  it('to 为 classStart / ascendancyStart → 跳过', () => {
    expect(shouldSkipEdge(mk({ kind: 'normal' }), mk({ kind: 'classStart' }))).toBe(true)
    expect(shouldSkipEdge(mk({ kind: 'normal' }), mk({ kind: 'ascendancyStart' }))).toBe(true)
  })
  it('to 为 blighted → 跳过', () => {
    expect(shouldSkipEdge(mk({ kind: 'normal' }), mk({ kind: 'notable', blighted: true }))).toBe(true)
  })
  it('任一端 mco / hideConn → 跳过', () => {
    expect(shouldSkipEdge(mk({ kind: 'normal', mco: true }), mk({ kind: 'normal' }))).toBe(true)
    expect(shouldSkipEdge(mk({ kind: 'normal' }), mk({ kind: 'normal', mco: true }))).toBe(true)
    expect(shouldSkipEdge(mk({ kind: 'normal', hideConn: true }), mk({ kind: 'normal' }))).toBe(true)
    expect(shouldSkipEdge(mk({ kind: 'normal' }), mk({ kind: 'normal', hideConn: true }))).toBe(true)
  })
  it('常规两端 → 不跳过', () => {
    expect(shouldSkipEdge(mk({ kind: 'normal' }), mk({ kind: 'notable' }))).toBe(false)
  })
})
