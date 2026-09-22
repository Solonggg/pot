# 任务：iOS 手机 App 规划

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 写规划草案（四件套）
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-iOS手机App规划/design.md
- next: 无

## T2 对齐：四轮必须问项全部拍板
- status: done
- depends: T1
- evidence: .vibeflow/specs/2026-09-22-iOS手机App规划/decisions.md
- next: 无

## T3 目录搬迁（MV）：另开「目录拆分」spec 执行，本任务只记结果
- status: doing
- depends: T2
- evidence:
- next: 等用户确认整份规划后，开 `/vibe-flow:new-spec 目录拆分`，按 design.md 第 7 节搬迁并过「搬迁验收」四条，把该 spec 的证据路径回填到这里

## T4 技术验证（M0）：模拟器里读随包库、请求物价
- status: todo
- depends: T3
- evidence:
- next: 经用户同意安装 iOS 模拟器运行时（`xcodebuild -downloadPlatform iOS`，数 GB）和 XcodeGen（`brew install xcodegen`），再在 scratchpad/ios-spike/ 建最小 SwiftUI 工程，按 design.md 测试策略 4.1、4.2 各留日志和截图

## T5 规划定稿写入文档中心
- status: todo
- depends: T4
- evidence:
- next: 把 T3、T4 结论并入规划，写 doc/product/ios-app.md，在 doc/product/README.md 加链接

## T6 列出后续实现 spec
- status: todo
- depends: T5
- evidence:
- next: 按里程碑列出：M1「iOS界面原型」、M2「iOS首版」、M3「iOS扩展功能」、M4「iOS内测分发」，各写一句范围，回填到本任务
