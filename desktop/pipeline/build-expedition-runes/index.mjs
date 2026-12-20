#!/usr/bin/env node
/**
 * 生成 PoE2 1.0 探险（先祖秘藏 2.0）33 枚原生符文「全覆盖两行大字」80×80 PNG
 * 及 6 枚战斗高危怪血条预警 40×40 PNG（输出至 desktop/resources/qol/expedition-runes/{tw,cn,en}/）。
 *
 * 视觉规范（经示意图核验定稿）：
 *   - 亮金（gold，8 枚）：正面打宝 / 多怪收益，暖金渐变底 + 3.2px #F7C544 粗框 + #FFE896 超大字（核心大奖原料右上极小 ★）；
 *   - 绯红（danger，10 枚）：高危战斗坑，深红渐变底 + 3.2px #FF3654 粗框 + 纯白大字；
 *   - 蓝青（tank，7 枚）：肉度 / 拖时间防线，深青渐变底 + 3.2px #34BDE0 粗框 + #C8F4FF 大字；
 *   - 暗灰（muted，8 枚）：基础增伤 & 场地技能，低对比炭灰底 + 2.2px #4D535E 细框 + #9AA2AF 灰字，主动视觉退后降噪。
 *
 * 渲染后端：macOS CoreGraphics + CoreText（Swift），零第三方依赖，输出抗锯齿清晰的 RGBA8 PNG。
 * author: wangjie
 */
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT_ROOT = resolve(__dirname, '../../resources/qol/expedition-runes')
const SHARED_TS = resolve(__dirname, '../../src/shared/expedition-marks.ts')

/**
 * 直接从 desktop/src/shared/expedition-marks.ts 解析全部 33 枚符文定义，避免双份维护导致漂移。
 */
function loadRuneSpecsFromShared() {
  const src = readFileSync(SHARED_TS, 'utf8')
  const blocks = src.split('mkRune({').slice(1)
  const out = []
  for (const raw of blocks) {
    const end = raw.indexOf('\n  })')
    const body = end >= 0 ? raw.slice(0, end) : raw
    const id = /\bid:\s*'([^']+)'/.exec(body)?.[1]
    const tier = /\btier:\s*'([^']+)'/.exec(body)?.[1]
    if (!id || !tier) continue
    const jackpot = /\bjackpot:\s*true\b/.test(body)
    const combatAlert = /\bcombatAlert:\s*true\b/.test(body)
    const tileMatch = /tileLines:\s*\{\s*cn:\s*\['([^']+)',\s*'([^']+)'\],\s*tw:\s*\['([^']+)',\s*'([^']+)'\],\s*en:\s*\['([^']+)',\s*'([^']+)'\]\s*\}/.exec(body)
    if (!tileMatch) throw new Error(`未能解析符文 ${id} 的 tileLines`)
    const combatMatch = /combatTag:\s*\{\s*cn:\s*'([^']+)',\s*tw:\s*'([^']+)',\s*en:\s*'([^']+)'\s*\}/.exec(body)
    out.push({
      id,
      tier,
      jackpot,
      combatAlert,
      tileLines: {
        cn: [tileMatch[1], tileMatch[2]],
        tw: [tileMatch[3], tileMatch[4]],
        en: [tileMatch[5], tileMatch[6]]
      },
      combatTag: combatMatch
        ? { cn: combatMatch[1], tw: combatMatch[2], en: combatMatch[3] }
        : null
    })
  }
  if (out.length !== 33) {
    throw new Error(`期望解析 33 枚符文，实际解析到 ${out.length} 枚`)
  }
  return out
}

const SWIFT_RENDERER = `
import AppKit
import CoreGraphics
import Foundation

struct TileSpec: Decodable {
  let kind: String      // "tile" (80x80) | "enemy" (40x40)
  let outPath: String
  let tier: String      // "gold" | "danger" | "tank" | "muted"
  let jackpot: Bool
  let lang: String      // "tw" | "cn" | "en"
  let line1: String
  let line2: String
}

guard CommandLine.arguments.count >= 2 else {
  fputs("missing manifest path\\n", stderr)
  exit(1)
}
let manifestData = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
let specs = try JSONDecoder().decode([TileSpec].self, from: manifestData)

func rgb(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1.0) -> NSColor {
  return NSColor(calibratedRed: r / 255.0, green: g / 255.0, blue: b / 255.0, alpha: a)
}

func makeFont(size: CGFloat, lang: String) -> NSFont {
  let candidates: [String]
  if lang == "en" {
    candidates = ["HelveticaNeue-CondensedBold", "Arial-BoldMT", "HelveticaNeue-Bold"]
  } else if lang == "tw" {
    candidates = ["PingFangTC-Semibold", "PingFangTC-Medium", "STHeitiTC-Medium", "HiraginoSans-W7"]
  } else {
    candidates = ["PingFangSC-Semibold", "PingFangSC-Medium", "STHeitiSC-Medium", "HiraginoSansGB-W6"]
  }
  for name in candidates {
    if let f = NSFont(name: name, size: size) { return f }
  }
  return NSFont.boldSystemFont(ofSize: size)
}

func fitFont(text: String, maxSize: CGFloat, maxWidth: CGFloat, lang: String, tracking: CGFloat) -> NSFont {
  var sz = maxSize
  while sz >= 9.0 {
    let f = makeFont(size: sz, lang: lang)
    let attrs: [NSAttributedString.Key: Any] = [.font: f, .kern: tracking]
    let w = NSAttributedString(string: text, attributes: attrs).size().width
    if w <= maxWidth { return f }
    sz -= 0.5
  }
  return makeFont(size: 9.0, lang: lang)
}

func drawOutlinedCenteredText(
  _ text: String,
  in rect: CGRect,
  font: NSFont,
  fill: NSColor,
  strokeWidth: CGFloat,
  tracking: CGFloat
) {
  let style = NSMutableParagraphStyle()
  style.alignment = .center
  style.lineBreakMode = .byClipping

  let shadow = NSShadow()
  shadow.shadowColor = NSColor(calibratedRed: 0, green: 0, blue: 0, alpha: 0.92)
  shadow.shadowOffset = NSSize(width: 0, height: -1.0)
  shadow.shadowBlurRadius = 1.6

  let baseAttrs: [NSAttributedString.Key: Any] = [
    .font: font,
    .paragraphStyle: style,
    .kern: tracking
  ]
  let measured = NSAttributedString(string: text, attributes: baseAttrs).size()
  let drawRect = CGRect(
    x: rect.minX,
    y: rect.midY - measured.height / 2.0 - 0.5,
    width: rect.width,
    height: measured.height + 2.0
  )

  if strokeWidth > 0 {
    var outlineAttrs = baseAttrs
    outlineAttrs[.foregroundColor] = NSColor(calibratedRed: 0, green: 0, blue: 0, alpha: 0.92)
    outlineAttrs[.strokeColor] = NSColor(calibratedRed: 0, green: 0, blue: 0, alpha: 0.92)
    outlineAttrs[.strokeWidth] = strokeWidth
    NSAttributedString(string: text, attributes: outlineAttrs).draw(in: drawRect)
  }

  var fillAttrs = baseAttrs
  fillAttrs[.foregroundColor] = fill
  fillAttrs[.shadow] = shadow
  NSAttributedString(string: text, attributes: fillAttrs).draw(in: drawRect)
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

struct Palette {
  let bgTop: NSColor
  let bgBot: NSColor
  let border: NSColor
  let gleam: NSColor?
  let text: NSColor
  let borderWidth: CGFloat
}

func paletteFor(_ tier: String) -> Palette {
  switch tier {
  case "gold":
    return Palette(
      bgTop: rgb(62, 43, 9, 0.98),
      bgBot: rgb(28, 19, 4, 0.99),
      border: rgb(247, 197, 68),
      gleam: rgb(255, 243, 184, 0.55),
      text: rgb(255, 232, 150),
      borderWidth: 3.2
    )
  case "danger":
    return Palette(
      bgTop: rgb(78, 13, 23, 0.98),
      bgBot: rgb(35, 5, 10, 0.99),
      border: rgb(255, 54, 84),
      gleam: rgb(255, 194, 204, 0.55),
      text: rgb(255, 255, 255),
      borderWidth: 3.2
    )
  case "tank":
    return Palette(
      bgTop: rgb(13, 46, 62, 0.98),
      bgBot: rgb(7, 24, 34, 0.99),
      border: rgb(52, 189, 224),
      gleam: rgb(184, 240, 255, 0.48),
      text: rgb(200, 244, 255),
      borderWidth: 3.0
    )
  default:
    return Palette(
      bgTop: rgb(29, 31, 36, 0.94),
      bgBot: rgb(18, 20, 24, 0.96),
      border: rgb(77, 83, 94),
      gleam: nil,
      text: rgb(156, 164, 177),
      borderWidth: 2.2
    )
  }
}

func makeRep(_ size: Int) throws -> NSBitmapImageRep {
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
    throw NSError(domain: "rune", code: 1)
  }
  return rep
}

func renderRuneTile(_ s: TileSpec) throws {
  let size = 80
  let rep = try makeRep(size)
  NSGraphicsContext.saveGraphicsState()
  guard let gctx = NSGraphicsContext(bitmapImageRep: rep) else { throw NSError(domain: "rune", code: 2) }
  NSGraphicsContext.current = gctx
  let ctx = gctx.cgContext
  ctx.setShouldAntialias(true)
  ctx.setAllowsAntialiasing(true)
  ctx.clear(CGRect(x: 0, y: 0, width: size, height: size))

  let pal = paletteFor(s.tier)
  let pad: CGFloat = 2.0
  let cardRect = CGRect(x: pad, y: pad, width: CGFloat(size) - pad * 2, height: CGFloat(size) - pad * 2)
  let corner: CGFloat = 8.5
  let cardPath = CGPath(roundedRect: cardRect, cornerWidth: corner, cornerHeight: corner, transform: nil)

  // 1. 渐变纯色底（完全覆盖原版抽象符文图案）
  ctx.saveGState()
  ctx.addPath(cardPath)
  ctx.clip()
  let bgColors = [pal.bgTop.cgColor, pal.bgBot.cgColor] as CFArray
  if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: bgColors, locations: [0.0, 1.0]) {
    ctx.drawLinearGradient(grad, start: CGPoint(x: 40, y: 78), end: CGPoint(x: 40, y: 2), options: [])
  }
  ctx.restoreGState()

  // 2. 高对比外框 + 细内高光
  ctx.setStrokeColor(pal.border.cgColor)
  ctx.setLineWidth(pal.borderWidth)
  ctx.addPath(cardPath)
  ctx.strokePath()

  if let gleam = pal.gleam {
    let insetPath = CGPath(
      roundedRect: cardRect.insetBy(dx: 2.3, dy: 2.3),
      cornerWidth: corner - 2.0,
      cornerHeight: corner - 2.0,
      transform: nil
    )
    ctx.setStrokeColor(gleam.cgColor)
    ctx.setLineWidth(1.0)
    ctx.addPath(insetPath)
    ctx.strokePath()
  }

  // 3. 亮金大奖核心右上极小四角星（CoreGraphics 原点在左下角，顶部为 y ≈ 71）
  if s.tier == "gold" && s.jackpot {
    ctx.saveGState()
    ctx.setFillColor(rgb(36, 24, 3, 0.95).cgColor)
    ctx.fillEllipse(in: CGRect(x: 65.0, y: 65.0, width: 11.0, height: 11.0))
    drawFourPointStar(ctx: ctx, cx: 70.5, cy: 70.5, rOut: 4.5, rIn: 1.7, fill: rgb(255, 243, 176))
    ctx.restoreGState()
  }

  // 4. 上下两行超大粗体字（自适应最清晰字号，2x2 可达 27.5pt！）
  let maxLen = max(s.line1.count, s.line2.count)
  let usableW: CGFloat = 65.0
  let tracking: CGFloat = s.lang == "en" ? -0.35 : (maxLen >= 3 ? -0.6 : -0.2)
  let targetSize: CGFloat
  if s.lang == "en" {
    targetSize = maxLen <= 4 ? 20.5 : (maxLen <= 6 ? 16.5 : 14.0)
  } else {
    targetSize = maxLen <= 2 ? 27.5 : 20.5
  }
  // 两行统一采用较小那行的适配字号，保持上下行视觉整齐平衡
  let f1 = fitFont(text: s.line1, maxSize: targetSize, maxWidth: usableW, lang: s.lang, tracking: tracking)
  let f2 = fitFont(text: s.line2, maxSize: targetSize, maxWidth: usableW, lang: s.lang, tracking: tracking)
  let finalFont = makeFont(size: min(f1.pointSize, f2.pointSize), lang: s.lang)

  let lineGap: CGFloat = (s.lang != "en" && maxLen <= 2) ? 31.0 : 26.0
  let midY: CGFloat = 39.0
  let topRect = CGRect(x: 5, y: midY + lineGap / 2.0 - 16, width: 70, height: 32)
  let botRect = CGRect(x: 5, y: midY - lineGap / 2.0 - 16, width: 70, height: 32)
  let strokeW: CGFloat = s.tier == "muted" ? 3.5 : 4.5

  drawOutlinedCenteredText(s.line1, in: topRect, font: finalFont, fill: pal.text, strokeWidth: strokeW, tracking: tracking)
  drawOutlinedCenteredText(s.line2, in: botRect, font: finalFont, fill: pal.text, strokeWidth: strokeW, tracking: tracking)

  NSGraphicsContext.restoreGraphicsState()
  guard let png = rep.representation(using: .png, properties: [:]) else { throw NSError(domain: "rune", code: 3) }
  try png.write(to: URL(fileURLWithPath: s.outPath))
}

func renderEnemyAlertBadge(_ s: TileSpec) throws {
  let size = 40
  let rep = try makeRep(size)
  NSGraphicsContext.saveGraphicsState()
  guard let gctx = NSGraphicsContext(bitmapImageRep: rep) else { throw NSError(domain: "rune", code: 2) }
  NSGraphicsContext.current = gctx
  let ctx = gctx.cgContext
  ctx.setShouldAntialias(true)
  ctx.setAllowsAntialiasing(true)
  ctx.clear(CGRect(x: 0, y: 0, width: size, height: size))

  let pad: CGFloat = 1.5
  let cardRect = CGRect(x: pad, y: pad, width: CGFloat(size) - pad * 2, height: CGFloat(size) - pad * 2)
  let corner: CGFloat = 6.0
  let cardPath = CGPath(roundedRect: cardRect, cornerWidth: corner, cornerHeight: corner, transform: nil)

  ctx.saveGState()
  ctx.addPath(cardPath)
  ctx.clip()
  let bgColors = [rgb(104, 12, 26, 0.98).cgColor, rgb(48, 5, 12, 0.99).cgColor] as CFArray
  if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: bgColors, locations: [0.0, 1.0]) {
    ctx.drawLinearGradient(grad, start: CGPoint(x: 20, y: 39), end: CGPoint(x: 20, y: 1), options: [])
  }
  ctx.restoreGState()

  ctx.setStrokeColor(rgb(255, 51, 84).cgColor)
  ctx.setLineWidth(2.6)
  ctx.addPath(cardPath)
  ctx.strokePath()

  let innerPath = CGPath(roundedRect: cardRect.insetBy(dx: 1.8, dy: 1.8), cornerWidth: corner - 1.5, cornerHeight: corner - 1.5, transform: nil)
  ctx.setStrokeColor(rgb(255, 204, 214, 0.65).cgColor)
  ctx.setLineWidth(0.8)
  ctx.addPath(innerPath)
  ctx.strokePath()

  let tracking: CGFloat = s.lang == "en" ? -0.4 : -0.5
  let targetSize: CGFloat = s.lang == "en" ? 12.5 : 15.5
  let font = fitFont(text: s.line1, maxSize: targetSize, maxWidth: 32.0, lang: s.lang, tracking: tracking)
  drawOutlinedCenteredText(
    s.line1,
    in: CGRect(x: 2, y: 6, width: 36, height: 28),
    font: font,
    fill: rgb(255, 255, 255),
    strokeWidth: 3.8,
    tracking: tracking
  )

  NSGraphicsContext.restoreGraphicsState()
  guard let png = rep.representation(using: .png, properties: [:]) else { throw NSError(domain: "rune", code: 3) }
  try png.write(to: URL(fileURLWithPath: s.outPath))
}

for s in specs {
  if s.kind == "enemy" {
    try renderEnemyAlertBadge(s)
  } else {
    try renderRuneTile(s)
  }
}
print("Rendered \\(specs.count) expedition rune PNG assets")
`

const runes = loadRuneSpecsFromShared()
const tmp = mkdtempSync(join(tmpdir(), 'pot-exp-runes-'))
try {
  const manifest = []
  for (const lang of ['tw', 'cn', 'en']) {
    const dir = join(OUT_ROOT, lang)
    mkdirSync(dir, { recursive: true })
    for (const r of runes) {
      const [line1, line2] = r.tileLines[lang]
      manifest.push({
        kind: 'tile',
        outPath: join(dir, `${r.id}.png`),
        tier: r.tier,
        jackpot: !!r.jackpot,
        lang,
        line1,
        line2
      })
      if (r.combatAlert && r.combatTag) {
        manifest.push({
          kind: 'enemy',
          outPath: join(dir, `enemy_${r.id}.png`),
          tier: r.tier,
          jackpot: false,
          lang,
          line1: r.combatTag[lang],
          line2: ''
        })
      }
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
