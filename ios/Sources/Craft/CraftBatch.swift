// 批量模拟：从同一件物品出发反复执行一个操作，直到目标词缀族全部出现、达到次数上限或操作不能再用。
// 每轮只留次数与成败，花费由界面按单价乘次数；每 16 次操作检查一次取消。
// author: wangjie
import Foundation

struct CraftBatchRun: Hashable, Sendable {
    let steps: Int
    let ok: Bool
}

extension CraftEngine {
    /// 跑 runs 轮；isCancelled 返回 true 时尽快停下并返回 nil。
    func batch(_ action: CraftAction, from item: CraftItem, goal: Set<String>, maxSteps: Int, runs: Int,
               seed: UInt64, isCancelled: () -> Bool = { false }) -> [CraftBatchRun]? {
        var rng = CraftRandom(seed: seed)
        var out: [CraftBatchRun] = []
        out.reserveCapacity(runs)
        for _ in 0 ..< runs {
            var it = item, n = 0, ok = false
            while true {
                if goal.isSubset(of: it.affixes.flatMap(\.mod.families)) { ok = true; break }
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
