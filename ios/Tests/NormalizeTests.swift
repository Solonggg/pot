// 归一化比对：fixtures/ios/normalize.json 逐条与桌面 normalize / normalizeForMatch 输出比对。
// author: wangjie
import Testing
@testable import Pot

struct NormalizeTests {
    struct Output: Decodable, Sendable {
        let normalize, normalizeForMatch: String
    }

    @Test(arguments: try FixtureLoader.load("normalize", as: FixtureFile<String, Output>.self).cases)
    func matchesDesktop(_ c: FixtureCase<String, Output>) {
        #expect(normalize(c.input) == c.output.normalize)
        #expect(normalizeForMatch(c.input) == c.output.normalizeForMatch)
    }
}
