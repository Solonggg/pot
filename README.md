# Pot

Pot 是面向 Path of Exile 2 玩家的桌面工具箱，集成市场搜索、实时物价、物品与词缀数据库、模拟做装、异界策略、正则工具、汉化和特效管理。

技术栈：Electron、React、TypeScript、SQLite。Windows 优先，macOS 用于开发和打包验证。

## 目录

- `desktop/`：桌面工程（源码、测试、数据管线、打包配置），开发命令都在这里执行
- `shared/`：两端共用的数据与素材，`data/` 放 `game.db`、`patches.json`，`assets/` 放图标与 UI 素材
- `ios/`：iOS 工程（SwiftUI，见 `doc/product/ios-app.md`）
- `doc/`：文档中心

## 文档

[文档中心](doc/README.md)是唯一入口：

- `doc/standards/`：现行工程与 UI 规范
- `doc/architecture/`：当前系统、数据管线、数据库和做装求解器设计
- `doc/product/`：产品概览与历史 MVP
- `doc/requirements/completed/`：已完成需求
- `doc/research/`：调研总结与原始证据
- `doc/archive/`：已失效旧方案

开始开发前先按 [doc/README.md](doc/README.md) 中的任务路由阅读对应文档。

## 开发命令

```bash
cd desktop
npm run dev            # Electron 开发
npm run typecheck      # node + web TypeScript 检查
npm test               # Vitest 全量测试
npm run check:data     # game.db 健康检查
npm run build          # 生产构建
```

数据管线：

```bash
cd desktop
npm run pipeline:modifier
npm run pipeline:craft
npm run pipeline:atlas
npm run pipeline:items
node pipeline/build-fx-skills/index.mjs
```

## 关键入口

- 主进程：`desktop/src/main/index.ts`
- IPC 契约：`desktop/src/shared/ipc.ts`
- renderer：`desktop/src/renderer/src/App.tsx`
- 游戏数据读取：`desktop/src/shared/gamedb/load.ts`
- 数据库 schema：`desktop/pipeline/lib/schema.mjs`
- 做装求解器：`desktop/src/shared/craft-solver/`
- UI tokens：`desktop/src/renderer/src/styles/tokens.css`
