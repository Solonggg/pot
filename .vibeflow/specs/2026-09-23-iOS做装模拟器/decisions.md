# 决策：iOS 做装模拟器

## 硬约束

- 内存增量 ≤100MB（CLAUDE.md 高风险区；本 spec 的批量模拟同样遵守）。
- 界面先原型后代码：评审通过前不改 `ios/Sources`（记忆 ui-prototype-before-code）。
- iOS 与桌面共用数据和接口形状、不共用运行代码；移植的读取逻辑配 Node→Swift 基准 fixture（`doc/product/ios-app.md`）。
- game.db 已有所需数据：`modifier`（normal 6,533 / desecrated 447 / corrupted 398 行）、`modifier_tag`、`modifier_exclusion`、`item_currency_effect`（essence、socketable）；无需改表（2026-09-23 查库）。
- 桌面规则层 14 种动作见 `desktop/src/shared/craft-solver/mdp/behaviors/registry.ts`；合金未建模、削切口径社区说法不一（复审 §7.2）。

## 编号决策

### D1 2026-09-23 先做做装模拟器，界面本轮一起做（用户拍板）
- 理由：复审结论是 10% 单核下 6 条 T1 首算 90 秒，要再压计算量和核对模型准确性都缺具体物品级数据；用户提议先做模拟器，确认"可以，开 spec，界面这轮也做"。
- 下一步：本 spec。

### D2 2026-09-23 先做 iOS 端（用户拍板）
- 理由：用户原话"先做ios端"。`doc/product/ios-app.md` 里做装原为"暂缓，M2 后决定"，本 spec 只做模拟器、不做 iOS 上的自动方案求解。
- 下一步：T6 同步改产品文档。

### D3 2026-09-23 自动方案重建 spec 的 T2 暂停，等模拟器对拍结论再定优化方向（用户拍板）
- 理由：用户同意"手上的求解器 spec 先暂停，等模拟器的结论出来再决定怎么优化"。
- 下一步：在 `../2026-09-22-做装自动方案重建/tasks.md` 把 T2 改为 blocked 并写明等本 spec 的 T3。

## 必须问桶留档

（对齐进行中）
