// 批量模拟：同种子可复现、目标已满足记 0 次成功、取消返回 nil；真实词缀池上测速度、取消时延与内存增量。
// author: wangjie
import Foundation
import Testing
@testable import Pot

/// 做装单步对拍与批量模拟两组串行跑：前者占满 CPU 和内存，会让后者的时延与内存增量测不准。
@Suite(.serialized) struct CraftHeavySuites {}

extension CraftHeavySuites {
@MainActor
struct CraftBatchTests {
    private static let setup: (CraftEngine, CraftItem, [String: Int]) = {
        let api = GameDataApi(db: try! GameDB())
        let eng = CraftEngine(pools: try! CraftPools.load(api, classCode: "Warstaff", category: nil))
        var rng = CraftRandom(seed: 5)
        var item = CraftItem(classCode: "Warstaff", itemLevel: 82)
        item = eng.apply(.alchemy(side: nil), item, &rng).item
        let has = Set(item.affixes.flatMap(\.mod.families))
        // 目标：物品上还没有的、权重最大的两条 T1 词缀族，任意 T 阶都算
        let goal = eng.pools.normal.filter { $0.tier == 1 && $0.ilvl <= 82 && has.isDisjoint(with: $0.families) }
            .sorted { $0.weight > $1.weight }.prefix(2).map { ($0.family, Int.max) }
        return (eng, item, Dictionary(uniqueKeysWithValues: goal))
    }()

    private let chaos = CraftAction.chaos(grade: 0, removal: nil)

    @Test func sameSeedSameRuns() throws {
        let (eng, item, goal) = Self.setup
        let a = try #require(eng.batch(chaos, from: item, goal: goal, maxSteps: 200, runs: 30, seed: 3))
        let b = try #require(eng.batch(chaos, from: item, goal: goal, maxSteps: 200, runs: 30, seed: 3))
        #expect(a == b)
        #expect(a.count == 30)
        #expect(a.allSatisfy { $0.steps <= 200 && ($0.ok || $0.steps == 200) })
    }

    @Test func goalAlreadyMet() throws {
        let (eng, item, _) = Self.setup
        let first = try #require(item.affixes.first)
        let runs = try #require(eng.batch(chaos, from: item, goal: [first.mod.family: first.mod.tier], maxSteps: 50, runs: 5, seed: 1))
        #expect(runs.allSatisfy { $0.ok && $0.steps == 0 })
        // T 阶要求比已有的更高时不算达成
        if first.mod.tier > 1 {
            let stricter = try #require(eng.batch(chaos, from: item, goal: [first.mod.family: first.mod.tier - 1], maxSteps: 0, runs: 3, seed: 1))
            #expect(stricter.allSatisfy { !$0.ok })
        }
    }

    @Test func stopsWhenActionBlocked() throws {
        let (eng, item, goal) = Self.setup
        // 稀有物品不能再用点金石：每轮 0 次、未成功
        let runs = try #require(eng.batch(.alchemy(side: nil), from: item, goal: goal, maxSteps: 50, runs: 3, seed: 1))
        #expect(runs.allSatisfy { !$0.ok && $0.steps == 0 })
    }

    @Test func cancelReturnsNil() {
        let (eng, item, goal) = Self.setup
        #expect(eng.batch(chaos, from: item, goal: goal, maxSteps: 2000, runs: 5000, seed: 1, isCancelled: { true }) == nil)
    }

    /// 200 轮计时；再按验收档（混沌石直到 6 条 T1 全中、每轮上限 20,000 次、1,000 轮）在后台跑 1 秒后取消：
    /// 停下时延须在 1 秒内，运行中内存增量须 ≤ 100MB。
    @Test(.enabled(if: ProcessInfo.processInfo.environment["POT_HEAVY"] != "1", "重型对拍同时占满 CPU，时延与内存不准，只在默认测试里测"))
    func speedCancelAndMemory() async throws {
        let (eng, item, goal) = Self.setup
        let t0 = ContinuousClock.now
        let runs = try #require(eng.batch(chaos, from: item, goal: goal, maxSteps: 200, runs: 200, seed: 9))
        print("batch 200 轮：\(runs.reduce(0) { $0 + $1.steps }) 次操作，\(ContinuousClock.now - t0)")

        // 6 条 T1：前后缀各取权重最大的 3 个族
        let t1 = eng.pools.normal.filter { $0.tier == 1 && $0.ilvl <= 82 }.sorted { $0.weight > $1.weight }
        let six = Dictionary(uniqueKeysWithValues: AffixSide.allCases.flatMap { s in t1.filter { $0.side == s }.prefix(3).map { ($0.family, 1) } })
        #expect(six.count == 6)
        let mem0 = residentBytes()
        let flag = CancelFlag()
        // 停下的时刻在后台任务里记：测试跑在主线程，等主线程空出来再取结果会把等待算进时延
        let task = Task.detached(priority: .userInitiated) {
            (eng.batch(chaos, from: item, goal: six, maxSteps: 20000, runs: 1000, seed: 1, isCancelled: { flag.value }), ContinuousClock.now)
        }
        try await Task.sleep(for: .seconds(1))
        let mem1 = residentBytes()
        let c0 = ContinuousClock.now
        flag.set()
        let (result, stopped) = await task.value
        let latency = stopped - c0
        print("6T1 档：取消时延 \(latency)，运行中内存增量 \((mem1 - mem0) / 1_048_576) MB")
        #expect(result == nil)
        #expect(latency < .seconds(1))
        #expect(mem1 - mem0 < 100 * 1_048_576)
    }
}

}

/// 跨线程取消标记
final class CancelFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var flag = false
    var value: Bool { lock.withLock { flag } }
    func set() { lock.withLock { flag = true } }
}

/// 进程常驻内存
private func residentBytes() -> Int {
    var info = mach_task_basic_info()
    var count = mach_msg_type_number_t(MemoryLayout<mach_task_basic_info>.size / MemoryLayout<natural_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &count) }
    }
    return kr == KERN_SUCCESS ? Int(info.resident_size) : 0
}
