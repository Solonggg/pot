#!/usr/bin/env node
/**
 * 生成 PoE2 未探索小地图「解析矢量徽标 + BC3 Alpha 真欧氏 SDF 文字」贴图（desktop/resources/qol/minimap-stamps/）。
 *
 * 架构设计：
 *   - 徽标外框、内部几何图形（出口门箭 / 永久奖励四角星 / 首领准星 / 传送点菱形）、圆角文字胶囊、
 *     1px 暗黑外描边与柔阴影均在 `shaders/minimap_pixel.hlsl` (`RenderTiles`) 中按 4K 屏幕像素解析求值，
 *     不再把边框与几何图形光栅化进低分辨率 BC3 块；
 *   - 本管线仅将 17 类地标文字（`tw` / `cn` / `en`）以 8× 超采样 CoreText 渲染，
 *     经 O(N) Felzenszwalb–Huttenlocher 精确二维欧氏距离场（EDT，spread = 2.0 atlas texels）
 *     量化为 8-bit SDF 写入 PNG Alpha 通道（`0..248`，精确字形边 = `124`），RGB 填纯白便于肉眼预览；
 *   - 运行时 `mtp-atlas.ts` 将每块 4×4 BC3 块的 RGB 锁死为 160 码纯霓虹 RGB565 元数据头
 *     （编码 role + 16×20 对齐中心坐标），并将本 PNG 的 Alpha 通道直写进 BC3 独立 8 级 Alpha 通道。
 *
 * 尺寸约定（全部 4px 块对齐，且半宽/半高均整除 4，确保 100% 适配全部 ≥120×96 目标瓦片且零跨块裁切）：
 *   - exit / boss : 80×72  （胶囊 67×24，文字中心 dy = +17.0）
 *   - waypoint    : 88×72  （胶囊 77×24，文字中心 dy = +17.0）
 *   - reward      : 104×72 （胶囊 93×24，文字中心 dy = +17.0）
 *
 * 渲染后端：macOS CoreGraphics + CoreText + ImageIO（Swift），零第三方依赖。
 * author: wangjie
 */
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT_ROOT = resolve(__dirname, '../../resources/qol/minimap-stamps')

/** 与 `mtp-atlas.ts` 及 `transforms.ts` 严格共享的画布/胶囊几何常数（单位：atlas texels）。 */
const ROLE_GEOM = {
  exit: { width: 80, height: 72, pillHalfW: 33.5, textCenterDy: 17.0 },
  boss: { width: 80, height: 72, pillHalfW: 33.5, textCenterDy: 17.0 },
  waypoint: { width: 88, height: 72, pillHalfW: 38.5, textCenterDy: 17.0 },
  reward: { width: 104, height: 72, pillHalfW: 46.5, textCenterDy: 17.0 }
}

/** 全部 17 类未探索小地图地标文案（与 `minimap-tiles.ts` `MinimapStampKey` 一一对应）。 */
const STAMPS = [
  { key: 'exit', role: 'exit', tw: '出口', cn: '出口', en: 'EXIT' },
  { key: 'boss', role: 'boss', tw: '首領', cn: '首领', en: 'BOSS' },
  { key: 'waypoint', role: 'waypoint', tw: '傳送點', cn: '传送点', en: 'WP' },
  { key: 'passive2', role: 'reward', tw: '+2天賦', cn: '+2天赋', en: '+2 PTS' },
  { key: 'spirit30', role: 'reward', tw: '+30精魂', cn: '+30精魂', en: '+30 SPR' },
  { key: 'spirit40', role: 'reward', tw: '+40精魂', cn: '+40精魂', en: '+40 SPR' },
  { key: 'cold10', role: 'reward', tw: '+10%冰抗', cn: '+10%冰抗', en: '+10% COLD' },
  { key: 'light10', role: 'reward', tw: '+10%電抗', cn: '+10%电抗', en: '+10% LGT' },
  { key: 'fire10', role: 'reward', tw: '+10%火抗', cn: '+10%火抗', en: '+10% FIRE' },
  { key: 'life20', role: 'reward', tw: '+20生命', cn: '+20生命', en: '+20 LIFE' },
  { key: 'life5pct', role: 'reward', tw: '+5%生命', cn: '+5%生命', en: '+5% LIFE' },
  { key: 'mana5pct', role: 'reward', tw: '+5%魔力', cn: '+5%魔力', en: '+5% MANA' },
  { key: 'charm1', role: 'reward', tw: '+1護符', cn: '+1护符', en: '+1 CHARM' },
  { key: 'venom', role: 'reward', tw: '毒藥3選1', cn: '毒药3选1', en: 'VENOM' },
  { key: 'defence', role: 'reward', tw: '防禦專精', cn: '防御专精', en: 'DEFENCE' },
  { key: 'tattoos', role: 'reward', tw: '先祖刺青', cn: '先祖刺青', en: 'TATTOO' },
  { key: 'flask30', role: 'reward', tw: '藥劑+30%', cn: '药剂+30%', en: '+30% FLK' }
]

const SWIFT_SDF_RENDERER = `
import AppKit
import CoreGraphics
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct StampSpec: Decodable {
  let outPath: String
  let text: String
  let lang: String
  let role: String
  let width: Int
  let height: Int
  let pillHalfW: Double
  let textCenterDy: Double
}

guard CommandLine.arguments.count >= 2 else {
  fputs("missing manifest path\\n", stderr)
  exit(1)
}
let manifestData = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
let specs = try JSONDecoder().decode([StampSpec].self, from: manifestData)

let SUPER = 8
let SPREAD: Double = 2.0 // 单位：atlas texels（全幅 [-2, +2] 映射到 Alpha [0..248]，边界 = 124）
let SDF_MAX_BYTE: Double = 248.0

func makeFont(size: CGFloat, lang: String) -> CTFont {
  let candidates: [String]
  if lang == "en" {
    candidates = ["HelveticaNeue-Medium", "SFProDisplay-Medium", "Arial-BoldMT"]
  } else if lang == "tw" {
    candidates = ["PingFangTC-Medium", "STHeitiTC-Medium", "HiraginoSans-W6"]
  } else {
    candidates = ["PingFangSC-Medium", "STHeitiSC-Medium", "HiraginoSansGB-W6"]
  }
  for name in candidates {
    if let f = NSFont(name: name, size: size) {
      return f as CTFont
    }
  }
  return NSFont.systemFont(ofSize: size, weight: .medium) as CTFont
}

/// 一维 Felzenszwalb–Huttenlocher 精确平方距离变换（O(n)）
func edt1d(_ f: [Double], _ n: Int, _ d: inout [Double], _ v: inout [Int], _ z: inout [Double]) {
  let INF = 1e20
  var k = 0
  v[0] = 0
  z[0] = -INF
  z[1] = INF
  for q in 1..<n {
    var s = ((f[q] + Double(q * q)) - (f[v[k]] + Double(v[k] * v[k]))) / Double(2 * q - 2 * v[k])
    while s <= z[k] {
      k -= 1
      s = ((f[q] + Double(q * q)) - (f[v[k]] + Double(v[k] * v[k]))) / Double(2 * q - 2 * v[k])
    }
    k += 1
    v[k] = q
    z[k] = s
    z[k + 1] = INF
  }
  k = 0
  for q in 0..<n {
    while z[k + 1] < Double(q) {
      k += 1
    }
    let dq = Double(q - v[k])
    d[q] = dq * dq + f[v[k]]
  }
}

/// 二维精确欧氏距离变换：返回每个像素到目标集合（target == true）的欧氏距离（单位：像素）
func edt2d(_ mask: [Bool], _ w: Int, _ h: Int, target: Bool) -> [Double] {
  let INF = 1e12
  var grid = [Double](repeating: INF, count: w * h)
  for i in 0..<(w * h) {
    if mask[i] == target { grid[i] = 0.0 }
  }

  let maxDim = max(w, h)
  var f = [Double](repeating: 0, count: maxDim)
  var d = [Double](repeating: 0, count: maxDim)
  var v = [Int](repeating: 0, count: maxDim)
  var z = [Double](repeating: 0, count: maxDim + 1)

  // 列向变换
  for x in 0..<w {
    for y in 0..<h { f[y] = grid[y * w + x] }
    edt1d(f, h, &d, &v, &z)
    for y in 0..<h { grid[y * w + x] = d[y] }
  }
  // 行向变换
  for y in 0..<h {
    let rowOff = y * w
    for x in 0..<w { f[x] = grid[rowOff + x] }
    edt1d(f, w, &d, &v, &z)
    for x in 0..<w { grid[rowOff + x] = sqrt(d[x]) }
  }
  return grid
}

func renderSdfPng(_ spec: StampSpec) throws {
  let W = spec.width
  let H = spec.height
  let hiW = W * SUPER
  let hiH = H * SUPER

  let graySpace = CGColorSpaceCreateDeviceGray()
  var grayBuf = [UInt8](repeating: 0, count: hiW * hiH)
  guard let ctx = CGContext(
    data: &grayBuf,
    width: hiW,
    height: hiH,
    bitsPerComponent: 8,
    bytesPerRow: hiW,
    space: graySpace,
    bitmapInfo: CGImageAlphaInfo.none.rawValue
  ) else {
    throw NSError(domain: "sdf", code: 1)
  }

  ctx.setAllowsAntialiasing(true)
  ctx.setShouldAntialias(true)
  ctx.setAllowsFontSmoothing(false)
  ctx.setShouldSmoothFonts(false)
  ctx.setFillColor(gray: 0.0, alpha: 1.0)
  ctx.fill(CGRect(x: 0, y: 0, width: hiW, height: hiH))

  let isEn = spec.lang == "en"
  let baseFontPx: Double = isEn
    ? (spec.role == "reward" ? 15.2 : 16.0)
    : (spec.role == "reward" ? 15.2 : (spec.role == "waypoint" ? 15.2 : 16.0))
  let tracking: Double = isEn ? 0.25 : 0.45
  let maxTextW = (spec.pillHalfW * 2.0 - 11.5) * Double(SUPER)
  let maxTextH = 16.2 * Double(SUPER)

  var fontPx = baseFontPx
  var line: CTLine!
  var imgBounds = CGRect.zero

  for _ in 0..<8 {
    let ctFont = makeFont(size: CGFloat(fontPx * Double(SUPER)), lang: spec.lang)
    let attrs: [NSAttributedString.Key: Any] = [
      .font: ctFont,
      .foregroundColor: CGColor(gray: 1.0, alpha: 1.0),
      .kern: CGFloat(tracking * Double(SUPER))
    ]
    let astr = NSAttributedString(string: spec.text, attributes: attrs)
    line = CTLineCreateWithAttributedString(astr)
    ctx.textPosition = .zero
    imgBounds = CTLineGetImageBounds(line, ctx)
    let scaleW = imgBounds.width > maxTextW ? (maxTextW / Double(imgBounds.width)) : 1.0
    let scaleH = imgBounds.height > maxTextH ? (maxTextH / Double(imgBounds.height)) : 1.0
    let scale = min(scaleW, scaleH)
    if scale >= 0.995 { break }
    fontPx *= scale * 0.985
  }

  // CoreGraphics 用户坐标 y=0 在底部；top-down 文字中心 cyTop = H/2 + textCenterDy
  let cxHi = Double(W) * 0.5 * Double(SUPER)
  let cyTopHi = (Double(H) * 0.5 + spec.textCenterDy) * Double(SUPER)
  let cyCgHi = Double(hiH) - cyTopHi

  ctx.textPosition = CGPoint(
    x: cxHi - Double(imgBounds.midX),
    y: cyCgHi - Double(imgBounds.midY)
  )
  CTLineDraw(line, ctx)

  // 仅对胶囊文字区域上下留出余量跑 EDT（加速并避免画布外缘干扰）
  let roiY0 = max(0, Int(floor((Double(H) * 0.5 + spec.textCenterDy - 16.0))) * SUPER)
  let roiY1 = min(hiH, Int(ceil((Double(H) * 0.5 + spec.textCenterDy + 16.0))) * SUPER)
  let roiH = roiY1 - roiY0

  var mask = [Bool](repeating: false, count: hiW * roiH)
  var anyInk = false
  for y in 0..<roiH {
    let srcRow = (roiY0 + y) * hiW
    let dstRow = y * hiW
    for x in 0..<hiW {
      if grayBuf[srcRow + x] >= 128 {
        mask[dstRow + x] = true
        anyInk = true
      }
    }
  }
  if !anyInk {
    throw NSError(domain: "sdf", code: 2, userInfo: [NSLocalizedDescriptionKey: "empty glyph for \\(spec.text)"])
  }

  let distOut = edt2d(mask, hiW, roiH, target: true)
  let distIn = edt2d(mask, hiW, roiH, target: false)

  // 生成非预乘 RGBA8（R=G=B=255，A=精确 8-bit SDF [0..248]）
  var rgba = [UInt8](repeating: 0, count: W * H * 4)
  let halfS = SUPER / 2
  for sy in 0..<H {
    let hiYc0 = sy * SUPER + halfS - 1
    let hiYc1 = sy * SUPER + halfS
    for sx in 0..<W {
      let dst = (sy * W + sx) * 4
      rgba[dst] = 255
      rgba[dst + 1] = 255
      rgba[dst + 2] = 255

      if hiYc0 < roiY0 || hiYc1 >= roiY1 {
        rgba[dst + 3] = 0
        continue
      }
      let hiXc0 = sx * SUPER + halfS - 1
      let hiXc1 = sx * SUPER + halfS
      // 取 texel 正中心 2×2 超采样均值（严格对齐 GPU (sx + 0.5, sy + 0.5) 采样中心）
      var sdSum = 0.0
      for hy in [hiYc0, hiYc1] {
        let ry = hy - roiY0
        let rowOff = ry * hiW
        for hx in [hiXc0, hiXc1] {
          let idx = rowOff + hx
          let sdSub = mask[idx] ? (distIn[idx] - 0.5) : -(distOut[idx] - 0.5)
          sdSum += sdSub
        }
      }
      let sdTexels = (sdSum * 0.25) / Double(SUPER)
      let norm = max(0.0, min(1.0, (sdTexels / SPREAD) * 0.5 + 0.5))
      rgba[dst + 3] = UInt8(round(norm * SDF_MAX_BYTE))
    }
  }

  // 直接用非预乘 CGImageAlphaInfo.last 写出 PNG，零 Alpha 预乘失真
  let rgbSpace = CGColorSpaceCreateDeviceRGB()
  let data = Data(rgba)
  guard let provider = CGDataProvider(data: data as CFData),
        let cgImg = CGImage(
          width: W,
          height: H,
          bitsPerComponent: 8,
          bitsPerPixel: 32,
          bytesPerRow: W * 4,
          space: rgbSpace,
          bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
          provider: provider,
          decode: nil,
          shouldInterpolate: false,
          intent: .defaultIntent
        ) else {
    throw NSError(domain: "sdf", code: 3)
  }

  let url = URL(fileURLWithPath: spec.outPath) as CFURL
  guard let dest = CGImageDestinationCreateWithURL(url, UTType.png.identifier as CFString, 1, nil) else {
    throw NSError(domain: "sdf", code: 4)
  }
  CGImageDestinationAddImage(dest, cgImg, nil)
  if !CGImageDestinationFinalize(dest) {
    throw NSError(domain: "sdf", code: 5)
  }
}

for spec in specs {
  try renderSdfPng(spec)
}
print("Rendered \\(specs.count) SDF minimap stamps")
`

const tmp = mkdtempSync(join(tmpdir(), 'pot-mm-stamps-'))
try {
  const manifest = []
  for (const lang of ['tw', 'cn', 'en']) {
    const dir = join(OUT_ROOT, lang)
    mkdirSync(dir, { recursive: true })
    // 清理旧版双档遗留的 *_sm.png（单档 SDF 贴图已适配全部 ≥120×96 瓦片）
    for (const f of readdirSync(dir)) {
      if (f.endsWith('_sm.png')) unlinkSync(join(dir, f))
    }
    for (const st of STAMPS) {
      const g = ROLE_GEOM[st.role]
      manifest.push({
        outPath: join(dir, `${st.key}.png`),
        text: st[lang],
        lang,
        role: st.role,
        width: g.width,
        height: g.height,
        pillHalfW: g.pillHalfW,
        textCenterDy: g.textCenterDy
      })
    }
  }
  const swiftFile = join(tmp, 'render_sdf.swift')
  const manifestFile = join(tmp, 'manifest.json')
  writeFileSync(swiftFile, SWIFT_SDF_RENDERER, 'utf8')
  writeFileSync(manifestFile, JSON.stringify(manifest), 'utf8')
  const out = execFileSync('swift', [swiftFile, manifestFile], { encoding: 'utf8' })
  process.stdout.write(out)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
