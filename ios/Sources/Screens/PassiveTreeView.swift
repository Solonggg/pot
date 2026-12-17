// 官方 PoE2 1.0 天赋树三层渐进式视图（iOS 原生 SwiftUI Canvas）：
//   1. PassiveTreeBlueprintCard：嵌入 Build 详情页，含自动裁切迷你星图、升华 1→4 阶中/繁名称、
//      推荐项链涂油（3 颗情绪液）、关键基石/核心大点、武器套装 I/II 与珠宝建议；
//   2. PassiveTreeFullScreenView：全屏 60fps 原生双指缩放+拖拽交互星图，支持「聚焦路线/完整星图」切换、
//      阶段新增对比高亮、升华独立子图、树内三语/拼音搜索定位、底部节点详情与已点属性汇总。
// author: wangjie
import SwiftUI

private struct TreePalette {
    static let bgCenter = Color(red: 0.114, green: 0.090, blue: 0.063)
    static let bgEdge = Color(red: 0.067, green: 0.051, blue: 0.035)
    static let dimEdge = Color(red: 0.54, green: 0.47, blue: 0.36, opacity: 0.25)
    static let goldEdge = Color(red: 0.85, green: 0.71, blue: 0.40)
    static let goldBright = Color(red: 0.96, green: 0.82, blue: 0.48)
    static let newEdge = Color(red: 0.46, green: 0.84, blue: 0.54)
    static let ws1Edge = Color(red: 0.41, green: 0.81, blue: 0.88)
    static let ws2Edge = Color(red: 0.89, green: 0.49, blue: 0.42)
    static let nodeDimFill = Color(red: 0.17, green: 0.14, blue: 0.11)
    static let nodeDimStroke = Color(red: 0.60, green: 0.53, blue: 0.42, opacity: 0.45)
    static let nodeGoldFill = Color(red: 0.29, green: 0.22, blue: 0.09)
    static let nodeKsFill = Color(red: 0.37, green: 0.26, blue: 0.08)
    static let nodeJewelFill = Color(red: 0.11, green: 0.24, blue: 0.30)
    static let nodeNewFill = Color(red: 0.13, green: 0.27, blue: 0.16)
    static let nodeWs1Fill = Color(red: 0.09, green: 0.24, blue: 0.27)
    static let nodeWs2Fill = Color(red: 0.28, green: 0.13, blue: 0.11)
}

private struct TreeRenderState {
    let tree: PassiveTreeData
    let allocated: Set<Int>
    let newlyAdded: Set<Int>
    let ws1: Set<Int>
    let ws2: Set<Int>
    let ascendancyId: String?
    let isAscendancyMode: Bool
    let focusOnly: Bool
    let searchMatches: Set<Int>
    let selectedSkill: Int?
    let lang: Lang

    func isModeNode(_ n: PassiveNode) -> Bool {
        if isAscendancyMode {
            guard let ascId = ascendancyId else { return n.ascendancyId != nil }
            if ascId == "Witch3b" { return n.ascendancyId == "Witch3b" || n.ascendancyId == "Witch3" }
            return n.ascendancyId == ascId
        }
        return n.ascendancyId == nil
    }

    func computeVisibleNodes() -> [PassiveNode] {
        let activeAll = allocated.union(ws1).union(ws2)
        var focusSet = activeAll
        if focusOnly && !isAscendancyMode {
            for e in tree.edges {
                if activeAll.contains(e.a), let nb = tree.nodes[e.b], isModeNode(nb) { focusSet.insert(e.b) }
                else if activeAll.contains(e.b), let na = tree.nodes[e.a], isModeNode(na) { focusSet.insert(e.a) }
            }
        }
        var out: [PassiveNode] = []
        for n in tree.nodes.values {
            if !isModeNode(n) { continue }
            if focusOnly && !isAscendancyMode && !focusSet.contains(n.skill) { continue }
            out.append(n)
        }
        return out
    }

    func bounds(for nodes: [PassiveNode]) -> (minX: Double, maxX: Double, minY: Double, maxY: Double) {
        let active = nodes.filter { allocated.contains($0.skill) || ws1.contains($0.skill) || ws2.contains($0.skill) }
        let src = active.isEmpty ? nodes : active
        guard let first = src.first else { return (-1000, 1000, -1000, 1000) }
        var minX = first.x, maxX = first.x, minY = first.y, maxY = first.y
        for n in src {
            if n.x < minX { minX = n.x }
            if n.x > maxX { maxX = n.x }
            if n.y < minY { minY = n.y }
            if n.y > maxY { maxY = n.y }
        }
        let pad = max(440.0, max(maxX - minX, maxY - minY) * 0.16)
        return (minX - pad, maxX + pad, minY - pad, maxY + pad)
    }
}

/// 矢量星图绘制核心（迷你预览与全屏交互视图共用）
private func drawPassiveTree(
    context: inout GraphicsContext,
    size: CGSize,
    state: TreeRenderState,
    visibleNodes: [PassiveNode],
    pan: CGPoint,
    zoom: Double,
    isMini: Bool
) {
    let bgRect = CGRect(origin: .zero, size: size)
    context.fill(
        Path(bgRect),
        with: .radialGradient(
            Gradient(colors: [TreePalette.bgCenter, TreePalette.bgEdge]),
            center: CGPoint(x: size.width * 0.5, y: size.height * 0.5),
            startRadius: 10,
            endRadius: max(size.width, size.height) * 0.72
        )
    )

    let visSet = Set(visibleNodes.map(\.skill))
    func toScreen(_ x: Double, _ y: Double) -> CGPoint {
        CGPoint(x: x * zoom + pan.x, y: y * zoom + pan.y)
    }

    var dimPath = Path()
    var ws1Path = Path()
    var ws2Path = Path()
    var goldPath = Path()
    var newPath = Path()

    for e in state.tree.edges {
        guard visSet.contains(e.a), visSet.contains(e.b),
              let na = state.tree.nodes[e.a], let nb = state.tree.nodes[e.b] else { continue }
        let p1 = toScreen(na.x, na.y)
        let p2 = toScreen(nb.x, nb.y)
        let aAlloc = state.allocated.contains(e.a)
        let bAlloc = state.allocated.contains(e.b)
        if aAlloc && bAlloc {
            if state.newlyAdded.contains(e.a) || state.newlyAdded.contains(e.b) {
                newPath.move(to: p1); newPath.addLine(to: p2)
            } else {
                goldPath.move(to: p1); goldPath.addLine(to: p2)
            }
        } else if (state.ws1.contains(e.a) || aAlloc) && (state.ws1.contains(e.b) || bAlloc) && (state.ws1.contains(e.a) || state.ws1.contains(e.b)) {
            ws1Path.move(to: p1); ws1Path.addLine(to: p2)
        } else if (state.ws2.contains(e.a) || aAlloc) && (state.ws2.contains(e.b) || bAlloc) && (state.ws2.contains(e.a) || state.ws2.contains(e.b)) {
            ws2Path.move(to: p1); ws2Path.addLine(to: p2)
        } else {
            dimPath.move(to: p1); dimPath.addLine(to: p2)
        }
    }

    context.stroke(dimPath, with: .color(TreePalette.dimEdge), style: StrokeStyle(lineWidth: max(0.8, 16 * zoom), lineCap: .round))
    context.stroke(ws1Path, with: .color(TreePalette.ws1Edge), style: StrokeStyle(lineWidth: max(1.8, 34 * zoom), lineCap: .round))
    context.stroke(ws2Path, with: .color(TreePalette.ws2Edge), style: StrokeStyle(lineWidth: max(1.8, 34 * zoom), lineCap: .round))
    context.stroke(goldPath, with: .color(TreePalette.goldEdge), style: StrokeStyle(lineWidth: max(2.0, 42 * zoom), lineCap: .round))
    context.stroke(newPath, with: .color(TreePalette.newEdge), style: StrokeStyle(lineWidth: max(2.3, 46 * zoom), lineCap: .round))

    func radius(for kind: String) -> CGFloat {
        switch kind {
        case "keystone": return isMini ? 5.0 : CGFloat(max(6.0, min(16.0, 125 * zoom)))
        case "class_start", "asc_start": return isMini ? 5.2 : CGFloat(max(7.0, min(18.0, 145 * zoom)))
        case "notable", "asc_notable": return isMini ? 3.8 : CGFloat(max(4.5, min(13.0, 90 * zoom)))
        case "jewel": return isMini ? 3.8 : CGFloat(max(4.5, min(12.0, 86 * zoom)))
        default: return isMini ? 2.0 : CGFloat(max(2.3, min(7.0, 46 * zoom)))
        }
    }

    var labels: [(node: PassiveNode, pt: CGPoint, r: CGFloat)] = []

    for n in visibleNodes {
        let pt = toScreen(n.x, n.y)
        if pt.x < -36 || pt.x > size.width + 36 || pt.y < -36 || pt.y > size.height + 36 { continue }
        let r = radius(for: n.kind)
        let isAlloc = state.allocated.contains(n.skill)
        let isNew = state.newlyAdded.contains(n.skill)
        let isWs1 = state.ws1.contains(n.skill)
        let isWs2 = state.ws2.contains(n.skill)
        let isMatch = state.searchMatches.contains(n.skill)
        let isSel = state.selectedSkill == n.skill

        var fill = TreePalette.nodeDimFill
        var stroke = TreePalette.nodeDimStroke
        var sw: CGFloat = 1.0

        if isNew {
            fill = TreePalette.nodeNewFill
            stroke = TreePalette.newEdge
            sw = 1.8
        } else if isAlloc {
            fill = n.kind == "keystone" ? TreePalette.nodeKsFill : n.kind == "jewel" ? TreePalette.nodeJewelFill : TreePalette.nodeGoldFill
            stroke = TreePalette.goldBright
            sw = 1.6
        } else if isWs1 {
            fill = TreePalette.nodeWs1Fill
            stroke = TreePalette.ws1Edge
            sw = 1.5
        } else if isWs2 {
            fill = TreePalette.nodeWs2Fill
            stroke = TreePalette.ws2Edge
            sw = 1.5
        }

        if isMatch {
            let halo = Path(ellipseIn: CGRect(x: pt.x - r - 5, y: pt.y - r - 5, width: (r + 5) * 2, height: (r + 5) * 2))
            context.fill(halo, with: .color(TreePalette.goldBright.opacity(0.28)))
            stroke = .white
            sw = 2.0
        }
        if isSel {
            let ring = Path(ellipseIn: CGRect(x: pt.x - r - 6, y: pt.y - r - 6, width: (r + 6) * 2, height: (r + 6) * 2))
            context.stroke(ring, with: .color(TreePalette.goldBright), lineWidth: 2.0)
        }

        var shape = Path()
        if n.kind == "keystone" {
            let d = r * 1.2
            shape.move(to: CGPoint(x: pt.x, y: pt.y - d))
            shape.addLine(to: CGPoint(x: pt.x + d, y: pt.y))
            shape.addLine(to: CGPoint(x: pt.x, y: pt.y + d))
            shape.addLine(to: CGPoint(x: pt.x - d, y: pt.y))
            shape.closeSubpath()
        } else if n.kind == "jewel" {
            shape.addRoundedRect(in: CGRect(x: pt.x - r, y: pt.y - r, width: r * 2, height: r * 2), cornerSize: CGSize(width: 2, height: 2))
        } else {
            shape.addEllipse(in: CGRect(x: pt.x - r, y: pt.y - r, width: r * 2, height: r * 2))
        }
        context.fill(shape, with: .color(fill))
        context.stroke(shape, with: .color(stroke), lineWidth: sw)

        if !isMini {
            let important = n.kind == "keystone" || n.kind == "asc_notable" || n.kind == "class_start" || n.kind == "asc_start"
                || ((n.kind == "notable" || n.kind == "jewel") && (isAlloc || isWs1 || isWs2 || isMatch || isSel || zoom > 0.08))
            if important && (state.isAscendancyMode || zoom > 0.045 || n.kind == "keystone" || isSel || isMatch) {
                labels.append((n, pt, r))
            }
        }
    }

    if !labels.isEmpty {
        var placed: [CGRect] = []
        labels.sort { a, b in
            func prio(_ n: PassiveNode) -> Int {
                (n.skill == state.selectedSkill ? 100 : 0)
                    + (state.searchMatches.contains(n.skill) ? 60 : 0)
                    + (n.kind == "keystone" ? 40 : n.kind == "asc_notable" ? 35 : n.kind == "notable" ? 20 : 10)
                    + (state.allocated.contains(n.skill) ? 15 : 0)
            }
            return prio(a.node) > prio(b.node)
        }
        for item in labels {
            let title = item.node.name.pick(state.lang)
            if title.isEmpty { continue }
            let txtColor: Color = state.newlyAdded.contains(item.node.skill)
                ? TreePalette.newEdge
                : state.allocated.contains(item.node.skill) ? TreePalette.goldBright : Color(white: 0.82)
            let resolved = context.resolve(Text(title).font(.system(size: 10.5, weight: .semibold)).foregroundStyle(txtColor))
            let sz = resolved.measure(in: CGSize(width: 160, height: 20))
            let box = CGRect(x: item.pt.x - sz.width / 2 - 4, y: item.pt.y + item.r + 3, width: sz.width + 8, height: sz.height + 4)
            if item.node.skill != state.selectedSkill && placed.contains(where: { $0.intersects(box) }) { continue }
            placed.append(box)
            let bg = Path(roundedRect: box, cornerRadius: 3)
            context.fill(bg, with: .color(Color(red: 0.08, green: 0.06, blue: 0.04, opacity: 0.86)))
            context.draw(resolved, at: CGPoint(x: box.midX, y: box.midY), anchor: .center)
        }
    }
}

// MARK: - 第 1 层：嵌入 Build 详情页的天赋蓝图速览卡

struct PassiveTreeBlueprintCard: View {
    @Environment(AppStore.self) private var store

    let tree: PassiveTreeData
    let stage: BuildStage
    let stages: [BuildStage]
    let ascendancyLabel: String
    let onSelectStage: (String) -> Void

    @State private var inspectedSkill: Int?
    @State private var fullScreenOpen = false
    @State private var fullScreenAscMode = false
    @State private var fullScreenFocusSkill: Int?

    private var hasTree: Bool { !tree.nodes.isEmpty && !stage.passiveNodes.isEmpty }
    private var meta: BuildStagePassiveMeta? { stage.passiveMeta }

    private var prevStage: BuildStage? {
        guard let idx = stages.firstIndex(where: { $0.stageKey == stage.stageKey }), idx > 0 else { return nil }
        return stages[idx - 1]
    }

    private var allocatedSet: Set<Int> { Set(stage.passiveNodes) }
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
        return stage.ascendancyNodes
            .compactMap { tree.nodes[$0] }
            .filter { $0.kind == "asc_notable" }
            .sorted { (orderIdx[$0.name.en.lowercased()] ?? 99) < (orderIdx[$1.name.en.lowercased()] ?? 99) }
    }
    private var ws1Notables: [PassiveNode] {
        (meta?.weaponSet1 ?? []).compactMap { tree.nodes[$0] }.filter { $0.kind == "notable" }
    }
    private var ws2Notables: [PassiveNode] {
        (meta?.weaponSet2 ?? []).compactMap { tree.nodes[$0] }.filter { $0.kind == "notable" }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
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
                    Button { openFull(asc: false, skill: nil) } label: {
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

            // 自动裁切迷你星图预览（点按直接进入全屏交互星图）
            if hasTree {
                miniMapPreview
            }

            // 升华 1→4 阶顺序（中文名，点按查看词条）
            VStack(alignment: .leading, spacing: 5) {
                HStack {
                    Text("\(ascendancyLabel) · \(store.t("builds.section.ascendancy"))")
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(Palette.muted)
                    Spacer()
                    if hasTree {
                        Button { openFull(asc: true, skill: nil) } label: {
                            Text("\(store.t("builds.passive.ascTree")) ↗")
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(Palette.gold)
                        }
                        .buttonStyle(.plain)
                    }
                }
                if !ascNotableNodes.isEmpty {
                    ForEach(Array(ascNotableNodes.enumerated()), id: \.element.skill) { idx, node in
                        Button { toggleInspect(node.skill) } label: {
                            HStack(spacing: 7) {
                                Text("\(idx + 1)")
                                    .font(.system(size: 10.5, weight: .bold).monospacedDigit())
                                    .foregroundStyle(Palette.goldBright)
                                    .frame(width: 18, height: 18)
                                    .background(Palette.goldTint, in: Circle())
                                Text(node.name.pick(store.lang))
                                    .font(.system(size: 12.5, weight: inspectedSkill == node.skill ? .semibold : .regular))
                                    .foregroundStyle(inspectedSkill == node.skill ? Palette.goldBright : Palette.fg)
                                Spacer()
                                Image(systemName: "info.circle")
                                    .font(.system(size: 11))
                                    .foregroundStyle(Palette.muted)
                            }
                            .padding(.vertical, 3)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                } else {
                    ForEach(Array(stage.ascendancyOrder.enumerated()), id: \.offset) { idx, name in
                        Text("\(idx + 1). \(name)")
                            .font(.system(size: 12.5))
                            .foregroundStyle(Palette.fg2)
                    }
                }
            }

            // 推荐项链涂油（3 颗精粹情绪液）
            if let anoint = anointNode {
                Button { toggleInspect(anoint.skill) } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(store.t("builds.passive.anoint"))
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(Palette.muted)
                            Spacer()
                            Text(anoint.name.pick(store.lang))
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(Palette.goldBright)
                        }
                        if let recipe = anoint.recipe, !recipe.isEmpty {
                            HStack(spacing: 5) {
                                ForEach(Array(recipe.enumerated()), id: \.offset) { _, code in
                                    Text(formatAnointEmotion(code, lang: store.lang))
                                        .font(.system(size: 11))
                                        .foregroundStyle(Palette.fg2)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 3)
                                        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 4))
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

            // 关键基石与核心大点横向胶囊
            if !keystoneNodes.isEmpty {
                nodeChipStrip(
                    title: store.t("builds.passive.keystones"),
                    nodes: keystoneNodes,
                    prefix: "◆ ",
                    accent: Palette.goldBright
                )
            }
            if !coreNotableNodes.isEmpty {
                nodeChipStrip(
                    title: store.t("builds.passive.coreNotables"),
                    nodes: coreNotableNodes,
                    prefix: "",
                    accent: Palette.fg
                )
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

            // 珠宝插槽建议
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

            // 点按任意大点/基石/升华/涂油时就地展示完整词条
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
                ascendancyLabel: ascendancyLabel,
                initialAscMode: fullScreenAscMode,
                initialFocusSkill: fullScreenFocusSkill,
                onSelectStage: onSelectStage
            )
        }
    }

    private var miniMapPreview: some View {
        let state = TreeRenderState(
            tree: tree,
            allocated: allocatedSet,
            newlyAdded: newlyAddedSet,
            ws1: ws1Set,
            ws2: ws2Set,
            ascendancyId: meta?.ascendancyId,
            isAscendancyMode: false,
            focusOnly: true,
            searchMatches: [],
            selectedSkill: inspectedSkill,
            lang: store.lang
        )
        let visible = state.computeVisibleNodes()
        let bounds = state.bounds(for: visible)

        return Button { openFull(asc: false, skill: nil) } label: {
            ZStack {
                Canvas { context, size in
                    let w = max(1.0, Double(size.width))
                    let h = max(1.0, Double(size.height))
                    let zoom = min(w / max(1.0, bounds.maxX - bounds.minX), h / max(1.0, bounds.maxY - bounds.minY)) * 0.90
                    let cx = (bounds.minX + bounds.maxX) / 2.0
                    let cy = (bounds.minY + bounds.maxY) / 2.0
                    let pan = CGPoint(x: w / 2.0 - cx * zoom, y: h / 2.0 - cy * zoom)
                    drawPassiveTree(context: &context, size: size, state: state, visibleNodes: visible, pan: pan, zoom: zoom, isMini: true)
                }
                .frame(height: 172)
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.goldLine, lineWidth: 0.6))

                VStack {
                    Spacer()
                    HStack(spacing: 8) {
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
                        Spacer()
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.black.opacity(0.62), in: RoundedRectangle(cornerRadius: 5))
                    .padding(7)
                }
            }
        }
        .buttonStyle(.plain)
    }

    private func legendDot(_ color: Color, _ label: String) -> some View {
        HStack(spacing: 4) {
            Circle().fill(color).frame(width: 6, height: 6)
            Text(label).font(.system(size: 10.5)).foregroundStyle(Color(white: 0.88))
        }
    }

    private func nodeChipStrip(title: String, nodes: [PassiveNode], prefix: String, accent: Color) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title)
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(Palette.muted)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(nodes) { n in
                        nodeChip(n, label: "\(prefix)\(n.name.pick(store.lang))", stroke: n.kind == "keystone" ? Palette.goldLine : Palette.border, textColor: accent)
                    }
                }
            }
        }
    }

    private func nodeChip(_ n: PassiveNode, label: String, stroke: Color, textColor: Color = Palette.fg2) -> some View {
        let active = inspectedSkill == n.skill
        return Button { toggleInspect(n.skill) } label: {
            Text(label)
                .font(.system(size: 11.5, weight: active ? .semibold : .regular))
                .foregroundStyle(active ? Palette.goldBright : textColor)
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(active ? Palette.goldTint : Palette.surface2, in: Capsule())
                .overlay(Capsule().strokeBorder(active ? Palette.gold : stroke, lineWidth: 0.6))
        }
        .buttonStyle(.plain)
    }

    private func inlineInspector(_ node: PassiveNode) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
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

// MARK: - 第 2 层：全屏原生双指缩放交互式天赋树

private struct PassiveTreeFullScreenView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    let tree: PassiveTreeData
    let stages: [BuildStage]
    let initialStageKey: String
    let ascendancyLabel: String
    let initialAscMode: Bool
    let initialFocusSkill: Int?
    let onSelectStage: (String) -> Void

    @State private var stageKey: String = ""
    @State private var isAscMode: Bool = false
    @State private var focusOnly: Bool = true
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
        stages.first { $0.stageKey == stageKey } ?? stages.first!
    }
    private var prevStage: BuildStage? {
        guard let idx = stages.firstIndex(where: { $0.stageKey == stage.stageKey }), idx > 0 else { return nil }
        return stages[idx - 1]
    }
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

    private var searchMatches: Set<Int> {
        let q = normalizeForMatch(searchQuery.trimmingCharacters(in: .whitespacesAndNewlines))
        if q.isEmpty { return [] }
        var out = Set<Int>()
        for n in tree.nodes.values {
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
            ascendancyId: stage.passiveMeta?.ascendancyId,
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
                let visible = renderState.computeVisibleNodes()
                ZStack(alignment: .bottom) {
                    Canvas { context, size in
                        drawPassiveTree(
                            context: &context,
                            size: size,
                            state: renderState,
                            visibleNodes: visible,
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
                                let nextZoom = max(0.015, min(0.45, z0 * Double(val.magnification)))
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
                                handleTap(at: val.location, visible: visible)
                            }
                    )

                    if let sid = selectedSkill, let node = tree.nodes[sid] {
                        floatingInspector(node)
                            .transition(.move(edge: .bottom).combined(with: .opacity))
                    } else {
                        Text(store.t("builds.passive.tapHint"))
                            .font(.system(size: 11))
                            .foregroundStyle(Color(white: 0.78))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(Color.black.opacity(0.68), in: Capsule())
                            .padding(.bottom, 12)
                    }
                }
                .onAppear {
                    canvasSize = geo.size
                    stageKey = initialStageKey
                    isAscMode = initialAscMode
                    selectedSkill = initialFocusSkill
                    DispatchQueue.main.async {
                        if let sk = initialFocusSkill, let n = tree.nodes[sk] {
                            centerOn(n, size: geo.size)
                        } else {
                            fitView(size: geo.size)
                        }
                    }
                }
                .onChange(of: geo.size) { _, newSize in
                    canvasSize = newSize
                }
            }
            .background(TreePalette.bgEdge)
        }
        .background(Palette.bgDeep.ignoresSafeArea())
        .onChange(of: isAscMode) { _, _ in
            selectedSkill = nil
            fitView(size: canvasSize)
        }
        .onChange(of: searchQuery) { _, q in
            if !q.trimmingCharacters(in: .whitespaces).isEmpty, let first = searchMatches.first, let n = tree.nodes[first] {
                selectedSkill = first
                centerOn(n, size: canvasSize)
            }
        }
        .sheet(isPresented: $summaryOpen) {
            statSummarySheet
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
    }

    private var topControls: some View {
        VStack(spacing: 6) {
            HStack(spacing: 8) {
                Button { dismiss() } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(Palette.gold)
                        .frame(width: 38, height: 38)
                }
                .buttonStyle(.plain)

                // 阶段切换（新增节点高亮对比）
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(stages) { st in
                            let on = st.stageKey == stage.stageKey
                            Button {
                                stageKey = st.stageKey
                                onSelectStage(st.stageKey)
                            } label: {
                                Text(store.t("builds.stage.\(st.stageKey)"))
                                    .font(.system(size: 12, weight: on ? .semibold : .regular))
                                    .foregroundStyle(on ? Palette.goldBright : Palette.fg2)
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 5)
                                    .background(on ? Palette.goldTint : Palette.surface2, in: Capsule())
                                    .overlay(Capsule().strokeBorder(on ? Palette.gold : Palette.border, lineWidth: 0.6))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                Button { summaryOpen = true } label: {
                    Image(systemName: "list.bullet.rectangle")
                        .font(.system(size: 16))
                        .foregroundStyle(Palette.gold)
                        .frame(width: 34, height: 34)
                }
                .buttonStyle(.plain)

                Button { fitView(size: canvasSize) } label: {
                    Image(systemName: "scope")
                        .font(.system(size: 16))
                        .foregroundStyle(Palette.gold)
                        .frame(width: 34, height: 34)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 10)
            .padding(.top, 6)

            // 第二行：主树/升华切换 + 聚焦路线/完整星图 + 搜索
            HStack(spacing: 8) {
                togglePill(active: !isAscMode, title: "\(store.t("builds.passive.mainTree")) \(max(0, stage.passiveNodes.count - 1))") {
                    isAscMode = false
                }
                togglePill(active: isAscMode, title: "\(ascendancyLabel) \(max(0, stage.ascendancyNodes.count - 1))") {
                    isAscMode = true
                }
                if !isAscMode {
                    togglePill(active: focusOnly, title: focusOnly ? store.t("builds.passive.focusMode") : store.t("builds.passive.fullTree")) {
                        focusOnly.toggle()
                    }
                }
                Spacer()
                Button { withAnimation(.easeOut(duration: 0.16)) { searchOpen.toggle() } } label: {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(searchOpen ? Palette.goldBright : Palette.fg2)
                        .frame(width: 32, height: 28)
                        .background(searchOpen ? Palette.goldTint : Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
        }
        .background(Palette.bgDeep)
    }

    private func togglePill(active: Bool, title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 11.5, weight: active ? .semibold : .regular))
                .foregroundStyle(active ? Palette.goldBright : Palette.fg2)
                .lineLimit(1)
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(active ? Palette.goldTint : Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(active ? Palette.goldDim : Palette.borderSoft, lineWidth: 0.6))
        }
        .buttonStyle(.plain)
    }

    private func floatingInspector(_ node: PassiveNode) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(passiveNodeKindLabel(node.kind, lang: store.lang))
                    .font(.system(size: 10.5, weight: .semibold))
                    .foregroundStyle(Palette.goldBright)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 4))
                Text(node.name.pick(store.lang))
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
                Button { selectedSkill = nil } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Palette.muted)
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
            }
            Text("\(node.name.en) · #\(node.skill)")
                .font(.system(size: 11).monospacedDigit())
                .foregroundStyle(Palette.muted)
            ForEach(Array(node.stats(store.lang).enumerated()), id: \.offset) { _, line in
                Text("• \(line)")
                    .font(.system(size: 12.5))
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
                            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 4))
                    }
                }
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.goldLine, lineWidth: 0.8))
        .padding(.horizontal, 12)
        .padding(.bottom, 12)
    }

    private var statSummarySheet: some View {
        let lines = summarizePassiveStats(tree: tree, nodeIds: stage.passiveNodes + stage.ascendancyNodes, lang: store.lang)
        return VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(store.t("builds.passive.statsSummary"))
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
                Text("\(store.t("builds.passive.points", ["n": "\(max(0, stage.passiveNodes.count - 1))"]))")
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(Palette.gold)
            }
            .padding(16)
            Hairline()
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                        Text("• \(line)")
                            .font(.system(size: 13))
                            .foregroundStyle(Palette.fg2)
                    }
                }
                .padding(16)
            }
        }
        .background(Palette.bg)
    }

    private func fitView(size: CGSize) {
        let visible = renderState.computeVisibleNodes()
        let b = renderState.bounds(for: visible)
        let w = max(1.0, Double(size.width))
        let h = max(1.0, Double(size.height))
        let z = min(w / max(1.0, b.maxX - b.minX), h / max(1.0, b.maxY - b.minY)) * 0.88
        let cx = (b.minX + b.maxX) / 2.0
        let cy = (b.minY + b.maxY) / 2.0
        zoom = max(0.018, min(0.35, z))
        pan = CGPoint(x: w / 2.0 - cx * zoom, y: h / 2.0 - cy * zoom)
    }

    private func centerOn(_ node: PassiveNode, size: CGSize) {
        let z = isAscMode ? 0.16 : 0.12
        zoom = z
        pan = CGPoint(x: Double(size.width) * 0.5 - node.x * z, y: Double(size.height) * 0.5 - node.y * z)
    }

    private func handleTap(at location: CGPoint, visible: [PassiveNode]) {
        var best: PassiveNode?
        var bestDist = 24.0
        for n in visible {
            let sx = n.x * zoom + pan.x
            let sy = n.y * zoom + pan.y
            let d = hypot(sx - Double(location.x), sy - Double(location.y))
            if d < bestDist {
                bestDist = d
                best = n
            }
        }
        withAnimation(.easeOut(duration: 0.14)) {
            selectedSkill = best?.skill
        }
    }
}
