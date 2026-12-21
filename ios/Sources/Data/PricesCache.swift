// 物价持久缓存：缓存键、prices-cache.json 读写，结构与桌面 shared/prices.ts PricesCache 同形。
// author: wangjie
import Foundation

/// 缓存文件结构版本（同桌面 PRICES_CACHE_VERSION），不符视为无缓存
let pricesCacheVersion = 2

/// 缓存 data 的键：kind|category
func cacheKey(_ kind: PriceKind, _ category: String) -> String { "\(kind.rawValue)|\(category)" }

private let pricesCacheLock = NSLock()
private struct CachedPricesEntry {
    let size: Int
    let mtime: Date
    let cache: PricesCache
}
nonisolated(unsafe) private var pricesCacheMemo: [URL: CachedPricesEntry] = [:]

extension PricesCache {
    /// 默认位置：Application Support/prices-cache.json
    static var defaultURL: URL {
        URL.applicationSupportDirectory.appendingPathComponent("prices-cache.json")
    }

    /// 读缓存（按文件 size + mtime 内存复用，避免列表/详情频繁重解析 JSON）；文件不存在、解析失败或版本不符返回 nil
    static func read(from url: URL) -> PricesCache? {
        let key = url.standardizedFileURL
        let attrs = try? FileManager.default.attributesOfItem(atPath: key.path)
        let size = (attrs?[.size] as? NSNumber)?.intValue
        let mtime = attrs?[.modificationDate] as? Date
        if let size, let mtime {
            if let hit = pricesCacheLock.withLock({ pricesCacheMemo[key] }), hit.size == size, hit.mtime == mtime {
                return hit.cache
            }
        }
        guard let data = try? Data(contentsOf: key),
              var cache = try? JSONDecoder().decode(PricesCache.self, from: data),
              cache.version == pricesCacheVersion else {
            _ = pricesCacheLock.withLock { pricesCacheMemo.removeValue(forKey: key) }
            return nil
        }
        let leagues = normalizePriceLeagues(cache.meta.leagues)
        // 旧赛季缓存已下线（不在有效联盟清单中）视为失效，避免继续展示已结束赛季数据
        if !leagues.isEmpty, !leagues.contains(where: { $0.value == cache.league }) {
            _ = pricesCacheLock.withLock { pricesCacheMemo.removeValue(forKey: key) }
            return nil
        }
        cache.meta = PriceMeta(leagues: leagues, currency: cache.meta.currency, unique: cache.meta.unique)
        if let size, let mtime {
            pricesCacheLock.withLock { pricesCacheMemo[key] = CachedPricesEntry(size: size, mtime: mtime, cache: cache) }
        }
        return cache
    }

    /// 原子写（先写临时文件再替换），目录不存在先建
    func write(to url: URL) throws {
        let key = url.standardizedFileURL
        try FileManager.default.createDirectory(at: key.deletingLastPathComponent(), withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        let encoded = try encoder.encode(self)
        try encoded.write(to: key, options: .atomic)
        let attrs = try? FileManager.default.attributesOfItem(atPath: key.path)
        let size = (attrs?[.size] as? NSNumber)?.intValue ?? encoded.count
        let mtime = (attrs?[.modificationDate] as? Date) ?? Date()
        pricesCacheLock.withLock { pricesCacheMemo[key] = CachedPricesEntry(size: size, mtime: mtime, cache: self) }
    }
}
