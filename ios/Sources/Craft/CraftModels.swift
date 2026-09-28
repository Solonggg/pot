// 做装模拟的数据与物品模型：词缀池条目、精髓/镶嵌效果、具体物品、执行结果。
// author: wangjie
import Foundation

enum AffixSide: String, Codable, Sendable, CaseIterable { case prefix, suffix }

enum Rarity: String, Codable, Sendable { case normal, magic, rare }

/// 词缀池一行（modifier 表）。family 可能是多族用 + 连接，任一族已在物品上即不能再出。
struct SimMod: Hashable, Sendable {
    let id: Int
    /// normal / desecrated
    let pool: String
    let side: AffixSide
    let family: String
    let name: String
    let tier: Int
    /// 词缀需求物品等级（modifier level）
    let ilvl: Int
    let weight: Int
    let statId: String?
    let textEn: String
    let textCn: String?
    let textTw: String?
    /// family 按 + 拆开，建条目时算好，模拟时反复用
    let families: [String]

    init(id: Int, pool: String, side: AffixSide, family: String, name: String, tier: Int, ilvl: Int, weight: Int,
         statId: String?, textEn: String, textCn: String?, textTw: String?) {
        self.id = id
        self.pool = pool
        self.side = side
        self.family = family
        self.name = name
        self.tier = tier
        self.ilvl = ilvl
        self.weight = weight
        self.statId = statId
        self.textEn = textEn
        self.textCn = textCn
        self.textTw = textTw
        families = family.split(separator: "+").map(String.init)
    }
}

/// poe2db 词缀标签：按族、按 stat hash（stat_数字）两种键。
struct SimTags: Sendable {
    let byFamily: [String: [String]]
    let byStat: [String: [String]]

    /// 先按 stat hash 取，再按族兜底（同桌面 tagFor，族名按整串查）。
    func tags(_ m: SimMod) -> [String] {
        if let id = m.statId, let hash = id.split(separator: ".").last, let t = byStat[String(hash)] { return t }
        return byFamily[m.family] ?? []
    }
}

/// 精髓或镶嵌物对某基底的一条效果。
struct SimEffect: Hashable, Sendable {
    enum Kind: Sendable { case essence, socketable }
    let id: Int
    let kind: Kind
    /// 通货英文名，如 Greater Essence of Battle
    let itemName: String
    let side: AffixSide?
    let perfect: Bool
    let statId: String?
    let textEn: String
    let textCn: String?
    let textTw: String?
    /// 镶嵌物类别（poe2db 详情页类别行英文，如 Rune / Soul Core / Idol）；精髓为 nil
    var category: String? = nil
    /// 效果文本搜索串（item_currency_effect.search_key）
    var searchKey: String? = nil
    /// 通货名搜索串（item.search_key）
    var itemKey: String? = nil
}

/// 物品上的一条词缀。mod 为来源词条；精髓产出的词缀对不上池内词条时用合成词条（pool = essence）。
struct Affix: Hashable, Sendable, Identifiable {
    let id: Int
    let mod: SimMod
    var fractured = false
    var crafted = false
    var desecrated = false
}

/// 未揭示的亵渎词缀：占一侧词缀位，揭示时从三个选项中选一个。
struct Unrevealed: Hashable, Sendable {
    let side: AffixSide
    /// 遗骨档位的最低词缀等级（古老 40）
    let floor: Int
    /// 领主系预兆指定的领主名（Ulaman / Amanamu / Kurgal）
    let lord: String?
    /// 深渊回响之兆：揭示选项可重掷一次
    var echoes: Bool
    var options: [SimMod] = []
}

/// 镶嵌孔里的镶嵌物。
struct Socketed: Hashable, Sendable {
    let effect: SimEffect
}

struct CraftItem: Hashable, Sendable {
    let classCode: String
    let itemLevel: Int
    var rarity: Rarity = .normal
    var prefixes: [Affix] = []
    var suffixes: [Affix] = []
    var unrevealed: Unrevealed?
    var sockets: [Socketed?] = []
    /// 瑟雷的凯旋：后缀上限 +1
    var serle = false
    /// 基底自带的前缀、后缀上限增减（部分戒指、护身符），稀有时生效
    var prefixBonus = 0
    var suffixBonus = 0
    /// 阿斯垂德的创造：工艺词缀上限 +1
    var astrid = false
    /// 已用过遗骨（亵渎槽全局 1，揭示后仍占用）
    var desecratedUsed = false
    /// 下一条词缀的编号
    var nextId = 1

    init(classCode: String, itemLevel: Int) {
        self.classCode = classCode
        self.itemLevel = itemLevel
    }

    var affixes: [Affix] { prefixes + suffixes }

    func list(_ side: AffixSide) -> [Affix] { side == .prefix ? prefixes : suffixes }
}

/// 一次操作里发生的事，按发生顺序记录，供界面逐条展示。
enum CraftEvent: Hashable, Sendable {
    case rarity(Rarity)
    case added(Affix)
    case removed(Affix)
    case fractured(Affix)
    case unrevealed(AffixSide)
    case revealOptions([SimMod])
    case revealed(Affix)
    case socketAdded
    case socketed(SimEffect)
    /// 未揭示的亵渎词缀被删掉
    case unrevealedRemoved(AffixSide)
}

struct CraftOutcome: Sendable {
    let item: CraftItem
    let events: [CraftEvent]
}

/// 操作不能执行的原因。
enum CraftBlock: Hashable, Sendable {
    /// 稀有度不符，附可用的稀有度
    case rarity([Rarity])
    /// 对应一侧（nil = 两侧都）没有空词缀位
    case noOpenSlot(AffixSide?)
    /// 没有可移除的词缀（分裂与工艺词缀不可移除）
    case nothingToRemove
    /// 词缀池里没有能出的词缀
    case poolEmpty
    /// 工艺词缀已达上限
    case craftedFull
    /// 已用过遗骨
    case desecratedUsed
    /// 物品上已有分裂词缀
    case fractureUsed
    /// 分裂石需要至少 4 条词缀
    case needMods(Int)
    /// 魔法物品只有 1 条词缀时才能用增幅石
    case augmentNeedsOne
    /// 没有待揭示的亵渎词缀，或还没生成揭示选项
    case nothingToReveal
    /// 深渊回响已用过
    case echoesUsed
    /// 同化预兆需要物品上已有带标签的词缀
    case noAnchor
    /// 镶嵌孔已满或已到上限
    case noSocket
    /// 该效果已镶嵌过（限 1）
    case alreadyApplied
    /// 物品上已有同族词缀
    case familyTaken
    /// 这件基底不适用
    case notForBase
    /// 大幅提升之兆需要至少 2 个空词缀位
    case needTwoSlots
    /// 物品等级超过该通货能用的上限（啃噬遗骨限 64）
    case itemLevelTooHigh(Int)
}
