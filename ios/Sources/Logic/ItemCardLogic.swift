// 物品详情卡的正文分组：类别或标签、属性、需求、固性属性、词缀小节、说明与背景故事；游戏内操作提示与分隔线不显示。
// author: wangjie
import Foundation

/// 属性一行：「名称: 数值」拆成左右两段；没有冒号的整行只有 value。
struct CardProp: Hashable {
    let label: [Seg]
    let value: [Seg]
}

/// 需求一行：名称（需求、辅助宝石需求等）+ 各项。
struct CardReq: Hashable {
    let label: String
    let items: [String]
}

/// 词缀小节：宝石按 title / qhead 分节，其余物品只有一个无标题小节。
struct CardModGroup: Hashable {
    var title: String?
    var lines: [Line]
}

struct CardSections: Hashable {
    /// 传奇首行的类别（如「护甲」）
    var category: String?
    /// 宝石首行的标签
    var tags: [String] = []
    var props: [CardProp] = []
    var reqs: [CardReq] = []
    var implicits: [Line] = []
    var groups: [CardModGroup] = []
    var desc: [Line] = []
    var flavour: [String] = []
}

enum ItemCardLogic {
    /// 首个没有冒号的属性行怎么用：宝石是标签串，传奇是类别名，其余照常显示。
    enum FirstProp { case tags, category, plain }

    static func sections(_ lines: [Line], first: FirstProp) -> CardSections {
        var out = CardSections()
        var seenProp = false
        for line in lines {
            let segs = line.s ?? []
            let text = segs.map(\.t).joined()
            switch line.k {
            case "prop":
                defer { seenProp = true }
                if let split = splitAtColon(segs) {
                    out.props.append(CardProp(label: split.label, value: split.value))
                } else if !seenProp && first == .tags {
                    out.tags = text.components(separatedBy: CharacterSet(charactersIn: ",，、"))
                        .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
                } else if !seenProp && first == .category {
                    out.category = text.trimmingCharacters(in: .whitespaces)
                } else {
                    out.props.append(CardProp(label: [], value: segs))
                }
            case "req":
                out.reqs.append(req(segs))
            case "implicit":
                out.implicits.append(line)
            case "title", "qhead":
                out.groups.append(CardModGroup(title: text.trimmingCharacters(in: CharacterSet(charactersIn: " :：")), lines: []))
            case "desc":
                out.desc.append(line)
            case "flavour":
                out.flavour.append(text)
            case "hint", "sep":
                break
            default:
                if out.groups.isEmpty { out.groups.append(CardModGroup(title: nil, lines: [])) }
                out.groups[out.groups.count - 1].lines.append(line)
            }
        }
        out.groups.removeAll { $0.lines.isEmpty }
        return out
    }

    /// 在第一个半角或全角冒号处切开；冒号前为空或找不到冒号时返回 nil。
    static func splitAtColon(_ segs: [Seg]) -> (label: [Seg], value: [Seg])? {
        for (i, seg) in segs.enumerated() {
            guard let r = seg.t.firstIndex(where: { $0 == ":" || $0 == "：" }) else { continue }
            let head = String(seg.t[..<r]), tail = String(seg.t[seg.t.index(after: r)...])
            var label = Array(segs[..<i]), value = Array(segs[(i + 1)...])
            if !head.isEmpty { label.append(Seg(t: head, hl: seg.hl, u: seg.u, v: seg.v)) }
            if !tail.trimmingCharacters(in: .whitespaces).isEmpty { value.insert(Seg(t: tail, hl: seg.hl, u: seg.u, v: seg.v), at: 0) }
            guard !label.map(\.t).joined().trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
            return (trim(label), trim(value))
        }
        return nil
    }

    /// 需求：冒号前为名称，高亮段为各项；没有高亮段时冒号后整段为一项。
    private static func req(_ segs: [Seg]) -> CardReq {
        let text = segs.map(\.t).joined()
        let cut = text.firstIndex(where: { $0 == ":" || $0 == "：" })
        let label = cut.map { String(text[..<$0]) } ?? ""
        var items = segs.filter { $0.hl == 1 }.map { $0.t.trimmingCharacters(in: CharacterSet(charactersIn: " ,，、")) }.filter { !$0.isEmpty }
        if items.isEmpty, let cut { items = [String(text[text.index(after: cut)...]).trimmingCharacters(in: .whitespaces)] }
        return CardReq(label: label.trimmingCharacters(in: .whitespaces), items: items)
    }

    /// 去掉首段开头与末段结尾的空白。
    private static func trim(_ segs: [Seg]) -> [Seg] {
        var out = segs
        if let f = out.first { out[0] = Seg(t: String(f.t.drop { $0 == " " }), hl: f.hl, u: f.u, v: f.v) }
        if let l = out.last { out[out.count - 1] = Seg(t: String(l.t.reversed().drop { $0 == " " }.reversed()), hl: l.hl, u: l.u, v: l.v) }
        return out.filter { !$0.t.isEmpty }
    }
}
