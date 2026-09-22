# Pot 工程规范

> 状态：现行。作者：wangjie。技术栈：Electron、React、TypeScript、SQLite。

## 目录与进程边界

```text
shared/              两端共用的数据与素材
├── data/            game.db、patches.json
└── assets/          物品/暗金/技能图标、悬浮图、UI 素材、品牌原图
desktop/             桌面工程（命令在此目录下执行）
├── src/
│   ├── main/        Electron 主进程：窗口、网络、文件、数据库和持久化
│   ├── preload/     contextBridge 白名单
│   ├── renderer/    React 视图、状态、组件和样式
│   └── shared/      跨进程类型与纯函数，不依赖 Electron 或 React
├── pipeline/        构建期与同步数据管线，产物写入 shared/
├── resources/       桌面专用：白名单 JSON、sql-wasm 与 sidecar
└── test/            对应 main、preload、renderer、shared 和 pipeline
ios/                 iOS 工程：SwiftUI，XcodeGen 生成工程文件
doc/                 规范、架构、产品、需求、调研与历史归档
```

主进程读取 `shared/` 统一经 `desktop/src/main/lib/paths.ts` 的 `sharedPath()`：开发时指向仓库根 `shared/`，打包后指向安装包 `Resources/shared/`（`electron-builder.yml` 的 `extraResources`）。

硬性边界：

- IPC 通道和 renderer 可见 API 的唯一类型来源是 `desktop/src/shared/ipc.ts`。
- preload 只做 `contextBridge` 映射，不承载领域逻辑。
- renderer 不直接使用 Node、文件系统或数据库驱动。
- shared 保持纯函数和共享类型，不引入 Electron、React 或运行时 I/O。
- main 按业务域注册 IPC；通道名禁止以字符串散落在业务文件中。

完整数据流见 `doc/architecture/README.md`。

## 数据边界

- 游戏内容数据写入 `shared/data/game.db`，管线用 `node:sqlite` 写，main 使用 sql.js 读取。
- 新增内容表必须同步更新 `desktop/pipeline/check-data-consistency.mjs`。
- JSON 只用于明确白名单中的配置、公告、素材清单和用户数据；不得为绕开 schema 临时增加内容 JSON。
- `GameData` 的组装入口是 `desktop/src/shared/gamedb/load.ts`，类型入口是 `desktop/src/shared/gamedb/types.ts`。

数据库和管线细则见 `doc/architecture/data-pipeline.md` 与 `doc/architecture/database/design.md`。

## UI 边界

- 界面改动遵守 `doc/standards/ui-design.md`。
- 设计变量来自 `styles/tokens.css`，跨页面控件来自 `styles/controls.css` 和 `components/`。
- 视图 CSS 只负责页面布局和领域表现，不重复定义基础按钮、输入、tab、分段按钮和 chip。
- UI 改动必须通过截图核验，不能用 DOM 文本或 jsdom 代替视觉验证。

## 游戏补丁不变式

`desktop/resources/bin/pot-bundle.exe` 负责 Bundles2 读写。汉化与特效应用必须保持：

1. 应用前恢复到已保存的基线 index。
2. l10n 与 fx 分别生成计划，合并为一个 `PatchPlan` 后一次写回。
3. 修改内容进入独立 `Bundles2/Pot/N` bundle，不直接覆写官方 bundle。
4. 备份按 index hash 存入 `userData/gamefiles-backup/`；恢复后应与备份字节一致。
5. 检测到游戏更新、文件锁或未知外部补丁时停止危险写入并给出恢复提示。
6. UI 编辑态与上次实际应用记录分离；任一侧重新应用时按实际记录重算完整计划。

## 调研来源边界

- 官网指 `pathofexile2.com`，交易站指 `pathofexile.com/trade2`，不得混称。
- 交易、查价和交易筛选以 trade2 为准。
- 游戏整体视觉、技能、通货和 tooltip 以游戏内截图、官网与 poe2db 交叉核验。
- `/api/trade2` 属未公开稳定契约，适配层必须保持可替换；合规风险见 `doc/research/platform-and-policy.md`。

## 验证命令

```bash
cd desktop
npm run typecheck      # node 与 web 两套 TypeScript 工程
npm test               # Vitest 全量测试
npm run check:data     # game.db schema、行数、外键、覆盖率与 JSON 内容检查
npm run build          # electron-vite 生产构建
```

视觉改动在完成 build 后使用：

```bash
cd desktop
POT_SHOT=/tmp/pot.png POT_SHOT_VIEW=<view> npx electron .
```

`POT_SHOT_VIEW=results` 会发起真实 trade2 请求；其他常用视图读取本地数据。真实接口测试受网络和官方限流影响，失败时必须区分环境问题与代码回归，不能直接忽略。

iOS 改动验证：

```bash
cd ios && scripts/test.sh
```

## 变更纪律

- 只修改需求涉及的文件，不顺手重构相邻模块。
- 修复缺陷时保留能复现问题的测试；重构前后保持外部行为和既有断言一致。
- 数据 schema、IPC 和公共类型变更必须同时更新读写两端、测试与现行架构文档。
- 文档移动或删除后全仓搜索旧路径，保证没有悬空引用。
- 作者标注统一使用 `wangjie`。

## 参考

- `desktop/src/shared/ipc.ts`
- `desktop/src/preload/index.ts`
- `desktop/src/main/index.ts`
- `desktop/src/shared/gamedb/load.ts`
- `desktop/pipeline/check-data-consistency.mjs`
- `doc/architecture/README.md`
- `doc/standards/ui-design.md`
