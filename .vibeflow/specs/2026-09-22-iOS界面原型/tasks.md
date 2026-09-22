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
- status: done
- depends: T3
- evidence: 设计画布 https://claude.ai/artifact/1v3mM3cHJEiLNp43yEiy9P 版本 4「视觉规范」画板（字号阶梯、4 倍数间距、行高、控件尺寸、颜色层次、全部组件状态）
- next: 随 T5 评审一起调整

## T5 高保真设计稿（Claude 设计画布）
- status: doing
- depends: T4
- evidence: 同一画布版本 4：物价、物价详情、词缀面板/列表、物品、物品详情、设置 7 张手机稿 + 物价四种状态
- next: 等用户在画布上评论，逐条改稿；原要求：四屏 + 物价/物品详情 + 加载/空/出错/断网状态，用户在画布上评论迭代到定稿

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
