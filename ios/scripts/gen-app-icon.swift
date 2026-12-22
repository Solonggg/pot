#!/usr/bin/env swift
// 从源图生成 Pot 全平台应用图标：
// - iOS（默认 / 深色 / 色调 1024×1024 无透明通道 sRGB PNG）
// - Desktop macOS（Apple 连续圆角方砖 + 外阴影 1024×1024 PNG & 10 规格 .icns）
// - Desktop Windows（7 规格 16~256px 32-bit BGRA .ico）
// 用法：swift ios/scripts/gen-app-icon.swift <源图路径> [--ios-only] [--zoom <倍率>]
// author: wangjie
import Cocoa
import CoreGraphics
import CoreImage
import QuartzCore

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: swift ios/scripts/gen-app-icon.swift <source-image> [--ios-only] [--zoom <factor>]\n", stderr)
    exit(1)
}

let srcPath = args[1]
let iosOnly = args.contains("--ios-only")
var zoomFactor: Double = 1.0
if let zoomIdx = args.firstIndex(of: "--zoom"), zoomIdx + 1 < args.count,
   let parsed = Double(args[zoomIdx + 1]), parsed >= 1.0 {
    zoomFactor = parsed
}

let repoRoot = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .deletingLastPathComponent()
    .deletingLastPathComponent()
let iosIconDir = repoRoot.appendingPathComponent("ios/Sources/Assets.xcassets/AppIcon.appiconset")
let desktopBuildDir = repoRoot.appendingPathComponent("desktop/build")
let desktopBrandDir = repoRoot.appendingPathComponent("desktop/resources/brand")
let sharedBrandDir = repoRoot.appendingPathComponent("shared/assets/brand")

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!
let ciCtx = CIContext(options: [.workingColorSpace: sRGB, .outputColorSpace: sRGB, .useSoftwareRenderer: false])

guard let imgSrc = CGImageSourceCreateWithURL(URL(fileURLWithPath: srcPath) as CFURL, nil),
      let rawCG = CGImageSourceCreateImageAtIndex(imgSrc, 0, nil) else {
    fatalError("Failed to load source image: \(srcPath)")
}

func cropCenterSquare(_ img: CGImage, zoom: Double, outSize: Int) -> CGImage {
    let minSide = Double(min(img.width, img.height))
    let cropSide = max(1.0, (minSide / max(1.0, zoom)).rounded())
    let left = ((Double(img.width) - cropSide) / 2.0).rounded()
    let top = ((Double(img.height) - cropSide) / 2.0).rounded()
    let cropRect = CGRect(x: left, y: top, width: cropSide, height: cropSide)
    guard let cropped = img.cropping(to: cropRect) else {
        fatalError("Crop failed: \(cropRect)")
    }

    // 用 Lanczos 缩放保留金属浮雕与暗部细节
    let scale = CGFloat(outSize) / CGFloat(cropped.width)
    let ci = CIImage(cgImage: cropped)
        .clampedToExtent()
        .applyingFilter("CILanczosScaleTransform", parameters: [
            kCIInputScaleKey: scale,
            kCIInputAspectRatioKey: 1.0
        ])
        .cropped(to: CGRect(x: 0, y: 0, width: outSize, height: outSize))

    if let scaled = ciCtx.createCGImage(ci, from: CGRect(x: 0, y: 0, width: outSize, height: outSize)) {
        return scaled
    }

    let ctx = CGContext(
        data: nil, width: outSize, height: outSize,
        bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ctx.interpolationQuality = .high
    ctx.draw(cropped, in: CGRect(x: 0, y: 0, width: outSize, height: outSize))
    return ctx.makeImage()!
}

func extractRGBA(_ img: CGImage) -> [UInt8] {
    let w = img.width, h = img.height
    var buf = [UInt8](repeating: 0, count: w * h * 4)
    let ctx = CGContext(
        data: &buf, width: w, height: h,
        bitsPerComponent: 8, bytesPerRow: w * 4, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    return buf
}

enum IconStyle {
    case iosDefault
    case iosDark
    case iosTinted
    case desktopLight
}

func clamp01(_ v: Double) -> Double {
    min(max(v, 0.0), 1.0)
}

func renderFullBleedPlate(size: Int = 1024, zoom: Double = 1.0, style: IconStyle) -> CGImage {
    let baseImg = cropCenterSquare(rawCG, zoom: zoom, outSize: size)
    if style == .iosDefault || style == .desktopLight {
        let ctx = CGContext(
            data: nil, width: size, height: size,
            bitsPerComponent: 8, bytesPerRow: size * 4, space: sRGB,
            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
        )!
        ctx.interpolationQuality = .high
        ctx.draw(baseImg, in: CGRect(x: 0, y: 0, width: size, height: size))
        return ctx.makeImage()!
    }

    let baseBuf = extractRGBA(baseImg)
    var out = [UInt8](repeating: 255, count: size * size * 4)
    let half = Double(size) / 2.0

    for y in 0..<size {
        let ny = (Double(y) - half) / half
        let row = y * size
        for x in 0..<size {
            let nx = (Double(x) - half) / half
            let idx = (row + x) * 4

            var r = Double(baseBuf[idx]) / 255.0
            var g = Double(baseBuf[idx + 1]) / 255.0
            var b = Double(baseBuf[idx + 2]) / 255.0

            let dist = sqrt(nx * nx + ny * ny)
            let edgeDist = max(abs(nx), abs(ny))

            switch style {
            case .iosDark:
                // 深色主屏：轻压外缘与暗部绒底，保留并微提古铜/金高光层次
                let cornerVig = pow(clamp01((dist - 0.58) / 0.84), 1.5)
                let edgeVig = pow(clamp01((edgeDist - 0.78) / 0.22), 1.6)
                let vig = (1.0 - 0.24 * cornerVig) * (1.0 - 0.16 * edgeVig)

                r = pow(r, 1.12) * vig
                g = pow(g, 1.14) * vig
                b = pow(b, 1.16) * vig

                let lum = 0.299 * r + 0.587 * g + 0.114 * b
                if lum > 0.26 {
                    let lift = (lum - 0.26) * 0.16
                    r += lift * 1.06
                    g += lift * 0.98
                    b += lift * 0.84
                }

            case .iosTinted:
                // 色调模式：单色高对比浮雕灰度图，压暗绒底与外框，突出中央雕塑明暗
                let rawLum = 0.36 * r + 0.52 * g + 0.12 * b
                let shadowCrush = clamp01((rawLum - 0.055) / 0.88)
                let sculpted = pow(shadowCrush, 0.96)
                // 轻度边缘衰减，避免外框盖过主体浮雕
                let frameFade = 1.0 - 0.28 * pow(clamp01((edgeDist - 0.84) / 0.16), 1.4)
                let cornerFade = 1.0 - 0.16 * pow(clamp01((dist - 0.62) / 0.80), 1.5)
                let v = clamp01(sculpted * frameFade * cornerFade)
                r = v; g = v; b = v

            case .iosDefault, .desktopLight:
                break
            }

            out[idx]     = UInt8((clamp01(r) * 255.0).rounded())
            out[idx + 1] = UInt8((clamp01(g) * 255.0).rounded())
            out[idx + 2] = UInt8((clamp01(b) * 255.0).rounded())
            out[idx + 3] = 255
        }
    }

    let provider = CGDataProvider(data: Data(out) as CFData)!
    return CGImage(
        width: size, height: size,
        bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: size * 4,
        space: sRGB,
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
        provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent
    )!
}

func makeAppleContinuousMask(canvasSize: Int, tileRect: CGRect, cornerRatio: CGFloat = 0.225) -> CGImage {
    let ctx = CGContext(
        data: nil, width: canvasSize, height: canvasSize,
        bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)

    let root = CALayer()
    root.frame = CGRect(x: 0, y: 0, width: canvasSize, height: canvasSize)
    root.contentsScale = 1.0

    let tile = CALayer()
    tile.frame = tileRect
    tile.backgroundColor = CGColor(colorSpace: sRGB, components: [1, 1, 1, 1])!
    tile.cornerRadius = tileRect.width * cornerRatio
    tile.cornerCurve = .continuous
    tile.masksToBounds = true
    root.addSublayer(tile)

    root.render(in: ctx)
    return ctx.makeImage()!
}

func renderSquircleIcon(
    plate: CGImage,
    canvasSize: Int = 1024,
    insetRatio: CGFloat,
    shadowOffsetY: CGFloat,
    shadowBlur: CGFloat,
    shadowAlpha: CGFloat
) -> CGImage {
    let S = CGFloat(canvasSize)
    let inset = (S * insetRatio).rounded()
    let tileRect = CGRect(x: inset, y: inset, width: S - inset * 2, height: S - inset * 2)
    let fullRect = CGRect(x: 0, y: 0, width: S, height: S)

    let outerMask = makeAppleContinuousMask(canvasSize: canvasSize, tileRect: tileRect)
    let borderW = max(1.5, S * 0.0022)
    let innerMask = makeAppleContinuousMask(
        canvasSize: canvasSize,
        tileRect: tileRect.insetBy(dx: borderW, dy: borderW)
    )

    let tileCtx = CGContext(
        data: nil, width: canvasSize, height: canvasSize,
        bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    tileCtx.interpolationQuality = .high
    tileCtx.setAllowsAntialiasing(true)
    tileCtx.setShouldAntialias(true)

    tileCtx.saveGState()
    tileCtx.clip(to: fullRect, mask: outerMask)
    tileCtx.draw(plate, in: tileRect)

    let rimGrad = CGGradient(
        colorsSpace: sRGB,
        colors: [
            CGColor(colorSpace: sRGB, components: [1, 1, 1, 0.06])!,
            CGColor(colorSpace: sRGB, components: [1, 1, 1, 0.0])!,
            CGColor(colorSpace: sRGB, components: [0, 0, 0, 0.0])!,
            CGColor(colorSpace: sRGB, components: [0, 0, 0, 0.18])!
        ] as CFArray,
        locations: [0.0, 0.14, 0.80, 1.0]
    )!
    tileCtx.drawLinearGradient(
        rimGrad,
        start: CGPoint(x: tileRect.midX, y: tileRect.maxY),
        end: CGPoint(x: tileRect.midX, y: tileRect.minY),
        options: []
    )

    let ringCtx = CGContext(
        data: nil, width: canvasSize, height: canvasSize,
        bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ringCtx.clip(to: fullRect, mask: outerMask)
    let strokeGrad = CGGradient(
        colorsSpace: sRGB,
        colors: [
            CGColor(colorSpace: sRGB, components: [1.0, 0.94, 0.82, 0.24])!,
            CGColor(colorSpace: sRGB, components: [1.0, 0.94, 0.82, 0.08])!,
            CGColor(colorSpace: sRGB, components: [1.0, 0.94, 0.82, 0.04])!
        ] as CFArray,
        locations: [0.0, 0.48, 1.0]
    )!
    ringCtx.drawLinearGradient(
        strokeGrad,
        start: CGPoint(x: tileRect.minX, y: tileRect.maxY),
        end: CGPoint(x: tileRect.maxX, y: tileRect.minY),
        options: []
    )
    ringCtx.setBlendMode(.destinationOut)
    ringCtx.draw(innerMask, in: fullRect)
    if let ringImg = ringCtx.makeImage() {
        tileCtx.draw(ringImg, in: fullRect)
    }
    tileCtx.restoreGState()
    let clippedTile = tileCtx.makeImage()!

    let cleanOutCtx = CGContext(
        data: nil, width: canvasSize, height: canvasSize,
        bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    cleanOutCtx.interpolationQuality = .high
    cleanOutCtx.setAllowsAntialiasing(true)
    cleanOutCtx.setShouldAntialias(true)

    let blackSilhouetteCtx = CGContext(
        data: nil, width: canvasSize, height: canvasSize,
        bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    blackSilhouetteCtx.clip(to: fullRect, mask: outerMask)
    blackSilhouetteCtx.setFillColor(CGColor(colorSpace: sRGB, components: [0.05, 0.05, 0.06, 1.0])!)
    blackSilhouetteCtx.fill(fullRect)
    let blackSilhouette = blackSilhouetteCtx.makeImage()!

    cleanOutCtx.saveGState()
    cleanOutCtx.setShadow(
        offset: CGSize(width: 0, height: -S * shadowOffsetY),
        blur: S * shadowBlur,
        color: CGColor(colorSpace: sRGB, components: [0, 0, 0, shadowAlpha])
    )
    cleanOutCtx.draw(blackSilhouette, in: fullRect)
    cleanOutCtx.restoreGState()

    cleanOutCtx.saveGState()
    cleanOutCtx.setShadow(
        offset: CGSize(width: 0, height: -S * (shadowOffsetY * 0.30)),
        blur: S * (shadowBlur * 0.32),
        color: CGColor(colorSpace: sRGB, components: [0, 0, 0, shadowAlpha * 0.68])
    )
    cleanOutCtx.draw(blackSilhouette, in: fullRect)
    cleanOutCtx.restoreGState()

    cleanOutCtx.draw(clippedTile, in: fullRect)
    return cleanOutCtx.makeImage()!
}

func resizeImage(_ img: CGImage, to size: Int, sharpenSmall: Bool = false) -> CGImage {
    let ctx = CGContext(
        data: nil, width: size, height: size,
        bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ctx.interpolationQuality = .high
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: size, height: size))
    guard let resized = ctx.makeImage() else { fatalError("resize failed") }
    if sharpenSmall && size <= 64 {
        let ci = CIImage(cgImage: resized)
            .applyingFilter("CIUnsharpMask", parameters: [
                "inputRadius": size <= 24 ? 0.65 : 0.9,
                "inputIntensity": size <= 24 ? 0.35 : 0.24
            ])
        if let sharp = ciCtx.createCGImage(ci, from: CGRect(x: 0, y: 0, width: size, height: size)) {
            return sharp
        }
    }
    return resized
}

func writePNG(_ img: CGImage, to url: URL, opaque: Bool) throws {
    let finalImg: CGImage
    if opaque {
        let ctx = CGContext(
            data: nil, width: img.width, height: img.height,
            bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
        )!
        ctx.interpolationQuality = .high
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: img.width, height: img.height))
        finalImg = ctx.makeImage()!
    } else {
        finalImg = img
    }
    guard let rep = NSBitmapImageRep(cgImage: finalImg).representation(using: .png, properties: [:]) else {
        fatalError("PNG encode failed for \(url.lastPathComponent)")
    }
    try rep.write(to: url)
}

func writeICO(frames: [(Int, CGImage)], to url: URL) throws {
    var header = Data()
    func appendU16(_ d: inout Data, _ v: UInt16) { var le = v.littleEndian; d.append(Data(bytes: &le, count: 2)) }
    func appendU32(_ d: inout Data, _ v: UInt32) { var le = v.littleEndian; d.append(Data(bytes: &le, count: 4)) }
    func appendI32(_ d: inout Data, _ v: Int32)  { var le = v.littleEndian; d.append(Data(bytes: &le, count: 4)) }

    appendU16(&header, 0)
    appendU16(&header, 1)
    appendU16(&header, UInt16(frames.count))

    var payloads: [Data] = []
    for (sz, img) in frames {
        var rgba = [UInt8](repeating: 0, count: sz * sz * 4)
        let ctx = CGContext(
            data: &rgba, width: sz, height: sz,
            bitsPerComponent: 8, bytesPerRow: sz * 4, space: sRGB,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: sz, height: sz))

        var dib = Data()
        appendU32(&dib, 40)
        appendI32(&dib, Int32(sz))
        appendI32(&dib, Int32(sz * 2))
        appendU16(&dib, 1)
        appendU16(&dib, 32)
        appendU32(&dib, 0)
        let xorSize = sz * sz * 4
        let andStride = ((sz + 31) / 32) * 4
        let andSize = andStride * sz
        appendU32(&dib, UInt32(xorSize + andSize))
        appendI32(&dib, 0)
        appendI32(&dib, 0)
        appendU32(&dib, 0)
        appendU32(&dib, 0)

        var xorData = [UInt8](repeating: 0, count: xorSize)
        var andData = [UInt8](repeating: 0, count: andSize)
        for y in 0..<sz {
            let srcRow = (sz - 1 - y) * sz
            let dstRow = y * sz
            for x in 0..<sz {
                let si = (srcRow + x) * 4
                let a = rgba[si + 3]
                var r = Int(rgba[si]), g = Int(rgba[si + 1]), b = Int(rgba[si + 2])
                if a > 0 && a < 255 {
                    r = min(255, (r * 255 + Int(a) / 2) / Int(a))
                    g = min(255, (g * 255 + Int(a) / 2) / Int(a))
                    b = min(255, (b * 255 + Int(a) / 2) / Int(a))
                } else if a == 0 {
                    r = 0; g = 0; b = 0
                }
                let di = (dstRow + x) * 4
                xorData[di]     = UInt8(b)
                xorData[di + 1] = UInt8(g)
                xorData[di + 2] = UInt8(r)
                xorData[di + 3] = a
                if a < 16 {
                    andData[y * andStride + (x >> 3)] |= UInt8(0x80 >> (x & 7))
                }
            }
        }
        dib.append(contentsOf: xorData)
        dib.append(contentsOf: andData)
        payloads.append(dib)
    }

    var offset = UInt32(6 + frames.count * 16)
    for (idx, (sz, _)) in frames.enumerated() {
        let p = payloads[idx]
        header.append(UInt8(sz >= 256 ? 0 : sz))
        header.append(UInt8(sz >= 256 ? 0 : sz))
        header.append(0)
        header.append(0)
        appendU16(&header, 1)
        appendU16(&header, 32)
        appendU32(&header, UInt32(p.count))
        appendU32(&header, offset)
        offset += UInt32(p.count)
    }
    for p in payloads { header.append(p) }
    try header.write(to: url)
}

// 1) iOS 三套 1024×1024 无透明通道 sRGB PNG
try FileManager.default.createDirectory(at: iosIconDir, withIntermediateDirectories: true)
try writePNG(renderFullBleedPlate(size: 1024, zoom: zoomFactor, style: .iosDefault), to: iosIconDir.appendingPathComponent("AppIcon.png"), opaque: true)
try writePNG(renderFullBleedPlate(size: 1024, zoom: zoomFactor, style: .iosDark),    to: iosIconDir.appendingPathComponent("AppIcon-Dark.png"), opaque: true)
try writePNG(renderFullBleedPlate(size: 1024, zoom: zoomFactor, style: .iosTinted),  to: iosIconDir.appendingPathComponent("AppIcon-Tinted.png"), opaque: true)
print("Generated iOS AppIcon set in \(iosIconDir.path)")

if !iosOnly {
    try FileManager.default.createDirectory(at: desktopBuildDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: desktopBrandDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: sharedBrandDir, withIntermediateDirectories: true)

    // 2) macOS 连续圆角方砖 PNG + 10 规格 .icns
    let macPlate = renderFullBleedPlate(size: 1024, zoom: zoomFactor, style: .desktopLight)
    let macIcon1024 = renderSquircleIcon(
        plate: macPlate,
        canvasSize: 1024,
        insetRatio: 100.0 / 1024.0,
        shadowOffsetY: 0.015,
        shadowBlur: 0.028,
        shadowAlpha: 0.44
    )
    try writePNG(macIcon1024, to: desktopBuildDir.appendingPathComponent("icon.png"), opaque: false)
    try writePNG(macIcon1024, to: sharedBrandDir.appendingPathComponent("pot-app-icon.png"), opaque: false)

    let tmpIconset = FileManager.default.temporaryDirectory.appendingPathComponent("pot-\(UUID().uuidString).iconset")
    try FileManager.default.createDirectory(at: tmpIconset, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: tmpIconset) }

    let macSizes: [(String, Int)] = [
        ("icon_16x16.png", 16),
        ("icon_16x16@2x.png", 32),
        ("icon_32x32.png", 32),
        ("icon_32x32@2x.png", 64),
        ("icon_128x128.png", 128),
        ("icon_128x128@2x.png", 256),
        ("icon_256x256.png", 256),
        ("icon_256x256@2x.png", 512),
        ("icon_512x512.png", 512),
        ("icon_512x512@2x.png", 1024)
    ]
    for (name, sz) in macSizes {
        let img = (sz == 1024) ? macIcon1024 : resizeImage(macIcon1024, to: sz, sharpenSmall: true)
        try writePNG(img, to: tmpIconset.appendingPathComponent(name), opaque: false)
    }

    let icnsURL = desktopBuildDir.appendingPathComponent("icon.icns")
    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
    proc.arguments = ["-c", "icns", tmpIconset.path, "-o", icnsURL.path]
    try proc.run()
    proc.waitUntilExit()
    guard proc.terminationStatus == 0 else { fatalError("iconutil failed") }

    // 3) Windows 7 规格 32-bit BGRA .ico（build/icon.ico 与 resources/brand/pot-titlebar-mark.ico 保持一致）
    let winPlateLarge = renderFullBleedPlate(size: 1024, zoom: zoomFactor, style: .desktopLight)
    let winIconLarge = renderSquircleIcon(
        plate: winPlateLarge,
        canvasSize: 1024,
        insetRatio: 44.0 / 1024.0,
        shadowOffsetY: 0.011,
        shadowBlur: 0.019,
        shadowAlpha: 0.42
    )
    let winPlateSmall = renderFullBleedPlate(size: 1024, zoom: zoomFactor * 1.04, style: .desktopLight)
    let winIconSmall = renderSquircleIcon(
        plate: winPlateSmall,
        canvasSize: 1024,
        insetRatio: 26.0 / 1024.0,
        shadowOffsetY: 0.008,
        shadowBlur: 0.012,
        shadowAlpha: 0.36
    )

    let winSizes = [16, 24, 32, 48, 64, 128, 256]
    let winFrames: [(Int, CGImage)] = winSizes.map { sz in
        let src = sz <= 32 ? winIconSmall : winIconLarge
        return (sz, resizeImage(src, to: sz, sharpenSmall: true))
    }
    try writeICO(frames: winFrames, to: desktopBuildDir.appendingPathComponent("icon.ico"))
    try writeICO(frames: winFrames, to: desktopBrandDir.appendingPathComponent("pot-titlebar-mark.ico"))
    print("Generated Desktop icons (.png / .icns / .ico) in desktop/build, desktop/resources/brand, shared/assets/brand")
}
