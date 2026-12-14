#!/usr/bin/env swift
// 生成 Pot iOS 应用图标（1024×1024 无透明通道 RGB PNG，支持默认 / 深色 / 色调三套 iOS 18+ 外观）。
// 图形来源：开源图标库 Phosphor Icons（MIT License）`flask-duotone.svg`（https://phosphoricons.com）。
// 配色对齐 Pot 视觉规范（Palette.bgDeep #15110B、surface #241E16、gold #C6AD78 / #FFE6A0）。
// 用法：swift ios/scripts/gen-app-icon.swift [输出目录，默认 ios/Sources/Assets.xcassets/AppIcon.appiconset]
// author: wangjie
import Cocoa
import CoreGraphics

let defaultOut = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .deletingLastPathComponent()
    .appendingPathComponent("Sources/Assets.xcassets/AppIcon.appiconset")
    .path
let outDir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : defaultOut
try FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)

// Phosphor Icons (MIT License) — assets/duotone/flask-duotone.svg (256x256 viewBox)
let liquidPath = "M208,216H48a8,8,0,0,1-6.86-12.12l30.48-50.8h0c13.23-2.48,32-1.41,56.37,10.92,32.25,16.33,54.75,12.91,67.5,7.65h0l19.34,32.23A8,8,0,0,1,208,216Z"
let outlinePath = "M221.69,199.77,160,96.92V40h8a8,8,0,0,0,0-16H88a8,8,0,0,0,0,16h8V96.92L34.31,199.77A16,16,0,0,0,48,224H208a16,16,0,0,0,13.72-24.23ZM110.86,103.25A7.93,7.93,0,0,0,112,99.14V40h32V99.14a7.93,7.93,0,0,0,1.14,4.11L183.36,167c-12,2.37-29.07,1.37-51.75-10.11-15.91-8.05-31.05-12.32-45.22-12.81ZM48,208l28.54-47.58c14.25-1.73,30.31,1.85,47.82,10.72,19,9.61,35,12.88,48,12.88a69.89,69.89,0,0,0,19.55-2.7L208,208Z"

struct Theme {
    let filename: String
    let bgTop: String
    let bgBot: String
    let glowColor: String
    let glowOpacity: String
    let liquidTop: String
    let liquidBot: String
    let liquidOpacity: String
    let strokeTop: String
    let strokeMid: String
    let strokeBot: String
}

let themes: [Theme] = [
    Theme(
        filename: "AppIcon.png",
        bgTop: "#241E16", bgBot: "#120E09",
        glowColor: "#D4B26A", glowOpacity: "0.18",
        liquidTop: "#F5C663", liquidBot: "#C6862C", liquidOpacity: "0.42",
        strokeTop: "#FDEEC4", strokeMid: "#D4B97E", strokeBot: "#A68649"
    ),
    Theme(
        filename: "AppIcon-Dark.png",
        bgTop: "#18140F", bgBot: "#090705",
        glowColor: "#E8C77C", glowOpacity: "0.20",
        liquidTop: "#FBD070", liquidBot: "#D29234", liquidOpacity: "0.46",
        strokeTop: "#FFF5D6", strokeMid: "#E2C78C", strokeBot: "#B49354"
    ),
    Theme(
        filename: "AppIcon-Tinted.png",
        bgTop: "#222222", bgBot: "#101010",
        glowColor: "#FFFFFF", glowOpacity: "0.10",
        liquidTop: "#FFFFFF", liquidBot: "#CFCFCF", liquidOpacity: "0.30",
        strokeTop: "#FFFFFF", strokeMid: "#DFDFDF", strokeBot: "#B5B5B5"
    )
]

func svgContent(for t: Theme) -> String {
    """
    <svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
      <defs>
        <linearGradient id="bg" x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stop-color="\(t.bgTop)"/>
          <stop offset="100%" stop-color="\(t.bgBot)"/>
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="56%" r="48%">
          <stop offset="0%" stop-color="\(t.glowColor)" stop-opacity="\(t.glowOpacity)"/>
          <stop offset="100%" stop-color="\(t.glowColor)" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="liq" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="\(t.liquidTop)"/>
          <stop offset="100%" stop-color="\(t.liquidBot)"/>
        </linearGradient>
        <linearGradient id="fg" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stop-color="\(t.strokeTop)"/>
          <stop offset="52%" stop-color="\(t.strokeMid)"/>
          <stop offset="100%" stop-color="\(t.strokeBot)"/>
        </linearGradient>
        <filter id="shadow" x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000000" flood-opacity="0.45"/>
        </filter>
      </defs>
      <rect width="1024" height="1024" fill="url(#bg)"/>
      <rect width="1024" height="1024" fill="url(#glow)"/>
      <g transform="translate(192, 186) scale(2.5)" filter="url(#shadow)">
        <path d="\(liquidPath)" fill="url(#liq)" opacity="\(t.liquidOpacity)"/>
        <path d="\(outlinePath)" fill="url(#fg)"/>
      </g>
    </svg>
    """
}

let tmpDir = FileManager.default.temporaryDirectory.appendingPathComponent("pot-icon-\(UUID().uuidString)")
try FileManager.default.createDirectory(at: tmpDir, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: tmpDir) }

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

for t in themes {
    let svgURL = tmpDir.appendingPathComponent(t.filename + ".svg")
    try svgContent(for: t).write(to: svgURL, atomically: true, encoding: .utf8)

    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: "/usr/bin/qlmanage")
    proc.arguments = ["-t", "-s", "1024", "-o", tmpDir.path, svgURL.path]
    proc.standardOutput = Pipe()
    proc.standardError = Pipe()
    try proc.run()
    proc.waitUntilExit()
    guard proc.terminationStatus == 0 else { fatalError("qlmanage failed for \(t.filename)") }

    let renderedURL = tmpDir.appendingPathComponent(svgURL.lastPathComponent + ".png")
    guard let nsImg = NSImage(contentsOf: renderedURL),
          let cg = nsImg.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        fatalError("Failed to load rasterized PNG for \(t.filename)")
    }

    // 重绘到无透明通道 8-bit sRGB PNG（App Store 要求 AppIcon 不可带 alpha）
    guard let ctx = CGContext(
        data: nil, width: 1024, height: 1024,
        bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    ) else { fatalError("Failed to create CGContext") }
    ctx.interpolationQuality = .high
    ctx.draw(cg, in: CGRect(x: 0, y: 0, width: 1024, height: 1024))

    guard let flat = ctx.makeImage(),
          let png = NSBitmapImageRep(cgImage: flat).representation(using: .png, properties: [:]) else {
        fatalError("Failed to encode opaque PNG for \(t.filename)")
    }
    try png.write(to: URL(fileURLWithPath: "\(outDir)/\(t.filename)"))
}

print("Generated Phosphor Icons (MIT) AppIcon set in \(outDir)")
