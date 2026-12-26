# Pot 产品概览

Pot 是面向 Path of Exile 2 玩家的桌面工具箱，使用 Electron、React 和 TypeScript 实现。产品重点是把交易、物品与词缀数据、做装决策和本地游戏工具集中到一个高密度桌面界面中。

## 当前功能域

| 导航域 | 功能 |
|---|---|
| 工具 | 实时物价、热门 Build、做装工坊（盈利推荐、自定义模拟、实操 HUD 与账本）、正则工具、过滤器、异界（换界石与碑牌词缀高亮、异界导航小地图/招募与藏身处雷达、重点地图、探险增强）、补丁工具（物价注入、去迷雾、视距、通货交换页签图标）、特效屏蔽 |
| 数据库 | 词缀库、技能、物品、官方公告 |
| 全局 | 简中/繁中/英文、联盟选择、设置 |

导航与功能入口的当前事实源是 `desktop/src/renderer/src/App.tsx` 中的 `NAV_GROUPS` 和 `ViewKey`。

## 产品边界

- 桌面端优先，主窗口最低尺寸由 `desktop/src/main/index.ts` 定义为 1120×720。
- 游戏内容数据随应用分发并集中存入 `shared/data/game.db`；用户设置和收藏等写入 Electron `userData`。
- 外部交易功能经 main 进程访问，renderer 不直接持有 Node 能力或网络实现。
- 游戏内补丁遵守“先恢复基线、合并计划、一次写回”的安全边界，具体见工程规范。

## iOS 端

[iOS App](ios-app.md) 是与桌面并行的第二套前端，共用 `shared/data/game.db` 与接口形状，不替代桌面。首版范围、技术路线、视觉原则和里程碑见该文档。

## 历史产品基线

[2026-06-12 MVP 需求](mvp-requirements-20260612.md)记录早期范围和当时的合规判断。它用于追溯，不代表当前功能清单或技术实现。

## 参考

- `desktop/src/renderer/src/App.tsx`
- `desktop/src/shared/ipc.ts`
- `desktop/src/main/index.ts`
- `doc/standards/engineering.md`
