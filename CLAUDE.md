# CLAUDE.md

Pot 是 Path of Exile 2 桌面工具箱，技术栈为 Electron、React、TypeScript 和 SQLite。

仓库目录：`desktop/` 桌面工程，`shared/` 两端共用的数据与素材（`game.db`、图标），`ios/` iOS 工程，详见 `doc/product/ios-app.md`。

## 开始任务

先阅读根目录 `AGENTS.md` 和 `doc/README.md`，再按文档中心的任务路由读取现行规范或架构。历史需求、调研和归档不能覆盖当前源码、测试与现行设计。

## 常用命令

```bash
cd desktop
npm run dev
npm run typecheck
npm test
npm run check:data
npm run build
POT_SHOT=/tmp/pot.png POT_SHOT_VIEW=<view> npx electron .
```

所有视图读取本地数据，截图流程不发起网络请求。

iOS 端测试：`cd ios && scripts/test.sh`

## 硬性边界

- 游戏内容数据进入 `shared/data/game.db`；新表同步更新 `check:data`。
- IPC 契约集中在 `desktop/src/shared/ipc.ts`；renderer 不直接使用 Node API。
- UI 改动遵守 `doc/standards/ui-design.md`，复用 tokens、controls 和现有组件；页面元素用简洁自明的命名，非必要不添加补充说明或实现思路文案。
- 汉化与特效应用先恢复基线、合并计划、一次写回独立 Pot bundle。
- 官网、交易站和 poe2db 的证据职责不得混淆，详见工程规范。
- 修改只覆盖当前任务，保留用户已有工作区改动。

## 已知高风险区

- 做装自动方案：任何让本地内存超过 100MB 或单个 CPU 核心占用超过 10% 的方案都不考虑，且必须支持满 6 条词缀；MDP 求解器因资源占用已于 2026-09-22 放弃并删除。
- 单域数据同步不能整表删除跨域共享的 `item`、`item_ref`、`item_class` 或 `modifier_tag`。
- UI 变更必须通过 `POT_SHOT` 视觉核验，DOM 文本不能替代截图。
- 数据库结构以 `desktop/pipeline/lib/schema.mjs` 为准，现行设计见 `doc/architecture/database/design.md`。

## Git 交付

- 每次完成修改并通过相关验证后，提交全部本次确认过的改动并推送到 `main`。
