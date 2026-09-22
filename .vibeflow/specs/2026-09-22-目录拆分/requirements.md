---
type: code
status: 已对齐
---

# 目录拆分

> 来源：`.vibeflow/specs/2026-09-22-iOS手机App规划/` 的 D25、D26 与 design.md 第 7 节。本 spec 只做搬迁，不改功能。

## 背景

为了分开桌面端和 iOS 端，规划里定了三块平级目录：两端都读的数据和素材放 `shared/`，桌面工程放 `desktop/`，
iOS 工程放 `ios/`（M2 才建）。现在桌面工程的全部文件都在仓库根目录，`game.db` 和图标素材混在桌面的 `resources/` 里。

## 目标

桌面工程整体搬进 `desktop/`，`game.db`、`patches.json` 和图片素材搬进 `shared/`；
桌面开发、测试、数据管线和 macOS 打包的行为与搬迁前一致。

## 验收标准

1. `git ls-files` 的顶层只剩：`shared/`、`desktop/`、`doc/`、`scratchpad/`、`.vibeflow/`、`.claude/`、
   `AGENTS.md`、`CLAUDE.md`、`README.md`、`.gitignore`、`.gitattributes`、`PUSH_TEST.md`。
2. `shared/data/` 下有 `game.db`、`patches.json`；`shared/assets/` 下有 `hover-art`、`item-icons`、`skill-icons`、`ui`、`ui-kit`、
   `unique-icons` 六个目录和 `brand/pot-app-icon.png`；`desktop/resources/` 下只剩 `bin/`、`sql-wasm.wasm`、
   `dat-schema-slim.json`、`terms.json`、`brand/pot-titlebar-mark.ico`。
3. 在 `desktop/` 下 `npm run typecheck`、`npm test`、`npm run check:data`、`npm run build` 全部通过，
   测试文件数和用例数与搬迁前基线相同。
4. 开发模式下 `POT_SHOT` 截图实时物价、物品、词缀库三页，数据和图标正常显示。
5. `npm run dist:mac` 打出的 `Pot.app` 里有 `Contents/Resources/shared/data/game.db` 和 `Contents/Resources/shared/assets/`；
   启动打包版截图物品页，数据和图标正常显示。
6. `desktop/src`、`desktop/pipeline`、`desktop/test`、`desktop/tools` 和现行文档里没有指向旧位置的引用
   （`resources/game.db`、`resources/fx-assets`、`resources/patches.json`、根目录的 `src/`、`pipeline/`）。
7. `AGENTS.md`、`CLAUDE.md`、`README.md`、`.vibeflow/config.json` 里的命令改为在 `desktop/` 下执行，按新命令能跑通。

## 边界：这次不做什么

- 不改任何功能、界面和数据内容；`game.db` 字节不变。
- 不建 `ios/`（M2 再建）。
- 不改历史文档里的路径：`doc/requirements/completed/`、`doc/research/`、`doc/archive/`、`doc/product/mvp-requirements-20260612.md`、
  `scratchpad/` 下的说明文件、`.vibeflow/specs/` 下其他 spec。
- 不改 Electron `userData` 里的目录结构（用户数据、图标缓存、工作副本位置都不变）。
- Windows 打包本机跑不了，只做配置检查，真机回归留给 Windows 机器。
