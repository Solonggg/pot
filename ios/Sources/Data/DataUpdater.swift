// GitHub Manifest 手动热更新与本地版本化数据目录管理（小范围自用，直接读取公开 GitHub 仓库）：
//   - 从 raw.githubusercontent.com/Solonggg/pot/main/shared/data/data-manifest.json 拉取版本清单；
//   - 严格执行 PRAGMA user_version <= supportedSchemaVersion 兼容门控、SHA-256 校验、只读打开 PRAGMA quick_check；
//   - 按 assets-manifest.json 仅差量下载新增或变更图标到 Application Support/GameData/assets/；
//   - 原子写入 current.json 切换生效库（保留上一版本，App 随包更新时自动失效旧热更副本）。
// author: wangjie
import CryptoKit
import Foundation

// MARK: - Manifest 模型

struct RemoteFileRef: Codable, Hashable, Sendable {
    let path: String
    let sha256: String
    let size: Int
}

struct RemoteAssetsRef: Codable, Hashable, Sendable {
    let indexPath: String
    let sha256: String
    let size: Int
    let count: Int
}

struct RemoteDataManifest: Codable, Hashable, Sendable {
    let manifestVersion: Int
    let gameVersion: String
    let dataRev: String
    let schemaVersion: Int
    let db: RemoteFileRef
    let strings: RemoteFileRef?
    let assets: RemoteAssetsRef?
}

struct RemoteAssetsIndex: Codable, Sendable {
    let version: Int
    let dataRev: String
    let count: Int
    let files: [String: String]
}

struct ActiveReleasePointer: Codable, Equatable, Sendable {
    let dataRev: String
    let gameVersion: String
    let schemaVersion: Int
    let updatedAt: String
    /// 生成该热更新时随包 game.db 的 data_rev（用于 App 重新打包更新后自动失效陈旧热更）
    let bundledRev: String
}

struct DataUpdateCheck: Equatable, Sendable {
    let remoteGameVersion: String
    let remoteDataRev: String
    let remoteSchemaVersion: Int
    let hasUpdate: Bool
    let schemaCompatible: Bool
}

// MARK: - 本地版本化目录

enum GameDataStore {
    /// 当前 iOS 客户端支持的最高 game.db PRAGMA user_version
    static let supportedSchemaVersion = 8
    private static let allowedAssetDirs: Set<String> = ["item-icons", "unique-icons", "skill-icons", "class-icons", "passive-tree"]

    static var defaultBaseURL: URL {
        URL.applicationSupportDirectory.appendingPathComponent("GameData", isDirectory: true)
    }

    static func pointerURL(base: URL = defaultBaseURL) -> URL {
        base.appendingPathComponent("current.json")
    }

    static func releasesURL(base: URL = defaultBaseURL) -> URL {
        base.appendingPathComponent("releases", isDirectory: true)
    }

    static func assetsURL(base: URL = defaultBaseURL) -> URL {
        base.appendingPathComponent("assets", isDirectory: true)
    }

    static func assetsManifestURL(base: URL = defaultBaseURL) -> URL {
        base.appendingPathComponent("assets-manifest.json")
    }

    static func isSafeAssetRelPath(_ rel: String) -> Bool {
        guard !rel.isEmpty, !rel.contains("\\"), !rel.contains(":"), !rel.contains(".."), !rel.contains("\0") else { return false }
        let parts = rel.split(separator: "/", omittingEmptySubsequences: false)
        guard parts.count == 2 else { return false }
        let dir = String(parts[0]), name = String(parts[1])
        return allowedAssetDirs.contains(dir) && !name.isEmpty && name != "." && name != ".."
    }

    static func isSafeDataRev(_ rev: String) -> Bool {
        guard !rev.isEmpty, rev.count <= 64, !rev.contains("..") else { return false }
        return rev.unicodeScalars.allSatisfy { scalar in
            (scalar >= "0" && scalar <= "9") || (scalar >= "A" && scalar <= "Z") ||
            (scalar >= "a" && scalar <= "z") || scalar == "." || scalar == "_" || scalar == "-"
        }
    }

    /// 比较 data_rev（格式 YYYYMMDD.N）：remote 严格大于 local 时返回 true，防止意外降级。
    static func isNewerDataRev(remote: String, local: String) -> Bool {
        guard !remote.isEmpty else { return false }
        guard !local.isEmpty else { return true }
        let parse: (String) -> [Int]? = { s in
            let parts = s.split(separator: ".").compactMap { Int($0) }
            return parts.isEmpty ? nil : parts
        }
        if let r = parse(remote), let l = parse(local) {
            for i in 0..<max(r.count, l.count) {
                let rv = i < r.count ? r[i] : 0
                let lv = i < l.count ? l[i] : 0
                if rv != lv { return rv > lv }
            }
            return false
        }
        return remote > local
    }

    /// 随包 game.db 的 data_rev（进程期内 Bundle.main 不变，仅首次打开读取一次）
    private static let cachedBundledRev: String = {
        guard let path = Bundle.main.path(forResource: "game", ofType: "db"),
              let db = try? GameDB(path: path),
              let rows = try? db.rows("SELECT value FROM meta WHERE key = 'data_rev' LIMIT 1"),
              let rev = rows.first?.first else { return "" }
        return rev ?? ""
    }()

    static func bundledDataRev() -> String { cachedBundledRev }

    /// 读取当前有效热更指针（若随包库已更新或结构不兼容则返回 nil）
    static func activePointer(base: URL = defaultBaseURL, bundledRev: String? = nil) -> ActiveReleasePointer? {
        guard let data = try? Data(contentsOf: pointerURL(base: base)),
              let ptr = try? JSONDecoder().decode(ActiveReleasePointer.self, from: data),
              ptr.schemaVersion <= supportedSchemaVersion else { return nil }
        let curBundled = bundledRev ?? bundledDataRev()
        if !curBundled.isEmpty && !ptr.bundledRev.isEmpty && ptr.bundledRev != curBundled {
            return nil
        }
        let dbFile = releasesURL(base: base).appendingPathComponent(ptr.dataRev).appendingPathComponent("game.db")
        return FileManager.default.fileExists(atPath: dbFile.path) ? ptr : nil
    }

    /// 解析当前生效的 game.db 路径（热更新优先，无效或缺失自动回退随包 game.db）
    static func activeDBPath(base: URL = defaultBaseURL, bundledRev: String? = nil) -> String? {
        if let ptr = activePointer(base: base, bundledRev: bundledRev) {
            return releasesURL(base: base).appendingPathComponent(ptr.dataRev).appendingPathComponent("game.db").path
        }
        return Bundle.main.path(forResource: "game", ofType: "db")
    }

    /// 解析当前生效的叠加 strings.json 路径（无热更新返回 nil）
    static func activeStringsURL(base: URL = defaultBaseURL, bundledRev: String? = nil) -> URL? {
        guard let ptr = activePointer(base: base, bundledRev: bundledRev) else { return nil }
        let file = releasesURL(base: base).appendingPathComponent(ptr.dataRev).appendingPathComponent("strings.json")
        return FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    /// 计算数据的 SHA-256 小写十六进制
    static func sha256Hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
}

// MARK: - 手动更新器

@MainActor
@Observable
final class DataUpdater {
    static let defaultRawBase = "https://raw.githubusercontent.com/Solonggg/pot/main"

    private(set) var checking = false
    private(set) var updating = false
    private(set) var progress: String?
    private(set) var checkResult: DataUpdateCheck?
    private(set) var error: String?

    private let session: URLSession
    private let rawBase: String
    private let storeBase: URL
    private let bundledRevProvider: () -> String

    init(
        protocols: [AnyClass] = [],
        rawBase: String = DataUpdater.defaultRawBase,
        storeBase: URL = GameDataStore.defaultBaseURL,
        bundledRevProvider: @escaping () -> String = GameDataStore.bundledDataRev
    ) {
        let config = URLSessionConfiguration.default
        config.urlCache = nil
        config.protocolClasses = protocols + (config.protocolClasses ?? [])
        self.session = URLSession(configuration: config)
        self.rawBase = rawBase.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        self.storeBase = storeBase
        self.bundledRevProvider = bundledRevProvider
    }

    deinit {
        session.finishTasksAndInvalidate()
    }

    /// 仅检查 GitHub 最新 data-manifest.json，不下载 game.db
    func check(currentMeta: [String: String]) async {
        guard !checking, !updating else { return }
        checking = true
        error = nil
        defer { checking = false }
        do {
            let remote = try await fetchManifest()
            let localRev = currentMeta["data_rev"] ?? ""
            checkResult = DataUpdateCheck(
                remoteGameVersion: remote.gameVersion,
                remoteDataRev: remote.dataRev,
                remoteSchemaVersion: remote.schemaVersion,
                hasUpdate: GameDataStore.isNewerDataRev(remote: remote.dataRev, local: localRev),
                schemaCompatible: remote.schemaVersion <= GameDataStore.supportedSchemaVersion
            )
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// 手动下载最新 game.db + 差量图标 + strings.json，校验全部通过后原子切换生效指针；成功返回 true
    @discardableResult
    func update() async -> Bool {
        guard !updating else { return false }
        updating = true
        error = nil
        progress = nil
        defer {
            updating = false
            progress = nil
        }

        let stagingDir = storeBase
            .appendingPathComponent("staging", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        defer { try? FileManager.default.removeItem(at: stagingDir) }

        do {
            let remote = try await fetchManifest()
            guard remote.schemaVersion >= 1, remote.schemaVersion <= GameDataStore.supportedSchemaVersion else {
                throw DataUpdateError.incompatibleSchema(remote.schemaVersion)
            }

            // 1. 下载 game.db，并在后台线程完成 SHA-256、落盘与只读 SQLite 完整性校验（避免阻塞主线程）
            let dbData = try await fetchData(relPath: remote.db.path, timeout: 90)
            let expectedSha = remote.db.sha256
            let expectedSchema = remote.schemaVersion
            try await Task.detached(priority: .userInitiated) {
                let actualSha = GameDataStore.sha256Hex(dbData)
                guard actualSha == expectedSha else {
                    throw DataUpdateError.checksumMismatch("game.db")
                }
                let fm = FileManager.default
                try fm.createDirectory(at: stagingDir, withIntermediateDirectories: true)
                let stagedDb = stagingDir.appendingPathComponent("game.db")
                try dbData.write(to: stagedDb, options: .atomic)
                try Self.verifySQLite(at: stagedDb.path, expectedSchema: expectedSchema)
            }.value

            // 2. 可选下载 strings.json 叠加译文（仅校验通过时落盘）
            if let sRef = remote.strings {
                let sData = try await fetchData(relPath: sRef.path, timeout: 30)
                let expectedStrSha = sRef.sha256
                try await Task.detached(priority: .userInitiated) {
                    guard GameDataStore.sha256Hex(sData) == expectedStrSha else {
                        throw DataUpdateError.checksumMismatch("strings.json")
                    }
                    try sData.write(to: stagingDir.appendingPathComponent("strings.json"), options: .atomic)
                }.value
            }

            // 3. 按 assets-manifest.json 仅差量拉取新增/变更图标（逐文件校验 16 位 SHA-256 前缀）
            if let aRef = remote.assets {
                try? await syncDeltaAssets(aRef)
            }

            // 4. 在后台原子移入 releases/<rev>/、切换 current.json 指针并清理旧版本
            let storeBase = self.storeBase
            let bundledRev = bundledRevProvider()
            try await Task.detached(priority: .userInitiated) {
                let fm = FileManager.default
                let releaseDir = GameDataStore.releasesURL(base: storeBase).appendingPathComponent(remote.dataRev, isDirectory: true)
                try fm.createDirectory(at: releaseDir.deletingLastPathComponent(), withIntermediateDirectories: true)
                if fm.fileExists(atPath: releaseDir.path) { try fm.removeItem(at: releaseDir) }
                try fm.moveItem(at: stagingDir, to: releaseDir)

                let pointer = ActiveReleasePointer(
                    dataRev: remote.dataRev,
                    gameVersion: remote.gameVersion,
                    schemaVersion: remote.schemaVersion,
                    updatedAt: Date().ISO8601Format(.init(includingFractionalSeconds: true)),
                    bundledRev: bundledRev
                )
                let ptrData = try JSONEncoder().encode(pointer)
                try ptrData.write(to: GameDataStore.pointerURL(base: storeBase), options: .atomic)
                Self.pruneOldReleases(base: storeBase, keeping: remote.dataRev)
            }.value

            checkResult = DataUpdateCheck(
                remoteGameVersion: remote.gameVersion,
                remoteDataRev: remote.dataRev,
                remoteSchemaVersion: remote.schemaVersion,
                hasUpdate: false,
                schemaCompatible: true
            )
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }

    /// 路径段编码字符集：与 URLPathAllowed 相同但排除 %，确保含字面 "%20" 的文件名（如 the%20auspex.webp）编码为 %2520
    nonisolated private static let rawSegmentAllowed: CharacterSet = {
        var cs = CharacterSet.urlPathAllowed
        cs.remove(charactersIn: "%/")
        return cs
    }()

    private func fetchManifest() async throws -> RemoteDataManifest {
        let data = try await Self.fetchData(session: session, rawBase: rawBase, relPath: "shared/data/data-manifest.json", timeout: 20)
        let decoded = try JSONDecoder().decode(RemoteDataManifest.self, from: data)
        guard decoded.manifestVersion == 1,
              GameDataStore.isSafeDataRev(decoded.dataRev),
              !decoded.db.sha256.isEmpty else {
            throw DataUpdateError.invalidManifest
        }
        return decoded
    }

    private func fetchData(relPath: String, timeout: TimeInterval) async throws -> Data {
        try await Self.fetchData(session: session, rawBase: rawBase, relPath: relPath, timeout: timeout)
    }

    nonisolated private static func fetchData(session: URLSession, rawBase: String, relPath: String, timeout: TimeInterval) async throws -> Data {
        let clean = relPath.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let encoded = clean.split(separator: "/").map { seg in
            String(seg).addingPercentEncoding(withAllowedCharacters: rawSegmentAllowed) ?? String(seg)
        }.joined(separator: "/")
        guard let url = URL(string: "\(rawBase)/\(encoded)") else { throw DataUpdateError.badURL(relPath) }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        req.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            throw DataUpdateError.http(code)
        }
        return data
    }

    nonisolated private static func verifySQLite(at path: String, expectedSchema: Int) throws {
        let db = try GameDB(path: path)
        let uvStr = try db.rows("PRAGMA user_version").first?.first ?? nil
        let uv = uvStr.flatMap(Int.init) ?? 0
        guard uv >= 1, uv <= GameDataStore.supportedSchemaVersion, uv == expectedSchema else {
            throw DataUpdateError.incompatibleSchema(uv)
        }
        let qc = try db.rows("PRAGMA quick_check").first?.first ?? nil
        guard qc == "ok" else { throw DataUpdateError.corruptDatabase(qc ?? "unknown") }
    }

    private func syncDeltaAssets(_ ref: RemoteAssetsRef) async throws {
        let idxData = try await fetchData(relPath: ref.indexPath, timeout: 30)
        let expectedIdxSha = ref.sha256
        let storeBase = self.storeBase

        // 在后台线程校验索引、扫描本地缺失图标（避免在主线程执行 2800+ 次 stat 系统调用）
        let prep: (remoteRev: String, localFiles: [String: String], pending: [(rel: String, hash: String)])? =
            try await Task.detached(priority: .utility) {
                guard expectedIdxSha.isEmpty || GameDataStore.sha256Hex(idxData) == expectedIdxSha else { return nil }
                let remoteIdx = try JSONDecoder().decode(RemoteAssetsIndex.self, from: idxData)
                let fm = FileManager.default
                let assetsRoot = GameDataStore.assetsURL(base: storeBase)
                let localManifestURL = GameDataStore.assetsManifestURL(base: storeBase)
                let localFiles: [String: String] = (try? Data(contentsOf: localManifestURL))
                    .flatMap { try? JSONDecoder().decode(RemoteAssetsIndex.self, from: $0) }?.files ?? [:]

                var pending: [(rel: String, hash: String)] = []
                for (rel, hash) in remoteIdx.files where GameDataStore.isSafeAssetRelPath(rel) {
                    if localFiles[rel] == hash, fm.fileExists(atPath: assetsRoot.appendingPathComponent(rel).path) { continue }
                    if localFiles[rel] == nil, let bundled = Bundle.main.resourceURL?.appendingPathComponent(rel), fm.fileExists(atPath: bundled.path) {
                        continue
                    }
                    pending.append((rel, hash))
                }
                return (remoteIdx.dataRev, localFiles, pending)
            }.value

        guard let prep, !prep.pending.isEmpty else { return }
        var localFiles = prep.localFiles
        let pending = prep.pending
        let assetsRoot = GameDataStore.assetsURL(base: storeBase)
        let session = self.session
        let rawBase = self.rawBase
        let total = pending.count
        var done = 0
        let batchSize = 6
        var idx = 0
        while idx < pending.count {
            let slice = Array(pending[idx..<min(pending.count, idx + batchSize)])
            idx += slice.count
            await withTaskGroup(of: (String, String, Bool).self) { group in
                for item in slice {
                    group.addTask {
                        guard let data = try? await Self.fetchData(session: session, rawBase: rawBase, relPath: "shared/assets/\(item.rel)", timeout: 20),
                              !data.isEmpty,
                              GameDataStore.sha256Hex(data).hasPrefix(item.hash) else {
                            return (item.rel, item.hash, false)
                        }
                        let fm = FileManager.default
                        let target = assetsRoot.appendingPathComponent(item.rel)
                        try? fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                        let wrote = (try? data.write(to: target, options: .atomic)) != nil
                        return (item.rel, item.hash, wrote)
                    }
                }
                for await (rel, hash, ok) in group {
                    if ok { localFiles[rel] = hash }
                    done += 1
                    progress = "\(done)/\(total)"
                }
            }
        }

        let updatedIdx = RemoteAssetsIndex(version: 1, dataRev: prep.remoteRev, count: localFiles.count, files: localFiles)
        let localManifestURL = GameDataStore.assetsManifestURL(base: storeBase)
        await Task.detached(priority: .utility) {
            if let encoded = try? JSONEncoder().encode(updatedIdx) {
                try? FileManager.default.createDirectory(at: storeBase, withIntermediateDirectories: true)
                try? encoded.write(to: localManifestURL, options: .atomic)
            }
        }.value
    }

    nonisolated private static func pruneOldReleases(base: URL, keeping currentRev: String) {
        let fm = FileManager.default
        let root = GameDataStore.releasesURL(base: base)
        guard let dirs = try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: [.contentModificationDateKey], options: .skipsHiddenFiles) else { return }
        let sorted = dirs.filter { $0.lastPathComponent != currentRev }.sorted {
            let a = (try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let b = (try? $1.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return a > b
        }
        // 保留 1 个旧版本供人工排障，更早的清理
        for old in sorted.dropFirst(1) { try? fm.removeItem(at: old) }
    }
}

enum DataUpdateError: LocalizedError {
    case invalidManifest
    case incompatibleSchema(Int)
    case checksumMismatch(String)
    case corruptDatabase(String)
    case badURL(String)
    case http(Int)

    var errorDescription: String? {
        switch self {
        case .invalidManifest: "远端 Manifest 格式无效"
        case .incompatibleSchema(let v): "远端数据结构 v\(v) 需升级 Pot 应用"
        case .checksumMismatch(let f): "\(f) SHA-256 校验失败"
        case .corruptDatabase(let msg): "数据库完整性检查失败：\(msg)"
        case .badURL(let p): "无效地址：\(p)"
        case .http(let code): "GitHub 返回 HTTP \(code)"
        }
    }
}
