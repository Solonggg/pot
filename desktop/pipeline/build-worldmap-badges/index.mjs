#!/usr/bin/env node
/**
 * 生成 PoE2 战役世界地图「永久奖励」108×108 图标角标 PNG 资源（desktop/resources/qol/worldmap-badges/）。
 *
 * 视觉规范（经用户评审 A1 定稿）：
 *   - 全部 14 类未获得永久奖励统一采用「锻金单一配色」（#F5C542 金属金框 + #14110C 黑曜石底 + 高对比金白双行大字），
 *     不搞彩虹杂色，保证传送点打开世界地图后无需悬停/点击即可一眼看清具体奖励；
 *   - 全部已获得（Done / Slain / Active）状态统一降权为「暗灰 + 勾选 ✓」（#7A7670 灰框 + 暗炭底），
 *     与未获得亮金形成强烈层次差，非永久奖励支线保持原版骷髅图标不变。
 *
 * 渲染后端：macOS CoreGraphics + CoreText（Swift），零第三方依赖，输出抗锯齿清晰的 108×108 RGBA8 PNG。
 * author: wangjie
 */
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT_ROOT = resolve(__dirname, '../../resources/qol/worldmap-badges')

/** 14 类永久奖励角标定义（与 shared/campaign-rewards.ts 的 badgeKey 一一对应）。 */
const BADGES = [
  { key: 'passive2', tw: ['+2', '天賦'], cn: ['+2', '天赋'], en: ['+2', 'SKILL'] },
  { key: 'spirit30', tw: ['+30', '精魂'], cn: ['+30', '精魂'], en: ['+30', 'SPIRIT'] },
  { key: 'spirit40', tw: ['+40', '精魂'], cn: ['+40', '精魂'], en: ['+40', 'SPIRIT'] },
  { key: 'cold10', tw: ['+10%', '冰抗'], cn: ['+10%', '冰抗'], en: ['+10%', 'COLD'] },
  { key: 'light10', tw: ['+10%', '電抗'], cn: ['+10%', '电抗'], en: ['+10%', 'LIGHT'] },
  { key: 'fire10', tw: ['+10%', '火抗'], cn: ['+10%', '火抗'], en: ['+10%', 'FIRE'] },
  { key: 'life20', tw: ['+20', '生命'], cn: ['+20', '生命'], en: ['+20', 'LIFE'] },
  { key: 'life5pct', tw: ['+5%', '生命'], cn: ['+5%', '生命'], en: ['+5%', 'LIFE'] },
  { key: 'mana5pct', tw: ['+5%', '魔力'], cn: ['+5%', '魔力'], en: ['+5%', 'MANA'] },
  { key: 'charm1', tw: ['+1', '護符'], cn: ['+1', '护符'], en: ['+1', 'CHARM'] },
  { key: 'venom', tw: ['毒藥', '3選1'], cn: ['毒药', '3选1'], en: ['VENOM', 'BUFF'] },
  { key: 'defence', tw: ['防禦', '專精'], cn: ['防御', '专精'], en: ['DEF', 'BUFF'] },
  { key: 'tattoos', tw: ['先祖', '刺青'], cn: ['先祖', '刺青'], en: ['TATTOO', 'STAT'] },
  { key: 'flask30', tw: ['藥劑', '+30%'], cn: ['药剂', '+30%'], en: ['FLASK', '+30%'] }
]

const SWIFT_RENDERER = `
import AppKit
import CoreGraphics
import Foundation

struct Spec: Decodable {
  let outPath: String
  let line1: String
  let line2: String
  let done: Bool
  let lang: String
}

guard CommandLine.arguments.count >= 2 else {
  fputs("missing manifest path\\n", stderr)
  exit(1)
}
let manifestData = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
let specs = try JSONDecoder().decode([Spec].self, from: manifestData)

func makeFont(size: CGFloat, bold: Bool, lang: String) -> NSFont {
  let candidates: [String]
  if lang == "en" {
    candidates = bold
      ? ["HelveticaNeue-CondensedBold", "SFProDisplay-Heavy", "Arial-BoldMT"]
      : ["HelveticaNeue-Bold", "Arial-BoldMT"]
  } else if lang == "tw" {
    candidates = bold
      ? ["PingFangTC-Semibold", "STHeitiTC-Medium", "HiraginoSans-W7"]
      : ["PingFangTC-Medium", "STHeitiTC-Medium"]
  } else {
    candidates = bold
      ? ["PingFangSC-Semibold", "STHeitiSC-Medium", "HiraginoSansGB-W6"]
      : ["PingFangSC-Medium", "STHeitiSC-Medium"]
  }
  for name in candidates {
    if let f = NSFont(name: name, size: size) { return f }
  }
  return NSFont.boldSystemFont(ofSize: size)
}

func drawCenteredText(
  _ text: String,
  in rect: CGRect,
  font: NSFont,
  color: NSColor,
  shadowAlpha: CGFloat,
  tracking: CGFloat = 0
) {
  let style = NSMutableParagraphStyle()
  style.alignment = .center
  style.lineBreakMode = .byClipping

  let shadow = NSShadow()
  shadow.shadowColor = NSColor(calibratedRed: 0, green: 0, blue: 0, alpha: shadowAlpha)
  shadow.shadowOffset = NSSize(width: 0, height: -1.5)
  shadow.shadowBlurRadius = 2.5

  let attrs: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: color,
    .paragraphStyle: style,
    .shadow: shadow,
    .kern: tracking
  ]
  let astr = NSAttributedString(string: text, attributes: attrs)
  let sz = astr.size()
  let y = rect.midY - sz.height / 2.0
  astr.draw(in: CGRect(x: rect.minX, y: y, width: rect.width, height: sz.height + 2))
}

func drawFourPointStar(ctx: CGContext, cx: CGFloat, cy: CGFloat, rOut: CGFloat, rIn: CGFloat, fill: NSColor) {
  let path = CGMutablePath()
  for i in 0..<8 {
    let angle = CGFloat(i) * (.pi / 4.0) - (.pi / 2.0)
    let r = (i % 2 == 0) ? rOut : rIn
    let x = cx + cos(angle) * r
    let y = cy + sin(angle) * r
    if i == 0 { path.move(to: CGPoint(x: x, y: y)) }
    else { path.addLine(to: CGPoint(x: x, y: y)) }
  }
  path.closeSubpath()
  ctx.setFillColor(fill.cgColor)
  ctx.addPath(path)
  ctx.fillPath()
}

func drawCheckmark(ctx: CGContext, cx: CGFloat, cy: CGFloat, scale: CGFloat, stroke: NSColor) {
  let path = CGMutablePath()
  path.move(to: CGPoint(x: cx - 7.5 * scale, y: cy + 0.5 * scale))
  path.addLine(to: CGPoint(x: cx - 2.0 * scale, y: cy - 5.5 * scale))
  path.addLine(to: CGPoint(x: cx + 8.5 * scale, y: cy + 6.5 * scale))
  ctx.setStrokeColor(stroke.cgColor)
  ctx.setLineWidth(3.0 * scale)
  ctx.setLineCap(.round)
  ctx.setLineJoin(.round)
  ctx.addPath(path)
  ctx.strokePath()
}

func renderBadge(_ s: Spec) throws {
  let size = 108
  guard let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .calibratedRGB,
    bytesPerRow: size * 4,
    bitsPerPixel: 32
  ) else {
    throw NSError(domain: "badge", code: 1)
  }

  NSGraphicsContext.saveGraphicsState()
  guard let gctx = NSGraphicsContext(bitmapImageRep: rep) else {
    throw NSError(domain: "badge", code: 2)
  }
  NSGraphicsContext.current = gctx
  let ctx = gctx.cgContext
  ctx.setShouldAntialias(true)
  ctx.setAllowsAntialiasing(true)
  ctx.clear(CGRect(x: 0, y: 0, width: size, height: size))

  let cardRect = CGRect(x: 6, y: 6, width: 96, height: 96)
  let corner: CGFloat = 18
  let cardPath = CGPath(roundedRect: cardRect, cornerWidth: corner, cornerHeight: corner, transform: nil)

  if !s.done {
    // 1. 外层柔暖锻金光晕（在浅色羊皮纸与深色沼泽地图上都醒目）
    ctx.saveGState()
    ctx.setShadow(
      offset: .zero,
      blur: 6.5,
      color: NSColor(calibratedRed: 0.96, green: 0.77, blue: 0.26, alpha: 0.65).cgColor
    )
    ctx.setFillColor(NSColor(calibratedRed: 0.08, green: 0.065, blue: 0.045, alpha: 0.95).cgColor)
    ctx.addPath(cardPath)
    ctx.fillPath()
    ctx.restoreGState()

    // 2. 黑曜石内部渐变底（顶部微暖金高光，底部深黑曜石）
    ctx.saveGState()
    ctx.addPath(cardPath)
    ctx.clip()
    let bgColors = [
      NSColor(calibratedRed: 0.16, green: 0.125, blue: 0.07, alpha: 0.96).cgColor,
      NSColor(calibratedRed: 0.08, green: 0.067, blue: 0.048, alpha: 0.97).cgColor,
      NSColor(calibratedRed: 0.055, green: 0.045, blue: 0.032, alpha: 0.98).cgColor
    ] as CFArray
    if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: bgColors, locations: [0.0, 0.45, 1.0]) {
      ctx.drawLinearGradient(grad, start: CGPoint(x: 54, y: 102), end: CGPoint(x: 54, y: 6), options: [])
    }
    ctx.restoreGState()

    // 3. 双层雕塑锻金边框（外金 + 内细亮金高光）
    ctx.setStrokeColor(NSColor(calibratedRed: 0.961, green: 0.773, blue: 0.259, alpha: 1.0).cgColor) // #F5C542
    ctx.setLineWidth(3.5)
    ctx.addPath(cardPath)
    ctx.strokePath()

    let innerPath = CGPath(roundedRect: cardRect.insetBy(dx: 4, dy: 4), cornerWidth: corner - 3, cornerHeight: corner - 3, transform: nil)
    ctx.setStrokeColor(NSColor(calibratedRed: 1.0, green: 0.90, blue: 0.60, alpha: 0.35).cgColor)
    ctx.setLineWidth(1.0)
    ctx.addPath(innerPath)
    ctx.strokePath()

    // 4. 顶部锻金星标（CoreGraphics 坐标系左下角为原点，y=88 在顶部）
    drawFourPointStar(
      ctx: ctx,
      cx: 54,
      cy: 87.5,
      rOut: 8.5,
      rIn: 3.1,
      fill: NSColor(calibratedRed: 1.0, green: 0.89, blue: 0.54, alpha: 1.0)
    )
    // 顶部星标两侧小金翼点
    ctx.setFillColor(NSColor(calibratedRed: 0.96, green: 0.77, blue: 0.26, alpha: 0.85).cgColor)
    ctx.fillEllipse(in: CGRect(x: 34.5, y: 85.8, width: 3.4, height: 3.4))
    ctx.fillEllipse(in: CGRect(x: 70.1, y: 85.8, width: 3.4, height: 3.4))

    // 5. 双行高对比大字（中行主数值 / 下行属性名）
    let f1Size: CGFloat = s.line1.count >= 5 ? 21 : (s.line1.count == 4 ? 26 : (s.line1.count == 3 ? 29 : 31))
    let f2Size: CGFloat = s.lang == "en" ? (s.line2.count >= 6 ? 17 : 20) : (s.line2.count >= 4 ? 21 : 25)
    let font1 = makeFont(size: f1Size, bold: true, lang: s.lang)
    let font2 = makeFont(size: f2Size, bold: true, lang: s.lang)

    drawCenteredText(
      s.line1,
      in: CGRect(x: 8, y: 45, width: 92, height: 34),
      font: font1,
      color: NSColor(calibratedRed: 1.0, green: 0.93, blue: 0.67, alpha: 1.0), // #FFEDAB
      shadowAlpha: 0.95,
      tracking: s.lang == "en" ? -0.5 : -0.3
    )
    drawCenteredText(
      s.line2,
      in: CGRect(x: 8, y: 15, width: 92, height: 30),
      font: font2,
      color: NSColor(calibratedRed: 0.965, green: 0.785, blue: 0.29, alpha: 1.0), // #F6C84A
      shadowAlpha: 0.92,
      tracking: s.lang == "en" ? -0.4 : 0.2
    )
  } else {
    // 已获得态（Done / Slain / Active）：暗灰收退 + 清晰对勾 ✓，绝不与未获得亮金抢戏
    ctx.saveGState()
    ctx.setFillColor(NSColor(calibratedRed: 0.10, green: 0.098, blue: 0.092, alpha: 0.80).cgColor)
    ctx.addPath(cardPath)
    ctx.fillPath()
    ctx.restoreGState()

    ctx.setStrokeColor(NSColor(calibratedRed: 0.44, green: 0.425, blue: 0.40, alpha: 0.85).cgColor) // #706C66
    ctx.setLineWidth(2.2)
    ctx.addPath(cardPath)
    ctx.strokePath()

    // 顶部暗灰对勾
    drawCheckmark(
      ctx: ctx,
      cx: 54,
      cy: 84,
      scale: 1.05,
      stroke: NSColor(calibratedRed: 0.58, green: 0.56, blue: 0.525, alpha: 0.92)
    )

    let f1Size: CGFloat = s.line1.count >= 5 ? 19 : (s.line1.count == 4 ? 23 : 26)
    let f2Size: CGFloat = s.lang == "en" ? (s.line2.count >= 6 ? 15 : 18) : (s.line2.count >= 4 ? 19 : 22)
    let muted1 = NSColor(calibratedRed: 0.56, green: 0.54, blue: 0.51, alpha: 0.90) // #8F8A82
    let muted2 = NSColor(calibratedRed: 0.48, green: 0.465, blue: 0.44, alpha: 0.88) // #7A7670

    drawCenteredText(
      s.line1,
      in: CGRect(x: 8, y: 44, width: 92, height: 30),
      font: makeFont(size: f1Size, bold: true, lang: s.lang),
      color: muted1,
      shadowAlpha: 0.70,
      tracking: s.lang == "en" ? -0.4 : -0.2
    )
    drawCenteredText(
      s.line2,
      in: CGRect(x: 8, y: 16, width: 92, height: 28),
      font: makeFont(size: f2Size, bold: false, lang: s.lang),
      color: muted2,
      shadowAlpha: 0.65,
      tracking: s.lang == "en" ? -0.3 : 0.0
    )
  }

  NSGraphicsContext.restoreGraphicsState()

  guard let png = rep.representation(using: .png, properties: [:]) else {
    throw NSError(domain: "badge", code: 3)
  }
  try png.write(to: URL(fileURLWithPath: s.outPath))
}

for s in specs {
  try renderBadge(s)
}
print("Rendered \\(specs.count) worldmap badges")
`

const tmp = mkdtempSync(join(tmpdir(), 'pot-wm-badges-'))
try {
  const manifest = []
  for (const lang of ['tw', 'cn', 'en']) {
    const dir = join(OUT_ROOT, lang)
    mkdirSync(dir, { recursive: true })
    for (const b of BADGES) {
      const [line1, line2] = b[lang]
      manifest.push({ outPath: join(dir, `${b.key}.png`), line1, line2, done: false, lang })
      manifest.push({ outPath: join(dir, `${b.key}_done.png`), line1, line2, done: true, lang })
    }
  }
  const swiftFile = join(tmp, 'render.swift')
  const manifestFile = join(tmp, 'manifest.json')
  writeFileSync(swiftFile, SWIFT_RENDERER, 'utf8')
  writeFileSync(manifestFile, JSON.stringify(manifest), 'utf8')
  const out = execFileSync('swift', [swiftFile, manifestFile], { encoding: 'utf8' })
  process.stdout.write(out)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
