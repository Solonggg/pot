# 任务：iOS 界面原型（M1）

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

## T1 写原型四屏
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-iOS界面原型/evidence/build.log（BUILD SUCCEEDED）
- next: 无

## T2 在模拟器里运行并打开实时面板
- status: done
- depends: T1
- evidence: .vibeflow/specs/2026-09-22-iOS界面原型/evidence/run.log（五个字体文件含 woff2、woff 均注册成功）
- next: 无

## T3 用户评审（第一轮：结构与布局）
- status: done
- depends: T2
- evidence: .vibeflow/specs/2026-09-22-iOS界面原型/decisions.md（D5–D8：布局通过，样式需精修）
- next: 无

## T4 iOS 视觉规范
- status: doing
- depends: T3
- evidence:
- next: 定字号阶梯、间距栅格、圆角、颜色层次与用法、控件各状态，写进设计画布的规范页

## T5 高保真设计稿（Claude 设计画布）
- status: todo
- depends: T4
- evidence:
- next: 四屏 + 物价/物品详情 + 加载/空/出错/断网状态，用户在画布上评论迭代到定稿

## T6 按定稿精修 SwiftUI 原型
- status: todo
- depends: T5
- evidence:
- next: 按规范改 Theme 与各屏，模拟器逐屏对照设计稿

## T7 真机复核与评审通过
- status: todo
- depends: T6
- evidence:
- next: 装到用户手机，用户明确回复「评审通过」后才进入 M2
