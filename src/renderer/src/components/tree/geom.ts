/**
 * 连线几何：SVG 圆弧端点参数化 → 圆心/角度，并按世界弦长细分为折线点串（canvas 纹理连线用）。
 * 纯函数、无 DOM 依赖，便于单测。公式抄 W3C SVG 实现说明 F.6.5（endpoint → center parameterization），
 * rx=ry=r、xAxisRotation=0 的特例化。 author: wangjie
 */

/** 世界坐标点。 */
export interface Pt {
  x: number
  y: number
}

/** 圆弧中心参数：圆心 + 起始角 theta1 + 扫掠角 dTheta（弧度，带符号）。 */
export interface ArcCenter {
  cx: number
  cy: number
  r: number
  theta1: number
  dTheta: number
}

/**
 * 由 SVG 圆弧端点参数（rx=ry=r，无旋转）求圆心与角度。
 * @param sweep 1=正向（顺时针，屏幕 y 向下坐标系）/ 0=逆向，与 SVG sweep-flag 一致。
 * @param largeArc 1=取优弧 / 0=劣弧。
 * @returns 退化（两点重合 / r 过小）返回 null。
 */
export function arcCenter(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  largeArc: number,
  sweep: number
): ArcCenter | null {
  if (!(r > 0)) return null
  const dx = (ax - bx) / 2
  const dy = (ay - by) / 2
  if (dx === 0 && dy === 0) return null
  // 半径修正（端点距离超过 2r 时按比例放大 r，保证有解）。
  let rr = r
  const lambda = (dx * dx + dy * dy) / (rr * rr)
  if (lambda > 1) rr *= Math.sqrt(lambda)
  const r2 = rr * rr
  const num = r2 * r2 - r2 * (dx * dx + dy * dy)
  const den = r2 * (dx * dx + dy * dy)
  let coef = den > 0 ? Math.sqrt(Math.max(0, num / den)) : 0
  if (largeArc === sweep) coef = -coef
  const cxp = coef * dy
  const cyp = -coef * dx
  const cx = cxp + (ax + bx) / 2
  const cy = cyp + (ay + by) / 2
  const theta1 = Math.atan2((dy - cyp) / rr, (dx - cxp) / rr) // 向量 (ap - c)/r 的角
  let dTheta = Math.atan2((-dy - cyp) / rr, (-dx - cxp) / rr) - theta1
  // 规范到 sweep 方向：sweep=1 需 dTheta>0，sweep=0 需 dTheta<0。
  if (sweep === 0 && dTheta > 0) dTheta -= 2 * Math.PI
  else if (sweep === 1 && dTheta < 0) dTheta += 2 * Math.PI
  return { cx, cy, r: rr, theta1, dTheta }
}

/**
 * 圆弧细分为折线点串（含首尾）。段数按世界弦长自适应：目标每段约 segLen 世界单位，钳在 [1, maxSeg]。
 * 退化时回退为首尾两点直线。
 */
export function tessellateArc(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  largeArc: number,
  sweep: number,
  segLen: number,
  maxSeg = 40
): Pt[] {
  const c = arcCenter(ax, ay, bx, by, r, largeArc, sweep)
  if (!c) {
    return [
      { x: ax, y: ay },
      { x: bx, y: by }
    ]
  }
  const arcLen = Math.abs(c.dTheta) * c.r
  const n = Math.max(1, Math.min(maxSeg, Math.ceil(arcLen / Math.max(1, segLen))))
  const pts: Pt[] = []
  for (let i = 0; i <= n; i++) {
    const t = c.theta1 + (c.dTheta * i) / n
    pts.push({ x: c.cx + c.r * Math.cos(t), y: c.cy + c.r * Math.sin(t) })
  }
  return pts
}
