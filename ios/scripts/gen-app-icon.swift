#!/usr/bin/env swift
// 生成 Pot iOS 极简风格应用图标（1024×1024 无透明通道 PNG，含默认 / 深色 / 色调三套 iOS 18+ 外观）。
// 设计语言：暖黑曜石基底（对齐 Palette.bgDeep #15110B）× 四面锻金棱晶 × 镂空暗核 × 细金光环。
// 用法：swift ios/scripts/gen-app-icon.swift [输出目录，默认 ios/Sources/Assets.xcassets/AppIcon.appiconset]
// author: wangjie
import Cocoa
import CoreGraphics

enum Appearance { case standard, dark, tinted }

let defaultOut = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .deletingLastPathComponent()
    .appendingPathComponent("Sources/Assets.xcassets/AppIcon.appiconset")
    .path
let outDir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : defaultOut
try FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

func cgColor(_ hex: UInt32, _ alpha: CGFloat = 1.0) -> CGColor {
    let r = CGFloat((hex >> 16) & 0xFF) / 255.0
    let g = CGFloat((hex >> 8) & 0xFF) / 255.0
    let b = CGFloat(hex & 0xFF) / 255.0
    return CGColor(colorSpace: sRGB, components: [r, g, b, alpha])!
}

func makeContext(width: Int = 1024, height: Int = 1024) -> CGContext {
    let ctx = CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: sRGB,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    )!
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)
    ctx.interpolationQuality = .high
    return ctx
}

func savePNG(_ ctx: CGContext, to path: String) throws {
    guard let img = ctx.makeImage() else { fatalError("Failed to create CGImage") }
    let rep = NSBitmapImageRep(cgImage: img)
    guard let data = rep.representation(using: .png, properties: [:]) else {
        fatalError("Failed to encode PNG")
    }
    try data.write(to: URL(fileURLWithPath: path))
}

func drawLinearGradient(_ ctx: CGContext, colors: [CGColor], locs: [CGFloat], start: CGPoint, end: CGPoint) {
    let grad = CGGradient(colorsSpace: sRGB, colors: colors as CFArray, locations: locs)!
    ctx.drawLinearGradient(grad, start: start, end: end, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
}

func drawRadialGradient(_ ctx: CGContext, colors: [CGColor], locs: [CGFloat], center: CGPoint, radius: CGFloat) {
    let grad = CGGradient(colorsSpace: sRGB, colors: colors as CFArray, locations: locs)!
    ctx.drawRadialGradient(grad, startCenter: center, startRadius: 0, endCenter: center, endRadius: radius, options: [.drawsAfterEndLocation])
}

func roundedPolygonPath(points: [CGPoint], radius: CGFloat) -> CGPath {
    let path = CGMutablePath()
    let count = points.count
    for i in 0..<count {
        let prev = points[(i + count - 1) % count]
        let curr = points[i]
        let next = points[(i + 1) % count]
        let v1 = CGVector(dx: prev.x - curr.x, dy: prev.y - curr.y)
        let v2 = CGVector(dx: next.x - curr.x, dy: next.y - curr.y)
        let len1 = hypot(v1.dx, v1.dy)
        let len2 = hypot(v2.dx, v2.dy)
        let r = min(radius, min(len1, len2) * 0.45)
        let p1 = CGPoint(x: curr.x + v1.dx / len1 * r, y: curr.y + v1.dy / len1 * r)
        let p2 = CGPoint(x: curr.x + v2.dx / len2 * r, y: curr.y + v2.dy / len2 * r)
        if i == 0 {
            path.move(to: p1)
        } else {
            path.addLine(to: p1)
        }
        path.addQuadCurve(to: p2, control: curr)
    }
    path.closeSubpath()
    return path
}

func drawBackground(_ ctx: CGContext, appearance: Appearance) {
    switch appearance {
    case .standard:
        // 暖黑曜石微梯度底（对齐 Pot Palette.bgDeep #15110B 与 surface #241E16）
        drawLinearGradient(
            ctx,
            colors: [cgColor(0x272017), cgColor(0x18130D), cgColor(0x0D0A06)],
            locs: [0.0, 0.52, 1.0],
            start: CGPoint(x: 160, y: 1024),
            end: CGPoint(x: 864, y: 0)
        )
        // 柔和中心暖金漫反射，突出棱晶浮雕层次
        ctx.saveGState()
        drawRadialGradient(
            ctx,
            colors: [cgColor(0xD4B87E, 0.17), cgColor(0x8C6B32, 0.05), cgColor(0x000000, 0.0)],
            locs: [0.0, 0.46, 1.0],
            center: CGPoint(x: 512, y: 544),
            radius: 520
        )
        ctx.restoreGState()
        // 边缘极淡暗角，贴合 iOS 26 玻璃高光边
        ctx.saveGState()
        drawRadialGradient(
            ctx,
            colors: [cgColor(0x000000, 0.0), cgColor(0x000000, 0.26)],
            locs: [0.58, 1.0],
            center: CGPoint(x: 512, y: 512),
            radius: 740
        )
        ctx.restoreGState()

    case .dark:
        // 深色主屏：更深邃的暗黑曜石底，高对比暖金发光
        drawLinearGradient(
            ctx,
            colors: [cgColor(0x191510), cgColor(0x0F0C08), cgColor(0x070504)],
            locs: [0.0, 0.54, 1.0],
            start: CGPoint(x: 180, y: 1024),
            end: CGPoint(x: 844, y: 0)
        )
        ctx.saveGState()
        drawRadialGradient(
            ctx,
            colors: [cgColor(0xE8CE96, 0.19), cgColor(0x8C6B32, 0.045), cgColor(0x000000, 0.0)],
            locs: [0.0, 0.44, 1.0],
            center: CGPoint(x: 512, y: 536),
            radius: 490
        )
        ctx.restoreGState()

    case .tinted:
        // iOS 色调外观：中性深灰底 + 高对比单色白银几何主体，供系统着色
        drawLinearGradient(
            ctx,
            colors: [cgColor(0x222222), cgColor(0x131313), cgColor(0x0B0B0B)],
            locs: [0.0, 0.55, 1.0],
            start: CGPoint(x: 200, y: 1024),
            end: CGPoint(x: 824, y: 0)
        )
        ctx.saveGState()
        drawRadialGradient(
            ctx,
            colors: [cgColor(0xFFFFFF, 0.10), cgColor(0x000000, 0.0)],
            locs: [0.0, 1.0],
            center: CGPoint(x: 512, y: 536),
            radius: 460
        )
        ctx.restoreGState()
    }
}

func renderIcon(appearance: Appearance, to path: String) throws {
    let ctx = makeContext()
    drawBackground(ctx, appearance: appearance)

    let cx: CGFloat = 512
    let cy: CGFloat = 512

    // 1. 极细外环（呼应异界罗盘与宝石镶座，留足 >16% 安全边距）
    let haloR: CGFloat = 344
    ctx.saveGState()
    ctx.addEllipse(in: CGRect(x: cx - haloR, y: cy - haloR, width: haloR * 2, height: haloR * 2))
    let haloColor: CGColor = switch appearance {
    case .standard: cgColor(0xC6AD78, 0.18)
    case .dark:     cgColor(0xE0C68E, 0.22)
    case .tinted:   cgColor(0xFFFFFF, 0.16)
    }
    ctx.setStrokeColor(haloColor)
    ctx.setLineWidth(3.5)
    ctx.strokePath()
    ctx.restoreGState()

    // 2. 四面锻金棱晶外轮廓（光学居中、黄金比例 0.78）
    let pTop   = CGPoint(x: cx, y: cy + 302)
    let pRight = CGPoint(x: cx + 234, y: cy)
    let pBot   = CGPoint(x: cx, y: cy - 302)
    let pLeft  = CGPoint(x: cx - 234, y: cy)
    let pMid   = CGPoint(x: cx, y: cy)

    let hull = roundedPolygonPath(points: [pTop, pRight, pBot, pLeft], radius: 34)

    // 柔和悬浮投影
    ctx.saveGState()
    ctx.setShadow(
        offset: CGSize(width: 0, height: -20),
        blur: 50,
        color: cgColor(0x000000, appearance == .tinted ? 0.52 : 0.68)
    )
    ctx.addPath(hull)
    ctx.setFillColor(cgColor(0x0E0A06))
    ctx.fillPath()
    ctx.restoreGState()

    // 3. 四面切面着色（左上主光 135°，四档明暗分明）
    ctx.saveGState()
    ctx.addPath(hull)
    ctx.clip()

    func fillFacet(_ pts: [CGPoint], colors: [CGColor], start: CGPoint, end: CGPoint) {
        let p = CGMutablePath()
        p.move(to: pts[0])
        for pt in pts.dropFirst() { p.addLine(to: pt) }
        p.closeSubpath()
        ctx.saveGState()
        ctx.addPath(p)
        ctx.clip()
        drawLinearGradient(ctx, colors: colors, locs: [0.0, 1.0], start: start, end: end)
        ctx.restoreGState()
    }

    switch appearance {
    case .standard:
        fillFacet([pTop, pMid, pLeft],  colors: [cgColor(0xFFF7D8), cgColor(0xDFC487)], start: pTop, end: pLeft)
        fillFacet([pTop, pRight, pMid], colors: [cgColor(0xD3B678), cgColor(0xA68545)], start: pTop, end: pRight)
        fillFacet([pLeft, pMid, pBot],  colors: [cgColor(0xB69555), cgColor(0x7C5E2B)], start: pMid, end: pBot)
        fillFacet([pRight, pBot, pMid], colors: [cgColor(0x84652E), cgColor(0x4E3916)], start: pMid, end: pBot)
    case .dark:
        fillFacet([pTop, pMid, pLeft],  colors: [cgColor(0xFFFBE6), cgColor(0xE9CE93)], start: pTop, end: pLeft)
        fillFacet([pTop, pRight, pMid], colors: [cgColor(0xDEC184), cgColor(0xB3914F)], start: pTop, end: pRight)
        fillFacet([pLeft, pMid, pBot],  colors: [cgColor(0xC2A05F), cgColor(0x886832)], start: pMid, end: pBot)
        fillFacet([pRight, pBot, pMid], colors: [cgColor(0x8F6F36), cgColor(0x574019)], start: pMid, end: pBot)
    case .tinted:
        fillFacet([pTop, pMid, pLeft],  colors: [cgColor(0xFFFFFF), cgColor(0xDFDFDF)], start: pTop, end: pLeft)
        fillFacet([pTop, pRight, pMid], colors: [cgColor(0xCFCFCF), cgColor(0xA6A6A6)], start: pTop, end: pRight)
        fillFacet([pLeft, pMid, pBot],  colors: [cgColor(0xAEAEAE), cgColor(0x7E7E7E)], start: pMid, end: pBot)
        fillFacet([pRight, pBot, pMid], colors: [cgColor(0x787878), cgColor(0x525252)], start: pMid, end: pBot)
    }

    // 棱脊微高光（上脊与左脊受光面）
    ctx.saveGState()
    ctx.setStrokeColor(appearance == .tinted ? cgColor(0xFFFFFF, 0.42) : cgColor(0xFFF9E2, 0.48))
    ctx.setLineWidth(3.0)
    ctx.setLineCap(.round)
    ctx.move(to: pTop)
    ctx.addLine(to: pMid)
    ctx.move(to: pLeft)
    ctx.addLine(to: pMid)
    ctx.strokePath()
    ctx.restoreGState()

    // 4. 居中镂空暗核（严格以 (cx, cy) 对称，小尺寸下仍锐利清晰）
    let innerHull = roundedPolygonPath(points: [
        CGPoint(x: cx, y: cy + 116),
        CGPoint(x: cx + 88, y: cy),
        CGPoint(x: cx, y: cy - 116),
        CGPoint(x: cx - 88, y: cy)
    ], radius: 15)

    ctx.saveGState()
    ctx.addPath(innerHull)
    ctx.clip()
    let coreColors: [CGColor] = switch appearance {
    case .standard: [cgColor(0x0D0A06), cgColor(0x1C160F)]
    case .dark:     [cgColor(0x070504), cgColor(0x14100B)]
    case .tinted:   [cgColor(0x0C0C0C), cgColor(0x1C1C1C)]
    }
    drawLinearGradient(
        ctx,
        colors: coreColors,
        locs: [0.0, 1.0],
        start: CGPoint(x: cx, y: cy + 116),
        end: CGPoint(x: cx, y: cy - 116)
    )
    ctx.restoreGState()

    // 暗核内切倒角细金线
    ctx.saveGState()
    ctx.addPath(innerHull)
    ctx.setStrokeColor(appearance == .tinted ? cgColor(0xFFFFFF, 0.40) : cgColor(0xFFF0C8, 0.50))
    ctx.setLineWidth(3.2)
    ctx.strokePath()
    ctx.restoreGState()

    ctx.restoreGState() // end hull clip

    // 外边缘微倒角亮边
    ctx.saveGState()
    ctx.addPath(hull)
    ctx.setStrokeColor(appearance == .tinted ? cgColor(0xFFFFFF, 0.22) : cgColor(0xFFF3CA, 0.26))
    ctx.setLineWidth(2.4)
    ctx.strokePath()
    ctx.restoreGState()

    try savePNG(ctx, to: path)
}

try renderIcon(appearance: .standard, to: "\(outDir)/AppIcon.png")
try renderIcon(appearance: .dark,     to: "\(outDir)/AppIcon-Dark.png")
try renderIcon(appearance: .tinted,   to: "\(outDir)/AppIcon-Tinted.png")
print("Generated AppIcon.png, AppIcon-Dark.png, AppIcon-Tinted.png in \(outDir)")
