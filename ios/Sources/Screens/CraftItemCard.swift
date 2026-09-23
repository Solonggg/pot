// 做装页物品卡：游戏 tooltip 样式的头框与分隔线，前后缀逐行（前/后标记、T 阶、分裂/工艺/亵渎小标），
// 空词缀位虚线框，未揭示的亵渎词缀带揭示与重掷，镶嵌孔一行；本次新增或揭示的词缀淡金底高亮。
// author: wangjie
import SwiftUI

struct CraftItemCard: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    let className: String

    private var item: CraftItem { model.item }

    /// 本次新增、揭示或分裂的词缀
    private var highlighted: Set<Int> {
        Set(model.lastEvents.compactMap { e -> Int? in
            switch e {
            case let .added(a), let .revealed(a), let .fractured(a): a.id
            default: nil
            }
        })
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            VStack(spacing: 0) {
                Text(store.t("ios.craft.itemLevel", ["n": "\(item.itemLevel)"]))
                    .font(AppFonts.smallCaps(13)).foregroundStyle(PoeColor.defaultText)
                    .padding(.vertical, 2)
                if item.rarity != .normal {
                    separator
                    side(.prefix)
                    side(.suffix)
                }
                if !item.sockets.isEmpty {
                    separator
                    sockets
                }
            }
            .padding(8)
        }
        .background(Color.black.opacity(0.95))
        .overlay(Rectangle().strokeBorder(Color(hex: 0x3a3a3a), lineWidth: 1))
    }

    // MARK: 头框

    private var headBase: String {
        switch item.rarity {
        case .normal: "ui_header_normal"
        case .magic: "ui_header_magic"
        case .rare: "ui_header_single_rare"
        }
    }

    private var nameColor: Color {
        switch item.rarity {
        case .normal: PoeColor.normal
        case .magic: PoeColor.magic
        case .rare: PoeColor.rare
        }
    }

    private var header: some View {
        ZStack {
            HStack(spacing: 0) {
                slice("\(headBase)_left").frame(width: 29, height: 34)
                slice("\(headBase)_middle", tile: true).frame(height: 34)
                slice("\(headBase)_right").frame(width: 29, height: 34)
            }
            Text(className).font(AppFonts.smallCaps(18)).foregroundStyle(nameColor).lineLimit(1)
        }
    }

    private var separator: some View {
        slice("ui_sep_normal").scaledToFit().frame(height: 8).padding(.vertical, 3)
    }

    @ViewBuilder
    private func slice(_ name: String, tile: Bool = false) -> some View {
        if let image = BundleImages.load("ui/\(name).webp") {
            if tile { Image(uiImage: image).resizable(resizingMode: .tile) } else { Image(uiImage: image).resizable() }
        } else {
            Color.clear
        }
    }

    // MARK: 词缀

    /// 一侧：已有词缀 → 未揭示亵渎 → 空位
    @ViewBuilder
    private func side(_ s: AffixSide) -> some View {
        ForEach(item.list(s)) { affixRow($0) }
        if let u = item.unrevealed, u.side == s { unrevealedRow(u) }
        let empty = model.engine.map { $0.cap(item, s) - $0.used(item, s) } ?? 0
        ForEach(0 ..< max(0, empty), id: \.self) { _ in
            Text(store.t(s == .prefix ? "ios.craft.emptyPrefix" : "ios.craft.emptySuffix"))
                .font(.system(size: 12)).foregroundStyle(Color(hex: 0x4a4a4a))
                .frame(maxWidth: .infinity).frame(height: 22)
                .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(Color(hex: 0x333333), style: StrokeStyle(lineWidth: 1, dash: [3, 3])))
                .padding(.vertical, 2)
        }
    }

    private func affixRow(_ a: Affix) -> some View {
        let color = a.crafted ? PoeColor.crafted : a.desecrated ? Color(hex: 0xc86e6e) : a.fractured ? Color(hex: 0xa29160) : PoeColor.magic
        return HStack(alignment: .top, spacing: 6) {
            Text(store.t(a.mod.side == .prefix ? "ios.craft.badgePrefix" : "ios.craft.badgeSuffix"))
                .font(.system(size: 10, weight: .semibold))
                .foregroundStyle(a.mod.side == .prefix ? Palette.magic : Palette.gold)
                .frame(width: 16, height: 16)
                .overlay(RoundedRectangle(cornerRadius: 2).strokeBorder(Palette.border, lineWidth: 0.5))
            Text(CraftText.mod(a.mod, store.lang))
                .font(AppFonts.smallCaps(13))
                .foregroundStyle(color)
                .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 2) {
                if a.mod.tier > 0 { Text("T\(a.mod.tier)").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.goldBright) }
                if a.fractured { TagLabel(text: store.t("ios.craft.tagFractured")) }
                if a.crafted { TagLabel(text: store.t("ios.craft.tagCrafted")) }
                if a.desecrated { TagLabel(text: store.t("ios.craft.tagDesecrated")) }
            }
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .background(highlighted.contains(a.id) ? Palette.goldTint : .clear, in: RoundedRectangle(cornerRadius: 3))
    }

    private func unrevealedRow(_ u: Unrevealed) -> some View {
        let reason = { (b: CraftBlock) in CraftText.block(b, store) }
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(CraftText.unrevealed(u.side, store)).font(AppFonts.smallCaps(13)).foregroundStyle(Color(hex: 0xc86e6e))
                Spacer()
                if u.options.isEmpty {
                    SmallAction(title: store.t("ios.craft.reveal")) {
                        withAnimation(.easeOut(duration: 0.2)) { model.run(.revealRoll, title: store.t("ios.craft.reveal"), reason: reason) }
                    }
                } else if u.echoes {
                    let echoes = CraftText.currency(CraftCatalog.omenEchoes, store)
                    SmallAction(title: store.t("ios.craft.reroll", ["name": echoes])) {
                        withAnimation(.easeOut(duration: 0.2)) { model.run(.revealRoll, title: echoes, reason: reason) }
                    }
                }
            }
            ForEach(Array(u.options.enumerated()), id: \.offset) { i, m in
                Button {
                    withAnimation(.easeOut(duration: 0.2)) { model.run(.revealPick(i), title: store.t("ios.craft.pickReveal"), reason: reason) }
                } label: {
                    HStack(alignment: .top) {
                        Text(CraftText.mod(m, store.lang)).font(AppFonts.smallCaps(13)).foregroundStyle(PoeColor.magic)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if m.pool == "desecrated" { TagLabel(text: store.t("ios.craft.estimated")) }
                    }
                    .padding(8)
                    .background(Palette.surface, in: RoundedRectangle(cornerRadius: 4))
                    .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(Palette.goldLine, lineWidth: 0.5))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
    }

    // MARK: 镶嵌孔

    private var sockets: some View {
        HStack(spacing: 8) {
            ForEach(Array(item.sockets.enumerated()), id: \.offset) { _, s in
                HStack(spacing: 4) {
                    Image(systemName: s == nil ? "circle.dashed" : "circle.fill").font(.system(size: 10))
                    Text(s.map { CraftText.effect($0.effect, store.lang).components(separatedBy: "\n")[0] } ?? store.t("ios.craft.socketEmpty"))
                        .font(.system(size: 12)).lineLimit(1)
                }
                .foregroundStyle(s == nil ? Color(hex: 0x5a5a5a) : PoeColor.crafted)
            }
        }
        .frame(maxWidth: .infinity)
    }
}

/// 卡内小按钮：24 高金色描边。
struct SmallAction: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title).font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.gold)
                .padding(.horizontal, 10).frame(height: 24)
                .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(Palette.goldDim, lineWidth: 1))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
