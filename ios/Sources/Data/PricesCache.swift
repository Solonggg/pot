// 物价持久缓存：缓存键、同步时机判断、prices-cache.json 读写，结构与桌面 shared/prices.ts PricesCache 同形。
// author: wangjie
import Foundation

/// 缓存文件结构版本（同桌面 PRICES_CACHE_VERSION），不符视为无缓存
let pricesCacheVersion = 1

/// 默认同步间隔 4 小时（同桌面 SYNC_INTERVAL_MS）
let defaultSyncInterval: TimeInterval = 4 * 3600

/// 缓存 data 的键：kind|category
func cacheKey(_ kind: PriceKind, _ category: String) -> String { "\(kind.rawValue)|\(category)" }

/// 是否该同步：同步时刻为空或解析不了，或距今 ≥ interval
func shouldSync(_ syncedAt: String?, now: Date, interval: TimeInterval = defaultSyncInterval) -> Bool {
    guard let syncedAt else { return true }
    let styles = [Date.ISO8601FormatStyle(includingFractionalSeconds: true), Date.ISO8601FormatStyle()]
    guard let t = styles.lazy.compactMap({ try? Date(syncedAt, strategy: $0) }).first else { return true }
    return now.timeIntervalSince(t) >= interval
}

extension PricesCache {
    /// 默认位置：Application Support/prices-cache.json
    static var defaultURL: URL {
        URL.applicationSupportDirectory.appendingPathComponent("prices-cache.json")
    }

    /// 读缓存；文件不存在、解析失败或版本不符返回 nil
    static func read(from url: URL) -> PricesCache? {
        guard let data = try? Data(contentsOf: url),
              let cache = try? JSONDecoder().decode(PricesCache.self, from: data),
              cache.version == pricesCacheVersion else { return nil }
        return cache
    }

    /// 原子写（先写临时文件再替换），目录不存在先建
    func write(to url: URL) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        try encoder.encode(self).write(to: url, options: .atomic)
    }
}
