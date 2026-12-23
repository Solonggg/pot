// 官方 PoE2 1.0 官网级天赋树三层渐进式视图（iOS 原生高性能版）：
//   - PassiveTreeIndex：预解析主树/升华节点与连线、节点→邻接边索引、2D 空间网格（1600 世界单位/格）；
//   - PassiveTreeAssetEngine + PassiveTreeAtlasCache：
//       * 100% 后台线程解码官方图集 WebP（preparingForDisplay 预解压缩，主线程 0 I/O、0 解码）；
//       * 后台一次性烘焙 1536×1536 静态主树底图（5,180 条暗态弧线 + 4,916 个未点节点 + 435 个簇心星纹），
//         概览/中距缩放下整张 5,000 点底图仅需 1 次 GPU 贴图绘制，近距缩放由空间网格裁剪仅绘视口内 ~80 点；
//       * 详情页 220pt 预览画布异步后台离屏渲染为 Retina UIImage 并进 NSCache，推入/滚动/点芯片 0ms 卡顿；
//   - PassiveTreeFullScreenView：全屏 120fps ProMotion 双指缩放星图，彻底消除 drawLayer 离屏 Pass 与
//     手势帧内的 computeVisible() 重算，支持中央固定升华圆盘直达、阶段切换、武器套 I/II、搜索与汇总抽屉。
// author: wangjie
import SwiftUI
import UIKit

private let mainCircleWorldSize: Double = 3620
private let mainMedallionWorldRadius: Double = 1430

/// 静态主树底图烘焙参数：覆盖主树完整外接矩形（实测 [-12800, 12638] × [-12392, 12655]）
private let staticMainMin: Double = -13200
private let staticMainSpan: Double = 26400
private let staticMainPixelSize: Int = 1536
/// 低于该缩放倍数时直接复用静态底图（1 次 GPU blit）；高于该值视口仅 ~60–150 点，切空间网格全分辨率实时绘制
private let staticMainZoomCutoff: Double = 0.064
private let spatialGridCell: Double = 1600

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

// MARK: - 空间网格与预计算天赋树索引（每棵树只构建一次）

private struct ResolvedPassiveEdge: Sendable {
    let edge: PassiveEdge
    let na: PassiveNode
    let nb: PassiveNode
}

private struct AscWheelBounds: Sendable {
    let cx: Double
    let cy: Double
    let radius: Double
}

private final class PassiveTreeIndex: @unchecked Sendable {
    let version: String
    let nodeCount: Int
    let edgeCount: Int

    let mainNodes: [PassiveNode]
    let mainKeystones: [PassiveNode]
    let masteryNodes: [PassiveNode]
    let mainEdges: [ResolvedPassiveEdge]
    let mainEdgeIndicesByNode: [Int: [Int]]
    let nodesByAsc: [String: [PassiveNode]]
    let edgesByAsc: [String: [ResolvedPassiveEdge]]
    let ascWheels: [String: AscWheelBounds]

    private let mainGrid: [Int64: [PassiveNode]]
    private let masteryGrid: [Int64: [PassiveNode]]

    init(tree: PassiveTreeData) {
        self.version = tree.version
        self.nodeCount = tree.nodes.count
        self.edgeCount = tree.edges.count

        var mNodes: [PassiveNode] = []
        var mKeystones: [PassiveNode] = []
        var mastNodes: [PassiveNode] = []
        var ascNodesMap: [String: [PassiveNode]] = [:]
        var mGrid: [Int64: [PassiveNode]] = [:]
        var mastGrid: [Int64: [PassiveNode]] = [:]

        mNodes.reserveCapacity(5000)
        mastNodes.reserveCapacity(460)

        for n in tree.nodes.values {
            if let asc = n.ascendancyId {
                if n.kind != "mastery" {
                    ascNodesMap[asc, default: []].append(n)
                }
            } else if n.kind == "mastery" {
                mastNodes.append(n)
                let k = Self.gridKey(x: n.x, y: n.y)
                mastGrid[k, default: []].append(n)
            } else {
                mNodes.append(n)
                if n.kind == "keystone" { mKeystones.append(n) }
                let k = Self.gridKey(x: n.x, y: n.y)
                mGrid[k, default: []].append(n)
            }
        }

        // Witch3b 共用 Witch3 部分连线与节点
        if let w3 = ascNodesMap["Witch3"], !w3.isEmpty {
            var merged = ascNodesMap["Witch3b"] ?? []
            let existing = Set(merged.map(\.skill))
            for n in w3 where !existing.contains(n.skill) {
                merged.append(n)
            }
            ascNodesMap["Witch3b"] = merged
        }

        var mEdges: [ResolvedPassiveEdge] = []
        var mEdgesByNode: [Int: [Int]] = [:]
        var ascEdgesMap: [String: [ResolvedPassiveEdge]] = [:]
        mEdges.reserveCapacity(5400)

        for e in tree.edges {
            guard let na = tree.nodes[e.a], let nb = tree.nodes[e.b] else { continue }
            if na.kind == "mastery" || nb.kind == "mastery" { continue }
            if na.ascendancyId == nil && nb.ascendancyId == nil {
                let idx = mEdges.count
                mEdges.append(ResolvedPassiveEdge(edge: e, na: na, nb: nb))
                mEdgesByNode[e.a, default: []].append(idx)
                mEdgesByNode[e.b, default: []].append(idx)
            } else if let aAsc = na.ascendancyId, let bAsc = nb.ascendancyId {
                if aAsc == bAsc {
                    ascEdgesMap[aAsc, default: []].append(ResolvedPassiveEdge(edge: e, na: na, nb: nb))
                    if aAsc == "Witch3" {
                        ascEdgesMap["Witch3b", default: []].append(ResolvedPassiveEdge(edge: e, na: na, nb: nb))
                    }
                } else if (aAsc == "Witch3" || aAsc == "Witch3b") && (bAsc == "Witch3" || bAsc == "Witch3b") {
                    ascEdgesMap["Witch3b", default: []].append(ResolvedPassiveEdge(edge: e, na: na, nb: nb))
                }
            }
        }

        var wheels: [String: AscWheelBounds] = [:]
        for (asc, nodes) in ascNodesMap {
            guard let first = nodes.first else { continue }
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
            wheels[asc] = AscWheelBounds(cx: cx, cy: cy, radius: maxD + 320.0)
        }

        self.mainNodes = mNodes
        self.mainKeystones = mKeystones
        self.masteryNodes = mastNodes
        self.mainEdges = mEdges
        self.mainEdgeIndicesByNode = mEdgesByNode
        self.nodesByAsc = ascNodesMap
        self.edgesByAsc = ascEdgesMap
        self.ascWheels = wheels
        self.mainGrid = mGrid
        self.masteryGrid = mastGrid
    }

    func matches(_ tree: PassiveTreeData) -> Bool {
        version == tree.version && nodeCount == tree.nodes.count && edgeCount == tree.edges.count
    }

    func ascNodes(for ascId: String?) -> [PassiveNode] {
        guard let id = ascId else { return [] }
        return nodesByAsc[id] ?? []
    }

    func ascEdges(for ascId: String?) -> [ResolvedPassiveEdge] {
        guard let id = ascId else { return [] }
        return edgesByAsc[id] ?? []
    }

    func ascWheel(for ascId: String?) -> AscWheelBounds? {
        guard let id = ascId else { return nil }
        return ascWheels[id]
    }

    func queryMain(minX: Double, maxX: Double, minY: Double, maxY: Double) -> [PassiveNode] {
        Self.queryGrid(mainGrid, minX: minX, maxX: maxX, minY: minY, maxY: maxY)
    }

    func queryMastery(minX: Double, maxX: Double, minY: Double, maxY: Double) -> [PassiveNode] {
        Self.queryGrid(masteryGrid, minX: minX, maxX: maxX, minY: minY, maxY: maxY)
    }

    private static func gridKey(x: Double, y: Double) -> Int64 {
        let gx = Int32(floor(x / spatialGridCell))
        let gy = Int32(floor(y / spatialGridCell))
        return (Int64(gx) << 32) | Int64(UInt32(bitPattern: gy))
    }

    private static func queryGrid(
        _ grid: [Int64: [PassiveNode]],
        minX: Double,
        maxX: Double,
        minY: Double,
        maxY: Double
    ) -> [PassiveNode] {
        let x0 = Int32(floor(minX / spatialGridCell))
        let x1 = Int32(floor(maxX / spatialGridCell))
        let y0 = Int32(floor(minY / spatialGridCell))
        let y1 = Int32(floor(maxY / spatialGridCell))
        var out: [PassiveNode] = []
        out.reserveCapacity(160)
        for gx in x0...x1 {
            let hi = Int64(gx) << 32
            for gy in y0...y1 {
                let key = hi | Int64(UInt32(bitPattern: gy))
                if let bucket = grid[key] {
                    for n in bucket where n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY {
                        out.append(n)
                    }
                }
            }
        }
        return out
    }
}

// MARK: - 线程安全的官方图集解码、静态底图烘焙与离屏预览引擎

private struct PassiveAtlasMeta: Decodable, Sendable {
    let version: String
    let skillsSize: [Int]
    let frameSize: [Int]
    let masterySize: [Int]
    let skills: [String: [Int]]
    let frames: [String: [Int]]
    let mastery: [String: [Int]]
    let ascIds: [String]
}

private struct MiniPreviewRequest: Sendable {
    let cacheKey: String
    let tree: PassiveTreeData
    let allocated: Set<Int>
    let newlyAdded: Set<Int>
    let ws1: Set<Int>
    let ws2: Set<Int>
    let anointSkill: Int?
    let ascOrderMap: [Int: Int]
    let classCode: String
    let ascendancyId: String?
    let isAsc: Bool
    let lang: Lang
    let width: Double
    let height: Double
}

private final class PassiveTreeAssetEngine: @unchecked Sendable {
    static let shared = PassiveTreeAssetEngine()

    private let lock = NSLock()
    private let coreLoadLock = NSLock()
    private let bakeLock = NSLock()
    private var coreLoaded = false
    private var meta: PassiveAtlasMeta?
    private var skillsCG: CGImage?
    private var skillsDisabledCG: CGImage?
    private var frameCG: CGImage?
    private var masteryCG: CGImage?
    private var backgroundCG: CGImage?
    private var backgroundUI: UIImage?
    private var mainCircleCG: CGImage?
    private var mainCircleUI: UIImage?
    private var mainCircleActiveCG: CGImage?
    private var mainCircleActiveUI: UIImage?

    private var ascCGs: [String: CGImage] = [:]
    private var ascUIs: [String: UIImage] = [:]
    private var croppedSkillCGs: [String: CGImage] = [:]
    private var croppedSkillUIs: [String: UIImage] = [:]
    private var croppedFrameCGs: [String: CGImage] = [:]
    private var croppedFrameUIs: [String: UIImage] = [:]
    private var croppedMasteryCGs: [String: CGImage] = [:]
    private var croppedMasteryUIs: [String: UIImage] = [:]

    private var cachedIndex: PassiveTreeIndex?
    private var staticBackdropKey: String?
    private var staticBackdropUI: UIImage?
    private var staticBackdropCG: CGImage?

    private let previewCache: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.countLimit = 48
        return c
    }()

    func invalidate() {
        lock.lock()
        coreLoaded = false
        meta = nil
        skillsCG = nil
        skillsDisabledCG = nil
        frameCG = nil
        masteryCG = nil
        backgroundCG = nil
        backgroundUI = nil
        mainCircleCG = nil
        mainCircleUI = nil
        mainCircleActiveCG = nil
        mainCircleActiveUI = nil
        ascCGs.removeAll()
        ascUIs.removeAll()
        croppedSkillCGs.removeAll()
        croppedSkillUIs.removeAll()
        croppedFrameCGs.removeAll()
        croppedFrameUIs.removeAll()
        croppedMasteryCGs.removeAll()
        croppedMasteryUIs.removeAll()
        cachedIndex = nil
        staticBackdropKey = nil
        staticBackdropUI = nil
        staticBackdropCG = nil
        lock.unlock()
        previewCache.removeAllObjects()
    }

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

    /// 后台线程一次性将 WebP 光栅化为未压缩 BGRA 内存位图：
    /// 彻底避免后续数百次 CGImage.cropping(to:) 反复触发 ImageIO 在主/后台线程整张重解 WebP（消除 446ms 卡顿与 >7s 烘焙阻塞）
    private func decodeImageOffMain(_ rel: String) -> (ui: UIImage, cg: CGImage)? {
        guard let p = resolvePath(rel),
              let raw = UIImage(contentsOfFile: p),
              let srcCG = raw.cgImage else { return nil }
        let w = srcCG.width, h = srcCG.height
        guard w > 0, h > 0 else { return nil }
        let cs = CGColorSpaceCreateDeviceRGB()
        let info = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: info) else {
            return (raw, srcCG)
        }
        ctx.draw(srcCG, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard let rasterCG = ctx.makeImage() else { return (raw, srcCG) }
        return (UIImage(cgImage: rasterCG, scale: 1.0, orientation: .up), rasterCG)
    }

    var isCoreReady: Bool {
        lock.lock()
        defer { lock.unlock() }
        return meta != nil && skillsCG != nil && frameCG != nil
    }

    var hasBackdrop: Bool {
        lock.lock()
        defer { lock.unlock() }
        return staticBackdropUI != nil
    }

    /// 仅由后台线程调用：解码全部 7 张核心图集与 atlas-meta.json（加串行锁避免并发重复解码）
    func loadCoreBlocking() -> Bool {
        lock.lock()
        if coreLoaded {
            let ready = meta != nil && skillsCG != nil && frameCG != nil
            lock.unlock()
            return ready
        }
        lock.unlock()

        coreLoadLock.lock()
        defer { coreLoadLock.unlock() }
        lock.lock()
        if coreLoaded {
            let ready = meta != nil && skillsCG != nil && frameCG != nil
            lock.unlock()
            return ready
        }
        lock.unlock()

        var decodedMeta: PassiveAtlasMeta?
        if let metaPath = resolvePath("passive-tree/atlas-meta.json"),
           let data = try? Data(contentsOf: URL(fileURLWithPath: metaPath)) {
            decodedMeta = try? JSONDecoder().decode(PassiveAtlasMeta.self, from: data)
        }
        let skills = decodeImageOffMain("passive-tree/skills.webp")
        let skillsDis = decodeImageOffMain("passive-tree/skills-disabled.webp")
        let frame = decodeImageOffMain("passive-tree/frame.webp")
        let mastery = decodeImageOffMain("passive-tree/mastery.webp")
        let bg = decodeImageOffMain("passive-tree/background.webp")
        let mc = decodeImageOffMain("passive-tree/main-circle.webp")
        let mca = decodeImageOffMain("passive-tree/main-circle-active.webp")

        lock.lock()
        coreLoaded = true
        meta = decodedMeta
        skillsCG = skills?.cg
        skillsDisabledCG = skillsDis?.cg
        frameCG = frame?.cg
        masteryCG = mastery?.cg
        backgroundCG = bg?.cg
        backgroundUI = bg?.ui
        mainCircleCG = mc?.cg
        mainCircleUI = mc?.ui
        mainCircleActiveCG = mca?.cg
        mainCircleActiveUI = mca?.ui
        let ready = meta != nil && skillsCG != nil && frameCG != nil
        lock.unlock()
        return ready
    }

    /// 仅由后台线程调用：按需预解码单个固定升华油画圆盘
    func loadAscBlocking(_ id: String) -> Bool {
        guard !id.isEmpty else { return false }
        lock.lock()
        if ascUIs[id] != nil {
            lock.unlock()
            return false
        }
        lock.unlock()
        guard let decoded = decodeImageOffMain("passive-tree/asc-\(id).webp") else { return false }
        lock.lock()
        ascUIs[id] = decoded.ui
        ascCGs[id] = decoded.cg
        lock.unlock()
        return true
    }

    func index(for tree: PassiveTreeData) -> PassiveTreeIndex {
        lock.lock()
        if let hit = cachedIndex, hit.matches(tree) {
            lock.unlock()
            return hit
        }
        lock.unlock()

        let built = PassiveTreeIndex(tree: tree)
        lock.lock()
        if let existing = cachedIndex, existing.matches(tree) {
            lock.unlock()
            return existing
        }
        cachedIndex = built
        lock.unlock()
        return built
    }

    /// 仅由后台线程调用：一次性将 5,180 条暗态弧线 + 4,916 个未点节点 + 435 个簇心星纹烘焙为 1536×1536 静态底图
    func bakeStaticMainBackdropIfNeeded(tree: PassiveTreeData) -> Bool {
        guard !tree.nodes.isEmpty else { return false }
        let key = "\(tree.version)|\(tree.nodes.count)|\(tree.edges.count)"
        lock.lock()
        if staticBackdropKey == key && staticBackdropUI != nil {
            lock.unlock()
            return false
        }
        lock.unlock()

        bakeLock.lock()
        defer { bakeLock.unlock() }
        let snap: (meta: PassiveAtlasMeta, skillsDis: CGImage?, frame: CGImage, mastery: CGImage?)? = {
            lock.lock()
            defer { lock.unlock() }
            if staticBackdropKey == key && staticBackdropUI != nil { return nil }
            guard let meta, let frameCG else { return nil }
            return (meta, skillsDisabledCG ?? skillsCG, frameCG, masteryCG)
        }()
        guard let snap else { return false }

        let idx = index(for: tree)
        let scale = Double(staticMainPixelSize) / staticMainSpan
        let ox = -staticMainMin * scale
        let oy = -staticMainMin * scale

        // 全程在局部缓存中按需裁剪，烘焙循环内 0 次 lock.lock()，彻底杜绝与主线程 PassiveSpriteThumbView 的锁竞争
        var localMastery: [String: CGImage] = [:]
        var localFrame: [String: CGImage] = [:]
        var localSkill: [String: CGImage] = [:]

        func resolveMastery(_ path: String?) -> CGImage? {
            guard let path, let sheet = snap.mastery else { return nil }
            if let hit = localMastery[path] { return hit }
            guard let r = snap.meta.mastery[path], r.count == 4,
                  let cg = sheet.cropping(to: CGRect(x: r[0], y: r[1], width: r[2], height: r[3])) else { return nil }
            localMastery[path] = cg
            return cg
        }
        func resolveFrame(_ fKey: String) -> CGImage? {
            if let hit = localFrame[fKey] { return hit }
            guard let r = snap.meta.frames[fKey], r.count == 4,
                  let cg = snap.frame.cropping(to: CGRect(x: r[0], y: r[1], width: r[2], height: r[3])) else { return nil }
            localFrame[fKey] = cg
            return cg
        }
        func resolveSkill(_ icon: String?, kind: String) -> CGImage? {
            guard let icon, let sheet = snap.skillsDis else { return nil }
            let k: String? = if kind == "keystone" {
                ["keystoneActive:\(icon)", "notableActive:\(icon)", "normalActive:\(icon)"].first { snap.meta.skills[$0] != nil }
            } else {
                ["notableActive:\(icon)", "normalActive:\(icon)"].first { snap.meta.skills[$0] != nil }
            }
            guard let k else { return nil }
            if let hit = localSkill[k] { return hit }
            guard let r = snap.meta.skills[k], r.count == 4,
                  let cg = sheet.cropping(to: CGRect(x: r[0], y: r[1], width: r[2], height: r[3])) else { return nil }
            localSkill[k] = cg
            return cg
        }

        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1.0
        fmt.opaque = false
        let renderer = UIGraphicsImageRenderer(
            size: CGSize(width: staticMainPixelSize, height: staticMainPixelSize),
            format: fmt
        )

        let rawImg = renderer.image { rctx in
            let ctx = rctx.cgContext
            ctx.interpolationQuality = .low

            // 1. 435 个暗态 Mastery 簇心星纹
            let mSz = CGFloat(425.0 * scale)
            ctx.saveGState()
            ctx.setAlpha(0.14)
            for mn in idx.masteryNodes {
                guard let cg = resolveMastery(mn.icon) else { continue }
                let px = CGFloat(mn.x * scale + ox)
                let py = CGFloat(mn.y * scale + oy)
                drawCGImageYDown(ctx, cg, in: CGRect(x: px - mSz / 2, y: py - mSz / 2, width: mSz, height: mSz))
            }
            ctx.restoreGState()

            // 2. 5,180 条暗态青铜官方弧线（合并单次 CGPath 描边）
            let edgePath = CGMutablePath()
            for re in idx.mainEdges {
                appendCGEdge(edgePath, edge: re.edge, na: re.na, nb: re.nb, zoom: scale, panX: ox, panY: oy)
            }
            ctx.saveGState()
            ctx.addPath(edgePath)
            ctx.setStrokeColor(red: 0.46, green: 0.39, blue: 0.29, alpha: 0.34)
            ctx.setLineWidth(max(1.0, CGFloat(24.0 * scale)))
            ctx.setLineCap(.round)
            ctx.strokePath()
            ctx.restoreGState()

            // 3a. 4,300+ 未点小点在 1536 概览图上半径仅 3.7px，合并单次 CGPath 填充+描边（较逐点 clip+drawImage 提速 ~50x，放大近景自动切全高清贴图）
            let smallDots = CGMutablePath()
            var largeNodes: [PassiveNode] = []
            largeNodes.reserveCapacity(700)
            let smallR = CGFloat(worldRadius(for: "small") * scale * 0.84)
            for n in idx.mainNodes {
                if n.kind == "class_start" { continue }
                if n.kind == "small" {
                    let px = CGFloat(n.x * scale + ox)
                    let py = CGFloat(n.y * scale + oy)
                    smallDots.addEllipse(in: CGRect(x: px - smallR, y: py - smallR, width: smallR * 2, height: smallR * 2))
                } else {
                    largeNodes.append(n)
                }
            }
            ctx.saveGState()
            ctx.addPath(smallDots)
            ctx.setFillColor(red: 0.14, green: 0.115, blue: 0.088, alpha: 1.0)
            ctx.fillPath()
            ctx.addPath(smallDots)
            ctx.setStrokeColor(red: 0.56, green: 0.47, blue: 0.35, alpha: 0.65)
            ctx.setLineWidth(1.0)
            ctx.strokePath()
            ctx.restoreGState()

            // 3b. 大点 / 珠宝 / 基石保留完整官方贴图圆章与框体（仅 ~600 个）
            largeNodes.sort { backdropPriority($0.kind) < backdropPriority($1.kind) }
            for n in largeNodes {
                let px = CGFloat(n.x * scale + ox)
                let py = CGFloat(n.y * scale + oy)
                let r = CGFloat(worldRadius(for: n.kind) * scale)
                if n.kind != "jewel",
                   let iconCG = resolveSkill(n.icon, kind: n.kind) {
                    let ratio: CGFloat = n.kind == "keystone" ? 0.62 : 0.68
                    let ir = r * ratio
                    let iconRect = CGRect(x: px - ir, y: py - ir, width: ir * 2, height: ir * 2)
                    ctx.saveGState()
                    ctx.addEllipse(in: iconRect)
                    ctx.clip()
                    drawCGImageYDown(ctx, iconCG, in: iconRect)
                    ctx.restoreGState()
                }
                let fKey = pickFrameKey(kind: n.kind, isActive: false, isAnoint: false, isBlighted: n.isBlighted)
                if let fCG = resolveFrame(fKey) {
                    let aspect = CGFloat(fCG.height) / max(1, CGFloat(fCG.width))
                    let fw = r * 2.08
                    let fh = fw * aspect
                    drawCGImageYDown(ctx, fCG, in: CGRect(x: px - fw / 2, y: py - fh / 2, width: fw, height: fh))
                }
            }
        }

        let displayImg = rawImg.preparingForDisplay() ?? rawImg
        let cg = displayImg.cgImage ?? rawImg.cgImage
        lock.lock()
        staticBackdropKey = key
        staticBackdropUI = displayImg
        staticBackdropCG = cg
        lock.unlock()
        return true
    }

    // MARK: - 零 I/O 内存缓存读取（主线程与后台线程均可安全调用）

    var backgroundImageUI: UIImage? { lock.lock(); defer { lock.unlock() }; return backgroundUI }
    var mainCircleImageUI: UIImage? { lock.lock(); defer { lock.unlock() }; return mainCircleUI }
    var mainCircleActiveImageUI: UIImage? { lock.lock(); defer { lock.unlock() }; return mainCircleActiveUI }
    var staticMainBackdropUI: UIImage? { lock.lock(); defer { lock.unlock() }; return staticBackdropUI }

    func ascImageUI(_ id: String?) -> UIImage? {
        guard let id, !id.isEmpty else { return nil }
        lock.lock()
        defer { lock.unlock() }
        return ascUIs[id]
    }

    func ascImageCG(_ id: String?) -> CGImage? {
        guard let id, !id.isEmpty else { return nil }
        lock.lock()
        defer { lock.unlock() }
        return ascCGs[id]
    }

    func skillCG(icon: String?, kind: String, active: Bool) -> CGImage? {
        guard let icon else { return nil }
        lock.lock()
        defer { lock.unlock() }
        guard let meta else { return nil }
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
        if let hit = croppedSkillCGs[cacheKey] { return hit }
        guard let sheet = active ? skillsCG : (skillsDisabledCG ?? skillsCG) else { return nil }
        let rect = CGRect(x: r[0], y: r[1], width: r[2], height: r[3])
        guard let cropped = sheet.cropping(to: rect) else { return nil }
        croppedSkillCGs[cacheKey] = cropped
        return cropped
    }

    func skillUI(icon: String?, kind: String, active: Bool) -> UIImage? {
        guard let icon else { return nil }
        lock.lock()
        guard let meta else { lock.unlock(); return nil }
        let key: String?
        if kind == "keystone" {
            key = ["keystoneActive:\(icon)", "notableActive:\(icon)", "normalActive:\(icon)"]
                .first { meta.skills[$0] != nil }
        } else if kind == "notable" || kind == "asc_notable" {
            key = ["notableActive:\(icon)", "normalActive:\(icon)"].first { meta.skills[$0] != nil }
        } else {
            key = ["normalActive:\(icon)", "notableActive:\(icon)"].first { meta.skills[$0] != nil }
        }
        guard let k = key, let r = meta.skills[k], r.count == 4 else { lock.unlock(); return nil }
        let cacheKey = (active ? "1:" : "0:") + k
        if let hit = croppedSkillUIs[cacheKey] {
            lock.unlock()
            return hit
        }
        guard let sheet = active ? skillsCG : (skillsDisabledCG ?? skillsCG) else { lock.unlock(); return nil }
        let cg = croppedSkillCGs[cacheKey] ?? sheet.cropping(to: CGRect(x: r[0], y: r[1], width: r[2], height: r[3]))
        guard let cg else { lock.unlock(); return nil }
        croppedSkillCGs[cacheKey] = cg
        let ui = UIImage(cgImage: cg)
        croppedSkillUIs[cacheKey] = ui
        lock.unlock()
        return ui
    }

    func frameCG(_ frameKey: String) -> CGImage? {
        lock.lock()
        defer { lock.unlock() }
        if let hit = croppedFrameCGs[frameKey] { return hit }
        guard let meta, let sheet = frameCG, let r = meta.frames[frameKey], r.count == 4 else { return nil }
        guard let cropped = sheet.cropping(to: CGRect(x: r[0], y: r[1], width: r[2], height: r[3])) else { return nil }
        croppedFrameCGs[frameKey] = cropped
        return cropped
    }

    func frameUI(_ frameKey: String) -> UIImage? {
        lock.lock()
        defer { lock.unlock() }
        if let hit = croppedFrameUIs[frameKey] { return hit }
        guard let meta, let sheet = frameCG, let r = meta.frames[frameKey], r.count == 4 else { return nil }
        let cg = croppedFrameCGs[frameKey] ?? sheet.cropping(to: CGRect(x: r[0], y: r[1], width: r[2], height: r[3]))
        guard let cg else { return nil }
        croppedFrameCGs[frameKey] = cg
        let ui = UIImage(cgImage: cg)
        croppedFrameUIs[frameKey] = ui
        return ui
    }

    func masteryCG(_ effectPath: String?) -> CGImage? {
        guard let path = effectPath else { return nil }
        lock.lock()
        defer { lock.unlock() }
        if let hit = croppedMasteryCGs[path] { return hit }
        guard let meta, let sheet = masteryCG, let r = meta.mastery[path], r.count == 4 else { return nil }
        guard let cropped = sheet.cropping(to: CGRect(x: r[0], y: r[1], width: r[2], height: r[3])) else { return nil }
        croppedMasteryCGs[path] = cropped
        return cropped
    }

    func masteryUI(_ effectPath: String?) -> UIImage? {
        guard let path = effectPath else { return nil }
        lock.lock()
        defer { lock.unlock() }
        if let hit = croppedMasteryUIs[path] { return hit }
        guard let meta, let sheet = masteryCG, let r = meta.mastery[path], r.count == 4 else { return nil }
        let cg = croppedMasteryCGs[path] ?? sheet.cropping(to: CGRect(x: r[0], y: r[1], width: r[2], height: r[3]))
        guard let cg else { return nil }
        croppedMasteryCGs[path] = cg
        let ui = UIImage(cgImage: cg)
        croppedMasteryUIs[path] = ui
        return ui
    }

    // MARK: - 详情页 220pt 迷你预览离屏渲染 + NSCache

    func cachedMiniPreview(key: String) -> UIImage? {
        previewCache.object(forKey: key as NSString)
    }

    func renderMiniPreviewOffMain(_ req: MiniPreviewRequest) -> UIImage? {
        if let hit = previewCache.object(forKey: req.cacheKey as NSString) {
            return hit
        }
        guard req.width > 16, req.height > 16 else { return nil }

        // 若核心或目标升华图集尚未就绪，顺手在当前后台线程补齐
        _ = loadCoreBlocking()
        if let ascId = req.ascendancyId { _ = loadAscBlocking(ascId) }
        _ = bakeStaticMainBackdropIfNeeded(tree: req.tree)

        let idx = index(for: req.tree)
        let w = req.width
        let h = req.height

        lock.lock()
        let bgCG = backgroundCG
        let mcCG = mainCircleCG
        let mcaCG = mainCircleActiveCG
        let backdropCG = staticBackdropCG
        let ascCG = req.ascendancyId.flatMap { ascCGs[$0] }
        let hasAtlas = meta != nil && skillsCG != nil && frameCG != nil
        lock.unlock()

        // 计算相机视角
        let zoom: Double
        let panX: Double
        let panY: Double
        if req.isAsc, let wheel = idx.ascWheel(for: req.ascendancyId) {
            zoom = min(w / (wheel.radius * 2.38), h / (wheel.radius * 2.38))
            panX = w / 2.0 - wheel.cx * zoom
            panY = h / 2.0 - wheel.cy * zoom
        } else {
            let bounds = computeMainBounds(
                nodes: idx.mainNodes,
                allocated: req.allocated,
                ws1: req.ws1,
                ws2: req.ws2,
                includeOrigin: true
            )
            zoom = min(w / max(1.0, bounds.maxX - bounds.minX), h / max(1.0, bounds.maxY - bounds.minY)) * 0.94
            let cx = (bounds.minX + bounds.maxX) / 2.0
            let cy = (bounds.minY + bounds.maxY) / 2.0
            panX = w / 2.0 - cx * zoom
            panY = h / 2.0 - cy * zoom
        }

        let fmt = UIGraphicsImageRendererFormat.default()
        fmt.opaque = true
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: w, height: h), format: fmt)

        let img = renderer.image { rctx in
            let ctx = rctx.cgContext
            let fullRect = CGRect(x: 0, y: 0, width: w, height: h)

            // 1. 黑曜石底 + 官方平铺星盘纹理 + 径向暗角
            ctx.setFillColor(red: 0.047, green: 0.039, blue: 0.031, alpha: 1.0)
            ctx.fill(fullRect)

            if let bgCG {
                ctx.saveGState()
                ctx.setAlpha(0.85)
                let step: CGFloat = 128
                let ox = CGFloat(panX).truncatingRemainder(dividingBy: step)
                let oy = CGFloat(panY).truncatingRemainder(dividingBy: step)
                var x = ox - step
                while x < CGFloat(w) + step {
                    var y = oy - step
                    while y < CGFloat(h) + step {
                        drawCGImageYDown(ctx, bgCG, in: CGRect(x: x, y: y, width: step, height: step))
                        y += step
                    }
                    x += step
                }
                ctx.restoreGState()
            }

            drawRadialGradient(
                ctx,
                colors: [
                    CGColor(red: 0.11, green: 0.086, blue: 0.055, alpha: 0.08),
                    CGColor(red: 0.024, green: 0.016, blue: 0.012, alpha: 0.62)
                ],
                locations: [0, 1],
                center: CGPoint(x: w * 0.5, y: h * 0.5),
                startRadius: CGFloat(min(w, h) * 0.12),
                endRadius: CGFloat(max(w, h) * 0.78)
            )

            if !req.isAsc {
                // 2a. 静态主树底图单次 blit（含全部暗态 5,180 弧线 + 4,916 未点节点 + 435 星纹）
                if let backdropCG {
                    let bx = CGFloat(staticMainMin * zoom + panX)
                    let by = CGFloat(staticMainMin * zoom + panY)
                    let bs = CGFloat(staticMainSpan * zoom)
                    drawCGImageYDown(ctx, backdropCG, in: CGRect(x: bx, y: by, width: bs, height: bs))
                }

                // 2b. 中央固定升华油画圆盘 + MainCircle 金属环 + 职业起点光弧
                let center = CGPoint(x: panX, y: panY)
                let medR = CGFloat(mainMedallionWorldRadius * zoom)
                let ringSize = CGFloat(mainCircleWorldSize * zoom)
                if let ascCG, medR > 6 {
                    let circleRect = CGRect(x: center.x - medR, y: center.y - medR, width: medR * 2, height: medR * 2)
                    ctx.saveGState()
                    ctx.addEllipse(in: circleRect)
                    ctx.clip()
                    drawCGImageYDown(ctx, ascCG, in: circleRect)
                    drawRadialGradient(
                        ctx,
                        colors: [CGColor(gray: 0, alpha: 0), CGColor(gray: 0, alpha: 0.60)],
                        locations: [0, 1],
                        center: center,
                        startRadius: medR * 0.55,
                        endRadius: medR
                    )
                    ctx.restoreGState()
                }
                if let mcCG {
                    drawCGImageYDown(ctx, mcCG, in: CGRect(x: center.x - ringSize / 2, y: center.y - ringSize / 2, width: ringSize, height: ringSize))
                }
                if let mcaCG, let angle = classStartAngles[req.classCode] {
                    ctx.saveGState()
                    ctx.translateBy(x: center.x, y: center.y)
                    ctx.rotate(by: CGFloat(angle))
                    drawCGImageYDown(ctx, mcaCG, in: CGRect(x: -ringSize / 2, y: -ringSize / 2, width: ringSize, height: ringSize))
                    ctx.restoreGState()
                }

                // 3. 仅绘点亮的 Mastery 簇心星纹
                var activeAll = req.allocated
                activeAll.formUnion(req.ws1)
                activeAll.formUnion(req.ws2)
                if let a = req.anointSkill { activeAll.insert(a) }

                if zoom > 0.015 {
                    let mSz = CGFloat(425.0 * zoom)
                    ctx.saveGState()
                    ctx.setAlpha(0.72)
                    for mn in idx.masteryNodes {
                        guard mn.linkedSkills?.contains(where: { activeAll.contains($0) }) == true,
                              let cg = masteryCG(mn.icon) else { continue }
                        let px = CGFloat(mn.x * zoom + panX)
                        let py = CGFloat(mn.y * zoom + panY)
                        if px + mSz < 0 || px - mSz > CGFloat(w) || py + mSz < 0 || py - mSz > CGFloat(h) { continue }
                        drawCGImageYDown(ctx, cg, in: CGRect(x: px - mSz / 2, y: py - mSz / 2, width: mSz, height: mSz))
                    }
                    ctx.restoreGState()
                }

                // 4. 仅扫描已点/武器套邻接边（~90 条而非 5,713 条）
                let ws1Path = CGMutablePath()
                let ws2Path = CGMutablePath()
                let goldPath = CGMutablePath()
                let newPath = CGMutablePath()
                var visitedEdge = Set<Int>()
                for sid in activeAll {
                    guard let edgeIds = idx.mainEdgeIndicesByNode[sid] else { continue }
                    for ei in edgeIds where visitedEdge.insert(ei).inserted {
                        let re = idx.mainEdges[ei]
                        let aAlloc = req.allocated.contains(re.edge.a)
                        let bAlloc = req.allocated.contains(re.edge.b)
                        if aAlloc && bAlloc {
                            if req.newlyAdded.contains(re.edge.a) || req.newlyAdded.contains(re.edge.b) {
                                appendCGEdge(newPath, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, panX: panX, panY: panY)
                            } else {
                                appendCGEdge(goldPath, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, panX: panX, panY: panY)
                            }
                        } else if (req.ws1.contains(re.edge.a) || aAlloc) && (req.ws1.contains(re.edge.b) || bAlloc) && (req.ws1.contains(re.edge.a) || req.ws1.contains(re.edge.b)) {
                            appendCGEdge(ws1Path, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, panX: panX, panY: panY)
                        } else if (req.ws2.contains(re.edge.a) || aAlloc) && (req.ws2.contains(re.edge.b) || bAlloc) && (req.ws2.contains(re.edge.a) || req.ws2.contains(re.edge.b)) {
                            appendCGEdge(ws2Path, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, panX: panX, panY: panY)
                        }
                    }
                }
                strokeActiveEdgePathsCG(ctx, ws1Path: ws1Path, ws2Path: ws2Path, goldPath: goldPath, newPath: newPath, zoom: zoom)

                // 5. 仅绘已点/武器套/涂油活跃节点（~90 个）
                var activeNodes: [PassiveNode] = []
                activeNodes.reserveCapacity(activeAll.count)
                for sid in activeAll {
                    if let n = req.tree.nodes[sid], n.ascendancyId == nil, n.kind != "mastery" {
                        activeNodes.append(n)
                    }
                }
                activeNodes.sort { miniNodePriority($0, anoint: req.anointSkill) < miniNodePriority($1, anoint: req.anointSkill) }

                for n in activeNodes {
                    if n.kind == "class_start" && hasAtlas && mcCG != nil { continue }
                    let px = CGFloat(n.x * zoom + panX)
                    let py = CGFloat(n.y * zoom + panY)
                    if px < -40 || px > CGFloat(w) + 40 || py < -40 || py > CGFloat(h) + 40 { continue }
                    let r = screenRadius(for: n.kind, zoom: zoom, isMini: true)
                    let isNew = req.newlyAdded.contains(n.skill)
                    let isWs1 = req.ws1.contains(n.skill)
                    let isWs2 = req.ws2.contains(n.skill)
                    let isAnoint = req.anointSkill == n.skill
                    drawNodeCG(
                        ctx,
                        node: n,
                        pt: CGPoint(x: px, y: py),
                        r: r,
                        isLit: true,
                        isNew: isNew,
                        isWs1: isWs1,
                        isWs2: isWs2,
                        isAnoint: isAnoint,
                        hasAtlas: hasAtlas,
                        engine: self
                    )
                }
            } else if let wheel = idx.ascWheel(for: req.ascendancyId) {
                // 升华圆盘预览（仅 ~14 个节点与 ~16 条边）
                let center = CGPoint(x: wheel.cx * zoom + panX, y: wheel.cy * zoom + panY)
                let r = CGFloat(wheel.radius * zoom)
                let circleRect = CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2)
                if let ascCG, r > 12 {
                    ctx.saveGState()
                    ctx.addEllipse(in: circleRect)
                    ctx.clip()
                    drawCGImageYDown(ctx, ascCG, in: circleRect)
                    drawRadialGradient(
                        ctx,
                        colors: [
                            CGColor(gray: 0, alpha: 0.28),
                            CGColor(gray: 0, alpha: 0.52),
                            CGColor(gray: 0, alpha: 0.80)
                        ],
                        locations: [0, 0.55, 1],
                        center: center,
                        startRadius: r * 0.18,
                        endRadius: r
                    )
                    ctx.restoreGState()
                }
                ctx.setStrokeColor(red: 0.85, green: 0.67, blue: 0.31, alpha: 0.68)
                ctx.setLineWidth(max(1.5, CGFloat(22 * zoom)))
                ctx.strokeEllipse(in: circleRect)
                let outerR = r + max(4, CGFloat(50 * zoom))
                ctx.setStrokeColor(red: 0.85, green: 0.67, blue: 0.31, alpha: 0.32)
                ctx.setLineWidth(max(0.8, CGFloat(10 * zoom)))
                ctx.strokeEllipse(in: CGRect(x: center.x - outerR, y: center.y - outerR, width: outerR * 2, height: outerR * 2))

                let ascEdges = idx.ascEdges(for: req.ascendancyId)
                let dimPath = CGMutablePath()
                let goldPath = CGMutablePath()
                for re in ascEdges {
                    if req.allocated.contains(re.edge.a) && req.allocated.contains(re.edge.b) {
                        appendCGEdge(goldPath, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, panX: panX, panY: panY)
                    } else {
                        appendCGEdge(dimPath, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, panX: panX, panY: panY)
                    }
                }
                ctx.saveGState()
                ctx.addPath(dimPath)
                ctx.setStrokeColor(red: 0.69, green: 0.60, blue: 0.45, alpha: 0.40)
                ctx.setLineWidth(max(0.85, CGFloat(24 * zoom)))
                ctx.setLineCap(.round)
                ctx.strokePath()
                ctx.restoreGState()
                strokeActiveEdgePathsCG(ctx, ws1Path: CGMutablePath(), ws2Path: CGMutablePath(), goldPath: goldPath, newPath: CGMutablePath(), zoom: zoom)

                let ascNodes = idx.ascNodes(for: req.ascendancyId).sorted {
                    backdropPriority($0.kind) < backdropPriority($1.kind)
                }
                var labelItems: [(node: PassiveNode, pt: CGPoint, r: CGFloat)] = []
                for n in ascNodes {
                    let pt = CGPoint(x: n.x * zoom + panX, y: n.y * zoom + panY)
                    let nr = screenRadius(for: n.kind, zoom: zoom, isMini: true)
                    let isAlloc = req.allocated.contains(n.skill)
                    drawNodeCG(
                        ctx,
                        node: n,
                        pt: pt,
                        r: nr,
                        isLit: isAlloc,
                        isNew: false,
                        isWs1: false,
                        isWs2: false,
                        isAnoint: false,
                        hasAtlas: hasAtlas,
                        engine: self
                    )
                    if n.kind == "asc_notable", let ord = req.ascOrderMap[n.skill] {
                        let br: CGFloat = 7.5
                        let bx = pt.x + nr * 0.78
                        let by = pt.y - nr * 0.74
                        let bRect = CGRect(x: bx - br, y: by - br, width: br * 2, height: br * 2)
                        ctx.setFillColor(red: 0.16, green: 0.11, blue: 0.04, alpha: 1.0)
                        ctx.fillEllipse(in: bRect)
                        ctx.setStrokeColor(red: 1.0, green: 0.89, blue: 0.61, alpha: 1.0)
                        ctx.setLineWidth(1.4)
                        ctx.strokeEllipse(in: bRect)
                        let attrs: [NSAttributedString.Key: Any] = [
                            .font: UIFont.monospacedDigitSystemFont(ofSize: br * 1.25, weight: .bold),
                            .foregroundColor: UIColor(red: 1.0, green: 0.94, blue: 0.75, alpha: 1.0)
                        ]
                        let str = "\(ord)" as NSString
                        let sz = str.size(withAttributes: attrs)
                        str.draw(at: CGPoint(x: bx - sz.width / 2, y: by - sz.height / 2), withAttributes: attrs)
                    }
                    if n.kind == "asc_notable" && isAlloc {
                        labelItems.append((n, pt, nr))
                    }
                }

                // 升华迷你预览标注已选 1→4 大点名称胶囊（防重叠）
                var placed: [CGRect] = []
                for item in labelItems {
                    let raw = item.node.name.pick(req.lang)
                    if raw.isEmpty { continue }
                    let attrs: [NSAttributedString.Key: Any] = [
                        .font: UIFont.systemFont(ofSize: 10, weight: .semibold),
                        .foregroundColor: UIColor(red: 1.0, green: 0.89, blue: 0.61, alpha: 1.0)
                    ]
                    let str = raw as NSString
                    let sz = str.size(withAttributes: attrs)
                    let box = CGRect(x: item.pt.x - sz.width / 2 - 5, y: item.pt.y + item.r + 4, width: sz.width + 10, height: sz.height + 4)
                    if placed.contains(where: { $0.intersects(box) }) { continue }
                    placed.append(box)
                    let pill = UIBezierPath(roundedRect: box, cornerRadius: 3)
                    UIColor(red: 0.06, green: 0.05, blue: 0.035, alpha: 0.88).setFill()
                    pill.fill()
                    UIColor(red: 0.85, green: 0.67, blue: 0.31, alpha: 0.58).setStroke()
                    pill.lineWidth = 0.7
                    pill.stroke()
                    str.draw(at: CGPoint(x: box.minX + 5, y: box.minY + 2), withAttributes: attrs)
                }
            }
        }

        let displayImg = img.preparingForDisplay() ?? img
        previewCache.setObject(displayImg, forKey: req.cacheKey as NSString)
        return displayImg
    }
}

// MARK: - 主线程 @Observable 轻量外观（0 阻塞、驱动视图在后台图集就绪后刷新）

@MainActor
@Observable
final class PassiveTreeAtlasCache {
    static let shared = PassiveTreeAtlasCache()

    private(set) var readyRevision: Int = 0
    private(set) var isCoreReady: Bool = false
    private(set) var isBackdropReady: Bool = false

    private var coreWarmTask: Task<Void, Never>?
    private var loadingAscIds: Set<String> = []

    var isReady: Bool { isCoreReady }

    func warmUpIfNeeded(tree: PassiveTreeData, ascendancyId: String? = nil) {
        if coreWarmTask == nil && (!isCoreReady || (!isBackdropReady && !tree.nodes.isEmpty)) {
            coreWarmTask = Task {
                let engine = PassiveTreeAssetEngine.shared
                let coreOk = await Task.detached(priority: .userInitiated) {
                    engine.loadCoreBlocking()
                }.value
                if coreOk && !isCoreReady {
                    isCoreReady = true
                    readyRevision += 1
                }
                if coreOk && !tree.nodes.isEmpty {
                    let baked = await Task.detached(priority: .userInitiated) {
                        engine.bakeStaticMainBackdropIfNeeded(tree: tree)
                    }.value
                    if baked || engine.hasBackdrop {
                        isBackdropReady = true
                        readyRevision += 1
                    }
                }
                coreWarmTask = nil
            }
        }

        if let ascId = ascendancyId, !ascId.isEmpty,
           PassiveTreeAssetEngine.shared.ascImageUI(ascId) == nil,
           !loadingAscIds.contains(ascId) {
            loadingAscIds.insert(ascId)
            Task {
                let loaded = await Task.detached(priority: .userInitiated) {
                    PassiveTreeAssetEngine.shared.loadAscBlocking(ascId)
                }.value
                loadingAscIds.remove(ascId)
                if loaded { readyRevision += 1 }
            }
        }
    }

    func invalidate() {
        coreWarmTask?.cancel()
        coreWarmTask = nil
        loadingAscIds.removeAll()
        PassiveTreeAssetEngine.shared.invalidate()
        isCoreReady = false
        isBackdropReady = false
        readyRevision += 1
    }

    // 以下 getter 均为纯内存 O(1) 读取，绝不在主线程做 I/O 或 WebP 解码
    var backgroundUI: UIImage? { PassiveTreeAssetEngine.shared.backgroundImageUI }
    var mainCircleUI: UIImage? { PassiveTreeAssetEngine.shared.mainCircleImageUI }
    var mainCircleActiveUI: UIImage? { PassiveTreeAssetEngine.shared.mainCircleActiveImageUI }
    var staticMainBackdropUI: UIImage? { PassiveTreeAssetEngine.shared.staticMainBackdropUI }

    func ascImage(_ id: String?) -> UIImage? { PassiveTreeAssetEngine.shared.ascImageUI(id) }
    func skillSprite(icon: String?, kind: String, active: Bool) -> UIImage? {
        PassiveTreeAssetEngine.shared.skillUI(icon: icon, kind: kind, active: active)
    }
    func frameSprite(_ key: String) -> UIImage? { PassiveTreeAssetEngine.shared.frameUI(key) }
    func masterySprite(_ path: String?) -> UIImage? { PassiveTreeAssetEngine.shared.masteryUI(path) }
    fileprivate func index(for tree: PassiveTreeData) -> PassiveTreeIndex {
        PassiveTreeAssetEngine.shared.index(for: tree)
    }
}

// MARK: - 颜色表与几何/CoreGraphics 辅助函数

private struct TreePalette {
    static let bgObsidian = Color(red: 0.043, green: 0.039, blue: 0.035)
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

private func backdropPriority(_ kind: String) -> Int {
    switch kind {
    case "keystone": return 4
    case "asc_notable": return 4
    case "notable", "jewel": return 3
    case "asc_start", "class_start": return 2
    default: return 1
    }
}

private func miniNodePriority(_ n: PassiveNode, anoint: Int?) -> Int {
    if n.skill == anoint { return 80 }
    if n.kind == "keystone" { return 72 }
    if n.kind == "notable" || n.kind == "jewel" { return 56 }
    if n.kind == "class_start" { return 60 }
    return 40
}

private func computeMainBounds(
    nodes: [PassiveNode],
    allocated: Set<Int>,
    ws1: Set<Int>,
    ws2: Set<Int>,
    includeOrigin: Bool
) -> (minX: Double, maxX: Double, minY: Double, maxY: Double) {
    let active = nodes.filter { allocated.contains($0.skill) || ws1.contains($0.skill) || ws2.contains($0.skill) }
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

private func drawCGImageYDown(_ ctx: CGContext, _ img: CGImage, in rect: CGRect) {
    ctx.saveGState()
    ctx.translateBy(x: rect.minX, y: rect.maxY)
    ctx.scaleBy(x: 1, y: -1)
    ctx.draw(img, in: CGRect(origin: .zero, size: rect.size))
    ctx.restoreGState()
}

private func drawRadialGradient(
    _ ctx: CGContext,
    colors: [CGColor],
    locations: [CGFloat],
    center: CGPoint,
    startRadius: CGFloat,
    endRadius: CGFloat
) {
    guard let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray, locations: locations) else { return }
    ctx.drawRadialGradient(grad, startCenter: center, startRadius: startRadius, endCenter: center, endRadius: endRadius, options: [.drawsAfterEndLocation])
}

private func appendCGEdge(
    _ path: CGMutablePath,
    edge: PassiveEdge,
    na: PassiveNode,
    nb: PassiveNode,
    zoom: Double,
    panX: Double,
    panY: Double
) {
    let p1 = CGPoint(x: na.x * zoom + panX, y: na.y * zoom + panY)
    let p2 = CGPoint(x: nb.x * zoom + panX, y: nb.y * zoom + panY)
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
                center: CGPoint(x: cx * zoom + panX, y: cy * zoom + panY),
                radius: CGFloat(r),
                startAngle: CGFloat(a1),
                endAngle: CGFloat(a2),
                clockwise: da < 0
            )
            return
        }
    }
    path.move(to: p1)
    path.addLine(to: p2)
}

private func strokeActiveEdgePathsCG(
    _ ctx: CGContext,
    ws1Path: CGPath,
    ws2Path: CGPath,
    goldPath: CGPath,
    newPath: CGPath,
    zoom: Double
) {
    ctx.saveGState()
    ctx.setLineCap(.round)
    if !ws1Path.isEmpty {
        ctx.addPath(ws1Path)
        ctx.setStrokeColor(red: 0.42, green: 0.84, blue: 0.93, alpha: 0.24)
        ctx.setLineWidth(max(4.5, CGFloat(90 * zoom)))
        ctx.strokePath()
        ctx.addPath(ws1Path)
        ctx.setStrokeColor(red: 0.42, green: 0.84, blue: 0.93, alpha: 1.0)
        ctx.setLineWidth(max(1.9, CGFloat(40 * zoom)))
        ctx.strokePath()
    }
    if !ws2Path.isEmpty {
        ctx.addPath(ws2Path)
        ctx.setStrokeColor(red: 0.94, green: 0.51, blue: 0.44, alpha: 0.24)
        ctx.setLineWidth(max(4.5, CGFloat(90 * zoom)))
        ctx.strokePath()
        ctx.addPath(ws2Path)
        ctx.setStrokeColor(red: 0.94, green: 0.51, blue: 0.44, alpha: 1.0)
        ctx.setLineWidth(max(1.9, CGFloat(40 * zoom)))
        ctx.strokePath()
    }
    if !goldPath.isEmpty {
        ctx.addPath(goldPath)
        ctx.setStrokeColor(red: 0.91, green: 0.71, blue: 0.28, alpha: 0.24)
        ctx.setLineWidth(max(5.2, CGFloat(112 * zoom)))
        ctx.strokePath()
        ctx.addPath(goldPath)
        ctx.setStrokeColor(red: 0.85, green: 0.67, blue: 0.31, alpha: 1.0)
        ctx.setLineWidth(max(2.1, CGFloat(46 * zoom)))
        ctx.strokePath()
        ctx.addPath(goldPath)
        ctx.setStrokeColor(red: 1.0, green: 0.94, blue: 0.75, alpha: 1.0)
        ctx.setLineWidth(max(0.85, CGFloat(18 * zoom)))
        ctx.strokePath()
    }
    if !newPath.isEmpty {
        ctx.addPath(newPath)
        ctx.setStrokeColor(red: 0.45, green: 0.89, blue: 0.56, alpha: 0.26)
        ctx.setLineWidth(max(5.6, CGFloat(116 * zoom)))
        ctx.strokePath()
        ctx.addPath(newPath)
        ctx.setStrokeColor(red: 0.44, green: 0.89, blue: 0.55, alpha: 1.0)
        ctx.setLineWidth(max(2.3, CGFloat(50 * zoom)))
        ctx.strokePath()
    }
    ctx.restoreGState()
}

private func drawNodeCG(
    _ ctx: CGContext,
    node n: PassiveNode,
    pt: CGPoint,
    r: CGFloat,
    isLit: Bool,
    isNew: Bool,
    isWs1: Bool,
    isWs2: Bool,
    isAnoint: Bool,
    hasAtlas: Bool,
    engine: PassiveTreeAssetEngine
) {
    if isAnoint {
        let glowR = r * 1.8
        ctx.saveGState()
        ctx.addEllipse(in: CGRect(x: pt.x - glowR, y: pt.y - glowR, width: glowR * 2, height: glowR * 2))
        ctx.clip()
        drawRadialGradient(
            ctx,
            colors: [CGColor(red: 0.76, green: 0.55, blue: 1.0, alpha: 0.45), CGColor(red: 0.76, green: 0.55, blue: 1.0, alpha: 0)],
            locations: [0, 1],
            center: pt,
            startRadius: r * 0.3,
            endRadius: glowR
        )
        ctx.restoreGState()
    } else if isLit && (n.kind == "keystone" || n.kind == "notable" || n.kind == "asc_notable") {
        let glowR = r * 1.6
        let c: (CGFloat, CGFloat, CGFloat) = isNew ? (0.44, 0.89, 0.55) : isWs1 ? (0.42, 0.84, 0.93) : isWs2 ? (0.94, 0.51, 0.44) : (1.0, 0.89, 0.61)
        ctx.saveGState()
        ctx.addEllipse(in: CGRect(x: pt.x - glowR, y: pt.y - glowR, width: glowR * 2, height: glowR * 2))
        ctx.clip()
        drawRadialGradient(
            ctx,
            colors: [CGColor(red: c.0, green: c.1, blue: c.2, alpha: 0.32), CGColor(red: c.0, green: c.1, blue: c.2, alpha: 0)],
            locations: [0, 1],
            center: pt,
            startRadius: r * 0.3,
            endRadius: glowR
        )
        ctx.restoreGState()
    }

    if hasAtlas && r >= 3.0 {
        if n.kind != "jewel" && n.kind != "asc_start",
           let iconCG = engine.skillCG(icon: n.icon, kind: n.kind, active: isLit) {
            let ratio: CGFloat = (n.kind == "keystone" || n.kind == "asc_notable") ? 0.62 : 0.68
            let ir = r * ratio
            let iconRect = CGRect(x: pt.x - ir, y: pt.y - ir, width: ir * 2, height: ir * 2)
            ctx.saveGState()
            ctx.addEllipse(in: iconRect)
            ctx.clip()
            drawCGImageYDown(ctx, iconCG, in: iconRect)
            ctx.restoreGState()
        }
        let fKey = pickFrameKey(kind: n.kind, isActive: isLit, isAnoint: isAnoint, isBlighted: n.isBlighted)
        if let fCG = engine.frameCG(fKey) {
            let aspect = CGFloat(fCG.height) / max(1, CGFloat(fCG.width))
            let fw = r * 2.08
            let fh = fw * aspect
            drawCGImageYDown(ctx, fCG, in: CGRect(x: pt.x - fw / 2, y: pt.y - fh / 2, width: fw, height: fh))
        }
        if isNew || isWs1 || isWs2 {
            let ringR = r * 1.04
            let c: (CGFloat, CGFloat, CGFloat) = isNew ? (0.44, 0.89, 0.55) : isWs1 ? (0.42, 0.84, 0.93) : (0.94, 0.51, 0.44)
            ctx.setStrokeColor(red: c.0, green: c.1, blue: c.2, alpha: 1.0)
            ctx.setLineWidth(1.4)
            ctx.strokeEllipse(in: CGRect(x: pt.x - ringR, y: pt.y - ringR, width: ringR * 2, height: ringR * 2))
        }
    } else {
        let dotRect = CGRect(x: pt.x - r, y: pt.y - r, width: r * 2, height: r * 2)
        if isNew {
            ctx.setFillColor(red: 0.13, green: 0.28, blue: 0.17, alpha: 1.0)
            ctx.setStrokeColor(red: 0.44, green: 0.89, blue: 0.55, alpha: 1.0)
        } else if isAnoint {
            ctx.setFillColor(red: 0.24, green: 0.15, blue: 0.35, alpha: 1.0)
            ctx.setStrokeColor(red: 0.76, green: 0.55, blue: 1.0, alpha: 1.0)
        } else if isWs1 {
            ctx.setFillColor(red: 0.09, green: 0.24, blue: 0.28, alpha: 1.0)
            ctx.setStrokeColor(red: 0.42, green: 0.84, blue: 0.93, alpha: 1.0)
        } else if isWs2 {
            ctx.setFillColor(red: 0.29, green: 0.13, blue: 0.11, alpha: 1.0)
            ctx.setStrokeColor(red: 0.94, green: 0.51, blue: 0.44, alpha: 1.0)
        } else if isLit {
            ctx.setFillColor(red: 0.33, green: 0.24, blue: 0.09, alpha: 1.0)
            ctx.setStrokeColor(red: 1.0, green: 0.89, blue: 0.61, alpha: 1.0)
        } else {
            ctx.setFillColor(red: 0.15, green: 0.125, blue: 0.095, alpha: 1.0)
            ctx.setStrokeColor(red: 0.58, green: 0.50, blue: 0.38, alpha: 0.45)
        }
        ctx.fillEllipse(in: dotRect)
        ctx.setLineWidth(isLit ? 1.4 : 0.9)
        ctx.strokeEllipse(in: dotRect)
    }
}

// MARK: - SwiftUI Canvas 实时绘制引擎（全屏 120fps，0 drawLayer 离屏 Pass）

private func appendSwiftUIEdge(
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

/// 全屏星图预计算数据包（仅在阶段/模式/武器套/搜索变化时刷新，120Hz 拖拽/缩放帧零重算）
private struct FullScreenPreparedData {
    let allocated: Set<Int>
    let newlyAdded: Set<Int>
    let ws1: Set<Int>
    let ws2: Set<Int>
    let activeAll: Set<Int>
    let ascOrderMap: [Int: Int]
    let searchMatches: Set<Int>
    let activeMainEdges: [ResolvedPassiveEdge]
    let activeMainNodes: [PassiveNode]
    let litMasteries: [PassiveNode]
    let focusNodes: [PassiveNode]
    let focusEdges: [ResolvedPassiveEdge]

    static let empty = FullScreenPreparedData(
        allocated: [],
        newlyAdded: [],
        ws1: [],
        ws2: [],
        activeAll: [],
        ascOrderMap: [:],
        searchMatches: [],
        activeMainEdges: [],
        activeMainNodes: [],
        litMasteries: [],
        focusNodes: [],
        focusEdges: []
    )
}

@MainActor
private func drawFullScreenOfficialTree(
    context: inout GraphicsContext,
    size: CGSize,
    tree: PassiveTreeData,
    index: PassiveTreeIndex,
    prepared: FullScreenPreparedData,
    atlas: PassiveTreeAtlasCache,
    classCode: String?,
    ascendancyId: String?,
    anointSkill: Int?,
    isAscMode: Bool,
    focusOnly: Bool,
    showWs1: Bool,
    showWs2: Bool,
    selectedSkill: Int?,
    lang: Lang,
    pan: CGPoint,
    zoom: Double
) {
    let bgRect = CGRect(origin: .zero, size: size)
    context.fill(Path(bgRect), with: .color(TreePalette.bgObsidian))

    // 1. 官网暗黑星盘纹理平铺背景（值拷贝 context.opacity，0 离屏 Pass）
    if let bgUI = atlas.backgroundUI {
        let tile = Image(uiImage: bgUI)
        let step: CGFloat = 128
        let ox = pan.x.truncatingRemainder(dividingBy: step)
        let oy = pan.y.truncatingRemainder(dividingBy: step)
        var bgCtx = context
        bgCtx.opacity = 0.85
        var x = ox - step
        while x < size.width + step {
            var y = oy - step
            while y < size.height + step {
                bgCtx.draw(tile, in: CGRect(x: x, y: y, width: step, height: step))
                y += step
            }
            x += step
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

    let ascImg = atlas.ascImage(ascendancyId)
    let backdropUI = atlas.staticMainBackdropUI
    let useBackdropFastPath = !isAscMode && !focusOnly && zoom < staticMainZoomCutoff && backdropUI != nil

    // 2. 主树快路径：静态底图单次 blit（5,180 暗线 + 4,916 未点节点 + 435 暗星纹）
    if useBackdropFastPath, let backdropUI {
        let bx = CGFloat(staticMainMin * zoom) + pan.x
        let by = CGFloat(staticMainMin * zoom) + pan.y
        let bs = CGFloat(staticMainSpan * zoom)
        context.draw(Image(uiImage: backdropUI), in: CGRect(x: bx, y: by, width: bs, height: bs))
    }

    // 3. 固定升华专属官方油画圆盘 + MainCircle 金属环（值拷贝 clip/rotate，0 离屏 Pass）
    if !isAscMode {
        let center = toScreen(0, 0)
        let medR = CGFloat(mainMedallionWorldRadius * zoom)
        let ringSize = CGFloat(mainCircleWorldSize * zoom)
        if center.x + ringSize > -40 && center.x - ringSize < size.width + 40 &&
           center.y + ringSize > -40 && center.y - ringSize < size.height + 40 {
            if let ascImg, medR > 6 {
                let circleRect = CGRect(x: center.x - medR, y: center.y - medR, width: medR * 2, height: medR * 2)
                var clipCtx = context
                clipCtx.clip(to: Path(ellipseIn: circleRect))
                clipCtx.draw(Image(uiImage: ascImg), in: circleRect)
                clipCtx.fill(
                    Path(ellipseIn: circleRect),
                    with: .radialGradient(
                        Gradient(colors: [.clear, Color.black.opacity(0.60)]),
                        center: center,
                        startRadius: medR * 0.55,
                        endRadius: medR
                    )
                )
            }
            if let mc = atlas.mainCircleUI {
                let r = CGRect(x: center.x - ringSize / 2, y: center.y - ringSize / 2, width: ringSize, height: ringSize)
                context.draw(Image(uiImage: mc), in: r)
            }
            if let mca = atlas.mainCircleActiveUI, let cls = classCode, let angle = classStartAngles[cls] {
                var rotCtx = context
                rotCtx.translateBy(x: center.x, y: center.y)
                rotCtx.rotate(by: .radians(angle))
                let r = CGRect(x: -ringSize / 2, y: -ringSize / 2, width: ringSize, height: ringSize)
                rotCtx.draw(Image(uiImage: mca), in: r)
            }
        }
    } else if let wheel = index.ascWheel(for: ascendancyId) {
        let center = toScreen(wheel.cx, wheel.cy)
        let r = CGFloat(wheel.radius * zoom)
        let circleRect = CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2)
        if let ascImg, r > 12 {
            var clipCtx = context
            clipCtx.clip(to: Path(ellipseIn: circleRect))
            clipCtx.draw(Image(uiImage: ascImg), in: circleRect)
            clipCtx.fill(
                Path(ellipseIn: circleRect),
                with: .radialGradient(
                    Gradient(colors: [Color.black.opacity(0.28), Color.black.opacity(0.52), Color.black.opacity(0.80)]),
                    center: center,
                    startRadius: r * 0.18,
                    endRadius: r
                )
            )
        }
        context.stroke(Path(ellipseIn: circleRect), with: .color(TreePalette.goldEdge.opacity(0.68)), lineWidth: max(1.5, CGFloat(22 * zoom)))
        let outerR = r + max(4, CGFloat(50 * zoom))
        let outerRect = CGRect(x: center.x - outerR, y: center.y - outerR, width: outerR * 2, height: outerR * 2)
        context.stroke(Path(ellipseIn: outerRect), with: .color(TreePalette.goldEdge.opacity(0.32)), lineWidth: max(0.8, CGFloat(10 * zoom)))
    }

    // 视口世界坐标边界（供空间网格裁剪）
    let worldPad = max(500.0, 90.0 / zoom)
    let wMinX = (0.0 - Double(pan.x)) / zoom - worldPad
    let wMaxX = (Double(size.width) - Double(pan.x)) / zoom + worldPad
    let wMinY = (0.0 - Double(pan.y)) / zoom - worldPad
    let wMaxY = (Double(size.height) - Double(pan.y)) / zoom + worldPad

    // 4. Mastery 簇心星纹层（快路径/仅看已点只绘点亮星纹；近距缩放由空间网格裁剪）
    if !isAscMode && zoom > 0.018 {
        let mSz = CGFloat(425.0 * zoom)
        let masteriesToDraw: [PassiveNode]
        if useBackdropFastPath || focusOnly {
            masteriesToDraw = prepared.litMasteries
        } else {
            masteriesToDraw = index.queryMastery(minX: wMinX, maxX: wMaxX, minY: wMinY, maxY: wMaxY)
        }
        var litCtx = context
        litCtx.opacity = 0.72
        var dimCtx = context
        dimCtx.opacity = 0.14
        for mn in masteriesToDraw {
            guard let sprite = atlas.masterySprite(mn.icon) else { continue }
            let pt = toScreen(mn.x, mn.y)
            if pt.x + mSz < 0 || pt.x - mSz > size.width || pt.y + mSz < 0 || pt.y - mSz > size.height { continue }
            let isLit = (useBackdropFastPath || focusOnly)
                ? true
                : (mn.linkedSkills?.contains(where: { prepared.activeAll.contains($0) }) == true)
            let rect = CGRect(x: pt.x - mSz / 2, y: pt.y - mSz / 2, width: mSz, height: mSz)
            if isLit {
                litCtx.draw(Image(uiImage: sprite), in: rect)
            } else {
                dimCtx.draw(Image(uiImage: sprite), in: rect)
            }
        }
    }

    // 5. 官方弧形连线层
    var dimPath = Path()
    var ws1Path = Path()
    var ws2Path = Path()
    var goldPath = Path()
    var newPath = Path()
    let margin: CGFloat = 180

    func classifyAndAppend(_ re: ResolvedPassiveEdge, drawDim: Bool) {
        let p1 = toScreen(re.na.x, re.na.y)
        let p2 = toScreen(re.nb.x, re.nb.y)
        if max(p1.x, p2.x) < -margin || min(p1.x, p2.x) > size.width + margin ||
           max(p1.y, p2.y) < -margin || min(p1.y, p2.y) > size.height + margin { return }
        let aAlloc = prepared.allocated.contains(re.edge.a)
        let bAlloc = prepared.allocated.contains(re.edge.b)
        if aAlloc && bAlloc {
            if prepared.newlyAdded.contains(re.edge.a) || prepared.newlyAdded.contains(re.edge.b) {
                appendSwiftUIEdge(&newPath, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, pan: pan)
            } else {
                appendSwiftUIEdge(&goldPath, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, pan: pan)
            }
        } else if showWs1 && (prepared.ws1.contains(re.edge.a) || aAlloc) && (prepared.ws1.contains(re.edge.b) || bAlloc) && (prepared.ws1.contains(re.edge.a) || prepared.ws1.contains(re.edge.b)) {
            appendSwiftUIEdge(&ws1Path, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, pan: pan)
        } else if showWs2 && (prepared.ws2.contains(re.edge.a) || aAlloc) && (prepared.ws2.contains(re.edge.b) || bAlloc) && (prepared.ws2.contains(re.edge.a) || prepared.ws2.contains(re.edge.b)) {
            appendSwiftUIEdge(&ws2Path, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, pan: pan)
        } else if drawDim {
            appendSwiftUIEdge(&dimPath, edge: re.edge, na: re.na, nb: re.nb, zoom: zoom, pan: pan)
        }
    }

    var viewportNodes: [PassiveNode]
    if isAscMode {
        for re in index.ascEdges(for: ascendancyId) { classifyAndAppend(re, drawDim: true) }
        viewportNodes = index.ascNodes(for: ascendancyId)
    } else if useBackdropFastPath {
        // 底图已包含 5,180 条暗线与 4,916 个未点节点，此处只画 ~90 条活跃线与 ~100 个活跃/搜索/选中节点
        for re in prepared.activeMainEdges { classifyAndAppend(re, drawDim: false) }
        var extra = prepared.activeMainNodes
        if !prepared.searchMatches.isEmpty || selectedSkill != nil {
            var seen = Set(extra.map(\.skill))
            for sid in prepared.searchMatches {
                if seen.insert(sid).inserted, let n = tree.nodes[sid], n.ascendancyId == nil { extra.append(n) }
            }
            if let sel = selectedSkill, seen.insert(sel).inserted, let n = tree.nodes[sel], n.ascendancyId == nil {
                extra.append(n)
            }
        }
        viewportNodes = extra
    } else if focusOnly {
        for re in prepared.focusEdges { classifyAndAppend(re, drawDim: true) }
        viewportNodes = prepared.focusNodes
    } else {
        // 近距放大或底图尚未烘焙完成：空间网格只取视口内节点及其邻接边
        viewportNodes = index.queryMain(minX: wMinX, maxX: wMaxX, minY: wMinY, maxY: wMaxY)
        var visitedEdge = Set<Int>()
        visitedEdge.reserveCapacity(viewportNodes.count * 3)
        for n in viewportNodes {
            guard let edgeIds = index.mainEdgeIndicesByNode[n.skill] else { continue }
            for ei in edgeIds where visitedEdge.insert(ei).inserted {
                classifyAndAppend(index.mainEdges[ei], drawDim: true)
            }
        }
    }

    if !dimPath.isEmpty {
        context.stroke(dimPath, with: .color(isAscMode ? TreePalette.dimAscEdge : TreePalette.dimEdge), style: StrokeStyle(lineWidth: max(0.85, CGFloat(24 * zoom)), lineCap: .round))
    }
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

    // 6. 节点分层绘制（0 drawLayer 离屏 Pass，使用值拷贝 context.clip）
    let hasAtlas = atlas.isReady
    let drawUnallocSmallSprites = zoom >= 0.042

    func prio(_ n: PassiveNode) -> Int {
        if n.skill == selectedSkill { return 90 }
        if !isAscMode && n.skill == anointSkill { return 78 }
        let lit = prepared.activeAll.contains(n.skill)
        if n.kind == "keystone" { return lit ? 72 : 35 }
        if n.kind == "asc_notable" { return lit ? 70 : 34 }
        if n.kind == "notable" || n.kind == "jewel" { return lit ? 56 : 22 }
        if n.kind == "class_start" || n.kind == "asc_start" { return 60 }
        return lit ? 40 : 10
    }

    var inView: [PassiveNode] = []
    inView.reserveCapacity(viewportNodes.count)
    for n in viewportNodes {
        let pt = toScreen(n.x, n.y)
        if pt.x < -56 || pt.x > size.width + 56 || pt.y < -56 || pt.y > size.height + 56 { continue }
        inView.append(n)
    }
    inView.sort { prio($0) < prio($1) }

    var labels: [(node: PassiveNode, pt: CGPoint, r: CGFloat)] = []
    var labeledIds = Set<Int>()

    for n in inView {
        if n.kind == "class_start" && hasAtlas && atlas.mainCircleUI != nil { continue }

        let pt = toScreen(n.x, n.y)
        let r = screenRadius(for: n.kind, zoom: zoom, isMini: false)
        let isAlloc = prepared.allocated.contains(n.skill)
        let isNew = prepared.newlyAdded.contains(n.skill)
        let isWs1 = showWs1 && prepared.ws1.contains(n.skill)
        let isWs2 = showWs2 && prepared.ws2.contains(n.skill)
        let isAnoint = !isAscMode && anointSkill == n.skill
        let isMatch = prepared.searchMatches.contains(n.skill)
        let isSel = selectedSkill == n.skill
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
                var iconCtx = context
                iconCtx.clip(to: Path(ellipseIn: iconRect))
                iconCtx.draw(Image(uiImage: iconImg), in: iconRect)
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
                    lineWidth: 1.9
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

        if n.kind == "asc_notable", let ord = prepared.ascOrderMap[n.skill] {
            let br: CGFloat = max(8, min(11, r * 0.42))
            let bx = pt.x + r * 0.78
            let by = pt.y - r * 0.74
            let bRect = CGRect(x: bx - br, y: by - br, width: br * 2, height: br * 2)
            context.fill(Path(ellipseIn: bRect), with: .color(Color(red: 0.16, green: 0.11, blue: 0.04)))
            context.stroke(Path(ellipseIn: bRect), with: .color(TreePalette.goldBright), lineWidth: 1.4)
            let resolved = context.resolve(Text("\(ord)").font(.system(size: br * 1.25, weight: .bold).monospacedDigit()).foregroundStyle(TreePalette.goldCore))
            context.draw(resolved, at: CGPoint(x: bx, y: by), anchor: .center)
        }

        let important = n.kind == "keystone" || n.kind == "asc_notable" || isAnoint || isSel || isMatch
            || ((n.kind == "notable" || n.kind == "jewel") && (isAlloc || isWs1 || isWs2 || zoom > 0.09))
        if important && (isAscMode || zoom > 0.046 || n.kind == "keystone" || isAnoint || isSel || isMatch) {
            labels.append((n, pt, r))
            labeledIds.insert(n.skill)
        }
    }

    // 快路径补齐视口内未点基石标签（全树仅 ~25 个基石，O(1)）
    if useBackdropFastPath {
        let kr = screenRadius(for: "keystone", zoom: zoom, isMini: false)
        for ks in index.mainKeystones where !labeledIds.contains(ks.skill) {
            let pt = toScreen(ks.x, ks.y)
            if pt.x < -30 || pt.x > size.width + 30 || pt.y < -30 || pt.y > size.height + 30 { continue }
            labels.append((ks, pt, kr))
        }
    }

    // 7. 防重叠官方风格名称胶囊
    if !labels.isEmpty {
        var placed: [CGRect] = []
        labels.sort { prio($0.node) > prio($1.node) }
        for item in labels {
            let raw = item.node.name.pick(lang)
            if raw.isEmpty { continue }
            let isAn = !isAscMode && anointSkill == item.node.skill
            let title = isAn ? "✦ \(raw)" : raw
            let txtColor: Color = isAn ? Color(red: 0.91, green: 0.80, blue: 1.0)
                : prepared.newlyAdded.contains(item.node.skill) ? TreePalette.newEdge
                : prepared.allocated.contains(item.node.skill) ? TreePalette.goldBright : Color(white: 0.82)
            let resolved = context.resolve(Text(title).font(.system(size: 10.5, weight: .semibold)).foregroundStyle(txtColor))
            let sz = resolved.measure(in: CGSize(width: 170, height: 20))
            let box = CGRect(x: item.pt.x - sz.width / 2 - 5, y: item.pt.y + item.r + 4, width: sz.width + 10, height: sz.height + 4)
            if item.node.skill != selectedSkill && placed.contains(where: { $0.intersects(box) }) { continue }
            placed.append(box)
            let pill = Path(roundedRect: box, cornerRadius: 3)
            context.fill(pill, with: .color(isAn ? Color(red: 0.16, green: 0.09, blue: 0.24, opacity: 0.92) : Color(red: 0.06, green: 0.05, blue: 0.035, opacity: 0.88)))
            context.stroke(pill, with: .color(isAn ? TreePalette.anointGlow.opacity(0.68) : prepared.allocated.contains(item.node.skill) ? TreePalette.goldEdge.opacity(0.58) : Color.white.opacity(0.18)), lineWidth: 0.7)
            context.draw(resolved, at: CGPoint(x: box.midX, y: box.midY), anchor: .center)
        }
    }
}

/// 用官方图集裁剪圆章渲染节点小图标（零阻塞，后台图集就绪后自动刷新）
private struct PassiveSpriteThumbView: View {
    let node: PassiveNode
    var size: CGFloat = 18

    var body: some View {
        let atlas = PassiveTreeAtlasCache.shared
        let _ = atlas.readyRevision
        if let img = atlas.skillSprite(icon: node.icon, kind: node.kind, active: true) {
            Image(uiImage: img)
                .resizable()
                .scaledToFill()
                .frame(width: size, height: size)
                .clipShape(Circle())
                .overlay(Circle().strokeBorder(Palette.goldDim, lineWidth: 0.7))
        }
    }
}

/// 详情页 220pt 异步离屏渲染迷你星图（后台生成 Retina UIImage + NSCache 缓存，主线程 0 绘制开销）
private struct AsyncMiniTreePreview: View {
    let tree: PassiveTreeData
    let stageId: String
    let allocated: Set<Int>
    let newlyAdded: Set<Int>
    let ws1: Set<Int>
    let ws2: Set<Int>
    let anointSkill: Int?
    let ascOrderMap: [Int: Int]
    let classCode: String
    let ascendancyId: String?
    let isAsc: Bool
    let lang: Lang

    @State private var rendered: UIImage?
    @State private var measuredWidth: CGFloat = 0

    private var atlas: PassiveTreeAtlasCache { PassiveTreeAtlasCache.shared }

    private var cacheKey: String {
        guard measuredWidth > 16 else { return "" }
        let w = Int(measuredWidth.rounded())
        return "\(stageId)|\(isAsc ? "asc" : "main")|\(lang.rawValue)|\(w)x220"
    }

    var body: some View {
        let cached = cacheKey.isEmpty ? nil : PassiveTreeAssetEngine.shared.cachedMiniPreview(key: cacheKey)
        let displayImg = cached ?? rendered

        GeometryReader { geo in
            ZStack {
                TreePalette.bgObsidian
                if let displayImg {
                    Image(uiImage: displayImg)
                        .resizable()
                        .interpolation(.high)
                        .scaledToFill()
                        .frame(width: geo.size.width, height: geo.size.height)
                        .clipped()
                } else {
                    ProgressView()
                        .tint(TreePalette.goldEdge)
                }
            }
            .onAppear {
                #if DEBUG
                PerfProbe.shared.mark("passive_mini_appear", extra: "w=\(Int(geo.size.width))")
                #endif
                if geo.size.width > 16 { measuredWidth = geo.size.width }
            }
            .onChange(of: geo.size.width) { _, w in
                if w > 16 && abs(w - measuredWidth) > 8 { measuredWidth = w }
            }
        }
        .frame(height: 220)
        .clipShape(continuousRect(Radius.md))
        .overlay(continuousRect(Radius.md).strokeBorder(Palette.goldLine, lineWidth: 0.7))
        .task(id: cacheKey) {
            guard !cacheKey.isEmpty else { return }
            #if DEBUG
            PerfProbe.shared.mark("passive_mini_task_start", extra: "key=\(cacheKey)")
            #endif
            atlas.warmUpIfNeeded(tree: tree, ascendancyId: ascendancyId)
            if let hit = PassiveTreeAssetEngine.shared.cachedMiniPreview(key: cacheKey) {
                rendered = hit
                #if DEBUG
                PerfProbe.shared.mark("passive_mini_ready", extra: "hit=1")
                #endif
                return
            }
            let req = MiniPreviewRequest(
                cacheKey: cacheKey,
                tree: tree,
                allocated: allocated,
                newlyAdded: newlyAdded,
                ws1: ws1,
                ws2: ws2,
                anointSkill: anointSkill,
                ascOrderMap: ascOrderMap,
                classCode: classCode,
                ascendancyId: ascendancyId,
                isAsc: isAsc,
                lang: lang,
                width: Double(measuredWidth),
                height: 220
            )
            let img = await Task.detached(priority: .userInitiated) {
                PassiveTreeAssetEngine.shared.renderMiniPreviewOffMain(req)
            }.value
            if !Task.isCancelled, let img {
                rendered = img
                #if DEBUG
                PerfProbe.shared.mark("passive_mini_ready")
                #endif
            }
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
        VStack(alignment: .leading, spacing: 11) {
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
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Palette.goldBright)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(Palette.goldTint, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }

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
                            HStack(spacing: 3) {
                                Text(store.t("builds.passive.ascTree"))
                                Image(systemName: "arrow.up.right")
                                    .font(.system(size: 9.5, weight: .semibold))
                            }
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
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 5)
                                    .background(active ? Palette.goldTint : Palette.surface, in: Capsule())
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
                                            .background(Palette.whisper, in: continuousRect(Radius.xs))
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
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.surface, in: continuousRect(Radius.lg))
                    .overlay(continuousRect(Radius.lg).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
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
        Button { openFull(asc: isAsc, skill: nil) } label: {
            ZStack {
                AsyncMiniTreePreview(
                    tree: tree,
                    stageId: stage.id,
                    allocated: isAsc ? ascAllocatedSet : allocatedSet,
                    newlyAdded: isAsc ? [] : newlyAddedSet,
                    ws1: isAsc ? [] : ws1Set,
                    ws2: isAsc ? [] : ws2Set,
                    anointSkill: isAsc ? nil : meta?.anointSkill,
                    ascOrderMap: ascOrderMap,
                    classCode: classCode,
                    ascendancyId: ascendancyId,
                    isAsc: isAsc,
                    lang: store.lang
                )

                VStack {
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
            .padding(.leading, 6)
            .padding(.trailing, 10)
            .padding(.vertical, 5)
            .background(active ? Palette.goldTint : Palette.surface, in: Capsule())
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
                    HStack(spacing: 3) {
                        Text(store.t("builds.passive.openFull"))
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                            .font(.system(size: 9.5, weight: .semibold))
                    }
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
        .padding(14)
        .background(Palette.surface, in: continuousRect(Radius.lg))
        .overlay(continuousRect(Radius.lg).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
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

@MainActor
@Observable
private final class PassiveTreeCamera {
    var pan: CGPoint = .zero
    var zoom: Double = 0.05
}

/// 独立承载 120fps 星图画布与平移/双指缩放手势，隔离 camera.pan/zoom 读写，避免每帧拖动触发外层 Liquid Glass HUD 重绘
private struct PassiveTreeCanvasLayer: View {
    let tree: PassiveTreeData
    let index: PassiveTreeIndex
    let prepared: FullScreenPreparedData
    let atlas: PassiveTreeAtlasCache
    let classCode: String
    let ascendancyId: String?
    let anointSkill: Int?
    let isAscMode: Bool
    let focusOnly: Bool
    let showWs1: Bool
    let showWs2: Bool
    let selectedSkill: Int?
    let lang: Lang
    let camera: PassiveTreeCamera
    let onTap: (CGPoint) -> Void
    let onSizeAppear: (CGSize) -> Void
    let onSizeChange: (CGSize) -> Void

    @State private var dragStartPan: CGPoint?
    @State private var pinchStartZoom: Double?
    @State private var pinchStartPan: CGPoint?

    var body: some View {
        GeometryReader { geo in
            Canvas { context, size in
                let _ = atlas.readyRevision
                drawFullScreenOfficialTree(
                    context: &context,
                    size: size,
                    tree: tree,
                    index: index,
                    prepared: prepared,
                    atlas: atlas,
                    classCode: classCode,
                    ascendancyId: ascendancyId,
                    anointSkill: anointSkill,
                    isAscMode: isAscMode,
                    focusOnly: focusOnly,
                    showWs1: showWs1,
                    showWs2: showWs2,
                    selectedSkill: selectedSkill,
                    lang: lang,
                    pan: camera.pan,
                    zoom: camera.zoom
                )
            }
            .ignoresSafeArea()
            .gesture(
                DragGesture(minimumDistance: 2)
                    .onChanged { val in
                        if dragStartPan == nil { dragStartPan = camera.pan }
                        guard let base = dragStartPan else { return }
                        camera.pan = CGPoint(x: base.x + val.translation.width, y: base.y + val.translation.height)
                    }
                    .onEnded { _ in dragStartPan = nil }
            )
            .simultaneousGesture(
                MagnifyGesture()
                    .onChanged { val in
                        if pinchStartZoom == nil {
                            pinchStartZoom = camera.zoom
                            pinchStartPan = camera.pan
                        }
                        guard let z0 = pinchStartZoom, let p0 = pinchStartPan else { return }
                        let nextZoom = max(0.014, min(0.42, z0 * Double(val.magnification)))
                        let cx = Double(geo.size.width) * 0.5
                        let cy = Double(geo.size.height) * 0.5
                        let wx = (cx - p0.x) / z0
                        let wy = (cy - p0.y) / z0
                        camera.zoom = nextZoom
                        camera.pan = CGPoint(x: cx - wx * nextZoom, y: cy - wy * nextZoom)
                    }
                    .onEnded { _ in
                        pinchStartZoom = nil
                        pinchStartPan = nil
                    }
            )
            .simultaneousGesture(
                SpatialTapGesture()
                    .onEnded { val in onTap(val.location) }
            )
            .onAppear { onSizeAppear(geo.size) }
            .onChange(of: geo.size) { _, next in onSizeChange(next) }
        }
    }
}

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

    @State private var stageKey: String
    @State private var isAscMode: Bool
    @State private var focusOnly: Bool = false
    @State private var showWs1: Bool = true
    @State private var showWs2: Bool = true
    @State private var searchOpen: Bool = false
    @State private var searchQuery: String = ""
    @State private var selectedSkill: Int?
    @State private var summaryOpen: Bool = false

    @State private var prepared: FullScreenPreparedData = .empty
    @State private var canvasSize: CGSize = CGSize(width: 390, height: 660)
    @State private var camera = PassiveTreeCamera()

    init(
        tree: PassiveTreeData,
        stages: [BuildStage],
        initialStageKey: String,
        classCode: String,
        ascendancyLabel: String,
        initialAscMode: Bool,
        initialFocusSkill: Int?,
        onSelectStage: @escaping (String) -> Void
    ) {
        self.tree = tree
        self.stages = stages
        self.initialStageKey = initialStageKey
        self.classCode = classCode
        self.ascendancyLabel = ascendancyLabel
        self.initialAscMode = initialAscMode
        self.initialFocusSkill = initialFocusSkill
        self.onSelectStage = onSelectStage
        _stageKey = State(initialValue: initialStageKey)
        _isAscMode = State(initialValue: initialAscMode)
        _selectedSkill = State(initialValue: initialFocusSkill)
    }

    private var stage: BuildStage {
        stages.first { $0.stageKey == stageKey } ?? stages.last ?? stages.first!
    }
    private var prevStage: BuildStage? {
        guard let idx = stages.firstIndex(where: { $0.stageKey == stage.stageKey }), idx > 0 else { return nil }
        return stages[idx - 1]
    }
    private var ascendancyId: String? { stage.passiveMeta?.ascendancyId }
    private var hasWs1: Bool { !(stage.passiveMeta?.weaponSet1.isEmpty ?? true) }
    private var hasWs2: Bool { !(stage.passiveMeta?.weaponSet2.isEmpty ?? true) }

    var body: some View {
        let atlas = PassiveTreeAtlasCache.shared
        let idx = atlas.index(for: tree)

        ZStack {
            TreePalette.bgObsidian.ignoresSafeArea()

            PassiveTreeCanvasLayer(
                tree: tree,
                index: idx,
                prepared: prepared,
                atlas: atlas,
                classCode: classCode,
                ascendancyId: ascendancyId,
                anointSkill: stage.passiveMeta?.anointSkill,
                isAscMode: isAscMode,
                focusOnly: focusOnly,
                showWs1: showWs1,
                showWs2: showWs2,
                selectedSkill: selectedSkill,
                lang: store.lang,
                camera: camera,
                onTap: { loc in handleTap(at: loc, index: idx) },
                onSizeAppear: { size in
                    canvasSize = size
                    fitCamera(to: initialFocusSkill.flatMap { tree.nodes[$0] }, size: size, index: idx)
                },
                onSizeChange: { next in canvasSize = next }
            )

            // 全屏星盘上方悬浮 iOS 27 Liquid Glass HUD 与底部控制层
                VStack(spacing: 0) {
                    topControls
                    if searchOpen {
                        SearchBar(text: $searchQuery, prompt: store.t("builds.passive.search"))
                            .overlay(alignment: .trailing) {
                                if !searchQuery.trimmingCharacters(in: .whitespaces).isEmpty {
                                    Text(store.t("builds.passive.matched", ["n": "\(prepared.searchMatches.count)"]))
                                        .font(.system(size: 11).monospacedDigit())
                                        .foregroundStyle(ObsidianStage.goldBright)
                                        .padding(.trailing, 46)
                                }
                            }
                    }

                    Spacer(minLength: 0)

                    // 右下角一键切换固定升华圆盘 Liquid Glass FAB（未选中节点时悬浮）
                    if selectedSkill == nil, let ascId = ascendancyId {
                        HStack {
                            Spacer()
                            Button {
                                withAnimation(Motion.snappy) {
                                    isAscMode.toggle()
                                    selectedSkill = nil
                                }
                            } label: {
                                HStack(spacing: 7) {
                                    let _ = atlas.readyRevision
                                    if let img = atlas.ascImage(ascId) {
                                        Image(uiImage: img)
                                            .resizable()
                                            .scaledToFill()
                                            .frame(width: 30, height: 30)
                                            .clipShape(Circle())
                                            .overlay(Circle().strokeBorder(TreePalette.goldBright, lineWidth: 0.8))
                                    }
                                    Text(isAscMode ? store.t("builds.passive.mainTree") : store.t("builds.passive.ascTree"))
                                        .font(.system(size: 12.5, weight: .semibold))
                                        .foregroundStyle(TreePalette.goldBright)
                                }
                                .padding(.leading, 6)
                                .padding(.trailing, 13)
                                .padding(.vertical, 6)
                                .glassEffect(.regular.interactive(), in: .capsule)
                                .shadow(color: .black.opacity(0.45), radius: 14, y: 5)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 16)
                        .padding(.bottom, 14)
                    }

                    if let sid = selectedSkill, let node = tree.nodes[sid] {
                        floatingNodeSheet(node)
                            .padding(.horizontal, 14)
                            .padding(.bottom, 12)
                            .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                }
        }
        .preferredColorScheme(.dark)
        .onAppear {
            stageKey = initialStageKey
            isAscMode = initialAscMode
            selectedSkill = initialFocusSkill
            atlas.warmUpIfNeeded(tree: tree, ascendancyId: ascendancyId)
            rebuildPrepared(index: idx)
        }
        .onChange(of: stageKey) { _, _ in
            atlas.warmUpIfNeeded(tree: tree, ascendancyId: ascendancyId)
            rebuildPrepared(index: idx)
        }
        .onChange(of: isAscMode) { _, _ in
            rebuildPrepared(index: idx)
            fitCamera(to: nil, size: canvasSize, index: idx)
        }
        .onChange(of: focusOnly) { _, _ in rebuildPrepared(index: idx) }
        .onChange(of: showWs1) { _, _ in rebuildPrepared(index: idx) }
        .onChange(of: showWs2) { _, _ in rebuildPrepared(index: idx) }
        .onChange(of: searchQuery) { _, _ in
            rebuildPrepared(index: idx)
            if let firstId = prepared.searchMatches.first, let node = tree.nodes[firstId] {
                fitCamera(to: node, size: canvasSize, index: idx)
            }
        }
        .sheet(isPresented: $summaryOpen) {
            summarySheet
        }
    }

    private func rebuildPrepared(index: PassiveTreeIndex) {
        let allocated = Set(isAscMode ? stage.ascendancyNodes : stage.passiveNodes)
        let newlyAdded: Set<Int>
        if let prev = prevStage {
            newlyAdded = allocated.subtracting(Set(isAscMode ? prev.ascendancyNodes : prev.passiveNodes))
        } else {
            newlyAdded = []
        }
        let ws1: Set<Int> = isAscMode ? [] : Set(stage.passiveMeta?.weaponSet1 ?? [])
        let ws2: Set<Int> = isAscMode ? [] : Set(stage.passiveMeta?.weaponSet2 ?? [])
        var activeAll = allocated
        if showWs1 { activeAll.formUnion(ws1) }
        if showWs2 { activeAll.formUnion(ws2) }
        if !isAscMode, let a = stage.passiveMeta?.anointSkill { activeAll.insert(a) }

        let orderIdx = Dictionary(uniqueKeysWithValues: stage.ascendancyOrder.enumerated().map { ($1.lowercased(), $0) })
        var ascOrderMap: [Int: Int] = [:]
        for id in stage.ascendancyNodes {
            guard let n = tree.nodes[id], n.kind == "asc_notable",
                  let ord = orderIdx[n.name.en.lowercased()] else { continue }
            ascOrderMap[n.skill] = ord + 1
        }

        var searchMatches = Set<Int>()
        let q = normalizeForMatch(searchQuery.trimmingCharacters(in: .whitespacesAndNewlines))
        if !q.isEmpty {
            let pool = isAscMode ? index.ascNodes(for: ascendancyId) : index.mainNodes
            for n in pool where n.searchKey.contains(q) {
                searchMatches.insert(n.skill)
            }
        }

        // 活跃主树边与节点（仅遍历 activeAll 邻接表，~90 条而非 5,713 条）
        var activeMainEdges: [ResolvedPassiveEdge] = []
        var activeMainNodes: [PassiveNode] = []
        var litMasteries: [PassiveNode] = []
        var focusNodes: [PassiveNode] = []
        var focusEdges: [ResolvedPassiveEdge] = []

        if !isAscMode {
            activeMainNodes.reserveCapacity(activeAll.count)
            for sid in activeAll {
                if let n = tree.nodes[sid], n.ascendancyId == nil, n.kind != "mastery" {
                    activeMainNodes.append(n)
                }
            }
            var seenEdge = Set<Int>()
            for sid in activeAll {
                guard let edgeIds = index.mainEdgeIndicesByNode[sid] else { continue }
                for ei in edgeIds where seenEdge.insert(ei).inserted {
                    let re = index.mainEdges[ei]
                    let aLit = activeAll.contains(re.edge.a)
                    let bLit = activeAll.contains(re.edge.b)
                    if aLit && bLit {
                        activeMainEdges.append(re)
                    }
                }
            }
            for mn in index.masteryNodes {
                if mn.linkedSkills?.contains(where: { activeAll.contains($0) }) == true {
                    litMasteries.append(mn)
                }
            }
            if focusOnly {
                var focusSet = activeAll
                var fEdgeSeen = Set<Int>()
                for sid in activeAll {
                    guard let edgeIds = index.mainEdgeIndicesByNode[sid] else { continue }
                    for ei in edgeIds {
                        let re = index.mainEdges[ei]
                        focusSet.insert(re.edge.a)
                        focusSet.insert(re.edge.b)
                        if fEdgeSeen.insert(ei).inserted {
                            focusEdges.append(re)
                        }
                    }
                }
                focusNodes.reserveCapacity(focusSet.count)
                for sid in focusSet {
                    if let n = tree.nodes[sid], n.ascendancyId == nil, n.kind != "mastery" {
                        focusNodes.append(n)
                    }
                }
            }
        }

        prepared = FullScreenPreparedData(
            allocated: allocated,
            newlyAdded: newlyAdded,
            ws1: ws1,
            ws2: ws2,
            activeAll: activeAll,
            ascOrderMap: ascOrderMap,
            searchMatches: searchMatches,
            activeMainEdges: activeMainEdges,
            activeMainNodes: activeMainNodes,
            litMasteries: litMasteries,
            focusNodes: focusNodes,
            focusEdges: focusEdges
        )
    }

    private var topControls: some View {
        let atlas = PassiveTreeAtlasCache.shared
        let _ = atlas.readyRevision
        let mainPts = max(0, stage.passiveNodes.count - 1)
        let ascPts = max(0, stage.ascendancyNodes.count - 1)
        let idx = atlas.index(for: tree)
        return GlassEffectContainer(spacing: 8) {
            VStack(spacing: 8) {
                HStack(spacing: 8) {
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(ObsidianStage.fg)
                            .frame(width: 38, height: 38)
                            .glassEffect(.regular.interactive(), in: .circle)
                    }
                    .buttonStyle(.plain)

                    HStack(spacing: 7) {
                        if let ascId = ascendancyId, let img = atlas.ascImage(ascId) {
                            Image(uiImage: img)
                                .resizable()
                                .scaledToFill()
                                .frame(width: 26, height: 26)
                                .clipShape(Circle())
                                .overlay(Circle().strokeBorder(ObsidianStage.gold, lineWidth: 0.8))
                        }
                        VStack(alignment: .leading, spacing: 0.5) {
                            Text(ascendancyLabel)
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(ObsidianStage.fg)
                                .lineLimit(1)
                            Text("\(store.t("builds.passive.points", ["n": "\(mainPts)"])) · \(store.t("builds.passive.ascPoints", ["n": "\(ascPts)"]))")
                                .font(.system(size: 10).monospacedDigit())
                                .foregroundStyle(ObsidianStage.muted)
                                .lineLimit(1)
                        }
                    }
                    .padding(.leading, 6)
                    .padding(.trailing, 12)
                    .frame(height: 38)
                    .glassEffect(.regular, in: .capsule)

                    Spacer(minLength: 4)

                    HStack(spacing: 2) {
                        Button { withAnimation(Motion.snappy) { searchOpen.toggle() } } label: {
                            Image(systemName: "magnifyingglass")
                                .font(.system(size: 14, weight: .medium))
                                .foregroundStyle(searchOpen ? ObsidianStage.goldBright : ObsidianStage.fg)
                                .frame(width: 36, height: 36)
                        }
                        .buttonStyle(.plain)

                        Button { summaryOpen = true } label: {
                            Image(systemName: "chart.bar.doc.horizontal")
                                .font(.system(size: 14, weight: .medium))
                                .symbolRenderingMode(.hierarchical)
                                .foregroundStyle(ObsidianStage.fg)
                                .frame(width: 36, height: 36)
                        }
                        .buttonStyle(.plain)

                        Button { fitCamera(to: nil, size: canvasSize, index: idx) } label: {
                            Image(systemName: "scope")
                                .font(.system(size: 14, weight: .medium))
                                .foregroundStyle(ObsidianStage.fg)
                                .frame(width: 36, height: 36)
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 4)
                    .frame(height: 38)
                    .glassEffect(.regular.interactive(), in: .capsule)
                }
                .padding(.horizontal, 12)

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        if stages.count > 1 {
                            ForEach(orderedBuildStagesForDisplay(stages)) { st in
                                let on = st.stageKey == stage.stageKey
                                Button {
                                    stageKey = st.stageKey
                                    onSelectStage(st.stageKey)
                                } label: {
                                    Text(store.t("builds.stage.\(st.stageKey)"))
                                        .font(.system(size: 12, weight: on ? .semibold : .medium))
                                        .foregroundStyle(on ? ObsidianStage.goldBright : ObsidianStage.fg.opacity(0.85))
                                        .padding(.horizontal, 11)
                                        .frame(height: 30)
                                        .glassEffect(on ? .regular.tint(ObsidianStage.gold.opacity(0.28)).interactive() : .regular.interactive(), in: .capsule)
                                }
                                .buttonStyle(.plain)
                            }
                        }

                        if ascendancyId != nil {
                            Button { withAnimation(Motion.snappy) { isAscMode.toggle() } } label: {
                                Text(isAscMode ? store.t("builds.passive.ascTree") : store.t("builds.passive.mainTree"))
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(ObsidianStage.goldBright)
                                    .padding(.horizontal, 11)
                                    .frame(height: 30)
                                    .glassEffect(.regular.tint(ObsidianStage.gold.opacity(0.24)).interactive(), in: .capsule)
                            }
                            .buttonStyle(.plain)
                        }

                        if !isAscMode {
                            Button { focusOnly.toggle() } label: {
                                Text(focusOnly ? store.t("builds.passive.focusMode") : store.t("builds.passive.fullTree"))
                                    .font(.system(size: 12, weight: focusOnly ? .semibold : .medium))
                                    .foregroundStyle(focusOnly ? ObsidianStage.goldBright : ObsidianStage.fg.opacity(0.85))
                                    .padding(.horizontal, 11)
                                    .frame(height: 30)
                                    .glassEffect(focusOnly ? .regular.tint(ObsidianStage.gold.opacity(0.24)).interactive() : .regular.interactive(), in: .capsule)
                            }
                            .buttonStyle(.plain)

                            if hasWs1 {
                                Button { showWs1.toggle() } label: {
                                    Text(store.t("builds.passive.ws1"))
                                        .font(.system(size: 12, weight: showWs1 ? .semibold : .medium))
                                        .foregroundStyle(showWs1 ? TreePalette.ws1Edge : ObsidianStage.muted)
                                        .padding(.horizontal, 10)
                                        .frame(height: 30)
                                        .glassEffect(showWs1 ? .regular.tint(TreePalette.ws1Edge.opacity(0.22)).interactive() : .regular.interactive(), in: .capsule)
                                }
                                .buttonStyle(.plain)
                            }
                            if hasWs2 {
                                Button { showWs2.toggle() } label: {
                                    Text(store.t("builds.passive.ws2"))
                                        .font(.system(size: 12, weight: showWs2 ? .semibold : .medium))
                                        .foregroundStyle(showWs2 ? TreePalette.ws2Edge : ObsidianStage.muted)
                                        .padding(.horizontal, 10)
                                        .frame(height: 30)
                                        .glassEffect(showWs2 ? .regular.tint(TreePalette.ws2Edge.opacity(0.22)).interactive() : .regular.interactive(), in: .capsule)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(.horizontal, 12)
                }
            }
            .padding(.top, 8)
            .padding(.bottom, 4)
        }
    }

    private func floatingNodeSheet(_ node: PassiveNode) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                PassiveSpriteThumbView(node: node, size: 26)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 6) {
                        Text(passiveNodeKindLabel(node.kind, lang: store.lang))
                            .font(.system(size: 10.5, weight: .semibold))
                            .foregroundStyle(TreePalette.goldBright)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color(red: 0.25, green: 0.18, blue: 0.08), in: RoundedRectangle(cornerRadius: 4))
                        Text(node.name.pick(store.lang))
                            .font(.system(size: 14.5, weight: .bold))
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
                SheetCloseButton { withAnimation(Motion.snappy) { selectedSkill = nil } }
            }
            ForEach(Array(node.stats(store.lang).enumerated()), id: \.offset) { _, line in
                Text("• \(line)")
                    .font(.system(size: 12.5))
                    .foregroundStyle(ObsidianStage.magic)
            }
            if let recipe = node.recipe, !recipe.isEmpty {
                HStack(spacing: 5) {
                    Text("\(store.t("builds.passive.anoint")):")
                        .font(.system(size: 11))
                        .foregroundStyle(ObsidianStage.muted)
                    ForEach(Array(recipe.enumerated()), id: \.offset) { _, code in
                        Text(formatAnointEmotion(code, lang: store.lang))
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(ObsidianStage.goldBright)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(ObsidianStage.goldTint, in: continuousRect(Radius.xs))
                    }
                }
            }
        }
        .padding(14)
        .background(Color.black.opacity(0.42), in: continuousRect(Radius.lg))
        .glassEffect(.regular, in: continuousRect(Radius.lg))
        .shadow(color: .black.opacity(0.45), radius: 18, y: 8)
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
                    SheetCloseButton(inToolbar: true) { summaryOpen = false }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationCornerRadius(Radius.sheet)
    }

    private func handleTap(at loc: CGPoint, index: PassiveTreeIndex) {
        let wx = (Double(loc.x) - Double(camera.pan.x)) / camera.zoom
        let wy = (Double(loc.y) - Double(camera.pan.y)) / camera.zoom
        let queryR = max(200.0, 28.0 / camera.zoom)
        let candidates: [PassiveNode]
        if isAscMode {
            candidates = index.ascNodes(for: ascendancyId)
        } else if focusOnly {
            candidates = prepared.focusNodes
        } else {
            candidates = index.queryMain(minX: wx - queryR, maxX: wx + queryR, minY: wy - queryR, maxY: wy + queryR)
        }

        var best: PassiveNode?
        var bestDist = Double.infinity
        for n in candidates {
            if n.kind == "class_start" { continue }
            let hitR = max(worldRadius(for: n.kind) * 1.25, 24.0 / camera.zoom)
            let d = hypot(n.x - wx, n.y - wy)
            if d <= hitR && d < bestDist {
                bestDist = d
                best = n
            }
        }
        if let best {
            withAnimation(Motion.snappy) { selectedSkill = best.skill }
            return
        }
        if !isAscMode && ascendancyId != nil && hypot(wx, wy) <= mainMedallionWorldRadius {
            selectedSkill = nil
            isAscMode = true
            return
        }
        withAnimation(Motion.snappy) { selectedSkill = nil }
    }

    private func fitCamera(to target: PassiveNode?, size: CGSize, index: PassiveTreeIndex) {
        let w = max(1.0, Double(size.width))
        let h = max(1.0, Double(size.height))
        if let target {
            let z = isAscMode ? 0.16 : 0.12
            camera.zoom = z
            camera.pan = CGPoint(x: w / 2.0 - target.x * z, y: h / 2.0 - target.y * z)
            return
        }
        if isAscMode, let wheel = index.ascWheel(for: ascendancyId) {
            let z = max(0.025, min(0.24, min(w, h) / (wheel.radius * 2.48)))
            camera.zoom = z
            camera.pan = CGPoint(x: w / 2.0 - wheel.cx * z, y: h / 2.0 - wheel.cy * z)
            return
        }
        let allocated = Set(stage.passiveNodes)
        let ws1 = Set(stage.passiveMeta?.weaponSet1 ?? [])
        let ws2 = Set(stage.passiveMeta?.weaponSet2 ?? [])
        let bounds = computeMainBounds(
            nodes: index.mainNodes,
            allocated: allocated,
            ws1: ws1,
            ws2: ws2,
            includeOrigin: true
        )
        let z = max(0.016, min(0.18, min(w / max(1.0, bounds.maxX - bounds.minX), h / max(1.0, bounds.maxY - bounds.minY)) * 0.88))
        let cx = (bounds.minX + bounds.maxX) / 2.0
        let cy = (bounds.minY + bounds.maxY) / 2.0
        camera.zoom = z
        camera.pan = CGPoint(x: w / 2.0 - cx * z, y: h / 2.0 - cy * z)
    }
}
