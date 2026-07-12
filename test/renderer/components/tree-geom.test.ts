/**
 * 连线几何单测（geom.ts）：SVG 圆弧端点参数化求圆心/角度、按弦长细分折线。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { arcCenter, tessellateArc } from '../../../src/renderer/src/components/tree/geom'

describe('geom.arcCenter', () => {
  it('四分之一圆：A(100,0)→B(0,100) r=100 sweep=1 圆心为原点', () => {
    const c = arcCenter(100, 0, 0, 100, 100, 0, 1)
    expect(c).not.toBeNull()
    expect(c!.cx).toBeCloseTo(0, 6)
    expect(c!.cy).toBeCloseTo(0, 6)
    expect(c!.theta1).toBeCloseTo(0, 6)
    expect(c!.dTheta).toBeCloseTo(Math.PI / 2, 6)
  })

  it('sweep=0 时扫掠角为负（反向）', () => {
    const c = arcCenter(100, 0, 0, 100, 100, 0, 0)
    expect(c!.dTheta).toBeLessThan(0)
  })

  it('两点重合 / r=0 退化返回 null', () => {
    expect(arcCenter(10, 10, 10, 10, 100, 0, 1)).toBeNull()
    expect(arcCenter(0, 0, 10, 0, 0, 0, 1)).toBeNull()
  })
})

describe('geom.tessellateArc', () => {
  it('细分点全部落在圆上、首尾对齐端点', () => {
    const pts = tessellateArc(100, 0, 0, 100, 100, 0, 1, 50)
    expect(pts.length).toBeGreaterThanOrEqual(3)
    expect(pts[0].x).toBeCloseTo(100, 6)
    expect(pts[0].y).toBeCloseTo(0, 6)
    expect(pts[pts.length - 1].x).toBeCloseTo(0, 6)
    expect(pts[pts.length - 1].y).toBeCloseTo(100, 6)
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeCloseTo(100, 4)
  })

  it('段长越小段数越多（自适应）', () => {
    const coarse = tessellateArc(100, 0, 0, 100, 100, 0, 1, 200)
    const fine = tessellateArc(100, 0, 0, 100, 100, 0, 1, 10)
    expect(fine.length).toBeGreaterThan(coarse.length)
  })

  it('退化弧回退首尾两点直线', () => {
    const pts = tessellateArc(10, 10, 10, 10, 100, 0, 1, 50)
    expect(pts).toEqual([
      { x: 10, y: 10 },
      { x: 10, y: 10 }
    ])
  })
})
