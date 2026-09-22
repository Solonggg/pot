// M0 技术验证：只读打开随包 game.db、请求 poe2scout 联盟列表。
// author: wangjie
import SwiftUI
import SQLite3

@main
struct PotSpikeApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

struct ContentView: View {
    @State private var probe = Probe()

    var body: some View {
        List(probe.lines, id: \.self) { Text($0).font(.body.monospaced()) }
            .task { await probe.run() }
    }
}

@MainActor
@Observable
final class Probe {
    var lines: [String] = []

    func run() async {
        probeDatabase()
        await probeLeagues()
    }

    private func log(_ line: String) {
        print("[spike] \(line)")
        lines.append(line)
    }

    /// 只读打开随包库，统计两张表行数并读一条三语词缀。
    private func probeDatabase() {
        guard let url = Bundle.main.url(forResource: "game", withExtension: "db") else {
            log("db: 安装包里没有 game.db")
            return
        }
        var db: OpaquePointer?
        let uri = "file:\(url.path)?immutable=1"
        guard sqlite3_open_v2(uri, &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_URI, nil) == SQLITE_OK else {
            log("db: 打开失败 \(String(cString: sqlite3_errmsg(db)))")
            return
        }
        defer { sqlite3_close(db) }

        log("modifier=\(count(db, "modifier"))")
        log("item=\(count(db, "item"))")

        var stmt: OpaquePointer?
        let sql = "SELECT id, text_cn, text_tw, text_en FROM modifier WHERE text_cn IS NOT NULL AND text_tw IS NOT NULL ORDER BY id LIMIT 1"
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { return }
        defer { sqlite3_finalize(stmt) }
        if sqlite3_step(stmt) == SQLITE_ROW {
            log("sample id=\(sqlite3_column_int64(stmt, 0))")
            log("cn=\(String(cString: sqlite3_column_text(stmt, 1)))")
            log("tw=\(String(cString: sqlite3_column_text(stmt, 2)))")
            log("en=\(String(cString: sqlite3_column_text(stmt, 3)))")
        }
    }

    private func count(_ db: OpaquePointer?, _ table: String) -> Int64 {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM \(table)", -1, &stmt, nil) == SQLITE_OK else { return -1 }
        defer { sqlite3_finalize(stmt) }
        return sqlite3_step(stmt) == SQLITE_ROW ? sqlite3_column_int64(stmt, 0) : -1
    }

    /// 用 URLSession 请求 poe2scout 联盟列表（User-Agent 与桌面一致）。
    private func probeLeagues() async {
        var request = URLRequest(url: URL(string: "https://api.poe2scout.com/poe2/Leagues")!)
        request.setValue("Pot/0.1 (contact: qq723201931@gmail.com)", forHTTPHeaderField: "User-Agent")
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? -1
            let leagues = (try JSONSerialization.jsonObject(with: data) as? [[String: Any]]) ?? []
            log("leagues: HTTP \(status) 数量=\(leagues.count) 第一个=\(leagues.first?["Value"] as? String ?? "-")")
        } catch {
            log("leagues: 请求失败 \(error.localizedDescription)")
        }
    }
}
