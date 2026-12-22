#!/usr/bin/env swift
// 从源图生成 Pot 全平台应用图标（保留「暗铁盒 + 四角鎏金护角盛装神圣石」原初视觉）：
// - iOS（默认 / 深色 / 色调 1024×1024 无透明通道 sRGB PNG，沿 Apple 连续圆角贴合暗铁盒框与四角金护角）
// - Desktop macOS（Apple 连续圆角盒框 + 外阴影 1024×1024 PNG & 10 规格 .icns）
// - Desktop Windows（保留完整方盒与四角鎏金护角，7 规格 16~256px .ico，256px 采用标准 PNG-in-ICO）
// 用法：swift ios/scripts/gen-app-icon.swift <源图路径> [--ios-only] [--zoom <倍率>] [--no-box-frame]
// author: wangjie
import Cocoa
import CoreGraphics
import CoreImage
import QuartzCore

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: swift ios/scripts/gen-app-icon.swift <source-image> [--ios-only] [--zoom <factor>] [--no-box-frame]\n", stderr)
    exit(1)
}

let srcPath = args[1]
let iosOnly = args.contains("--ios-only")
let noBoxFrame = args.contains("--no-box-frame")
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

func smoothstep(_ edge0: Double, _ edge1: Double, _ x: Double) -> Double {
    let t = clamp01((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)
}

func sampleBilinear(_ buf: [UInt8], w: Int, h: Int, x: Double, y: Double) -> (Double, Double, Double) {
    let cx = min(max(x, 0.0), Double(w - 1))
    let cy = min(max(y, 0.0), Double(h - 1))
    let x0 = Int(floor(cx))
    let y0 = Int(floor(cy))
    let x1 = min(x0 + 1, w - 1)
    let y1 = min(y0 + 1, h - 1)
    let fx = cx - Double(x0)
    let fy = cy - Double(y0)

    func at(_ ix: Int, _ iy: Int) -> (Double, Double, Double) {
        let i = (iy * w + ix) * 4
        return (Double(buf[i]) / 255.0, Double(buf[i + 1]) / 255.0, Double(buf[i + 2]) / 255.0)
    }
    let c00 = at(x0, y0), c10 = at(x1, y0), c01 = at(x0, y1), c11 = at(x1, y1)
    let w00 = (1 - fx) * (1 - fy)
    let w10 = fx * (1 - fy)
    let w01 = (1 - fx) * fy
    let w11 = fx * fy
    return (
        c00.0 * w00 + c10.0 * w10 + c01.0 * w01 + c11.0 * w11,
        c00.1 * w00 + c10.1 * w10 + c01.1 * w01 + c11.1 * w11,
        c00.2 * w00 + c10.2 * w10 + c01.2 * w01 + c11.2 * w11
    )
}

/// 将方形原图的暗铁盒框 + 四角鎏金护角沿 Apple 连续圆角（squircle）外轮廓无缝保真形变：
/// - 盒框区域（外缘向内约 5.2%）按极角连续采样原图真实锻铁纹理与四角金护角，不裁断任何一角；
/// - 盒内区域（神圣石群像与深红丝绒底）等比嵌入圆角盒腔，保留立体凹陷内阴影；
/// - 连续圆角外侧（仅 iOS 全出血底图需要）沿法线向外延展铁/金外缘色，避免系统裁切时漏缝。
func renderSquircleBoxPlate(size: Int = 1024, cornerRatio: Double = 0.225) -> CGImage {
    let srcPlate = cropCenterSquare(rawCG, zoom: 1.0, outSize: size)
    let srcBuf = extractRGBA(srcPlate)

    // 用 CALayer continuous 轮廓生成精确距离场（正值在圆角内，负值在圆角外），保证与 Apple 遮罩 100% 贴合
    let maskImg = makeAppleContinuousMask(
        canvasSize: size,
        tileRect: CGRect(x: 0, y: 0, width: size, height: size),
        cornerRatio: CGFloat(cornerRatio)
    )
    let maskBuf = extractRGBA(maskImg)

    // 计算精确边界点集（仅遍历 0 < alpha < 255 的过渡带像素，或使用快速两遍距离变换）
    // Apple 连续圆角非常接近超椭圆 + 圆角矩形：我们直接用 Chamfer/Felzenszwalb 精确 2D 欧氏距离变换 (O(N))
    let inf = 1e12
    func edt1d(_ f: [Double], n: Int) -> [Double] {
        var v = [Int](repeating: 0, count: n)
        var z = [Double](repeating: 0, count: n + 1)
        var k = 0
        v[0] = 0
        z[0] = -inf
        z[1] = inf
        for q in 1..<n {
            var s = ((f[q] + Double(q * q)) - (f[v[k]] + Double(v[k] * v[k]))) / Double(2 * q - 2 * v[k])
            while s <= z[k] {
                k -= 1
                s = ((f[q] + Double(q * q)) - (f[v[k]] + Double(v[k] * v[k]))) / Double(2 * q - 2 * v[k])
            }
            k += 1
            v[k] = q
            z[k] = s
            z[k + 1] = inf
        }
        var d = [Double](repeating: 0, count: n)
        k = 0
        for q in 0..<n {
            while z[k + 1] < Double(q) { k += 1 }
            let dq = Double(q - v[k])
            d[q] = dq * dq + f[v[k]]
        }
        return d
    }

    func computeDistToZero(_ isInside: [Bool]) -> [Double] {
        var grid = [Double](repeating: 0, count: size * size)
        for i in 0..<(size * size) {
            grid[i] = isInside[i] ? inf : 0.0
        }
        // 列扫描
        var col = [Double](repeating: 0, count: size)
        for x in 0..<size {
            for y in 0..<size { col[y] = grid[y * size + x] }
            let res = edt1d(col, n: size)
            for y in 0..<size { grid[y * size + x] = res[y] }
        }
        // 行扫描
        var row = [Double](repeating: 0, count: size)
        for y in 0..<size {
            let base = y * size
            for x in 0..<size { row[x] = grid[base + x] }
            let res = edt1d(row, n: size)
            for x in 0..<size { grid[base + x] = sqrt(res[x]) }
        }
        return grid
    }

    var insideMask = [Bool](repeating: false, count: size * size)
    for y in 0..<size {
        for x in 0..<size {
            let a = maskBuf[(y * size + x) * 4 + 3]
            // 把最外圈 1px 视为边界外侧，使 0 距离落在真实连续圆角边缘
            insideMask[y * size + x] = (a >= 128) && (x > 0 && x < size - 1 && y > 0 && y < size - 1)
        }
    }
    let distInside = computeDistToZero(insideMask)
    let outsideMask = insideMask.map { !$0 }
    let distOutside = computeDistToZero(outsideMask)

    // 原图几何比例（1254px 实测：外铁框宽约 55px ≈ 4.4%，四角金护角沿边长约 126px ≈ 10.0%）
    let S = Double(size)
    let half = S / 2.0
    let srcFrameW = S * 0.0445       // 原图外框厚度（~45.5px @ 1024）
    let dstFrameW = S * 0.0520       // 目标连续圆角框厚度（稍加厚至 ~53px，在手机桌面与 Dock 清晰可辨）
    let innerShadowW = S * 0.022     // 盒腔内壁凹陷投影宽度

    var out = [UInt8](repeating: 255, count: size * size * 4)

    for y in 0..<size {
        let dy = (Double(y) + 0.5) - half
        let rowOff = y * size
        for x in 0..<size {
            let dx = (Double(x) + 0.5) - half
            let idx = rowOff + x
            let signedD = insideMask[idx] ? distInside[idx] : -distOutside[idx]

            // 计算当前点到中心射线与方形原图外缘交点的位置，用于采样原图对应方位的真实铁/金框纹理：
            // 关键：在圆角拐角区域，射线角度 θ 自然扫过 45° 对角线，直接命中原图四角鎏金护角！
            let maxAbs = max(abs(dx), abs(dy), 1e-6)
            // 沿中心→当前点射线落在原图外边（radius = half）的归一化坐标
            let sqEdgeX = dx / maxAbs
            let sqEdgeY = dy / maxAbs

            // 略微扩宽四角金护角在圆角弧线上的弧度覆盖（让 4 个金护角饱满包覆整个圆角弧）
            let ax = abs(sqEdgeX)
            let ay = abs(sqEdgeY)
            let minAxis = min(ax, ay) // 0 = 正四边中点，1 = 45° 精确角点
            // 原图金护角约占 minAxis ∈ [0.80, 1.00]；把圆角区 minAxis ∈ [0.60, 1.00] 柔和映射到原图金护角区间
            let warpedMin: Double
            if minAxis > 0.55 {
                let t = (minAxis - 0.55) / 0.45
                warpedMin = 0.72 + pow(t, 0.78) * 0.28
            } else {
                warpedMin = minAxis * (0.72 / 0.55)
            }
            let mappedEdgeX = (ax >= ay) ? (dx >= 0 ? 1.0 : -1.0) : ((dx >= 0 ? 1.0 : -1.0) * warpedMin)
            let mappedEdgeY = (ay > ax)  ? (dy >= 0 ? 1.0 : -1.0) : ((dy >= 0 ? 1.0 : -1.0) * warpedMin)

            // 1) 框体颜色（沿法线深度 u ∈ [0, 1] 采样原图对应位置的外框横截面）
            let uFrame = clamp01(signedD / dstFrameW)
            let srcDepth = uFrame * srcFrameW
            // 从原图对应外边向内退 srcDepth（角点处向内按 (sx, sy) 等距退回，保持铆钉与金角内弧完整）
            let srcFx = half + mappedEdgeX * (half - srcDepth)
            let srcFy = half + mappedEdgeY * (half - srcDepth)
            let frameCol = sampleBilinear(srcBuf, w: size, h: size, x: srcFx, y: srcFy)

            // 2) 盒内神圣石主体（从原图内腔 [srcFrameW, S - srcFrameW] 映射到圆角内腔，保持居中饱满）
            let innerSpanSrc = S - srcFrameW * 2.0
            let innerSpanDst = S - dstFrameW * 2.0
            let inX = half + dx * (innerSpanSrc / innerSpanDst)
            let inY = half + dy * (innerSpanSrc / innerSpanDst)
            var innerCol = sampleBilinear(srcBuf, w: size, h: size, x: inX, y: inY)

            // 盒腔内壁立体凹陷阴影（紧贴铁框内侧，让神圣石有「沉在盒子里」的纵深感）
            if signedD >= dstFrameW && signedD < dstFrameW + innerShadowW {
                let st = clamp01((signedD - dstFrameW) / innerShadowW)
                let shade = 0.34 + 0.66 * smoothstep(0.0, 1.0, st)
                innerCol = (innerCol.0 * shade, innerCol.1 * shade, innerCol.2 * shade)
            }

            // 3) 框与内腔的平滑融合（2.5px 抗锯齿接缝 + 微弱内棱高光）
            let blend = smoothstep(dstFrameW - 1.5, dstFrameW + 1.5, signedD)
            var r = frameCol.0 * (1.0 - blend) + innerCol.0 * blend
            var g = frameCol.1 * (1.0 - blend) + innerCol.1 * blend
            var b = frameCol.2 * (1.0 - blend) + innerCol.2 * blend

            // 外缘轻微斜角提亮（顶/左上微亮，底/右下微压），增强铁盒金属厚度感
            if signedD >= 0 && signedD < dstFrameW {
                let rimBevel = exp(-pow((signedD - 3.5) / 2.6, 2.0))
                let lightDir = (-dx * 0.45 - dy * 0.85) / S
                let boost = rimBevel * (0.06 + 0.08 * lightDir)
                r += boost
                g += boost * 0.94
                b += boost * 0.82
            }

            let o = idx * 4
            out[o]     = UInt8((clamp01(r) * 255.0).rounded())
            out[o + 1] = UInt8((clamp01(g) * 255.0).rounded())
            out[o + 2] = UInt8((clamp01(b) * 255.0).rounded())
            out[o + 3] = 255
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

func applyIconStyle(_ baseImg: CGImage, style: IconStyle) -> CGImage {
    let size = baseImg.width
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
                // 深色主屏：轻压暗部绒底，同时保留四角金护角与中央神圣石古铜高光
                let cornerVig = pow(clamp01((dist - 0.72) / 0.70), 1.6)
                let vig = 1.0 - 0.14 * cornerVig

                r = pow(r, 1.10) * vig
                g = pow(g, 1.12) * vig
                b = pow(b, 1.14) * vig

                let lum = 0.299 * r + 0.587 * g + 0.114 * b
                if lum > 0.26 {
                    let lift = (lum - 0.26) * 0.16
                    r += lift * 1.06
                    g += lift * 0.98
                    b += lift * 0.84
                }

            case .iosTinted:
                // 色调模式：单色高对比浮雕灰度图，保留金护角轮廓并突出中央浮雕
                let rawLum = 0.36 * r + 0.52 * g + 0.12 * b
                let shadowCrush = clamp01((rawLum - 0.05) / 0.89)
                let sculpted = pow(shadowCrush, 0.95)
                let frameFade = 1.0 - 0.16 * pow(clamp01((edgeDist - 0.88) / 0.12), 1.4)
                let v = clamp01(sculpted * frameFade)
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

func renderFullBleedPlate(size: Int = 1024, zoom: Double = 1.0, style: IconStyle, squircleBox: Bool = false) -> CGImage {
    let baseImg: CGImage
    if squircleBox && !noBoxFrame && zoom <= 1.001 {
        baseImg = renderSquircleBoxPlate(size: size)
    } else {
        baseImg = cropCenterSquare(rawCG, zoom: zoom, outSize: size)
    }
    return applyIconStyle(baseImg, style: style)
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
    cornerRatio: CGFloat = 0.225,
    shadowOffsetY: CGFloat,
    shadowBlur: CGFloat,
    shadowAlpha: CGFloat
) -> CGImage {
    let S = CGFloat(canvasSize)
    let inset = (S * insetRatio).rounded()
    let tileRect = CGRect(x: inset, y: inset, width: S - inset * 2, height: S - inset * 2)
    let fullRect = CGRect(x: 0, y: 0, width: S, height: S)

    let outerMask = makeAppleContinuousMask(canvasSize: canvasSize, tileRect: tileRect, cornerRatio: cornerRatio)
    let borderW = max(1.5, S * 0.0022)
    let innerMask = makeAppleContinuousMask(
        canvasSize: canvasSize,
        tileRect: tileRect.insetBy(dx: borderW, dy: borderW),
        cornerRatio: cornerRatio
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
            CGColor(colorSpace: sRGB, components: [1, 1, 1, 0.05])!,
            CGColor(colorSpace: sRGB, components: [1, 1, 1, 0.0])!,
            CGColor(colorSpace: sRGB, components: [0, 0, 0, 0.0])!,
            CGColor(colorSpace: sRGB, components: [0, 0, 0, 0.14])!
        ] as CFArray,
        locations: [0.0, 0.12, 0.84, 1.0]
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
            CGColor(colorSpace: sRGB, components: [1.0, 0.94, 0.82, 0.22])!,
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

func encodePNGData(_ img: CGImage, opaque: Bool) -> Data {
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
        fatalError("PNG encode failed")
    }
    return rep
}

func writePNG(_ img: CGImage, to url: URL, opaque: Bool) throws {
    try encodePNGData(img, opaque: opaque).write(to: url)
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
        // 256px 帧采用 Windows Vista–11 原生 PNG-in-ICO 编码：体积更小，且每次图稿变更必然刷新文件长度，减少 Explorer 图标缓存命中旧图
        if sz >= 256 {
            payloads.append(encodePNGData(img, opaque: false))
            continue
        }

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

// 1) iOS 三套 1024×1024 无透明通道 sRGB PNG（沿连续圆角贴合铁盒外框与四角金护角）
try FileManager.default.createDirectory(at: iosIconDir, withIntermediateDirectories: true)
let appleBoxPlate = renderFullBleedPlate(size: 1024, zoom: zoomFactor, style: .iosDefault, squircleBox: true)
try writePNG(appleBoxPlate, to: iosIconDir.appendingPathComponent("AppIcon.png"), opaque: true)
try writePNG(applyIconStyle(appleBoxPlate, style: .iosDark), to: iosIconDir.appendingPathComponent("AppIcon-Dark.png"), opaque: true)
try writePNG(applyIconStyle(appleBoxPlate, style: .iosTinted), to: iosIconDir.appendingPathComponent("AppIcon-Tinted.png"), opaque: true)
print("Generated iOS AppIcon set in \(iosIconDir.path)")

if !iosOnly {
    try FileManager.default.createDirectory(at: desktopBuildDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: desktopBrandDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: sharedBrandDir, withIntermediateDirectories: true)

    // 2) macOS 连续圆角铁盒方砖 PNG + 10 规格 .icns
    let macIcon1024 = renderSquircleIcon(
        plate: appleBoxPlate,
        canvasSize: 1024,
        insetRatio: 100.0 / 1024.0,
        cornerRatio: 0.225,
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

    // 3) Windows 7 规格 .ico：完整保留方形暗铁盒与全部四角鎏金护角（微圆角 0.032 避免锯齿，绝不切掉金角）
    let winPlate = renderFullBleedPlate(size: 1024, zoom: zoomFactor, style: .desktopLight, squircleBox: false)
    let winCorner: CGFloat = noBoxFrame ? 0.225 : 0.032
    let winIconLarge = renderSquircleIcon(
        plate: winPlate,
        canvasSize: 1024,
        insetRatio: noBoxFrame ? (44.0 / 1024.0) : (24.0 / 1024.0),
        cornerRatio: winCorner,
        shadowOffsetY: 0.010,
        shadowBlur: 0.016,
        shadowAlpha: 0.40
    )
    let winIconSmall = renderSquircleIcon(
        plate: winPlate,
        canvasSize: 1024,
        insetRatio: noBoxFrame ? (26.0 / 1024.0) : (10.0 / 1024.0),
        cornerRatio: winCorner,
        shadowOffsetY: 0.006,
        shadowBlur: 0.010,
        shadowAlpha: 0.34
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
