// 批量模拟：从同一件物品出发反复执行一个操作，直到目标全部出现（词缀族对上且 T 阶不低于要求）、达到次数上限或操作不能再用。
// 每轮只留次数与成败，花费由界面按单价乘次数；每 16 次操作检查一次取消。
// author: wangjie
import Foundation

struct CraftBatchRun: Hashable, Sendable {
    let steps: Int
    let ok: Bool
}

extension CraftEngine {
    /// 跑 runs 轮；goal 为词缀族 → 可接受的最差 T 阶（如 2 表示 T1、T2 都算）；isCancelled 返回 true 时尽快停下并返回 nil。
    func batch(_ action: CraftAction, from item: CraftItem, goal: [String: Int], maxSteps: Int, runs: Int,
               seed: UInt64, isCancelled: () -> Bool = { false }) -> [CraftBatchRun]? {
        var rng = CraftRandom(seed: seed)
        var out: [CraftBatchRun] = []
        out.reserveCapacity(runs)
        for _ in 0 ..< runs {
            var it = item, n = 0, ok = false
            while true {
                if goal.allSatisfy({ g in it.affixes.contains { $0.mod.family == g.key && $0.mod.tier <= g.value } }) { ok = true; break }
                guard n < maxSteps, check(action, it) == nil else { break }
                it = apply(action, it, &rng).item
                n += 1
                if n & 15 == 0, isCancelled() { return nil }
            }
            if isCancelled() { return nil }
            out.append(CraftBatchRun(steps: n, ok: ok))
        }
        return out
    }
}
