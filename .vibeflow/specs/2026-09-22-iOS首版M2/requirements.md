---
type: code
status: 已对齐
---

# iOS 首版可用（M2）

> 来源：规划 `.vibeflow/specs/completed/2026-09-22-iOS手机App规划/design.md` 第 5 节 M2 行；产品定稿 `doc/product/ios-app.md`。
> 界面依据：M1 归档 `.vibeflow/specs/completed/2026-09-22-iOS界面原型/`（decisions D5、D6、D9、D13、D14、D16、D17）和评审通过的原型 `scratchpad/ios-prototype/`。
> type：code——交付正式 `ios/` 工程、比对样例、文案导出脚本和测试。

## 背景

- M1 原型（`scratchpad/ios-prototype/`）已由用户真机评审通过（M1 D17）。原型的界面层可以直接整理搬入正式工程；
  但原型的数据逻辑是「只为出效果」的简化版：译名链只查三张表、词缀分块没做防具变体过滤的完整规则、物品排序没按需求等级、
  物价只读随包样例、没有缓存和断网处理。这些都要按桌面现行实现（`desktop/src/`）重做。
- 规划已拍板：SwiftUI 原生（D1）、首版四屏（D2）、`game.db` 随包（D3）、两端共用接口形状和数据（D15）、最低 iOS 26（D17）、
  文案与颜色从桌面导出（D19）、`ios/` 目录 + XcodeGen 不提交 `.xcodeproj`（D25）、系统 SQLite 只读（D28）、免费签名装真机（D29）、自绘控件（D30）。
- M0 已验证：随包 `game.db` 以 `file:…?immutable=1` + `SQLITE_OPEN_URI` 只读打开可用；`URLSession` 请求 poe2scout 可用（规划 T4 证据）。
- M1 已验证：iOS 26 的 CoreText 能直接注册桌面的 woff、woff2 字体文件（M1 `evidence/run.log`），不用另找 TTF。
- 已知事实：poe2scout 联盟列表以接口为准，`game.db` 的 `league` 表已过期（库内 Runes of Aldur，接口当前 Forbidden Rites）；
  暗金成交量按桌面现行实现显示「—」（M1 D2、D3）。
- 当前 `.vibeflow/config.json` 只登记了桌面测试命令；桌面代码另有会话在并行修改，本期对 `desktop/` 只新增测试与脚本文件，不改现有桌面源码。

## 目标

建立正式 `ios/` 工程：M1 四屏接真实数据（随包 `game.db` + poe2scout），三语切换、联盟选择、物价缓存与离线可用；
本期移植到 Swift 的每段桌面逻辑都有读同一份比对样例的基准测试；在模拟器上四屏可用，并用免费签名装到用户手机跑一次。

## 验收标准

1. 工程：`cd ios && xcodegen generate` 生成 `Pot.xcodeproj`（不入库），`xcodebuild build` 在 iPhone 18 Pro 模拟器（iOS 26 以上）编译通过；
   安装包内含 `game.db`、`item-icons`、`unique-icons`、`ui` 切片、字体和 `strings.json`。
2. 模拟器四屏可用，每屏有截图：
   - 物价页：联网时显示当前联盟的通货 / 暗金行情；切分类、搜索、点行弹详情卡（tooltip + 现价 / 7 天 / 24h 成交）；下拉刷新或右上按钮触发全量同步，页脚显示「上次同步 {time}」。
   - 词缀页：基底面板选基底（防具按属性变体展开）；前缀在上、后缀在下连续滚动；块展开看各阶；搜索；右上筛选按钮弹物品等级区间。
   - 物品页：十个大组切换，子分类 chip 带计数，「全部」分节显示；搜索跨组；点行弹 tooltip 卡（传奇双行头框）。
   - 设置页：显示语言 / 联盟 / 自动同步开关 / 同步频率 / 上次同步 / 立即同步 / 数据版本 / 数据来源 / 免责声明；不带原型的「物价状态演示」组。
3. 三语切换：设置页切 简中 / 繁中 / English 后，四屏的界面文案和数据名（物价名、基底名、词缀文本、物品名、分类名）同时变化；杀掉 App 重开后保持。
4. 联盟选择：设置页联盟列表来自 poe2scout `/Leagues`（当前赛季有标记）；切换后物价页按新联盟显示，且自动同步开启时触发一次全量同步；
   poe2scout 无该联盟时物价页显示回退提示条。
5. 离线：断网时（模拟器用启动参数模拟，真机用飞行模式）词缀页、物品页完整可用；物价页显示上次缓存的行情，顶部提示条写「离线 · 显示 {time} 的缓存」；
   从未同步过则显示离线空态与「重试」。
6. 基准测试：design.md 第 7 节移植清单的每一项都有 Swift 测试，读 `shared/fixtures/ios/*.json` 逐条比对；
   `xcodebuild test`（模拟器）全绿；桌面 `npm run typecheck`、`npm test` 仍全绿。
7. 比对样例可重生：`cd desktop && POT_EXPORT_IOS_FIXTURES=1 npx vitest run test/ios-fixtures` 重新导出后 `git status` 对 `shared/fixtures/ios/` 无改动。
8. 文案可重生：`cd desktop && npm run export:ios-strings` 重跑后 `ios/Resources/strings.json` 无改动；四屏截图里没有以原始 key（如 `prices.empty`）显示的文字。
9. `.vibeflow/config.json` 登记 iOS 测试命令，`vibe-flow:verify` 能按登记命令跑通并留日志。
10. `doc/architecture/database/design.md` 新增「iOS 端读取的表和字段」一节，列出本期 SQL 用到的表、列；`doc/standards/engineering.md` 目录树补 `ios/`。
11. 用免费签名装到用户的 iPhone 15 Pro Max 上启动，四屏各点一遍并开飞行模式看物价缓存（状态记「待真机回归」，由用户本人操作确认）。

## 边界：这次不做什么

- 不做技能、异界策略、补丁公告（M3）；不做 TestFlight、`game.db` 下载更新（M4）；不做做装。
- 不做 BGAppRefreshTask 真后台同步；「自动同步」只在 App 启动和回到前台时判断一次。
- 不改 `game.db` 表结构；不改桌面现有源码（只在 `desktop/test/ios-fixtures/` 加导出用例、`desktop/pipeline/` 加文案导出脚本、`desktop/package.json` 加一条 script）。
- 不改 `scratchpad/ios-prototype/`：原型保留作对照，不再迭代。
- 不做词缀页「全部展开 / 收起」：评审通过的原型没有这个入口。
- 暗金 24h 成交量仍显示「—」，与桌面一致；两端同改留待桌面待办。
- 设计画布不再更新；视觉以评审通过的原型代码为准。
