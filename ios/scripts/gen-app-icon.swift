#!/usr/bin/env swift
// 从源图生成 Pot 全平台应用图标：
// - iOS（默认 / 深色 / 色调 1024×1024 无透明通道 sRGB PNG）
// - Desktop macOS（Apple 连续圆角方砖 + 外阴影 1024×1024 PNG & 10 规格 .icns）
// - Desktop Windows（7 规格 16~256px 32-bit BGRA .ico）
// 用法：swift ios/scripts/gen-app-icon.swift <源图路径> [--ios-only]
// author: wangjie
import Cocoa
import CoreGraphics
import CoreImage
import QuartzCore

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: swift ios/scripts/gen-app-icon.swift <source-image> [--ios-only]\n", stderr)
    exit(1)
}

let srcPath = args[1]
let iosOnly = args.contains("--ios-only")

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
let srcW = rawCG.width
let srcH = rawCG.height

var srcRGBA = [UInt8](repeating: 0, count: srcW * srcH * 4)
do {
    let ctx = CGContext(
        data: &srcRGBA, width: srcW, height: srcH,
        bitsPerComponent: 8, bytesPerRow: srcW * 4, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ctx.draw(rawCG, in: CGRect(x: 0, y: 0, width: srcW, height: srcH))
}

var minX = srcW, maxX = 0, minY = srcH, maxY = 0
for y in 0..<srcH {
    let row = y * srcW
    for x in 0..<srcW {
        let i = (row + x) * 4
        let r = Int(srcRGBA[i]), g = Int(srcRGBA[i+1]), b = Int(srcRGBA[i+2])
        if r - g > 20 && r - b > 20 && r > 45 {
            if x < minX { minX = x }
            if x > maxX { maxX = x }
            if y < minY { minY = y }
            if y > maxY { maxY = y }
        }
    }
}
let sealCX = Double(minX + maxX) / 2.0
let sealCY = Double(minY + maxY) / 2.0
let sealSpan = Double(max(maxX - minX, maxY - minY))

func buildSealMask(width: Int, height: Int, rgba: [UInt8], cx: Double, cy: Double, radius: Double) -> CGImage {
    var mask = [UInt8](repeating: 0, count: width * height)
    for y in 0..<height {
        let dy = Double(y) - cy
        let row = y * width
        for x in 0..<width {
            let dx = Double(x) - cx
            let dist = sqrt(dx * dx + dy * dy)
            let i = (row + x) * 4
            let r = Double(rgba[i]), g = Double(rgba[i+1]), b = Double(rgba[i+2])
            let redness = r - max(g, b)
            var v: Double = 0
            if dist < radius * 0.72 {
                v = 1.0
            } else if dist < radius * 1.12 {
                v = min(max((redness - 8.0) / 18.0, 0.0), 1.0)
                if redness > 4.0 && r > 22 && dist < radius * 0.96 {
                    v = max(v, min(max((redness - 4.0) / 14.0, 0.0), 1.0))
                }
            }
            mask[row + x] = UInt8(min(max(v * 255.0, 0.0), 255.0))
        }
    }

    let grayCS = CGColorSpaceCreateDeviceGray()
    let provider = CGDataProvider(data: Data(mask) as CFData)!
    let rawMask = CGImage(
        width: width, height: height,
        bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: width,
        space: grayCS, bitmapInfo: CGBitmapInfo(rawValue: 0),
        provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent
    )!

    let ci = CIImage(cgImage: rawMask)
        .clampedToExtent()
        .applyingFilter("CIMorphologyMaximum", parameters: ["inputRadius": 5.0])
        .applyingFilter("CIMorphologyMinimum", parameters: ["inputRadius": 5.0])
        .applyingFilter("CIGaussianBlur", parameters: ["inputRadius": 7.0])
        .cropped(to: CGRect(x: 0, y: 0, width: width, height: height))

    return ciCtx.createCGImage(ci, from: CGRect(x: 0, y: 0, width: width, height: height))!
}

let fullSealMask = buildSealMask(width: srcW, height: srcH, rgba: srcRGBA, cx: sealCX, cy: sealCY, radius: sealSpan * 0.5)

func cropSquare(_ img: CGImage, centerX: Double, centerY: Double, cropSize: Double, outSize: Int) -> CGImage {
    let left = max(0.0, min(Double(img.width) - cropSize, centerX - cropSize / 2.0))
    let top = max(0.0, min(Double(img.height) - cropSize, centerY - cropSize / 2.0))
    let cropRect = CGRect(x: left.rounded(), y: top.rounded(), width: cropSize.rounded(), height: cropSize.rounded())
    guard let cropped = img.cropping(to: cropRect) else { fatalError("Crop failed: \(cropRect)") }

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

func renderFullBleedPlate(size: Int = 1024, cropSize: Double, style: IconStyle) -> CGImage {
    let baseImg = cropSquare(rawCG, centerX: sealCX, centerY: sealCY, cropSize: cropSize, outSize: size)
    let maskImg = cropSquare(fullSealMask, centerX: sealCX, centerY: sealCY, cropSize: cropSize, outSize: size)

    let maskCI = CIImage(cgImage: maskImg)
    let softDropCI = maskCI
        .transformed(by: CGAffineTransform(translationX: Double(size) * 0.018, y: -Double(size) * 0.024))
        .clampedToExtent()
        .applyingFilter("CIGaussianBlur", parameters: ["inputRadius": Double(size) * 0.036])
        .cropped(to: CGRect(x: 0, y: 0, width: size, height: size))
    let softDropCG = ciCtx.createCGImage(softDropCI, from: CGRect(x: 0, y: 0, width: size, height: size))!

    let ambientHaloCI = maskCI
        .clampedToExtent()
        .applyingFilter("CIGaussianBlur", parameters: ["inputRadius": Double(size) * 0.065])
        .cropped(to: CGRect(x: 0, y: 0, width: size, height: size))
    let ambientHaloCG = ciCtx.createCGImage(ambientHaloCI, from: CGRect(x: 0, y: 0, width: size, height: size))!

    let baseBuf = extractRGBA(baseImg)
    let maskBuf = extractRGBA(maskImg)
    let dropBuf = extractRGBA(softDropCG)
    let haloBuf = extractRGBA(ambientHaloCG)

    var out = [UInt8](repeating: 255, count: size * size * 4)
    let half = Double(size) / 2.0

    for y in 0..<size {
        let ny = (Double(y) - half) / half
        let row = y * size
        for x in 0..<size {
            let nx = (Double(x) - half) / half
            let idx = (row + x) * 4

            var r = Double(baseBuf[idx]) / 255.0
            var g = Double(baseBuf[idx+1]) / 255.0
            var b = Double(baseBuf[idx+2]) / 255.0

            let sealM = Double(maskBuf[idx]) / 255.0
            let bgM = 1.0 - sealM
            let dropS = Double(dropBuf[idx]) / 255.0
            let haloS = Double(haloBuf[idx]) / 255.0

            let dist = sqrt(nx * nx + ny * ny)
            let diag = (nx + ny) * 0.5

            switch style {
            case .iosDefault, .desktopLight:
                let cornerVig = pow(min(max((dist - 0.52) / 0.85, 0.0), 1.0), 1.45)
                let edgeVig = pow(min(max((max(abs(nx), abs(ny)) - 0.68) / 0.32, 0.0), 1.0), 1.6)
                let vigStrength = (style == .desktopLight) ? 0.66 : 0.62
                let dirShade = max(0.0, diag + 0.20) * 0.24
                let castShadow = dropS * 0.58 + haloS * 0.22

                let bgDarken = (1.0 - vigStrength * cornerVig)
                    * (1.0 - 0.26 * edgeVig)
                    * (1.0 - dirShade)
                    * (1.0 - castShadow)

                var br = r * bgDarken * 0.84
                var bg = g * bgDarken * 0.85
                var bb = b * bgDarken * 0.89

                let rimBounce = haloS * (1.0 - cornerVig) * 0.045
                br += rimBounce * 0.90
                bg += rimBounce * 0.16
                bb += rimBounce * 0.14

                let sContrast = (style == .desktopLight) ? 1.08 : 1.06
                var sr = (r - 0.22) * sContrast + 0.225
                var sg = (g - 0.10) * (sContrast * 0.98) + 0.095
                var sb = (b - 0.10) * (sContrast * 0.98) + 0.095
                let lum = 0.299 * r + 0.587 * g + 0.114 * b
                if lum > 0.22 {
                    let lift = (lum - 0.22) * 0.14
                    sr += lift * 1.08
                    sg += lift * 0.88
                    sb += lift * 0.85
                }

                r = sr * sealM + br * bgM
                g = sg * sealM + bg * bgM
                b = sb * sealM + bb * bgM

            case .iosDark:
                let cornerVig = pow(min(max((dist - 0.48) / 0.82, 0.0), 1.0), 1.35)
                let edgeVig = pow(min(max((max(abs(nx), abs(ny)) - 0.64) / 0.36, 0.0), 1.0), 1.5)
                let dirShade = max(0.0, diag + 0.25) * 0.28
                let castShadow = dropS * 0.68 + haloS * 0.26

                let bgDarken = (1.0 - 0.78 * cornerVig)
                    * (1.0 - 0.35 * edgeVig)
                    * (1.0 - dirShade)
                    * (1.0 - castShadow)

                var br = r * bgDarken * 0.58
                var bg = g * bgDarken * 0.59
                var bb = b * bgDarken * 0.63

                let rimGlow = haloS * (1.0 - cornerVig) * 0.065
                br += rimGlow * 0.95
                bg += rimGlow * 0.16
                bb += rimGlow * 0.14

                var sr = (r - 0.20) * 1.13 + 0.215
                var sg = (g - 0.09) * 1.09 + 0.088
                var sb = (b - 0.09) * 1.09 + 0.088
                let lum = 0.299 * r + 0.587 * g + 0.114 * b
                if lum > 0.20 {
                    let lift = (lum - 0.20) * 0.20
                    sr += lift * 1.12
                    sg += lift * 0.88
                    sb += lift * 0.84
                }

                r = sr * sealM + br * bgM
                g = sg * sealM + bg * bgM
                b = sb * sealM + bb * bgM

            case .iosTinted:
                let cornerVig = pow(min(max((dist - 0.45) / 0.85, 0.0), 1.0), 1.3)
                let castShadow = dropS * 0.72 + haloS * 0.28
                let bgLum = (0.299 * r + 0.587 * g + 0.114 * b) * (1.0 - 0.76 * cornerVig) * (1.0 - castShadow) * 0.34

                let relief = 0.72 * r + 0.20 * g + 0.08 * b
                let norm = min(max((relief - 0.06) / 0.52, 0.0), 1.0)
                let sculpted = pow(norm, 0.90) * 0.88 + 0.08
                let tightSeal = pow(sealM, 1.45)

                let v = sculpted * tightSeal + bgLum * (1.0 - tightSeal)
                r = v; g = v; b = v
            }

            out[idx]   = UInt8(min(max(r * 255.0, 0.0), 255.0).rounded())
            out[idx+1] = UInt8(min(max(g * 255.0, 0.0), 255.0).rounded())
            out[idx+2] = UInt8(min(max(b * 255.0, 0.0), 255.0).rounded())
            out[idx+3] = 255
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
            CGColor(colorSpace: sRGB, components: [1, 1, 1, 0.07])!,
            CGColor(colorSpace: sRGB, components: [1, 1, 1, 0.0])!,
            CGColor(colorSpace: sRGB, components: [0, 0, 0, 0.0])!,
            CGColor(colorSpace: sRGB, components: [0, 0, 0, 0.22])!
        ] as CFArray,
        locations: [0.0, 0.14, 0.78, 1.0]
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
            CGColor(colorSpace: sRGB, components: [1.0, 0.96, 0.92, 0.26])!,
            CGColor(colorSpace: sRGB, components: [1.0, 0.96, 0.92, 0.09])!,
            CGColor(colorSpace: sRGB, components: [1.0, 0.96, 0.92, 0.04])!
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
try writePNG(renderFullBleedPlate(size: 1024, cropSize: 1580, style: .iosDefault), to: iosIconDir.appendingPathComponent("AppIcon.png"), opaque: true)
try writePNG(renderFullBleedPlate(size: 1024, cropSize: 1580, style: .iosDark),    to: iosIconDir.appendingPathComponent("AppIcon-Dark.png"), opaque: true)
try writePNG(renderFullBleedPlate(size: 1024, cropSize: 1580, style: .iosTinted),  to: iosIconDir.appendingPathComponent("AppIcon-Tinted.png"), opaque: true)
print("Generated iOS AppIcon set in \(iosIconDir.path)")

if !iosOnly {
    try FileManager.default.createDirectory(at: desktopBuildDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: desktopBrandDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: sharedBrandDir, withIntermediateDirectories: true)

    // 2) macOS 连续圆角方砖 PNG + 10 规格 .icns
    let macPlate = renderFullBleedPlate(size: 1024, cropSize: 1560, style: .desktopLight)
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
    let winPlateLarge = renderFullBleedPlate(size: 1024, cropSize: 1520, style: .desktopLight)
    let winIconLarge = renderSquircleIcon(
        plate: winPlateLarge,
        canvasSize: 1024,
        insetRatio: 44.0 / 1024.0,
        shadowOffsetY: 0.011,
        shadowBlur: 0.019,
        shadowAlpha: 0.42
    )
    let winPlateSmall = renderFullBleedPlate(size: 1024, cropSize: 1460, style: .desktopLight)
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
