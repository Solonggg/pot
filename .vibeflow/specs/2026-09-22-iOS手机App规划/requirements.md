---
type: decision
status: 已对齐
---

# iOS 手机 App 规划

> type：decision——本 spec 交付的是一份拍板过的规划和一次技术验证结论，不交付 App 代码。
> 实现按里程碑另开 spec。

## 背景

- Pot 目前是 Electron 桌面工具。2026-06-12 曾从 React Native 移动端改为桌面优先（`doc/product/mvp-requirements-20260612.md`）。
- 2026-09-20 已下线市场搜索与 Overlay 查价（提交 `cc1a4c9`、`b14c88b`），官方交易站 trade2 相关代码已全部删除。
  手机端因此不再有「未公开 trade2 接口」这一合规门槛。
- 玩家离开电脑时（通勤、排队、上班摸鱼）也想查词缀、查物品、看物价和补丁公告，桌面工具覆盖不到。
- 可复用资产（2026-09-22 实测）：
  - `src/shared` 共 7643 行纯 TypeScript，不引用任何外部包，包含做装求解器、词缀、正则、`game.db` 读取。
  - `src/shared/gamedb/load.ts` 的 `loadGameData(db)` 只要求传入一个带 `exec(sql)` 的对象，与运行环境无关。
  - `resources/game.db` 18MB，随包素材 `resources/fx-assets` 28MB（其中物品图标 12MB、暗金图标 6.6MB、技能图标 3.4MB）。
- 外部接口实测（2026-09-22）：`GET https://api.poe2scout.com/poe2/Leagues` 带 `Origin` 头请求返回 200 JSON，
  但响应里**没有** `Access-Control-Allow-Origin`——在网页环境里用 fetch 会被浏览器拦截。
- 开发环境（2026-09-22 实测）：本机已装 Xcode 27.0，但 `xcrun simctl list runtimes` 为空，没有任何 iOS 模拟器运行时。

## 目标

产出一份拍板过的 iOS App 规划：定下产品定位、每个现有功能在手机上的去留、技术路线、数据怎么到手机、
分阶段里程碑与每阶段的验收标准；并用一次技术验证证明 SwiftUI 路线的两个关键假设成立。之后按里程碑另开实现 spec。

## 验收标准

1. `decisions.md` 中所有必须问项（技术路线、首版范围与分发方式、数据更新方式、API 共用方式、最低系统版本、目录方案、文案与颜色来源、
   共用目录位置、搬迁时机、根目录命令）都标注为「用户拍板」，问答原文留档。
2. `design.md` 对现有 12 个视图加设置页逐一给出手机端结论（做 / 暂缓 / 不做），每条附理由和所属里程碑。
3. `design.md` 每个里程碑都写明前置依赖和可判定的验收标准。
4. 技术验证在 iOS 模拟器里跑通，以下两项各有一份真实存在的日志和截图：
   1. 随包的 `game.db` 在 App 内被只读打开，`modifier`、`item` 两表的行数与 Mac 上 `sqlite3` 对同一个库查出的数字一致，
      并正确显示一条词缀的简中、繁中、英文文本；
   2. App 内用 `URLSession` 请求 `https://api.poe2scout.com/poe2/Leagues` 拿到联盟列表。
5. 规划定稿写入 `doc/product/ios-app.md`，并从 `doc/product/README.md` 链接。
6. `tasks.md` 列出后续实现 spec 的名称和范围，每个对应一个里程碑。
7. `design.md` 第 7 节给出目录规划：`git ls-files` 列出的每个顶层目录、文件和 `resources/` 子项都有归属
   （`shared/`、`desktop/`、`ios/` 或根目录），并写明搬迁要改的地方和搬迁验收标准。

## 边界：这次不做什么

- 不写 App 功能代码。技术验证工程放 `scratchpad/ios-spike/`，不进 `src/`，验证完保留作参考。
- 不删除、不替代桌面端：桌面端继续迭代，iOS 是新增的一套前端；本 spec 不动桌面端代码和现行桌面 UI 规范。
  目录搬迁要改的桌面路径由单独的「目录拆分」spec 负责。
- 不做 Android。技术路线定了以后可能顺带支持，但不在本规划里承诺。
- 不恢复 trade2 市场搜索与查价。
- 不做账号登录、云同步、推送通知。
- 手机界面的视觉细节不在本 spec 决定，放到 M1 原型阶段（见 design.md）。
- 做装不在 M0–M3 范围内，M2 完成后单独决定用 Swift 重写还是放弃（见 design.md 第 6 节）。
- App Store 公开上架不在首版范围（见 decisions.md），首版稳定后另开决定。
