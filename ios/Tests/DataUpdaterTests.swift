// GitHub Manifest 手动热更新测试：版本检查、Schema 兼容门控、SHA-256 校验、SQLite 完整性验证与差量图标落盘。
// 使用假 URLProtocol（Stub）与临时目录，不联网不污染真盘。
// author: wangjie
import Foundation
import SQLite3
import Testing
@testable import Pot

extension PricesNetworkTests {
    @MainActor
    final class DataUpdaterTests {
        private let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pot-updater-\(UUID().uuidString)")

        init() { Stub.route { _ in .failure(URLError(.notConnectedToInternet)) } }
        deinit { try? FileManager.default.removeItem(at: dir) }

        /// 构造一个最小合法 SQLite v5 字节（含 meta 表）
        private func makeSQLiteBytes(userVersion: Int = 5, dataRev: String = "20261215.1") throws -> Data {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let tmp = dir.appendingPathComponent("src-\(UUID().uuidString).db")
            var db: OpaquePointer?
            try #require(sqlite3_open(tmp.path, &db) == SQLITE_OK)
            defer { sqlite3_close(db) }
            try #require(sqlite3_exec(db, """
                PRAGMA user_version = \(userVersion);
                CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
                INSERT INTO meta VALUES ('data_rev', '\(dataRev)'), ('game_version', '1.0.0');
                """, nil, nil, nil) == SQLITE_OK)
            sqlite3_close(db)
            db = nil
            return try Data(contentsOf: tmp)
        }

        private func makeUpdater(bundledRev: String = "20261214.1") -> DataUpdater {
            DataUpdater(protocols: [Stub.self], rawBase: "https://example.test/pot/main", storeBase: dir, bundledRevProvider: { bundledRev })
        }

        @Test("check：正确识别新版本与 Schema 不兼容状态")
        func checkVersionAndCompat() async throws {
            let unsupported = GameDataStore.supportedSchemaVersion + 1
            let manifest = #"{"manifestVersion":1,"gameVersion":"1.0.0","dataRev":"20261225.1","schemaVersion":\#(unsupported),"db":{"path":"shared/data/game.db","sha256":"abc","size":1024}}"#
            Stub.route { _ in .success(.init(body: Data(manifest.utf8))) }
            let up = makeUpdater()
            await up.check(currentMeta: ["game_version": "0.5.5", "data_rev": "20261214.1"])
            let res = try #require(up.checkResult)
            #expect(res.hasUpdate == true)
            #expect(res.schemaCompatible == false)
            #expect(res.remoteGameVersion == "1.0.0")
        }

        @Test("update：SHA-256 校验失败拒绝写入生效指针")
        func rejectsBadChecksum() async throws {
            let manifest = #"{"manifestVersion":1,"gameVersion":"1.0.0","dataRev":"20261215.1","schemaVersion":6,"db":{"path":"shared/data/game.db","sha256":"0000000000000000","size":4}}"#
            Stub.route { req in
                if req.url!.path.hasSuffix("data-manifest.json") { return .success(.init(body: Data(manifest.utf8))) }
                return .success(.init(body: Data("fake".utf8)))
            }
            let up = makeUpdater()
            let ok = await up.update()
            #expect(!ok)
            #expect(up.error?.contains("SHA-256") == true)
            #expect(GameDataStore.activePointer(base: dir, bundledRev: "20261214.1") == nil)
        }

        @Test("update：全流程下载校验 SQLite + 差量图标并原子切换生效路径")
        func fullUpdateFlow() async throws {
            let dbBytes = try makeSQLiteBytes(userVersion: 6, dataRev: "20261215.1")
            let dbSha = GameDataStore.sha256Hex(dbBytes)
            let iconBytes = Data([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])
            let iconHash = String(GameDataStore.sha256Hex(iconBytes).prefix(16))
            let assetsIdx = #"{"version":1,"dataRev":"20261215.1","count":3,"files":{"item-icons/new-orb.webp":"\#(iconHash)","item-icons/bad-orb.webp":"0000000000000000","../evil.webp":"bad"}}"#
            let assetsSha = GameDataStore.sha256Hex(Data(assetsIdx.utf8))
            let manifest = """
            {"manifestVersion":1,"gameVersion":"1.0.0","dataRev":"20261215.1","schemaVersion":6,
             "db":{"path":"shared/data/game.db","sha256":"\(dbSha)","size":\(dbBytes.count)},
             "assets":{"indexPath":"shared/data/assets-manifest.json","sha256":"\(assetsSha)","size":\(assetsIdx.utf8.count),"count":3}}
            """
            Stub.route { req in
                let p = req.url!.path
                if p.hasSuffix("data-manifest.json") { return .success(.init(body: Data(manifest.utf8))) }
                if p.hasSuffix("game.db") { return .success(.init(body: dbBytes)) }
                if p.hasSuffix("assets-manifest.json") { return .success(.init(body: Data(assetsIdx.utf8))) }
                if p.hasSuffix("item-icons/new-orb.webp") { return .success(.init(body: iconBytes)) }
                if p.hasSuffix("item-icons/bad-orb.webp") { return .success(.init(body: Data("tampered".utf8))) }
                return .success(.init(status: 404))
            }

            let up = makeUpdater(bundledRev: "20261214.1")
            let ok = await up.update()
            #expect(ok)
            #expect(up.error == nil)

            let ptr = try #require(GameDataStore.activePointer(base: dir, bundledRev: "20261214.1"))
            #expect(ptr.dataRev == "20261215.1")
            let activePath = try #require(GameDataStore.activeDBPath(base: dir, bundledRev: "20261214.1"))
            #expect(activePath.contains("20261215.1/game.db"))

            // 新图标已落盘且非法穿越路径与哈希篡改图标均被拦截
            #expect(FileManager.default.fileExists(atPath: GameDataStore.assetsURL(base: dir).appendingPathComponent("item-icons/new-orb.webp").path))
            #expect(!FileManager.default.fileExists(atPath: GameDataStore.assetsURL(base: dir).appendingPathComponent("item-icons/bad-orb.webp").path))
            #expect(!FileManager.default.fileExists(atPath: dir.appendingPathComponent("evil.webp").path))

            // 随包版本前进后旧热更指针自动失效
            #expect(GameDataStore.activePointer(base: dir, bundledRev: "20261220.1") == nil)
        }
    }
}
