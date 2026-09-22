# 决策：目录拆分

## 硬约束

- 目录结构已由用户拍板：`shared/`（数据与素材）、`desktop/`（桌面工程）、`ios/`（SwiftUI 工程），三者在根目录平级；
  数据管线留在桌面；根目录不保留 `package.json`（来源：`.vibeflow/specs/2026-09-22-iOS手机App规划/decisions.md` D25、D26）。
- 搬迁前基线：154 个测试文件（149 通过、5 跳过）、988 个用例（979 通过、9 跳过），类型检查通过，`check:data` 通过
  （来源：`evidence/baseline-before.log`、`evidence/check-data-before.log`）。
- `game.db` 的 SHA-256 为 `23a83a94…591eb2`，`patches.json` 为 `7fe02f46…490a1c`，搬迁后必须一致（来源：`evidence/hash-before.log`）。
- `dist:win` 依赖 PowerShell，要在 Windows 机器上跑，本机无法验证（来源：`package.json` 的 `dist:win` 脚本）。

## 编号决策

### D1 2026-09-22 `shared/` 用 electron-builder 的 `extraResources` 打进安装包 `Resources/shared/`（默认决定）
- 理由：官方支持从工程目录外取文件，打包后是真实文件；备选对比见 design.md「取舍」。可逆：改回只要换打包配置和 `sharedPath`。
- 下一步：T3；T6 用 `dist:mac` 实际验证。

### D2 2026-09-22 新增 `desktop/src/main/lib/paths.ts` 的 `sharedPath()`，5 处读共用资源的代码统一调用它（默认决定）
- 理由：「shared 在哪」这件事原来要在 5 个文件里各写开发、打包两套路径，集中后只改一处。
- 下一步：T3

### D3 2026-09-22 历史文档里的路径不改，`doc/README.md` 加一句说明（默认决定）
- 理由：历史文档记录的是当时的事实，不作为现行依据；范围见 requirements「边界」。
- 下一步：T5

### D4 2026-09-22 `node_modules/`、`out/`、`dist/` 直接挪进 `desktop/`，不重新安装（默认决定）
- 理由：省去重新下载 Electron；`.bin` 链接是相对路径。挪完跑不起来再 `npm ci`。
- 下一步：T2

### D5 2026-09-22 界面报错文案里的 `resources/game.db` 改为 `shared/data/game.db`，写着旧位置的代码注释同步改（默认决定）
- 理由：搬迁后旧路径不存在，留着会误导排查。
- 下一步：T4

### D6 2026-09-22 Windows 打包回归单列 T7，本机完成其余验收后 spec 可以先收，T7 记「待真机回归」（默认决定）
- 理由：本机没有 Windows 环境。
- 下一步：T7

## 必须问桶留档

本次无必须问项：目录结构、共用范围、命令位置都已在规划 spec 里由用户拍板（D25、D26），本 spec 只按拍板结果执行。
