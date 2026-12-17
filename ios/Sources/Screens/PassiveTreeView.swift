// 官方 PoE2 1.0 官网级天赋树三层渐进式视图（iOS 原生 SwiftUI Canvas + 官方图集）：
//   - PassiveTreeAtlasCache：懒加载 shared/assets/passive-tree 官方图集与 27 升华油画圆盘，
//     通过 CGImage.cropping 零拷贝缓存子图，120fps ProMotion 丝滑渲染；
//   - PassiveTreeBlueprintCard（详情页第 3 节 · 技能 → 装备 → 天赋）：
//     内嵌「主天赋星盘 / 固定升华圆盘」双视图官网级预览画布、1→4 阶升华顺序胶囊（带官方图标）、
//     推荐项链涂油（3 颗情绪液）、基石/大点/武器套/珠宝建议与就地词条面板；
//   - PassiveTreeFullScreenView：全屏官网级 120fps 交互星图，默认呈现完整 5,000+ 官方暗态星图与亮金弧线、
//     中央 MainCircle 直接植入本 BD 固定升华油画圆盘（点按直达升华树）、阶段切换对比（开荒/异界/毕业）、
//     武器套 I/II 切换、树内三语/拼音搜索定位与属性汇总抽屉。
// author: wangjie
import SwiftUI
import UIKit

private let mainCircleWorldSize: Double = 3620
private let mainMedallionWorldRadius: Double = 1430

private let classStartAngles: [String: Double] = [
    "Witch": 0,
    "Sorceress": 0,
    "Shadow": .pi / 3,
    "Monk": .pi / 3,
    "Ranger": .pi * 2 / 3,
    "Huntress": .pi * 2 / 3,
    "Duelist": .pi,
    "Mercenary": .pi,
    "Warrior": .pi * 4 / 3,
    "Marauder": .pi * 4 / 3,
    "Druid": .pi * 5 / 3,
    "Templar": .pi * 5 / 3
]

// MARK: - 官方天赋树图集缓存（零拷贝 CGImage 子图裁剪）

private struct PassiveAtlasMeta: Decodable {
    let version: String
    let skillsSize: [Int]
    let frameSize: [Int]
    let masterySize: [Int]
    let skills: [String: [Int]]
    let frames: [String: [Int]]
    let mastery: [String: [Int]]
    let ascIds: [String]
}

@MainActor
private final class PassiveTreeAtlasCache {
    static let shared = PassiveTreeAtlasCache()

    private(set) var meta: PassiveAtlasMeta?
    private(set) var skillsCG: CGImage?
    private(set) var skillsDisabledCG: CGImage?
    private(set) var frameCG: CGImage?
    private(set) var masteryCG: CGImage?
    private(set) var backgroundUI: UIImage?
    private(set) var mainCircleUI: UIImage?
    private(set) var mainCircleActiveUI: UIImage?

    private var ascImages: [String: UIImage] = [:]
    private var croppedSkills: [String: UIImage] = [:]
    private var croppedFrames: [String: UIImage] = [:]
    private var croppedMastery: [String: UIImage] = [:]
    private var loadedCore = false

    var isReady: Bool { meta != nil && skillsCG != nil && frameCG != nil }

    private func resolvePath(_ rel: String) -> String? {
        if GameDataStore.activePointer() != nil {
            let p = GameDataStore.assetsURL().appendingPathComponent(rel).path
            if FileManager.default.fileExists(atPath: p) { return p }
        }
        if let bp = Bundle.main.resourceURL?.appendingPathComponent(rel).path,
           FileManager.default.fileExists(atPath: bp) {
            return bp
        }
        return nil
    }

    private func loadUIImage(_ rel: String) -> UIImage? {
        guard let p = resolvePath(rel) else { return nil }
        return UIImage(contentsOfFile: p)
    }

    func ensureCoreLoaded() {
        guard !loadedCore else { return }
        loadedCore = true
        if let metaPath = resolvePath("passive-tree/atlas-meta.json"),
           let data = try? Data(contentsOf: URL(fileURLWithPath: metaPath)) {
            meta = try? JSONDecoder().decode(PassiveAtlasMeta.self, from: data)
        }
        skillsCG = loadUIImage("passive-tree/skills.webp")?.cgImage
        skillsDisabledCG = loadUIImage("passive-tree/skills-disabled.webp")?.cgImage
        frameCG = loadUIImage("passive-tree/frame.webp")?.cgImage
        masteryCG = loadUIImage("passive-tree/mastery.webp")?.cgImage
        backgroundUI = loadUIImage("passive-tree/background.webp")
        mainCircleUI = loadUIImage("passive-tree/main-circle.webp")
        mainCircleActiveUI = loadUIImage("passive-tree/main-circle-active.webp")
    }

    func ascImage(_ ascendancyId: String?) -> UIImage? {
        guard let id = ascendancyId, !id.isEmpty else { return nil }
        if let hit = ascImages[id] { return hit }
        if let img = loadUIImage("passive-tree/asc-\(id).webp") {
            ascImages[id] = img
            return img
        }
        return nil
    }

    func skillSprite(icon: String?, kind: String, active: Bool) -> UIImage? {
        guard let meta, let icon else { return nil }
        let key: String?
        if kind == "keystone" {
            key = ["keystoneActive:\(icon)", "notableActive:\(icon)", "normalActive:\(icon)"]
                .first { meta.skills[$0] != nil }
        } else if kind == "notable" || kind == "asc_notable" {
            key = ["notableActive:\(icon)", "normalActive:\(icon)"].first { meta.skills[$0] != nil }
        } else {
            key = ["normalActive:\(icon)", "notableActive:\(icon)"].first { meta.skills[$0] != nil }
        }
        guard let k = key, let r = meta.skills[k], r.count == 4 else { return nil }
        let cacheKey = (active ? "1:" : "0:") + k
        if let hit = croppedSkills[cacheKey] { return hit }
        guard let sheet = active ? skillsCG : (skillsDisabledCG ?? skillsCG) else { return nil }
        let rect = CGRect(x: r[0], y: r[1], width: r[2], height: r[3])
        guard let cropped = sheet.cropping(to: rect) else { return nil }
        let img = UIImage(cgImage: cropped)
        croppedSkills[cacheKey] = img
        return img
    }

    func frameSprite(_ frameKey: String) -> UIImage? {
        if let hit = croppedFrames[frameKey] { return hit }
        guard let meta, let sheet = frameCG, let r = meta.frames[frameKey], r.count == 4 else { return nil }
        let rect = CGRect(x: r[0], y: r[1], width: r[2], height: r[3])
        guard let cropped = sheet.cropping(to: rect) else { return nil }
        let img = UIImage(cgImage: cropped)
        croppedFrames[frameKey] = img
        return img
    }

    func masterySprite(_ effectPath: String?) -> UIImage? {
        guard let path = effectPath else { return nil }
        if let hit = croppedMastery[path] { return hit }
        guard let meta, let sheet = masteryCG, let r = meta.mastery[path], r.count == 4 else { return nil }
        let rect = CGRect(x: r[0], y: r[1], width: r[2], height: r[3])
        guard let cropped = sheet.cropping(to: rect) else { return nil }
        let img = UIImage(cgImage: cropped)
        croppedMastery[path] = img
        return img
    }
}

private struct TreePalette {
    static let bgObsidian = Color(red: 0.047, green: 0.039, blue: 0.031)
    static let dimEdge = Color(red: 0.46, green: 0.39, blue: 0.29, opacity: 0.32)
    static let dimAscEdge = Color(red: 0.69, green: 0.60, blue: 0.45, opacity: 0.40)
    static let goldHalo = Color(red: 0.91, green: 0.71, blue: 0.28, opacity: 0.24)
    static let goldEdge = Color(red: 0.85, green: 0.67, blue: 0.31)
    static let goldCore = Color(red: 1.0, green: 0.94, blue: 0.75)
    static let goldBright = Color(red: 1.0, green: 0.89, blue: 0.61)
    static let newHalo = Color(red: 0.45, green: 0.89, blue: 0.56, opacity: 0.26)
    static let newEdge = Color(red: 0.44, green: 0.89, blue: 0.55)
    static let ws1Edge = Color(red: 0.42, green: 0.84, blue: 0.93)
    static let ws2Edge = Color(red: 0.94, green: 0.51, blue: 0.44)
    static let anointGlow = Color(red: 0.76, green: 0.55, blue: 1.0)
    static let nodeDimFill = Color(red: 0.15, green: 0.125, blue: 0.095)
    static let nodeDimStroke = Color(red: 0.58, green: 0.50, blue: 0.38, opacity: 0.45)
}

private struct TreeRenderState {
    let tree: PassiveTreeData
    let allocated: Set<Int>
    let newlyAdded: Set<Int>
    let ws1: Set<Int>
    let ws2: Set<Int>
    let showWs1: Bool
    let showWs2: Bool
    let anointSkill: Int?
    let ascOrderMap: [Int: Int]
    let classCode: String?
    let ascendancyId: String?
    let isAscendancyMode: Bool
    let focusOnly: Bool
    let searchMatches: Set<Int>
    let selectedSkill: Int?
    let lang: Lang

    func matchesAsc(_ n: PassiveNode) -> Bool {
        guard let na = n.ascendancyId else { return false }
        guard let ascId = ascendancyId else { return true }
        if ascId == "Witch3b" { return na == "Witch3b" || na == "Witch3" }
        return na == ascId
    }

    func isModeNode(_ n: PassiveNode) -> Bool {
        isAscendancyMode ? matchesAsc(n) : (n.ascendancyId == nil)
    }

    func computeVisible() -> (nodes: [PassiveNode], masteries: [PassiveNode]) {
        var activeAll = allocated
        if showWs1 { activeAll.formUnion(ws1) }
        if showWs2 { activeAll.formUnion(ws2) }
        if !isAscendancyMode, let a = anointSkill { activeAll.insert(a) }

        var focusSet = activeAll
        if focusOnly && !isAscendancyMode {
            for e in tree.edges {
                if activeAll.contains(e.a), let nb = tree.nodes[e.b], isModeNode(nb) { focusSet.insert(e.b) }
                else if activeAll.contains(e.b), let na = tree.nodes[e.a], isModeNode(na) { focusSet.insert(e.a) }
            }
        }
        var out: [PassiveNode] = []
        var masteries: [PassiveNode] = []
        out.reserveCapacity(focusOnly ? activeAll.count * 2 : 5200)
        for n in tree.nodes.values {
            if !isModeNode(n) { continue }
            if n.kind == "mastery" {
                if !focusOnly || (n.linkedSkills?.contains(where: { activeAll.contains($0) }) == true) {
                    masteries.append(n)
                }
                continue
            }
            if focusOnly && !isAscendancyMode && !focusSet.contains(n.skill) { continue }
            out.append(n)
        }
        return (out, masteries)
    }

    func mainBounds(for nodes: [PassiveNode], includeOrigin: Bool) -> (minX: Double, maxX: Double, minY: Double, maxY: Double) {
        let active = nodes.filter {
            allocated.contains($0.skill) || (showWs1 && ws1.contains($0.skill)) || (showWs2 && ws2.contains($0.skill))
        }
        let src = active.isEmpty ? nodes : active
        guard let first = src.first else { return (-1500, 1500, -1500, 1500) }
        var minX = first.x, maxX = first.x, minY = first.y, maxY = first.y
        for n in src {
            if n.x < minX { minX = n.x }
            if n.x > maxX { maxX = n.x }
            if n.y < minY { minY = n.y }
            if n.y > maxY { maxY = n.y }
        }
        if includeOrigin {
            minX = min(minX, -1520)
            maxX = max(maxX, 1520)
            minY = min(minY, -1520)
            maxY = max(maxY, 1520)
        }
        let pad = max(520.0, max(maxX - minX, maxY - minY) * 0.14)
        return (minX - pad, maxX + pad, minY - pad, maxY + pad)
    }

    func ascWheel(for nodes: [PassiveNode]) -> (cx: Double, cy: Double, radius: Double)? {
        guard let first = nodes.first else { return nil }
        var minX = first.x, maxX = first.x, minY = first.y, maxY = first.y
        for n in nodes {
            if n.x < minX { minX = n.x }
            if n.x > maxX { maxX = n.x }
            if n.y < minY { minY = n.y }
            if n.y > maxY { maxY = n.y }
        }
        let cx = (minX + maxX) / 2.0
        let cy = (minY + maxY) / 2.0
        var maxD = 700.0
        for n in nodes {
            maxD = max(maxD, hypot(n.x - cx, n.y - cy))
        }
        return (cx, cy, maxD + 320.0)
    }
}

private func worldRadius(for kind: String) -> Double {
    switch kind {
    case "keystone": return 144
    case "asc_notable": return 108
    case "class_start": return 130
    case "notable", "jewel": return 98
    case "asc_small": return 74
    case "asc_start": return 66
    default: return 64
    }
}

private func screenRadius(for kind: String, zoom: Double, isMini: Bool) -> CGFloat {
    let raw = worldRadius(for: kind) * zoom
    if isMini {
        switch kind {
        case "keystone": return CGFloat(max(6.2, raw))
        case "asc_notable": return CGFloat(max(9.0, raw))
        case "notable", "jewel": return CGFloat(max(4.6, raw))
        case "asc_small": return CGFloat(max(5.4, raw))
        case "asc_start": return CGFloat(max(5.0, raw))
        default: return CGFloat(max(2.0, raw))
        }
    }
    switch kind {
    case "keystone": return CGFloat(max(8.0, min(44.0, raw)))
    case "asc_notable": return CGFloat(max(10.0, min(42.0, raw)))
    case "notable", "jewel": return CGFloat(max(5.5, min(32.0, raw)))
    case "asc_small": return CGFloat(max(5.5, min(26.0, raw)))
    case "asc_start": return CGFloat(max(6.0, min(24.0, raw)))
    default: return CGFloat(max(2.4, min(20.0, raw)))
    }
}

private func pickFrameKey(kind: String, isActive: Bool, isAnoint: Bool, isBlighted: Bool) -> String {
    switch kind {
    case "keystone": return isActive ? "KeystoneFrameAllocated" : "KeystoneFrameUnallocated"
    case "asc_notable": return isActive ? "AscendancyFrameNotableAllocated" : "AscendancyFrameNotableUnallocated"
    case "asc_small": return isActive ? "AscendancyFrameNormalAllocated" : "AscendancyFrameNormalUnallocated"
    case "asc_start": return "AscendancyStartNode"
    case "jewel": return isActive ? "JewelFrameAllocated" : "JewelFrameUnallocated"
    case "notable":
        if isAnoint || isBlighted {
            return (isActive || isAnoint) ? "BlightedNotableFrameAllocated" : "BlightedNotableFrameUnallocated"
        }
        return isActive ? "NotableFrameAllocated" : "NotableFrameUnallocated"
    default:
        return isActive ? "PSSkillFrameActive" : "PSSkillFrame"
    }
}

private func appendEdge(
    _ path: inout Path,
    edge: PassiveEdge,
    na: PassiveNode,
    nb: PassiveNode,
    zoom: Double,
    pan: CGPoint
) {
    let p1 = CGPoint(x: na.x * zoom + pan.x, y: na.y * zoom + pan.y)
    let p2 = CGPoint(x: nb.x * zoom + pan.x, y: nb.y * zoom + pan.y)
    if let cx = edge.arcCx, let cy = edge.arcCy {
        let r = hypot(na.x - cx, na.y - cy) * zoom
        if r > 1.0 && r < 40000.0 {
            let a1 = atan2(na.y - cy, na.x - cx)
            let a2 = atan2(nb.y - cy, nb.x - cx)
            var da = a2 - a1
            while da > .pi { da -= .pi * 2 }
            while da < -.pi { da += .pi * 2 }
            path.move(to: p1)
            path.addArc(
                center: CGPoint(x: cx * zoom + pan.x, y: cy * zoom + pan.y),
                radius: CGFloat(r),
                startAngle: .radians(a1),
                endAngle: .radians(a2),
                clockwise: da < 0
            )
            return
        }
    }
    path.move(to: p1)
    path.addLine(to: p2)
}

/// 官网级矢量 + 官方图集混合绘制核心（迷你主树、升华圆盘与全屏星图共用）
@MainActor
private func drawOfficialPassiveTree(
    context: inout GraphicsContext,
    size: CGSize,
    state: TreeRenderState,
    atlas: PassiveTreeAtlasCache,
    visibleNodes: [PassiveNode],
    masteryNodes: [PassiveNode],
    pan: CGPoint,
    zoom: Double,
    isMini: Bool,
    showAscLabelsInMini: Bool = false
) {
    let bgRect = CGRect(origin: .zero, size: size)
    context.fill(Path(bgRect), with: .color(TreePalette.bgObsidian))

    // 1. 官网暗黑星盘纹理平铺背景 + 暗角
    if let bgUI = atlas.backgroundUI {
        let tile = Image(uiImage: bgUI)
        let step: CGFloat = 128
        let ox = pan.x.truncatingRemainder(dividingBy: step)
        let oy = pan.y.truncatingRemainder(dividingBy: step)
        context.drawLayer { layer in
            layer.opacity = 0.85
            var x = ox - step
            while x < size.width + step {
                var y = oy - step
                while y < size.height + step {
                    layer.draw(tile, in: CGRect(x: x, y: y, width: step, height: step))
                    y += step
                }
                x += step
            }
        }
    }
    context.fill(
        Path(bgRect),
        with: .radialGradient(
            Gradient(colors: [Color(red: 0.11, green: 0.086, blue: 0.055, opacity: 0.08), Color(red: 0.024, green: 0.016, blue: 0.012, opacity: 0.62)]),
            center: CGPoint(x: size.width * 0.5, y: size.height * 0.5),
            startRadius: min(size.width, size.height) * 0.12,
            endRadius: max(size.width, size.height) * 0.78
        )
    )

    func toScreen(_ x: Double, _ y: Double) -> CGPoint {
        CGPoint(x: x * zoom + pan.x, y: y * zoom + pan.y)
    }

    let ascImg = atlas.ascImage(state.ascendancyId)

    // 2. 固定升华专属官方油画圆盘底图
    if !state.isAscendancyMode {
        let center = toScreen(0, 0)
        let medR = CGFloat(mainMedallionWorldRadius * zoom)
        let ringSize = CGFloat(mainCircleWorldSize * zoom)
        if center.x + ringSize > -40 && center.x - ringSize < size.width + 40 &&
           center.y + ringSize > -40 && center.y - ringSize < size.height + 40 {
            if let ascImg, medR > 6 {
                let circleRect = CGRect(x: center.x - medR, y: center.y - medR, width: medR * 2, height: medR * 2)
                context.drawLayer { layer in
                    layer.clip(to: Path(ellipseIn: circleRect))
                    layer.draw(Image(uiImage: ascImg), in: circleRect)
                    layer.fill(
                        Path(ellipseIn: circleRect),
                        with: .radialGradient(
                            Gradient(colors: [.clear, Color.black.opacity(0.60)]),
                            center: center,
                            startRadius: medR * 0.55,
                            endRadius: medR
                        )
                    )
                }
            }
            if let mc = atlas.mainCircleUI {
                let r = CGRect(x: center.x - ringSize / 2, y: center.y - ringSize / 2, width: ringSize, height: ringSize)
                context.draw(Image(uiImage: mc), in: r)
            }
            if let mca = atlas.mainCircleActiveUI, let cls = state.classCode, let angle = classStartAngles[cls] {
                context.drawLayer { layer in
                    layer.translateBy(x: center.x, y: center.y)
                    layer.rotate(by: .radians(angle))
                    let r = CGRect(x: -ringSize / 2, y: -ringSize / 2, width: ringSize, height: ringSize)
                    layer.draw(Image(uiImage: mca), in: r)
                }
            }
        }
    } else if let wheel = state.ascWheel(for: visibleNodes) {
        let center = toScreen(wheel.cx, wheel.cy)
        let r = CGFloat(wheel.radius * zoom)
        let circleRect = CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2)
        if let ascImg, r > 12 {
            context.drawLayer { layer in
                layer.clip(to: Path(ellipseIn: circleRect))
                layer.draw(Image(uiImage: ascImg), in: circleRect)
                layer.fill(
                    Path(ellipseIn: circleRect),
                    with: .radialGradient(
                        Gradient(colors: [Color.black.opacity(0.28), Color.black.opacity(0.52), Color.black.opacity(0.80)]),
                        center: center,
                        startRadius: r * 0.18,
                        endRadius: r
                    )
                )
            }
        }
        context.stroke(Path(ellipseIn: circleRect), with: .color(TreePalette.goldEdge.opacity(0.68)), lineWidth: max(1.5, CGFloat(22 * zoom)))
        let outerR = r + max(4, CGFloat(50 * zoom))
        let outerRect = CGRect(x: center.x - outerR, y: center.y - outerR, width: outerR * 2, height: outerR * 2)
        context.stroke(Path(ellipseIn: outerRect), with: .color(TreePalette.goldEdge.opacity(0.32)), lineWidth: max(0.8, CGFloat(10 * zoom)))
    }

    // 3. Mastery 官方簇心星纹底图
    if !state.isAscendancyMode && zoom > 0.018 && !masteryNodes.isEmpty {
        var activeAll = state.allocated
        if state.showWs1 { activeAll.formUnion(state.ws1) }
        if state.showWs2 { activeAll.formUnion(state.ws2) }
        for mn in masteryNodes {
            guard let sprite = atlas.masterySprite(mn.icon) else { continue }
            let pt = toScreen(mn.x, mn.y)
            let sz = CGFloat(425 * zoom)
            if pt.x + sz < 0 || pt.x - sz > size.width || pt.y + sz < 0 || pt.y - sz > size.height { continue }
            let isLit = mn.linkedSkills?.contains(where: { activeAll.contains($0) }) == true
            if isMini && !isLit { continue }
            context.drawLayer { layer in
                layer.opacity = isLit ? 0.72 : 0.14
                layer.draw(Image(uiImage: sprite), in: CGRect(x: pt.x - sz / 2, y: pt.y - sz / 2, width: sz, height: sz))
            }
        }
    }

    // 4. 官方弧形连线层
    let visSet = Set(visibleNodes.map(\.skill))
    var dimPath = Path()
    var ws1Path = Path()
    var ws2Path = Path()
    var goldPath = Path()
    var newPath = Path()
    let margin: CGFloat = 180

    for e in state.tree.edges {
        guard visSet.contains(e.a), visSet.contains(e.b),
              let na = state.tree.nodes[e.a], let nb = state.tree.nodes[e.b] else { continue }
        let p1 = toScreen(na.x, na.y)
        let p2 = toScreen(nb.x, nb.y)
        if max(p1.x, p2.x) < -margin || min(p1.x, p2.x) > size.width + margin ||
           max(p1.y, p2.y) < -margin || min(p1.y, p2.y) > size.height + margin { continue }
        let aAlloc = state.allocated.contains(e.a)
        let bAlloc = state.allocated.contains(e.b)
        if aAlloc && bAlloc {
            if state.newlyAdded.contains(e.a) || state.newlyAdded.contains(e.b) {
                appendEdge(&newPath, edge: e, na: na, nb: nb, zoom: zoom, pan: pan)
            } else {
                appendEdge(&goldPath, edge: e, na: na, nb: nb, zoom: zoom, pan: pan)
            }
        } else if state.showWs1 && (state.ws1.contains(e.a) || aAlloc) && (state.ws1.contains(e.b) || bAlloc) && (state.ws1.contains(e.a) || state.ws1.contains(e.b)) {
            appendEdge(&ws1Path, edge: e, na: na, nb: nb, zoom: zoom, pan: pan)
        } else if state.showWs2 && (state.ws2.contains(e.a) || aAlloc) && (state.ws2.contains(e.b) || bAlloc) && (state.ws2.contains(e.a) || state.ws2.contains(e.b)) {
            appendEdge(&ws2Path, edge: e, na: na, nb: nb, zoom: zoom, pan: pan)
        } else {
            appendEdge(&dimPath, edge: e, na: na, nb: nb, zoom: zoom, pan: pan)
        }
    }

    context.stroke(dimPath, with: .color(state.isAscendancyMode ? TreePalette.dimAscEdge : TreePalette.dimEdge), style: StrokeStyle(lineWidth: max(0.85, CGFloat(24 * zoom)), lineCap: .round))
    if !ws1Path.isEmpty {
        context.stroke(ws1Path, with: .color(TreePalette.ws1Edge.opacity(0.24)), style: StrokeStyle(lineWidth: max(4.5, CGFloat(90 * zoom)), lineCap: .round))
        context.stroke(ws1Path, with: .color(TreePalette.ws1Edge), style: StrokeStyle(lineWidth: max(1.9, CGFloat(40 * zoom)), lineCap: .round))
    }
    if !ws2Path.isEmpty {
        context.stroke(ws2Path, with: .color(TreePalette.ws2Edge.opacity(0.24)), style: StrokeStyle(lineWidth: max(4.5, CGFloat(90 * zoom)), lineCap: .round))
        context.stroke(ws2Path, with: .color(TreePalette.ws2Edge), style: StrokeStyle(lineWidth: max(1.9, CGFloat(40 * zoom)), lineCap: .round))
    }
    if !goldPath.isEmpty {
        context.stroke(goldPath, with: .color(TreePalette.goldHalo), style: StrokeStyle(lineWidth: max(5.2, CGFloat(112 * zoom)), lineCap: .round))
        context.stroke(goldPath, with: .color(TreePalette.goldEdge), style: StrokeStyle(lineWidth: max(2.1, CGFloat(46 * zoom)), lineCap: .round))
        context.stroke(goldPath, with: .color(TreePalette.goldCore), style: StrokeStyle(lineWidth: max(0.85, CGFloat(18 * zoom)), lineCap: .round))
    }
    if !newPath.isEmpty {
        context.stroke(newPath, with: .color(TreePalette.newHalo), style: StrokeStyle(lineWidth: max(5.6, CGFloat(116 * zoom)), lineCap: .round))
        context.stroke(newPath, with: .color(TreePalette.newEdge), style: StrokeStyle(lineWidth: max(2.3, CGFloat(50 * zoom)), lineCap: .round))
    }

    // 5. 节点分层绘制（官方图标 + 金属雕花框 + 升华 1→4 徽章）
    let hasAtlas = atlas.isReady
    let drawUnallocSmallSprites = !isMini && zoom >= 0.042

    func prio(_ n: PassiveNode) -> Int {
        if n.skill == state.selectedSkill { return 90 }
        if !state.isAscendancyMode && n.skill == state.anointSkill { return 78 }
        let lit = state.allocated.contains(n.skill) || (state.showWs1 && state.ws1.contains(n.skill)) || (state.showWs2 && state.ws2.contains(n.skill))
        if n.kind == "keystone" { return lit ? 72 : 35 }
        if n.kind == "asc_notable" { return lit ? 70 : 34 }
        if n.kind == "notable" || n.kind == "jewel" { return lit ? 56 : 22 }
        if n.kind == "class_start" || n.kind == "asc_start" { return 60 }
        return lit ? 40 : 10
    }

    var inView: [PassiveNode] = []
    for n in visibleNodes {
        let pt = toScreen(n.x, n.y)
        if pt.x < -56 || pt.x > size.width + 56 || pt.y < -56 || pt.y > size.height + 56 { continue }
        inView.append(n)
    }
    inView.sort { prio($0) < prio($1) }

    var labels: [(node: PassiveNode, pt: CGPoint, r: CGFloat)] = []

    for n in inView {
        if n.kind == "class_start" && hasAtlas && atlas.mainCircleUI != nil { continue }

        let pt = toScreen(n.x, n.y)
        let r = screenRadius(for: n.kind, zoom: zoom, isMini: isMini)
        let isAlloc = state.allocated.contains(n.skill)
        let isNew = state.newlyAdded.contains(n.skill)
        let isWs1 = state.showWs1 && state.ws1.contains(n.skill)
        let isWs2 = state.showWs2 && state.ws2.contains(n.skill)
        let isAnoint = !state.isAscendancyMode && state.anointSkill == n.skill
        let isMatch = state.searchMatches.contains(n.skill)
        let isSel = state.selectedSkill == n.skill
        let isLit = isAlloc || isWs1 || isWs2 || isAnoint || isMatch || isSel

        if isMatch {
            let halo = Path(ellipseIn: CGRect(x: pt.x - r - 6, y: pt.y - r - 6, width: (r + 6) * 2, height: (r + 6) * 2))
            context.fill(halo, with: .color(TreePalette.goldBright.opacity(0.32)))
            context.stroke(halo, with: .color(.white), lineWidth: 1.8)
        }
        if isAnoint {
            let glowR = r * 1.8
            context.fill(
                Path(ellipseIn: CGRect(x: pt.x - glowR, y: pt.y - glowR, width: glowR * 2, height: glowR * 2)),
                with: .radialGradient(Gradient(colors: [TreePalette.anointGlow.opacity(0.45), .clear]), center: pt, startRadius: r * 0.3, endRadius: glowR)
            )
        } else if isLit && (n.kind == "keystone" || n.kind == "notable" || n.kind == "asc_notable") {
            let glowR = r * 1.6
            let c: Color = isNew ? TreePalette.newEdge : isWs1 ? TreePalette.ws1Edge : isWs2 ? TreePalette.ws2Edge : TreePalette.goldBright
            context.fill(
                Path(ellipseIn: CGRect(x: pt.x - glowR, y: pt.y - glowR, width: glowR * 2, height: glowR * 2)),
                with: .radialGradient(Gradient(colors: [c.opacity(0.32), .clear]), center: pt, startRadius: r * 0.3, endRadius: glowR)
            )
        }

        let useSprite = hasAtlas && (n.kind != "small" || isLit || drawUnallocSmallSprites) && r >= 3.2
        if useSprite {
            if n.kind != "jewel" && n.kind != "asc_start",
               let iconImg = atlas.skillSprite(icon: n.icon, kind: n.kind, active: isLit) {
                let ratio: CGFloat = (n.kind == "keystone" || n.kind == "asc_notable") ? 0.62 : 0.68
                let ir = r * ratio
                let iconRect = CGRect(x: pt.x - ir, y: pt.y - ir, width: ir * 2, height: ir * 2)
                context.drawLayer { layer in
                    layer.clip(to: Path(ellipseIn: iconRect))
                    layer.draw(Image(uiImage: iconImg), in: iconRect)
                }
            }
            let fKey = pickFrameKey(kind: n.kind, isActive: isLit, isAnoint: isAnoint, isBlighted: n.isBlighted)
            if let fImg = atlas.frameSprite(fKey) {
                let aspect = fImg.size.height / max(1, fImg.size.width)
                let fw = r * 2.08
                let fh = fw * aspect
                context.draw(Image(uiImage: fImg), in: CGRect(x: pt.x - fw / 2, y: pt.y - fh / 2, width: fw, height: fh))
            }
            if isNew || isWs1 || isWs2 {
                let ringR = r * 1.04
                context.stroke(
                    Path(ellipseIn: CGRect(x: pt.x - ringR, y: pt.y - ringR, width: ringR * 2, height: ringR * 2)),
                    with: .color(isNew ? TreePalette.newEdge : isWs1 ? TreePalette.ws1Edge : TreePalette.ws2Edge),
                    lineWidth: isMini ? 1.4 : 1.9
                )
            }
        } else {
            let dotRect = CGRect(x: pt.x - r, y: pt.y - r, width: r * 2, height: r * 2)
            let fill: Color = isNew ? Color(red: 0.13, green: 0.28, blue: 0.17)
                : isAnoint ? Color(red: 0.24, green: 0.15, blue: 0.35)
                : isAlloc ? Color(red: 0.33, green: 0.24, blue: 0.09)
                : isWs1 ? Color(red: 0.09, green: 0.24, blue: 0.28)
                : isWs2 ? Color(red: 0.29, green: 0.13, blue: 0.11)
                : TreePalette.nodeDimFill
            let stroke: Color = isNew ? TreePalette.newEdge
                : isAnoint ? TreePalette.anointGlow
                : isAlloc ? TreePalette.goldBright
                : isWs1 ? TreePalette.ws1Edge
                : isWs2 ? TreePalette.ws2Edge
                : TreePalette.nodeDimStroke
            context.fill(Path(ellipseIn: dotRect), with: .color(fill))
            context.stroke(Path(ellipseIn: dotRect), with: .color(stroke), lineWidth: isLit ? 1.4 : 0.9)
        }

        if isSel {
            let selR = r + 5.5
            context.stroke(
                Path(ellipseIn: CGRect(x: pt.x - selR, y: pt.y - selR, width: selR * 2, height: selR * 2)),
                with: .color(TreePalette.goldBright),
                lineWidth: 2.0
            )
        }

        // 升华大点右上角 1→4 金色顺位徽章
        if n.kind == "asc_notable", let ord = state.ascOrderMap[n.skill] {
            let br: CGFloat = isMini ? 7.5 : max(8, min(11, r * 0.42))
            let bx = pt.x + r * 0.78
            let by = pt.y - r * 0.74
            let bRect = CGRect(x: bx - br, y: by - br, width: br * 2, height: br * 2)
            context.fill(Path(ellipseIn: bRect), with: .color(Color(red: 0.16, green: 0.11, blue: 0.04)))
            context.stroke(Path(ellipseIn: bRect), with: .color(TreePalette.goldBright), lineWidth: 1.4)
            let resolved = context.resolve(Text("\(ord)").font(.system(size: br * 1.25, weight: .bold).monospacedDigit()).foregroundStyle(TreePalette.goldCore))
            context.draw(resolved, at: CGPoint(x: bx, y: by), anchor: .center)
        }

        let wantLabel = !isMini || (showAscLabelsInMini && state.isAscendancyMode && n.kind == "asc_notable" && isAlloc)
        if wantLabel {
            let important = n.kind == "keystone" || n.kind == "asc_notable" || isAnoint || isSel || isMatch
                || ((n.kind == "notable" || n.kind == "jewel") && (isAlloc || isWs1 || isWs2 || zoom > 0.09))
            if important && (state.isAscendancyMode || zoom > 0.046 || n.kind == "keystone" || isAnoint || isSel || isMatch) {
                labels.append((n, pt, r))
            }
        }
    }

    // 6. 防重叠官方风格名称胶囊
    if !labels.isEmpty {
        var placed: [CGRect] = []
        labels.sort { a, b in prio(a.node) > prio(b.node) }
        for item in labels {
            let raw = item.node.name.pick(state.lang)
            if raw.isEmpty { continue }
            let isAn = !state.isAscendancyMode && state.anointSkill == item.node.skill
            let title = isAn ? "✦ \(raw)" : raw
            let txtColor: Color = isAn ? Color(red: 0.91, green: 0.80, blue: 1.0)
                : state.newlyAdded.contains(item.node.skill) ? TreePalette.newEdge
                : state.allocated.contains(item.node.skill) ? TreePalette.goldBright : Color(white: 0.82)
            let resolved = context.resolve(Text(title).font(.system(size: isMini ? 10 : 10.5, weight: .semibold)).foregroundStyle(txtColor))
            let sz = resolved.measure(in: CGSize(width: 170, height: 20))
            let box = CGRect(x: item.pt.x - sz.width / 2 - 5, y: item.pt.y + item.r + 4, width: sz.width + 10, height: sz.height + 4)
            if item.node.skill != state.selectedSkill && placed.contains(where: { $0.intersects(box) }) { continue }
            placed.append(box)
            let pill = Path(roundedRect: box, cornerRadius: 3)
            context.fill(pill, with: .color(isAn ? Color(red: 0.16, green: 0.09, blue: 0.24, opacity: 0.92) : Color(red: 0.06, green: 0.05, blue: 0.035, opacity: 0.88)))
            context.stroke(pill, with: .color(isAn ? TreePalette.anointGlow.opacity(0.68) : state.allocated.contains(item.node.skill) ? TreePalette.goldEdge.opacity(0.58) : Color.white.opacity(0.18)), lineWidth: 0.7)
            context.draw(resolved, at: CGPoint(x: box.midX, y: box.midY), anchor: .center)
        }
    }
}

/// 用官方图集裁剪圆章渲染节点小图标（供升华/基石/大点/涂油胶囊与详情卡复用）
private struct PassiveSpriteThumbView: View {
    let node: PassiveNode
    var size: CGFloat = 18

    var body: some View {
        if let img = PassiveTreeAtlasCache.shared.skillSprite(icon: node.icon, kind: node.kind, active: true) {
            Image(uiImage: img)
                .resizable()
                .scaledToFill()
                .frame(width: size, height: size)
                .clipShape(Circle())
                .overlay(Circle().strokeBorder(Palette.goldDim, lineWidth: 0.7))
        }
    }
}

// MARK: - 第 1 层：嵌入 Build 详情页（技能 → 装备 → 天赋）的官网级天赋卡

struct PassiveTreeBlueprintCard: View {
    @Environment(AppStore.self) private var store

    let tree: PassiveTreeData
    let stage: BuildStage
    let stages: [BuildStage]
    let classCode: String
    let ascendancyLabel: String
    let onSelectStage: (String) -> Void

    @State private var previewMode: String = "main"
    @State private var inspectedSkill: Int?
    @State private var fullScreenOpen = false
    @State private var fullScreenAscMode = false
    @State private var fullScreenFocusSkill: Int?

    private var hasTree: Bool { !tree.nodes.isEmpty && !stage.passiveNodes.isEmpty }
    private var meta: BuildStagePassiveMeta? { stage.passiveMeta }
    private var ascendancyId: String? { meta?.ascendancyId }

    private var prevStage: BuildStage? {
        guard let idx = stages.firstIndex(where: { $0.stageKey == stage.stageKey }), idx > 0 else { return nil }
        return stages[idx - 1]
    }

    private var allocatedSet: Set<Int> { Set(stage.passiveNodes) }
    private var ascAllocatedSet: Set<Int> { Set(stage.ascendancyNodes) }
    private var newlyAddedSet: Set<Int> {
        guard let prev = prevStage else { return [] }
        return allocatedSet.subtracting(Set(prev.passiveNodes))
    }
    private var ws1Set: Set<Int> { Set(meta?.weaponSet1 ?? []) }
    private var ws2Set: Set<Int> { Set(meta?.weaponSet2 ?? []) }

    private var anointNode: PassiveNode? { meta?.anointSkill.flatMap { tree.nodes[$0] } }
    private var keystoneNodes: [PassiveNode] {
        stage.passiveNodes.compactMap { tree.nodes[$0] }.filter { $0.kind == "keystone" }
    }
    private var coreNotableNodes: [PassiveNode] {
        let ids = (meta?.coreNotables.isEmpty == false)
            ? (meta?.coreNotables ?? [])
            : stage.passiveNodes.filter { tree.nodes[$0]?.kind == "notable" }
        return ids.compactMap { tree.nodes[$0] }
    }
    private var ascNotableNodes: [PassiveNode] {
        let orderIdx = Dictionary(uniqueKeysWithValues: stage.ascendancyOrder.enumerated().map { ($1.lowercased(), $0) })
        let all = stage.ascendancyNodes
            .compactMap { tree.nodes[$0] }
            .filter { $0.kind == "asc_notable" }
        let matched = orderIdx.isEmpty ? all : all.filter { orderIdx[$0.name.en.lowercased()] != nil }
        let src = matched.isEmpty ? all : matched
        return src.sorted { (orderIdx[$0.name.en.lowercased()] ?? 99) < (orderIdx[$1.name.en.lowercased()] ?? 99) }
    }
    private var ascOrderMap: [Int: Int] {
        let orderIdx = Dictionary(uniqueKeysWithValues: stage.ascendancyOrder.enumerated().map { ($1.lowercased(), $0) })
        var out: [Int: Int] = [:]
        for id in stage.ascendancyNodes {
            guard let n = tree.nodes[id], n.kind == "asc_notable",
                  let ord = orderIdx[n.name.en.lowercased()] else { continue }
            out[n.skill] = ord + 1
        }
        return out
    }
    private var ws1Notables: [PassiveNode] {
        (meta?.weaponSet1 ?? []).compactMap { tree.nodes[$0] }.filter { $0.kind == "notable" }
    }
    private var ws2Notables: [PassiveNode] {
        (meta?.weaponSet2 ?? []).compactMap { tree.nodes[$0] }.filter { $0.kind == "notable" }
    }

    var body: some View {
        let _ = PassiveTreeAtlasCache.shared.ensureCoreLoaded()
        return VStack(alignment: .leading, spacing: 11) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(store.t("builds.passive.title"))
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(Palette.fg)
                    if hasTree {
                        let mainPts = max(0, stage.passiveNodes.count - 1)
                        let ascPts = max(0, stage.ascendancyNodes.count - 1)
                        Text("\(store.t("builds.passive.points", ["n": "\(mainPts)"])) · \(store.t("builds.passive.ascPoints", ["n": "\(ascPts)"]))")
                            .font(.system(size: 11).monospacedDigit())
                            .foregroundStyle(Palette.muted)
                    }
                }
                Spacer()
                if hasTree {
                    Button { openFull(asc: previewMode == "asc", skill: nil) } label: {
                        HStack(spacing: 4) {
                            Text(store.t("builds.passive.openFull"))
                            Image(systemName: "arrow.up.left.and.arrow.down.right")
                                .font(.system(size: 10))
                        }
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(Palette.goldBright)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 5)
                        .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 6))
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.goldDim, lineWidth: 0.5))
                    }
                    .buttonStyle(.plain)
                }
            }

            // 官网级交互预览切换：主天赋星盘（中央植入固定升华油画） ↔ 固定升华圆盘（带 ①②③④ 顺位）
            if hasTree {
                if ascendancyId != nil {
                    PotSegment(
                        options: [
                            (value: "main", title: store.t("builds.passive.mainTree")),
                            (value: "asc", title: "\(ascendancyLabel) · \(store.t("builds.passive.ascTree"))")
                        ],
                        selection: $previewMode
                    )
                }
                officialMiniPreview(isAsc: previewMode == "asc")
            }

            // 升华 1→4 阶顺序胶囊（带官方节点图标）
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("\(ascendancyLabel) · \(store.t("builds.section.ascendancy"))")
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(Palette.muted)
                    Spacer()
                    if hasTree && ascendancyId != nil {
                        Button { openFull(asc: true, skill: nil) } label: {
                            Text("\(store.t("builds.passive.ascTree")) ↗")
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(Palette.gold)
                        }
                        .buttonStyle(.plain)
                    }
                }
                if !ascNotableNodes.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(Array(ascNotableNodes.enumerated()), id: \.element.skill) { idx, node in
                                let active = inspectedSkill == node.skill
                                Button { toggleInspect(node.skill) } label: {
                                    HStack(spacing: 5) {
                                        Text("\(idx + 1)")
                                            .font(.system(size: 10, weight: .bold).monospacedDigit())
                                            .foregroundStyle(Palette.goldBright)
                                            .frame(width: 16, height: 16)
                                            .background(Palette.goldTint, in: Circle())
                                        PassiveSpriteThumbView(node: node, size: 17)
                                        Text(node.name.pick(store.lang))
                                            .font(.system(size: 12, weight: active ? .semibold : .regular))
                                            .foregroundStyle(active ? Palette.goldBright : Palette.fg)
                                    }
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 5)
                                    .background(active ? Palette.goldTint : Palette.surface2, in: Capsule())
                                    .overlay(Capsule().strokeBorder(active ? Palette.gold : Palette.goldLine, lineWidth: 0.6))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                } else {
                    ForEach(Array(stage.ascendancyOrder.enumerated()), id: \.offset) { idx, name in
                        Text("\(idx + 1). \(name)")
                            .font(.system(size: 12.5))
                            .foregroundStyle(Palette.fg2)
                    }
                }
            }

            // 推荐项链涂油（带官方大点图标 + 3 颗情绪液）
            if let anoint = anointNode {
                Button { toggleInspect(anoint.skill) } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 7) {
                            PassiveSpriteThumbView(node: anoint, size: 22)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(store.t("builds.passive.anoint"))
                                    .font(.system(size: 10.5, weight: .medium))
                                    .foregroundStyle(Palette.muted)
                                Text(anoint.name.pick(store.lang))
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(Palette.goldBright)
                            }
                            Spacer()
                            if let recipe = anoint.recipe, !recipe.isEmpty {
                                HStack(spacing: 4) {
                                    ForEach(Array(recipe.enumerated()), id: \.offset) { _, code in
                                        Text(formatAnointEmotion(code, lang: store.lang))
                                            .font(.system(size: 10.5))
                                            .foregroundStyle(Palette.fg2)
                                            .padding(.horizontal, 6)
                                            .padding(.vertical, 2.5)
                                            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 4))
                                    }
                                }
                            }
                        }
                        if let firstStat = anoint.stats(store.lang).first {
                            Text(firstStat)
                                .font(.system(size: 11.5))
                                .foregroundStyle(Palette.fg2)
                                .lineLimit(2)
                        }
                    }
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.goldTint.opacity(0.45), in: RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.goldLine, lineWidth: 0.5))
                }
                .buttonStyle(.plain)
            }

            if !keystoneNodes.isEmpty {
                nodeChipStrip(title: store.t("builds.passive.keystones"), nodes: keystoneNodes, accent: Palette.goldBright)
            }
            if !coreNotableNodes.isEmpty {
                nodeChipStrip(title: store.t("builds.passive.coreNotables"), nodes: coreNotableNodes, accent: Palette.fg)
            }
            if !ws1Notables.isEmpty || !ws2Notables.isEmpty {
                VStack(alignment: .leading, spacing: 5) {
                    Text(store.t("builds.passive.weaponSets"))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(Palette.muted)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(ws1Notables) { n in
                                nodeChip(n, label: "\(store.t("builds.passive.ws1")) · \(n.name.pick(store.lang))", stroke: TreePalette.ws1Edge)
                            }
                            ForEach(ws2Notables) { n in
                                nodeChip(n, label: "\(store.t("builds.passive.ws2")) · \(n.name.pick(store.lang))", stroke: TreePalette.ws2Edge)
                            }
                        }
                    }
                }
            }

            if let jewels = meta?.jewelNotes, !jewels.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text(store.t("builds.passive.jewels"))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(Palette.muted)
                    ForEach(Array(jewels.enumerated()), id: \.offset) { _, jn in
                        Text("• \(jn.pick(store.lang))")
                            .font(.system(size: 12))
                            .foregroundStyle(Palette.fg2)
                    }
                }
            }

            if let sid = inspectedSkill, let node = tree.nodes[sid] {
                inlineInspector(node)
            }
        }
        .padding(12)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
        .fullScreenCover(isPresented: $fullScreenOpen) {
            PassiveTreeFullScreenView(
                tree: tree,
                stages: stages,
                initialStageKey: stage.stageKey,
                classCode: classCode,
                ascendancyLabel: ascendancyLabel,
                initialAscMode: fullScreenAscMode,
                initialFocusSkill: fullScreenFocusSkill,
                onSelectStage: onSelectStage
            )
        }
    }

    private func officialMiniPreview(isAsc: Bool) -> some View {
        let state = TreeRenderState(
            tree: tree,
            allocated: isAsc ? ascAllocatedSet : allocatedSet,
            newlyAdded: isAsc ? [] : newlyAddedSet,
            ws1: isAsc ? [] : ws1Set,
            ws2: isAsc ? [] : ws2Set,
            showWs1: !isAsc,
            showWs2: !isAsc,
            anointSkill: isAsc ? nil : meta?.anointSkill,
            ascOrderMap: ascOrderMap,
            classCode: classCode,
            ascendancyId: ascendancyId,
            isAscendancyMode: isAsc,
            focusOnly: false,
            searchMatches: [],
            selectedSkill: inspectedSkill,
            lang: store.lang
        )
        let vis = state.computeVisible()

        return Button { openFull(asc: isAsc, skill: nil) } label: {
            ZStack {
                Canvas { context, size in
                    let w = max(1.0, Double(size.width))
                    let h = max(1.0, Double(size.height))
                    let zoom: Double
                    let pan: CGPoint
                    if isAsc, let wheel = state.ascWheel(for: vis.nodes) {
                        zoom = min(w / (wheel.radius * 2.38), h / (wheel.radius * 2.38))
                        pan = CGPoint(x: w / 2.0 - wheel.cx * zoom, y: h / 2.0 - wheel.cy * zoom)
                    } else {
                        let bounds = state.mainBounds(for: vis.nodes, includeOrigin: true)
                        zoom = min(w / max(1.0, bounds.maxX - bounds.minX), h / max(1.0, bounds.maxY - bounds.minY)) * 0.94
                        let cx = (bounds.minX + bounds.maxX) / 2.0
                        let cy = (bounds.minY + bounds.maxY) / 2.0
                        pan = CGPoint(x: w / 2.0 - cx * zoom, y: h / 2.0 - cy * zoom)
                    }
                    drawOfficialPassiveTree(
                        context: &context,
                        size: size,
                        state: state,
                        atlas: .shared,
                        visibleNodes: vis.nodes,
                        masteryNodes: vis.masteries,
                        pan: pan,
                        zoom: zoom,
                        isMini: true,
                        showAscLabelsInMini: isAsc
                    )
                }
                .frame(height: 220)
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.goldLine, lineWidth: 0.7))

                VStack {
                    HStack {
                        Spacer()
                        Text("\(store.t("builds.passive.openFull")) ↗")
                            .font(.system(size: 10.5, weight: .semibold))
                            .foregroundStyle(TreePalette.goldBright)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3.5)
                            .background(Color.black.opacity(0.72), in: RoundedRectangle(cornerRadius: 5))
                            .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(TreePalette.goldEdge.opacity(0.55), lineWidth: 0.6))
                    }
                    Spacer()
                    HStack(spacing: 8) {
                        if isAsc {
                            legendDot(TreePalette.goldBright, "\(ascendancyLabel) · \(store.t("builds.passive.ascPoints", ["n": "\(max(0, stage.ascendancyNodes.count - 1))"]))")
                        } else {
                            legendDot(TreePalette.goldBright, store.t("builds.passive.points", ["n": "\(max(0, stage.passiveNodes.count - 1))"]))
                            if !newlyAddedSet.isEmpty {
                                legendDot(TreePalette.newEdge, "+\(newlyAddedSet.count) \(store.t("builds.passive.newInStage"))")
                            }
                            if !ws1Set.isEmpty {
                                legendDot(TreePalette.ws1Edge, store.t("builds.passive.ws1"))
                            }
                            if !ws2Set.isEmpty {
                                legendDot(TreePalette.ws2Edge, store.t("builds.passive.ws2"))
                            }
                        }
                        Spacer()
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.black.opacity(0.68), in: RoundedRectangle(cornerRadius: 5))
                }
                .padding(8)
            }
        }
        .buttonStyle(.plain)
    }

    private func legendDot(_ color: Color, _ label: String) -> some View {
        HStack(spacing: 4) {
            Circle().fill(color).frame(width: 6, height: 6)
            Text(label).font(.system(size: 10.5)).foregroundStyle(Color(white: 0.90))
        }
    }

    private func nodeChipStrip(title: String, nodes: [PassiveNode], accent: Color) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title)
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(Palette.muted)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(nodes) { n in
                        nodeChip(n, label: n.name.pick(store.lang), stroke: n.kind == "keystone" ? Palette.goldLine : Palette.border, textColor: accent)
                    }
                }
            }
        }
    }

    private func nodeChip(_ n: PassiveNode, label: String, stroke: Color, textColor: Color = Palette.fg2) -> some View {
        let active = inspectedSkill == n.skill
        return Button { toggleInspect(n.skill) } label: {
            HStack(spacing: 5) {
                PassiveSpriteThumbView(node: n, size: 16)
                Text(label)
                    .font(.system(size: 11.5, weight: active ? .semibold : .regular))
                    .foregroundStyle(active ? Palette.goldBright : textColor)
            }
            .padding(.leading, 5)
            .padding(.trailing, 9)
            .padding(.vertical, 4.5)
            .background(active ? Palette.goldTint : Palette.surface2, in: Capsule())
            .overlay(Capsule().strokeBorder(active ? Palette.gold : stroke, lineWidth: 0.6))
        }
        .buttonStyle(.plain)
    }

    private func inlineInspector(_ node: PassiveNode) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 7) {
                PassiveSpriteThumbView(node: node, size: 22)
                Text(passiveNodeKindLabel(node.kind, lang: store.lang))
                    .font(.system(size: 10.5, weight: .semibold))
                    .foregroundStyle(Palette.goldBright)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 4))
                Text(node.name.pick(store.lang))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
                Button { openFull(asc: node.ascendancyId != nil, skill: node.skill) } label: {
                    Text("\(store.t("builds.passive.openFull")) ↗")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Palette.gold)
                }
                .buttonStyle(.plain)
                Button { inspectedSkill = nil } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(Palette.muted)
                        .frame(width: 24, height: 24)
                }
                .buttonStyle(.plain)
            }
            ForEach(Array(node.stats(store.lang).enumerated()), id: \.offset) { _, line in
                Text("• \(line)")
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.fg2)
            }
            if let recipe = node.recipe, !recipe.isEmpty {
                HStack(spacing: 5) {
                    Text("\(store.t("builds.passive.anoint")):")
                        .font(.system(size: 11))
                        .foregroundStyle(Palette.muted)
                    ForEach(Array(recipe.enumerated()), id: \.offset) { _, code in
                        Text(formatAnointEmotion(code, lang: store.lang))
                            .font(.system(size: 11))
                            .foregroundStyle(Palette.goldBright)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Palette.surface, in: RoundedRectangle(cornerRadius: 4))
                    }
                }
            }
        }
        .padding(10)
        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.goldLine, lineWidth: 0.6))
    }

    private func toggleInspect(_ skill: Int) {
        withAnimation(.easeOut(duration: 0.15)) {
            inspectedSkill = inspectedSkill == skill ? nil : skill
        }
    }

    private func openFull(asc: Bool, skill: Int?) {
        fullScreenAscMode = asc
        fullScreenFocusSkill = skill
        fullScreenOpen = true
    }
}

// MARK: - 第 2 层：全屏官网级 120fps 原生双指缩放天赋星图

private struct PassiveTreeFullScreenView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    let tree: PassiveTreeData
    let stages: [BuildStage]
    let initialStageKey: String
    let classCode: String
    let ascendancyLabel: String
    let initialAscMode: Bool
    let initialFocusSkill: Int?
    let onSelectStage: (String) -> Void

    @State private var stageKey: String = ""
    @State private var isAscMode: Bool = false
    /// 默认展示完整官方星图，保留「仅看已点」开关
    @State private var focusOnly: Bool = false
    @State private var showWs1: Bool = true
    @State private var showWs2: Bool = true
    @State private var searchOpen: Bool = false
    @State private var searchQuery: String = ""
    @State private var selectedSkill: Int?
    @State private var summaryOpen: Bool = false

    @State private var canvasSize: CGSize = CGSize(width: 390, height: 660)
    @State private var pan: CGPoint = .zero
    @State private var zoom: Double = 0.05
    @State private var dragStartPan: CGPoint?
    @State private var pinchStartZoom: Double?
    @State private var pinchStartPan: CGPoint?

    private var stage: BuildStage {
        stages.first { $0.stageKey == stageKey } ?? stages.last ?? stages.first!
    }
    private var prevStage: BuildStage? {
        guard let idx = stages.firstIndex(where: { $0.stageKey == stage.stageKey }), idx > 0 else { return nil }
        return stages[idx - 1]
    }
    private var ascendancyId: String? { stage.passiveMeta?.ascendancyId }
    private var allocatedSet: Set<Int> {
        Set(isAscMode ? stage.ascendancyNodes : stage.passiveNodes)
    }
    private var newlyAddedSet: Set<Int> {
        guard let prev = prevStage else { return [] }
        let prevIds = Set(isAscMode ? prev.ascendancyNodes : prev.passiveNodes)
        return allocatedSet.subtracting(prevIds)
    }
    private var ws1Set: Set<Int> { isAscMode ? [] : Set(stage.passiveMeta?.weaponSet1 ?? []) }
    private var ws2Set: Set<Int> { isAscMode ? [] : Set(stage.passiveMeta?.weaponSet2 ?? []) }

    private var ascOrderMap: [Int: Int] {
        let orderIdx = Dictionary(uniqueKeysWithValues: stage.ascendancyOrder.enumerated().map { ($1.lowercased(), $0) })
        var out: [Int: Int] = [:]
        for id in stage.ascendancyNodes {
            guard let n = tree.nodes[id], n.kind == "asc_notable",
                  let ord = orderIdx[n.name.en.lowercased()] else { continue }
            out[n.skill] = ord + 1
        }
        return out
    }

    private var searchMatches: Set<Int> {
        let q = normalizeForMatch(searchQuery.trimmingCharacters(in: .whitespacesAndNewlines))
        if q.isEmpty { return [] }
        var out = Set<Int>()
        for n in tree.nodes.values {
            if n.kind == "mastery" { continue }
            if isAscMode && n.ascendancyId == nil { continue }
            if !isAscMode && n.ascendancyId != nil { continue }
            if n.searchKey.contains(q) { out.insert(n.skill) }
        }
        return out
    }

    private var renderState: TreeRenderState {
        TreeRenderState(
            tree: tree,
            allocated: allocatedSet,
            newlyAdded: newlyAddedSet,
            ws1: ws1Set,
            ws2: ws2Set,
            showWs1: showWs1,
            showWs2: showWs2,
            anointSkill: stage.passiveMeta?.anointSkill,
            ascOrderMap: ascOrderMap,
            classCode: classCode,
            ascendancyId: ascendancyId,
            isAscendancyMode: isAscMode,
            focusOnly: focusOnly,
            searchMatches: searchMatches,
            selectedSkill: selectedSkill,
            lang: store.lang
        )
    }

    var body: some View {
        VStack(spacing: 0) {
            topControls
            if searchOpen {
                SearchBar(text: $searchQuery, prompt: store.t("builds.passive.search"))
                    .overlay(alignment: .trailing) {
                        if !searchQuery.trimmingCharacters(in: .whitespaces).isEmpty {
                            Text(store.t("builds.passive.matched", ["n": "\(searchMatches.count)"]))
                                .font(.system(size: 11).monospacedDigit())
                                .foregroundStyle(Palette.goldBright)
                                .padding(.trailing, 46)
                        }
                    }
            }
            Hairline()

            GeometryReader { geo in
                let vis = renderState.computeVisible()
                ZStack(alignment: .bottom) {
                    Canvas { context, size in
                        drawOfficialPassiveTree(
                            context: &context,
                            size: size,
                            state: renderState,
                            atlas: .shared,
                            visibleNodes: vis.nodes,
                            masteryNodes: vis.masteries,
                            pan: pan,
                            zoom: zoom,
                            isMini: false
                        )
                    }
                    .gesture(
                        DragGesture(minimumDistance: 2)
                            .onChanged { val in
                                if dragStartPan == nil { dragStartPan = pan }
                                guard let base = dragStartPan else { return }
                                pan = CGPoint(x: base.x + val.translation.width, y: base.y + val.translation.height)
                            }
                            .onEnded { _ in dragStartPan = nil }
                    )
                    .simultaneousGesture(
                        MagnifyGesture()
                            .onChanged { val in
                                if pinchStartZoom == nil {
                                    pinchStartZoom = zoom
                                    pinchStartPan = pan
                                }
                                guard let z0 = pinchStartZoom, let p0 = pinchStartPan else { return }
                                let nextZoom = max(0.014, min(0.42, z0 * Double(val.magnification)))
                                let cx = Double(geo.size.width) * 0.5
                                let cy = Double(geo.size.height) * 0.5
                                let wx = (cx - p0.x) / z0
                                let wy = (cy - p0.y) / z0
                                zoom = nextZoom
                                pan = CGPoint(x: cx - wx * nextZoom, y: cy - wy * nextZoom)
                            }
                            .onEnded { _ in
                                pinchStartZoom = nil
                                pinchStartPan = nil
                            }
                    )
                    .simultaneousGesture(
                        SpatialTapGesture()
                            .onEnded { val in
                                handleTap(at: val.location, visible: vis.nodes)
                            }
                    )
                    .onAppear {
                        canvasSize = geo.size
                        fitCamera(to: initialFocusSkill.flatMap { tree.nodes[$0] }, size: geo.size)
                    }
                    .onChange(of: geo.size) { _, next in
                        canvasSize = next
                    }

                    // 右下角一键切换固定升华圆盘 FAB（未选中节点时悬浮）
                    if selectedSkill == nil, let ascId = ascendancyId {
                        HStack {
                            Spacer()
                            Button {
                                isAscMode.toggle()
                                selectedSkill = nil
                            } label: {
                                HStack(spacing: 7) {
                                    if let img = PassiveTreeAtlasCache.shared.ascImage(ascId) {
                                        Image(uiImage: img)
                                            .resizable()
                                            .scaledToFill()
                                            .frame(width: 30, height: 30)
                                            .clipShape(Circle())
                                            .overlay(Circle().strokeBorder(TreePalette.goldBright, lineWidth: 0.8))
                                    }
                                    Text(isAscMode ? store.t("builds.passive.mainTree") : store.t("builds.passive.ascTree"))
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundStyle(TreePalette.goldBright)
                                }
                                .padding(.leading, 5)
                                .padding(.trailing, 11)
                                .padding(.vertical, 5)
                                .background(Color(red: 0.08, green: 0.06, blue: 0.04, opacity: 0.92), in: Capsule())
                                .overlay(Capsule().strokeBorder(TreePalette.goldEdge, lineWidth: 0.8))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 14)
                        .padding(.bottom, 16)
                    }

                    if let sid = selectedSkill, let node = tree.nodes[sid] {
                        floatingNodeSheet(node)
                            .padding(.horizontal, 12)
                            .padding(.bottom, 12)
                            .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                }
            }
            .background(TreePalette.bgObsidian)
        }
        .background(Palette.bgDeep.ignoresSafeArea())
        .onAppear {
            PassiveTreeAtlasCache.shared.ensureCoreLoaded()
            stageKey = initialStageKey
            isAscMode = initialAscMode
            selectedSkill = initialFocusSkill
        }
        .onChange(of: isAscMode) { _, _ in
            fitCamera(to: nil, size: canvasSize)
        }
        .onChange(of: searchQuery) { _, _ in
            if let firstId = searchMatches.first, let node = tree.nodes[firstId] {
                fitCamera(to: node, size: canvasSize)
            }
        }
        .sheet(isPresented: $summaryOpen) {
            summarySheet
        }
    }

    private var topControls: some View {
        let mainPts = max(0, stage.passiveNodes.count - 1)
        let ascPts = max(0, stage.ascendancyNodes.count - 1)
        return VStack(spacing: 8) {
            HStack(spacing: 8) {
                Button { dismiss() } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Palette.fg)
                        .frame(width: 34, height: 34)
                        .background(Palette.surface2, in: Circle())
                }
                .buttonStyle(.plain)

                if let ascId = ascendancyId, let img = PassiveTreeAtlasCache.shared.ascImage(ascId) {
                    Image(uiImage: img)
                        .resizable()
                        .scaledToFill()
                        .frame(width: 28, height: 28)
                        .clipShape(Circle())
                        .overlay(Circle().strokeBorder(Palette.gold, lineWidth: 0.8))
                }

                VStack(alignment: .leading, spacing: 1) {
                    Text(ascendancyLabel)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Palette.fg)
                        .lineLimit(1)
                    Text("\(store.t("builds.passive.points", ["n": "\(mainPts)"])) · \(store.t("builds.passive.ascPoints", ["n": "\(ascPts)"]))")
                        .font(.system(size: 10.5).monospacedDigit())
                        .foregroundStyle(Palette.muted)
                }

                Spacer()

                Button { searchOpen.toggle() } label: {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 14))
                        .foregroundStyle(searchOpen ? Palette.goldBright : Palette.fg2)
                        .frame(width: 34, height: 34)
                        .background(searchOpen ? Palette.goldTint : Palette.surface2, in: Circle())
                }
                .buttonStyle(.plain)

                Button { summaryOpen = true } label: {
                    Image(systemName: "list.bullet.rectangle")
                        .font(.system(size: 14))
                        .foregroundStyle(Palette.fg2)
                        .frame(width: 34, height: 34)
                        .background(Palette.surface2, in: Circle())
                }
                .buttonStyle(.plain)

                Button { fitCamera(to: nil, size: canvasSize) } label: {
                    Image(systemName: "scope")
                        .font(.system(size: 14))
                        .foregroundStyle(Palette.fg2)
                        .frame(width: 34, height: 34)
                        .background(Palette.surface2, in: Circle())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    if stages.count > 1 {
                        ForEach(stages) { st in
                            let on = st.stageKey == stage.stageKey
                            Button {
                                stageKey = st.stageKey
                                onSelectStage(st.stageKey)
                            } label: {
                                Text(store.t("builds.stage.\(st.stageKey)"))
                                    .font(.system(size: 11.5, weight: on ? .semibold : .regular))
                                    .foregroundStyle(on ? Palette.goldBright : Palette.fg2)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(on ? Palette.goldTint : Palette.surface2, in: Capsule())
                                    .overlay(Capsule().strokeBorder(on ? Palette.gold : Palette.borderSoft, lineWidth: 0.6))
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    if ascendancyId != nil {
                        Button { isAscMode.toggle() } label: {
                            Text(isAscMode ? store.t("builds.passive.ascTree") : store.t("builds.passive.mainTree"))
                                .font(.system(size: 11.5, weight: .semibold))
                                .foregroundStyle(Palette.goldBright)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(Palette.goldTint, in: Capsule())
                                .overlay(Capsule().strokeBorder(Palette.goldDim, lineWidth: 0.6))
                        }
                        .buttonStyle(.plain)
                    }

                    if !isAscMode {
                        Button { focusOnly.toggle() } label: {
                            Text(focusOnly ? store.t("builds.passive.focusMode") : store.t("builds.passive.fullTree"))
                                .font(.system(size: 11.5, weight: focusOnly ? .semibold : .regular))
                                .foregroundStyle(focusOnly ? Palette.goldBright : Palette.fg2)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(focusOnly ? Palette.goldTint : Palette.surface2, in: Capsule())
                                .overlay(Capsule().strokeBorder(focusOnly ? Palette.gold : Palette.borderSoft, lineWidth: 0.6))
                        }
                        .buttonStyle(.plain)

                        if !ws1Set.isEmpty {
                            Button { showWs1.toggle() } label: {
                                Text(store.t("builds.passive.ws1"))
                                    .font(.system(size: 11.5, weight: showWs1 ? .semibold : .regular))
                                    .foregroundStyle(showWs1 ? TreePalette.ws1Edge : Palette.muted)
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 5)
                                    .background(Palette.surface2, in: Capsule())
                                    .overlay(Capsule().strokeBorder(showWs1 ? TreePalette.ws1Edge : Palette.borderSoft, lineWidth: 0.6))
                            }
                            .buttonStyle(.plain)
                        }
                        if !ws2Set.isEmpty {
                            Button { showWs2.toggle() } label: {
                                Text(store.t("builds.passive.ws2"))
                                    .font(.system(size: 11.5, weight: showWs2 ? .semibold : .regular))
                                    .foregroundStyle(showWs2 ? TreePalette.ws2Edge : Palette.muted)
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 5)
                                    .background(Palette.surface2, in: Capsule())
                                    .overlay(Capsule().strokeBorder(showWs2 ? TreePalette.ws2Edge : Palette.borderSoft, lineWidth: 0.6))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(.horizontal, 12)
            }
        }
        .padding(.vertical, 8)
        .background(Palette.bgDeep)
    }

    private func floatingNodeSheet(_ node: PassiveNode) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                PassiveSpriteThumbView(node: node, size: 24)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 6) {
                        Text(passiveNodeKindLabel(node.kind, lang: store.lang))
                            .font(.system(size: 10.5, weight: .semibold))
                            .foregroundStyle(TreePalette.goldBright)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color(red: 0.25, green: 0.18, blue: 0.08), in: RoundedRectangle(cornerRadius: 4))
                        Text(node.name.pick(store.lang))
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(TreePalette.goldBright)
                            .lineLimit(1)
                    }
                    if node.name.en != node.name.pick(store.lang) {
                        Text(node.name.en)
                            .font(.system(size: 11))
                            .foregroundStyle(Color(red: 0.72, green: 0.68, blue: 0.56))
                    }
                }
                Spacer()
                Button { selectedSkill = nil } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Color(white: 0.7))
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
            }
            ForEach(Array(node.stats(store.lang).enumerated()), id: \.offset) { _, line in
                Text("• \(line)")
                    .font(.system(size: 12.5))
                    .foregroundStyle(Color(red: 0.60, green: 0.76, blue: 1.0))
            }
            if let recipe = node.recipe, !recipe.isEmpty {
                HStack(spacing: 5) {
                    Text("\(store.t("builds.passive.anoint")):")
                        .font(.system(size: 11))
                        .foregroundStyle(Color(red: 0.75, green: 0.70, blue: 0.58))
                    ForEach(Array(recipe.enumerated()), id: \.offset) { _, code in
                        Text(formatAnointEmotion(code, lang: store.lang))
                            .font(.system(size: 11))
                            .foregroundStyle(TreePalette.goldBright)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color(red: 0.17, green: 0.13, blue: 0.08), in: RoundedRectangle(cornerRadius: 4))
                    }
                }
            }
        }
        .padding(12)
        .background(Color(red: 0.07, green: 0.055, blue: 0.04, opacity: 0.96), in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(TreePalette.goldEdge.opacity(0.75), lineWidth: 0.9))
    }

    private var summarySheet: some View {
        let lines = summarizePassiveStats(
            tree: tree,
            nodeIds: stage.passiveNodes + stage.ascendancyNodes,
            lang: store.lang
        )
        return NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                        Text("• \(line)")
                            .font(.system(size: 13))
                            .foregroundStyle(Palette.fg2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(16)
            }
            .background(Palette.bg)
            .navigationTitle(store.t("builds.passive.statsSummary"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(store.t("builds.passive.close")) { summaryOpen = false }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func handleTap(at loc: CGPoint, visible: [PassiveNode]) {
        let wx = (Double(loc.x) - Double(pan.x)) / zoom
        let wy = (Double(loc.y) - Double(pan.y)) / zoom
        var best: PassiveNode?
        var bestDist = Double.infinity
        for n in visible {
            if n.kind == "class_start" { continue }
            let hitR = max(worldRadius(for: n.kind) * 1.25, 24.0 / zoom)
            let d = hypot(n.x - wx, n.y - wy)
            if d <= hitR && d < bestDist {
                bestDist = d
                best = n
            }
        }
        if let best {
            withAnimation(.easeOut(duration: 0.14)) { selectedSkill = best.skill }
            return
        }
        // 点按主树中央固定升华油画圆盘 → 直达升华树
        if !isAscMode && ascendancyId != nil && hypot(wx, wy) <= mainMedallionWorldRadius {
            selectedSkill = nil
            isAscMode = true
            return
        }
        withAnimation(.easeOut(duration: 0.14)) { selectedSkill = nil }
    }

    private func fitCamera(to target: PassiveNode?, size: CGSize) {
        let w = max(1.0, Double(size.width))
        let h = max(1.0, Double(size.height))
        if let target {
            let z = isAscMode ? 0.16 : 0.12
            zoom = z
            pan = CGPoint(x: w / 2.0 - target.x * z, y: h / 2.0 - target.y * z)
            return
        }
        let vis = renderState.computeVisible()
        if isAscMode, let wheel = renderState.ascWheel(for: vis.nodes) {
            let z = max(0.025, min(0.24, min(w, h) / (wheel.radius * 2.48)))
            zoom = z
            pan = CGPoint(x: w / 2.0 - wheel.cx * z, y: h / 2.0 - wheel.cy * z)
            return
        }
        let bounds = renderState.mainBounds(for: vis.nodes, includeOrigin: true)
        let z = max(0.016, min(0.18, min(w / max(1.0, bounds.maxX - bounds.minX), h / max(1.0, bounds.maxY - bounds.minY)) * 0.88))
        let cx = (bounds.minX + bounds.maxX) / 2.0
        let cy = (bounds.minY + bounds.maxY) / 2.0
        zoom = z
        pan = CGPoint(x: w / 2.0 - cx * z, y: h / 2.0 - cy * z)
    }
}
