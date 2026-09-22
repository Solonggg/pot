// 读测试包里的 fixtures 目录（shared/fixtures 以文件夹引用打进测试包）。
// author: wangjie
import Foundation
import Testing

/// 比对样例单条：用例名 + 输入 + 桌面 TS 实现算出的期望输出。
struct FixtureCase<Input: Decodable, Output: Decodable>: Decodable {
    let name: String
    let input: Input
    let output: Output
}

extension FixtureCase: Sendable where Input: Sendable, Output: Sendable {}

extension FixtureCase: CustomTestStringConvertible {
    /// 参数化用例失败时显示用例名
    var testDescription: String { name }
}

/// 比对样例文件：{ "cases": [...] }
struct FixtureFile<Input: Decodable, Output: Decodable>: Decodable {
    let cases: [FixtureCase<Input, Output>]
}

final class FixtureLoader {
    /// 测试包内 fixtures 目录
    static let root = Bundle(for: FixtureLoader.self).bundleURL.appendingPathComponent("fixtures")

    /// 读 fixtures 下相对路径的原始内容，如 "poe2scout/leagues.json"。
    static func data(_ path: String) throws -> Data {
        try Data(contentsOf: root.appendingPathComponent(path))
    }

    /// 读 fixtures/ios/<name>.json 并解码成 T（常用 FixtureFile<输入, 输出>）。
    static func load<T: Decodable>(_ name: String, as type: T.Type = T.self) throws -> T {
        try JSONDecoder().decode(type, from: data("ios/\(name).json"))
    }
}
