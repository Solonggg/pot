// 镶嵌：工匠石加孔，符文 / 魂核等镶进空孔（对应桌面 behaviors/socket.ts、serle.ts、astrid.ts）。
// 瑟雷的凯旋后缀上限 +1，阿斯垂德的创造工艺词缀上限 +1，两者各限 1。
// 孔数上限：双手武器与胸甲 2，其余有镶嵌效果的基底 1。
// author: wangjie
extension CraftEngine {
    static let serleName = "Serle's Triumph"
    static let astridName = "Astrid's Creativity"
    private static let twoSockets: Set<String> = [
        "Bow", "Crossbow", "Staff", "Warstaff", "Two Hand Axe", "Two Hand Mace", "Two Hand Sword", "Talisman", "TrapTool", "Body Armour",
    ]

    func socketCap(_ item: CraftItem) -> Int {
        if !CraftCatalog.supportsSockets(item.classCode) || pools.socketables.isEmpty { return 0 }
        return Self.twoSockets.contains(item.classCode) ? 2 : 1
    }

    func checkAddSocket(_ item: CraftItem) -> CraftBlock? {
        item.sockets.count < socketCap(item) ? nil : .noSocket
    }

    func applyAddSocket(_ item: inout CraftItem, _ log: inout [CraftEvent]) {
        item.sockets.append(nil)
        log.append(.socketAdded)
    }

    func checkSocket(_ item: CraftItem, _ e: SimEffect) -> CraftBlock? {
        if e.kind != .socketable { return .notForBase }
        if !item.sockets.contains(nil) { return .noSocket }
        if (e.itemName == Self.serleName && item.serle) || (e.itemName == Self.astridName && item.astrid) { return .alreadyApplied }
        return nil
    }

    func applySocket(_ item: inout CraftItem, _ log: inout [CraftEvent], _ e: SimEffect) {
        guard let i = item.sockets.firstIndex(of: nil) else { return }
        item.sockets[i] = Socketed(effect: e)
        if e.itemName == Self.serleName { item.serle = true }
        if e.itemName == Self.astridName { item.astrid = true }
        log.append(.socketed(e))
    }
}
