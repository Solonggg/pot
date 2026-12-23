#if DEBUG
// 仅 DEBUG 且带启动参数 -pot.perf YES 时启用的实机性能探针：
// 测量冷启动 AppStore.init、首帧耗时、各页首次内容渲染耗时，以及 120Hz ProMotion CADisplayLink 帧时间与掉帧统计（输出到 stdout 供 devicectl --console 采集）。
// author: wangjie
import Foundation
import QuartzCore

@MainActor
final class PerfProbe: NSObject {
    static let shared = PerfProbe()
    static let enabled: Bool = UserDefaults.standard.bool(forKey: "pot.perf")

    private let processStart = CFAbsoluteTimeGetCurrent()
    private var marks: Set<String> = []
    private var displayLink: CADisplayLink?
    private var lastTimestamp: CFTimeInterval = 0
    private var frameDurationsMs: [Double] = []
    private var monitorStartedAt: CFTimeInterval = 0
    private var reportTask: Task<Void, Never>?

    func startIfNeeded() {
        guard Self.enabled, displayLink == nil else { return }
        monitorStartedAt = CFAbsoluteTimeGetCurrent()
        let link = CADisplayLink(target: self, selector: #selector(onFrame(_:)))
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        link.add(to: .main, forMode: .common)
        displayLink = link
        log("probe_start")

        reportTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(3500))
            self?.emitSummary(label: "window_3500ms")
        }
    }

    func mark(_ name: String, extra: String = "") {
        guard Self.enabled else { return }
        startIfNeeded()
        guard marks.insert(name).inserted else { return }
        let ms = (CFAbsoluteTimeGetCurrent() - processStart) * 1000
        let suffix = extra.isEmpty ? "" : " \(extra)"
        print(String(format: "[PERF] %@=%.1fms%@", name, ms, suffix))
        fflush(stdout)
    }

    func measureMain<T>(_ name: String, _ block: () -> T) -> T {
        guard Self.enabled else { return block() }
        let t0 = CFAbsoluteTimeGetCurrent()
        let res = block()
        let dt = (CFAbsoluteTimeGetCurrent() - t0) * 1000
        print(String(format: "[PERF] %@=%.1fms", name, dt))
        fflush(stdout)
        return res
    }

    @objc private func onFrame(_ link: CADisplayLink) {
        let now = link.timestamp
        if lastTimestamp > 0 {
            let dtMs = (now - lastTimestamp) * 1000
            if dtMs > 0 && dtMs < 5000 {
                frameDurationsMs.append(dtMs)
                if dtMs > 16.7 {
                    let atMs = (CFAbsoluteTimeGetCurrent() - processStart) * 1000
                    print(String(format: "[PERF] HITCH at=%.1fms dt=%.1fms frame=#%d", atMs, dtMs, frameDurationsMs.count))
                    fflush(stdout)
                }
            }
        }
        lastTimestamp = now
    }

    func emitSummary(label: String) {
        guard Self.enabled else { return }
        let sorted = frameDurationsMs.sorted()
        let count = sorted.count
        guard count > 0 else {
            print("[PERF] \(label) frames=0")
            fflush(stdout)
            return
        }
        let sum = sorted.reduce(0, +)
        let avg = sum / Double(count)
        let p95 = sorted[min(count - 1, Int(Double(count) * 0.95))]
        let maxMs = sorted.last ?? 0
        // 120Hz 预算 8.33ms；>16.7ms 视为可见掉帧（hitch），>33.3ms 视为明显卡顿
        let hitch16 = sorted.filter { $0 > 16.7 }
        let hitch33 = sorted.filter { $0 > 33.3 }
        let hitchMs = hitch16.reduce(0.0) { $0 + ($1 - 8.33) }
        let durSec = max(0.1, CFAbsoluteTimeGetCurrent() - monitorStartedAt)
        let hitchRatio = hitchMs / durSec
        print(String(
            format: "[PERF] %@ frames=%d avg=%.2fms p95=%.2fms max=%.1fms hitch16=%d hitch33=%d hitchRatio=%.1fms/s",
            label, count, avg, p95, maxMs, hitch16.count, hitch33.count, hitchRatio
        ))
        fflush(stdout)
    }

    private func log(_ msg: String) {
        let ms = (CFAbsoluteTimeGetCurrent() - processStart) * 1000
        print(String(format: "[PERF] %@=%.1fms", msg, ms))
        fflush(stdout)
    }
}
#endif
