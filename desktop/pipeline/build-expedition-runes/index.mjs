#!/usr/bin/env node
/**
 * 生成 PoE2 1.0 探险（先祖秘藏 2.0）33 枚原生符文「全覆盖两行大字」多尺寸像素原生 PNG
 * （4K 石碑 80×80、4K 密典 67×67、1K 石碑 59×59、1K 密典 49×49）
 * 及 6 枚战斗高危怪血条预警 PNG（4K 40×40、1K 29×29），
 * 输出至 desktop/resources/qol/expedition-runes/{tw,cn,en}/。
 *
 * 视觉规范（结合 4K 实机密典羊皮纸与石碑深底复盘定稿）：
 *   - 四档统一增加深黑外轮廓边（1.5px），在浅色羊皮纸与深色石碑底上均保持利落边界；
 *   - 关闭 macOS LCD 字体加粗平滑并采用中等字重 + 紧致微阴影，消除繁中多笔画字（暈/變/護/燃/腐）糊成白块；
 *   - 亮金（gold，8 枚）：正面打宝 / 多怪收益，深琥珀金底 + #FFD234 亮金框 + #FFF1A8 暖金字（核心大奖右上 ★）；
 *   - 绯红（danger，10 枚）：高危战斗坑，深血红底 + #FF3A2C 纯正警示红框 + 纯白大字（消除偏粉观感）；
 *   - 钴蓝（tank，7 枚）：肉度 / 拖时间防线，深海蓝底 + #4C94FF 钴蓝框 + #E8F4FF 冷白蓝字（彻底与翠绿传递槽拉开色相）；
 *   - 炭灰（muted，8 枚）：基础增伤 & 场地技能，中性炭灰底 + #626A78 雾灰框 + #C2C8D2 清晰银灰字（零色相降噪同时一眼可读）。
 *
 * 渲染后端：macOS CoreGraphics + CoreText（Swift），零第三方依赖，输出像素原生抗锯齿 RGBA8 PNG。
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
  let kind: String      // "tile" (80/67/59/49) | "enemy" (40/29)
  let size: Int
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
    candidates = ["PingFangTC-Medium", "STHeitiTC-Medium", "HiraginoSans-W5", "PingFangTC-Semibold"]
  } else {
    candidates = ["PingFangSC-Medium", "STHeitiSC-Medium", "HiraginoSansGB-W3", "PingFangSC-Semibold"]
  }
  for name in candidates {
    if let f = NSFont(name: name, size: size) { return f }
  }
  return NSFont.boldSystemFont(ofSize: size)
}

func fitFont(text: String, maxSize: CGFloat, maxWidth: CGFloat, lang: String, tracking: CGFloat) -> NSFont {
  var sz = maxSize
  let minSz: CGFloat = 7.5
  while sz >= minSz {
    let f = makeFont(size: sz, lang: lang)
    let attrs: [NSAttributedString.Key: Any] = [.font: f, .kern: tracking]
    let w = NSAttributedString(string: text, attributes: attrs).size().width
    if w <= maxWidth { return f }
    sz -= 0.4
  }
  return makeFont(size: minSz, lang: lang)
}

func drawCrispCenteredText(
  _ text: String,
  canvasWidth: CGFloat,
  centerY: CGFloat,
  font: NSFont,
  fill: NSColor,
  tracking: CGFloat,
  scale: CGFloat
) {
  let style = NSMutableParagraphStyle()
  style.alignment = .center
  style.lineBreakMode = .byClipping

  let shadow = NSShadow()
  shadow.shadowColor = NSColor(calibratedRed: 0, green: 0, blue: 0, alpha: 0.90)
  shadow.shadowOffset = NSSize(width: 0, height: -max(0.6, 0.9 * scale))
  shadow.shadowBlurRadius = max(0.4, 0.65 * scale)

  let attrs: [NSAttributedString.Key: Any] = [
    .font: font,
    .paragraphStyle: style,
    .kern: tracking,
    .foregroundColor: fill,
    .shadow: shadow
  ]
  let measured = NSAttributedString(string: text, attributes: [.font: font, .kern: tracking]).size()
  let drawRect = CGRect(
    x: 0,
    y: centerY - measured.height / 2.0 - 0.5 * scale,
    width: canvasWidth,
    height: measured.height + 2.0
  )
  NSAttributedString(string: text, attributes: attrs).draw(in: drawRect)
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
  let rim: NSColor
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
      rim: rgb(14, 10, 4, 0.98),
      bgTop: rgb(90, 58, 7, 0.99),
      bgBot: rgb(40, 24, 3, 0.99),
      border: rgb(255, 210, 52),
      gleam: rgb(255, 246, 188, 0.62),
      text: rgb(255, 241, 168),
      borderWidth: 2.8
    )
  case "danger":
    return Palette(
      rim: rgb(18, 4, 4, 0.98),
      bgTop: rgb(112, 13, 13, 0.99),
      bgBot: rgb(52, 4, 5, 0.99),
      border: rgb(255, 58, 44),
      gleam: rgb(255, 198, 188, 0.50),
      text: rgb(255, 255, 255),
      borderWidth: 2.8
    )
  case "tank":
    return Palette(
      rim: rgb(6, 10, 24, 0.98),
      bgTop: rgb(18, 40, 96, 0.99),
      bgBot: rgb(8, 18, 48, 0.99),
      border: rgb(76, 148, 255),
      gleam: rgb(182, 218, 255, 0.50),
      text: rgb(232, 244, 255),
      borderWidth: 2.8
    )
  default:
    return Palette(
      rim: rgb(10, 11, 14, 0.96),
      bgTop: rgb(34, 37, 43, 0.97),
      bgBot: rgb(19, 21, 25, 0.98),
      border: rgb(98, 106, 120),
      gleam: nil,
      text: rgb(194, 200, 210),
      borderWidth: 2.1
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

func configureCrispContext(_ ctx: CGContext) {
  ctx.setShouldAntialias(true)
  ctx.setAllowsAntialiasing(true)
  // 关闭 macOS LCD 次像素字体加粗平滑，避免小字号繁中密笔画（暈/變/護/燃/腐）糊成白块
  ctx.setShouldSmoothFonts(false)
  ctx.setAllowsFontSmoothing(false)
  ctx.setShouldSubpixelPositionFonts(false)
  ctx.setShouldSubpixelQuantizeFonts(true)
}

func renderRuneTile(_ s: TileSpec) throws {
  let size = s.size
  let S = CGFloat(size)
  let sc = S / 80.0
  let rep = try makeRep(size)
  NSGraphicsContext.saveGraphicsState()
  guard let gctx = NSGraphicsContext(bitmapImageRep: rep) else { throw NSError(domain: "rune", code: 2) }
  NSGraphicsContext.current = gctx
  let ctx = gctx.cgContext
  configureCrispContext(ctx)
  ctx.clear(CGRect(x: 0, y: 0, width: S, height: S))

  let pal = paletteFor(s.tier)
  let outerPad: CGFloat = max(0.5, 0.75 * sc)
  let outerRect = CGRect(x: outerPad, y: outerPad, width: S - outerPad * 2, height: S - outerPad * 2)
  let outerCorner: CGFloat = max(4.0, 8.0 * sc)
  let outerPath = CGPath(roundedRect: outerRect, cornerWidth: outerCorner, cornerHeight: outerCorner, transform: nil)

  // 1. 深黑外轮廓边（在浅色羊皮纸与深色石碑底上均保持高对比锐利切边）
  ctx.setFillColor(pal.rim.cgColor)
  ctx.addPath(outerPath)
  ctx.fillPath()

  // 2. 渐变纯色底（完全覆盖原版抽象符文图案）
  let rimW: CGFloat = max(1.1, 1.5 * sc)
  let cardRect = outerRect.insetBy(dx: rimW, dy: rimW)
  let corner: CGFloat = max(3.0, outerCorner - rimW * 0.7)
  let cardPath = CGPath(roundedRect: cardRect, cornerWidth: corner, cornerHeight: corner, transform: nil)

  ctx.saveGState()
  ctx.addPath(cardPath)
  ctx.clip()
  let bgColors = [pal.bgTop.cgColor, pal.bgBot.cgColor] as CFArray
  if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: bgColors, locations: [0.0, 1.0]) {
    ctx.drawLinearGradient(grad, start: CGPoint(x: S / 2.0, y: cardRect.maxY), end: CGPoint(x: S / 2.0, y: cardRect.minY), options: [])
  }
  ctx.restoreGState()

  // 3. 高对比彩色外框 + 细内高光
  let bw: CGFloat = max(1.5, pal.borderWidth * sc)
  let borderRect = cardRect.insetBy(dx: bw * 0.45, dy: bw * 0.45)
  let borderCorner = max(2.0, corner - bw * 0.4)
  let borderPath = CGPath(roundedRect: borderRect, cornerWidth: borderCorner, cornerHeight: borderCorner, transform: nil)
  ctx.setStrokeColor(pal.border.cgColor)
  ctx.setLineWidth(bw)
  ctx.addPath(borderPath)
  ctx.strokePath()

  if let gleam = pal.gleam {
    let gRect = borderRect.insetBy(dx: bw * 0.65, dy: bw * 0.65)
    let gCorner = max(1.5, corner - bw)
    let insetPath = CGPath(roundedRect: gRect, cornerWidth: gCorner, cornerHeight: gCorner, transform: nil)
    ctx.setStrokeColor(gleam.cgColor)
    ctx.setLineWidth(max(0.65, 0.85 * sc))
    ctx.addPath(insetPath)
    ctx.strokePath()
  }

  // 4. 亮金大奖核心右上极小四角星（CoreGraphics 原点在左下角，顶部贴右上框角不遮字）
  if s.tier == "gold" && s.jackpot {
    ctx.saveGState()
    let cx = S - 8.8 * sc
    let cy = S - 8.8 * sc
    let pillR = max(3.6, 5.2 * sc)
    ctx.setFillColor(rgb(36, 22, 2, 0.96).cgColor)
    ctx.fillEllipse(in: CGRect(x: cx - pillR, y: cy - pillR, width: pillR * 2, height: pillR * 2))
    drawFourPointStar(ctx: ctx, cx: cx, cy: cy, rOut: max(2.8, 4.3 * sc), rIn: max(1.0, 1.6 * sc), fill: rgb(255, 245, 184))
    ctx.restoreGState()
  }

  // 5. 上下两行清晰大字（像素原生字号自适应，敞开字腔）
  let maxLen = max(s.line1.count, s.line2.count)
  let usableW: CGFloat = S - (rimW + bw) * 2.0 - 2.0 * sc
  let tracking: CGFloat = s.lang == "en" ? -0.35 * sc : (maxLen >= 3 ? -0.45 * sc : -0.1 * sc)
  let targetSize: CGFloat
  if s.lang == "en" {
    targetSize = (maxLen <= 4 ? 20.0 : (maxLen <= 6 ? 16.0 : 13.5)) * sc
  } else {
    targetSize = (maxLen <= 2 ? 25.0 : 19.8) * sc
  }
  let f1 = fitFont(text: s.line1, maxSize: targetSize, maxWidth: usableW, lang: s.lang, tracking: tracking)
  let f2 = fitFont(text: s.line2, maxSize: targetSize, maxWidth: usableW, lang: s.lang, tracking: tracking)
  let finalFont = makeFont(size: min(f1.pointSize, f2.pointSize), lang: s.lang)

  let lineGap: CGFloat = (s.lang != "en" && maxLen <= 2 ? 28.5 : 24.5) * sc
  let midY: CGFloat = S * 0.50 - 0.3 * sc

  drawCrispCenteredText(s.line1, canvasWidth: S, centerY: midY + lineGap / 2.0, font: finalFont, fill: pal.text, tracking: tracking, scale: sc)
  drawCrispCenteredText(s.line2, canvasWidth: S, centerY: midY - lineGap / 2.0, font: finalFont, fill: pal.text, tracking: tracking, scale: sc)

  NSGraphicsContext.restoreGraphicsState()
  guard let png = rep.representation(using: .png, properties: [:]) else { throw NSError(domain: "rune", code: 3) }
  try png.write(to: URL(fileURLWithPath: s.outPath))
}

func renderEnemyAlertBadge(_ s: TileSpec) throws {
  let size = s.size
  let S = CGFloat(size)
  let sc = S / 40.0
  let rep = try makeRep(size)
  NSGraphicsContext.saveGraphicsState()
  guard let gctx = NSGraphicsContext(bitmapImageRep: rep) else { throw NSError(domain: "rune", code: 2) }
  NSGraphicsContext.current = gctx
  let ctx = gctx.cgContext
  configureCrispContext(ctx)
  ctx.clear(CGRect(x: 0, y: 0, width: S, height: S))

  let outerPad: CGFloat = max(0.4, 0.5 * sc)
  let outerRect = CGRect(x: outerPad, y: outerPad, width: S - outerPad * 2, height: S - outerPad * 2)
  let outerCorner: CGFloat = max(3.5, 6.0 * sc)
  let outerPath = CGPath(roundedRect: outerRect, cornerWidth: outerCorner, cornerHeight: outerCorner, transform: nil)
  ctx.setFillColor(rgb(18, 4, 4, 0.98).cgColor)
  ctx.addPath(outerPath)
  ctx.fillPath()

  let rimW: CGFloat = max(0.8, 1.1 * sc)
  let cardRect = outerRect.insetBy(dx: rimW, dy: rimW)
  let corner: CGFloat = max(2.5, outerCorner - rimW * 0.7)
  let cardPath = CGPath(roundedRect: cardRect, cornerWidth: corner, cornerHeight: corner, transform: nil)

  ctx.saveGState()
  ctx.addPath(cardPath)
  ctx.clip()
  let bgColors = [rgb(122, 14, 14, 0.99).cgColor, rgb(56, 4, 5, 0.99).cgColor] as CFArray
  if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: bgColors, locations: [0.0, 1.0]) {
    ctx.drawLinearGradient(grad, start: CGPoint(x: S / 2.0, y: cardRect.maxY), end: CGPoint(x: S / 2.0, y: cardRect.minY), options: [])
  }
  ctx.restoreGState()

  let bw: CGFloat = max(1.4, 2.2 * sc)
  let borderRect = cardRect.insetBy(dx: bw * 0.45, dy: bw * 0.45)
  let borderPath = CGPath(roundedRect: borderRect, cornerWidth: max(1.8, corner - bw * 0.4), cornerHeight: max(1.8, corner - bw * 0.4), transform: nil)
  ctx.setStrokeColor(rgb(255, 58, 44).cgColor)
  ctx.setLineWidth(bw)
  ctx.addPath(borderPath)
  ctx.strokePath()

  let innerPath = CGPath(roundedRect: borderRect.insetBy(dx: bw * 0.6, dy: bw * 0.6), cornerWidth: max(1.2, corner - bw), cornerHeight: max(1.2, corner - bw), transform: nil)
  ctx.setStrokeColor(rgb(255, 206, 196, 0.55).cgColor)
  ctx.setLineWidth(max(0.55, 0.75 * sc))
  ctx.addPath(innerPath)
  ctx.strokePath()

  let tracking: CGFloat = (s.lang == "en" ? -0.35 : -0.45) * sc
  let targetSize: CGFloat = (s.lang == "en" ? 12.2 : 15.2) * sc
  let usableW: CGFloat = S - (rimW + bw) * 2.0 - 1.5 * sc
  let font = fitFont(text: s.line1, maxSize: targetSize, maxWidth: usableW, lang: s.lang, tracking: tracking)
  drawCrispCenteredText(
    s.line1,
    canvasWidth: S,
    centerY: S * 0.50 - 0.3 * sc,
    font: font,
    fill: rgb(255, 255, 255),
    tracking: tracking,
    scale: sc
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

// 各场景游戏内原生裁切像素尺寸：默认文件保留 80×80 / 40×40，其余尺寸输出 @<size>.png 消除非整数缩放模糊
const TILE_NATIVE_SIZES = [
  { size: 80, suffix: '' },
  { size: 67, suffix: '@67' },
  { size: 59, suffix: '@59' },
  { size: 49, suffix: '@49' }
]
const ENEMY_NATIVE_SIZES = [
  { size: 40, suffix: '' },
  { size: 29, suffix: '@29' }
]

const runes = loadRuneSpecsFromShared()
const tmp = mkdtempSync(join(tmpdir(), 'pot-exp-runes-'))
try {
  const manifest = []
  for (const lang of ['tw', 'cn', 'en']) {
    const dir = join(OUT_ROOT, lang)
    mkdirSync(dir, { recursive: true })
    for (const r of runes) {
      const [line1, line2] = r.tileLines[lang]
      for (const { size, suffix } of TILE_NATIVE_SIZES) {
        manifest.push({
          kind: 'tile',
          size,
          outPath: join(dir, `${r.id}${suffix}.png`),
          tier: r.tier,
          jackpot: !!r.jackpot,
          lang,
          line1,
          line2
        })
      }
      if (r.combatAlert && r.combatTag) {
        for (const { size, suffix } of ENEMY_NATIVE_SIZES) {
          manifest.push({
            kind: 'enemy',
            size,
            outPath: join(dir, `enemy_${r.id}${suffix}.png`),
            tier: r.tier,
            jackpot: false,
            lang,
            line1: r.combatTag[lang],
            line2: ''
          })
        }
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
