// 只读打开随包 game.db 并执行查询，列一律按文本取出。
// author: wangjie
import Foundation
import SQLite3

enum GameDBError: Error, Equatable {
    /// 开库失败：文件缺失或不是数据库
    case open(String)
    /// 查询失败
    case query(String)
}

/// 可在后台线程查询：同一连接的查询由锁串行执行。
final class GameDB: @unchecked Sendable {
    private var db: OpaquePointer?
    private let lock = NSLock()

    /// 以 immutable 只读方式打开，path 默认取安装包内的 game.db。
    init(path: String? = Bundle.main.path(forResource: "game", ofType: "db")) throws {
        guard let path else { throw GameDBError.open("安装包内没有 game.db") }
        // 打开时不读文件，再读一次表清单确认是可用的数据库；对路径编码避免含空格/?/# 破坏 SQLite URI
        let encoded = path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? path
        guard sqlite3_open_v2("file:\(encoded)?immutable=1", &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_URI, nil) == SQLITE_OK,
              (try? rows("SELECT 1 FROM sqlite_master LIMIT 1")) != nil else {
            let msg = String(cString: sqlite3_errmsg(db))
            sqlite3_close(db)
            db = nil
            throw GameDBError.open(msg)
        }
    }

    deinit { sqlite3_close(db) }

    /// 执行查询，返回每行各列文本（NULL 为 nil，整数列由调用方转换）。
    func rows(_ sql: String, _ args: [String] = []) throws -> [[String?]] {
        lock.lock()
        defer { lock.unlock() }
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            throw GameDBError.query(String(cString: sqlite3_errmsg(db)))
        }
        defer { sqlite3_finalize(stmt) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (i, arg) in args.enumerated() { sqlite3_bind_text(stmt, Int32(i + 1), arg, -1, transient) }
        let n = sqlite3_column_count(stmt)
        var out: [[String?]] = []
        while true {
            switch sqlite3_step(stmt) {
            case SQLITE_ROW: out.append((0..<n).map { i in sqlite3_column_text(stmt, i).map { String(cString: $0) } })
            case SQLITE_DONE: return out
            default: throw GameDBError.query(String(cString: sqlite3_errmsg(db)))
            }
        }
    }
}
