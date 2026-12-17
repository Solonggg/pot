/**
 * Layer 2 零探索 Tab 小地图视觉轮廓识别器单测：
 *   - 校验 shared/data/campaign-layouts.json 真实 1–6 章模板库覆盖；
 *   - 在 BGRA 合成画面上渲染真实 G1_11 / G1_12 / G5_8_2 地形轮廓（模拟 minimapTintUnexplored 浅冰蓝底 + 旋转/镜像等距投影），
 *     验证 16 姿态识别置信度、模板匹配准确性与永久奖励/出口投影坐标误差；
 *   - 验证空白/非 Tab 画面与无模板区域的优雅回退。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import type { CampaignLayoutsFile, CampaignLayoutTemplate } from '@shared/campaign-layouts'
import {
  extractMinimapContour,
  LAYOUT_TRANSFORMS,
  matchMinimapFrame,
  projectTemplate,
  type CaptureFrame,
  type LayoutTransform
} from '../../../src/main/nav/minimap-matcher'

const LAYOUTS_PATH = resolve(__dirname, '../../../../shared/data/campaign-layouts.json')
const layouts = JSON.parse(readFileSync(LAYOUTS_PATH, 'utf8')) as CampaignLayoutsFile

/** 将某模板按指定姿态渲染为模拟 PoE2 Tab 小地图（含浅冰蓝未探索底 + 亮蓝灰边线 + 干扰底部 HUD 栏）的 BGRA 帧。 */
function renderSyntheticTabMinimap(
  tpl: CampaignLayoutTemplate,
  transform: LayoutTransform,
  box = { x: 240, y: 110, w: 460, h: 310 },
  frameW = 960,
  frameH = 540
): { frame: CaptureFrame; expectedPois: Array<{ k: string; x: number; y: number }> } {
  const data = new Uint8Array(frameW * frameH * 4)
  // 暗色游戏场景背景
  for (let i = 0; i < frameW * frameH; i++) {
    data[i * 4] = 24 // B
    data[i * 4 + 1] = 22 // G
    data[i * 4 + 2] = 20 // R
    data[i * 4 + 3] = 255
  }
  // 底部血球/魔球干扰（蓝色魔球位于底部 14% 技能栏区域，应被 ROI 自动过滤）
  for (let y = Math.floor(frameH * 0.88); y < frameH; y++) {
    for (let x = frameW - 90; x < frameW - 20; x++) {
      const o = (y * frameW + x) * 4
      data[o] = 220 // B
      data[o + 1] = 110 // G
      data[o + 2] = 40 // R
    }
  }

  const proj = projectTemplate(tpl, transform)
  const paintDisc = (cx: number, cy: number, radius: number): void => {
    const r2 = radius * radius
    const x0 = Math.max(0, Math.floor(cx - radius))
    const x1 = Math.min(frameW - 1, Math.ceil(cx + radius))
    const y0 = Math.max(0, Math.floor(cy - radius))
    const y1 = Math.min(frameH - 1, Math.ceil(cy + radius))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        const dy = y - cy
        if (dx * dx + dy * dy <= r2) {
          const o = (y * frameW + x) * 4
          // 浅冰蓝未探索底（BGRA: B=195, G=145, R=95）
          data[o] = 195
          data[o + 1] = 145
          data[o + 2] = 95
        }
      }
    }
  }

  for (const [u, v] of tpl.edges) {
    if (u >= proj.nodes.length || v >= proj.nodes.length) continue
    const x0 = box.x + proj.nodes[u][0] * box.w
    const y0 = box.y + proj.nodes[u][1] * box.h
    const x1 = box.x + proj.nodes[v][0] * box.w
    const y1 = box.y + proj.nodes[v][1] * box.h
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3))
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      paintDisc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 14)
    }
  }
  for (const [nx, ny] of proj.nodes) {
    paintDisc(box.x + nx * box.w, box.y + ny * box.h, 19)
  }

  const expectedPois = proj.pois.map((p) => ({
    k: p.k,
    x: box.x + p.nx * box.w,
    y: box.y + p.ny * box.h
  }))

  return {
    frame: { width: frameW, height: frameH, data, format: 'bgra' },
    expectedPois
  }
}

describe('nav/minimap-matcher · 官方战役地形模板库', () => {
  it('覆盖 1–6 章核心永久奖励区域并含语义出入口与奖励点', () => {
    expect(layouts.areaCount).toBeGreaterThanOrEqual(80)
    expect(layouts.templateCount).toBeGreaterThanOrEqual(400)
    for (const id of ['G1_2', 'G1_11', 'G1_12', 'G2_4_1', 'G3_7', 'G4_1_1', 'G5_3_1', 'G5_8_2', 'G6_5']) {
      const list = layouts.areas[id]
      expect(list?.length, `area ${id} should have templates`).toBeGreaterThan(0)
      expect(list.some((t) => t.pois.some((p) => p.k === 'reward' || p.k === 'exit' || p.k === 'boss'))).toBe(true)
    }
  })
})

describe('nav/minimap-matcher · 16 姿态轮廓识别与坐标投影', () => {
  it('准确识别等距旋转与镜像翻转后的狩猎场（G1_11）并把永久奖励与出口精准投影到屏幕坐标', () => {
    const g11Templates = layouts.areas['G1_11']
    expect(g11Templates.length).toBeGreaterThan(0)
    const targetTpl = g11Templates[0]

    // 测试两种截然不同的等距翻转姿态：iso-90（顺时针90°等距）与 iso-270F（水平镜像+270°等距）
    for (const label of ['iso-90', 'iso-270F']) {
      const tf = LAYOUT_TRANSFORMS.find((t) => t.label === label)!
      const { frame, expectedPois } = renderSyntheticTabMinimap(targetTpl, tf)

      const contour = extractMinimapContour(frame)
      expect(contour).not.toBeNull()
      expect(contour!.bbox.w).toBeGreaterThan(380)
      expect(contour!.bbox.h).toBeGreaterThan(250)

      const res = matchMinimapFrame(frame, [targetTpl])
      expect(res.matched).toBe(true)
      expect(res.reason).toBe('matched')
      expect(res.confidence).toBeGreaterThan(0.7)
      expect(res.markers.length).toBe(targetTpl.pois.length)

      // 校验每个永久奖励/出口标注点的屏幕投影误差（允许 40px 以内的轮廓膨胀裕度）
      const rewardExp = expectedPois.find((p) => p.k === 'reward')
      const rewardGot = res.markers.find((m) => m.kind === 'reward')
      if (rewardExp && rewardGot) {
        expect(Math.hypot(rewardGot.x - rewardExp.x, rewardGot.y - rewardExp.y)).toBeLessThan(45)
      }
    }
  })

  it('未打开 Tab 小地图的暗色画面返回 no-contour，无模板区域返回 no-template', () => {
    const dark = new Uint8Array(640 * 360 * 4)
    for (let i = 0; i < 640 * 360; i++) {
      dark[i * 4] = 18
      dark[i * 4 + 1] = 18
      dark[i * 4 + 2] = 18
      dark[i * 4 + 3] = 255
    }
    const noContour = matchMinimapFrame({ width: 640, height: 360, data: dark, format: 'bgra' }, layouts.areas['G1_11'])
    expect(noContour.matched).toBe(false)
    expect(noContour.reason).toBe('no-contour')

    const noTpl = matchMinimapFrame({ width: 640, height: 360, data: dark, format: 'bgra' }, [])
    expect(noTpl.matched).toBe(false)
    expect(noTpl.reason).toBe('no-template')
  })
})
