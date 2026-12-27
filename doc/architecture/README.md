# Pot 系统架构

## 用途

本文说明当前运行时边界和主要数据流。细节分别进入数据、数据库和做装求解器文档。

## 运行时边界

```mermaid
flowchart LR
  R["Renderer\nReact 视图"] -->|"window.pot"| P["Preload\ncontextBridge"]
  P -->|"类型化 IPC"| M["Main\nElectron 与 I/O"]
  M --> D["shared/data/game.db"]
  M --> U["userData"]
  M --> N["Trade / 物价 / 补丁数据源"]
  R --> S["Shared\n类型与纯函数"]
  M --> S
  B["Pipeline\n构建期与同步写入"] --> D
```

- `desktop/src/main/`：窗口、网络、文件系统、数据库加载、补丁应用和持久化。
- `desktop/src/preload/index.ts`：只通过 `contextBridge` 暴露 `PotApi`，不放业务逻辑。
- `desktop/src/renderer/src/`：React 视图、状态、组件与样式，不直接访问 Node API。
- `desktop/src/shared/`：IPC 类型、领域类型和纯函数；不能依赖 Electron 或 React。
- `desktop/pipeline/`：构建期数据抓取、归一化和 `game.db` 写入。

IPC 通道与 renderer 可见 API 的唯一类型来源是 `desktop/src/shared/ipc.ts`。新增跨进程能力时，先定义共享契约，再接 main 和 preload，禁止散落通道字符串。

## 启动数据流

1. main 注册 IPC 和自定义图标协议，并预热游戏数据。
2. renderer 调用 `window.pot.gameData()` 获取 `GameData`。
3. `desktop/src/renderer/src/main.tsx` 调用 `initGameData()` 后再动态加载界面，避免模块顶层读取未初始化数据。
4. 后续数据同步由 `datasync` 域写入新库并切换生效，renderer 通过事件按需刷新。

## 持久化边界

- 游戏内容：`shared/data/game.db`，由管线写、main 读。
- 公告缓存、术语和素材清单：仅限数据管线文档列出的 JSON 白名单。
- 用户数据：Electron `userData` 下的设置、收藏、历史、校准和自定义策略。
- 游戏补丁：通过 sidecar 构造独立 Pot bundle，不直接覆写官方 bundle 内容。

## 通货交换页签图标

`desktop/src/main/qol/cx-tab-icons.ts` 为通货交换的 15 个一级分类写入原生 `<<itemvisual:…>>` 图标。默认参考 [poe.ninja 征服者经济侧栏](https://poe.ninja/zh-tw/poe2/economy/conquerorsofwraeclast/unique-weapons)，深渊用光明预兆、碎片用褪色危机碎片、宝石用莱基亚塔的流动，神庙保留策匠石。物品外观按客户端 `BaseItemTypes` 关联的 `ItemVisualIdentity.Id` 核对。未切割的宝石有独立图标，维里西姆属于探险子分类。

应用补丁时，主进程只读游戏文档目录下 `poe2_production_Config.ini` 的 `user_input_mode`。手柄模式在分类名中分别设置图标和文字大小，键鼠模式或配置不可读时沿用普通图标前缀。数量由游戏追加，分组标题与页签共用分类名。切换输入模式后需退出游戏并重新应用，旧格式会被替换。验证见 `desktop/test/main/qol/cx-tab-icons.test.ts`。

繁中手柄实测中，图标用 `<size:24>`，分类名用 `<size:35>`，长分类名与计数仍可单行显示。计数的字号小于分类名。调整时需同时核对「阿茲里的神廟」「未切割的寶石」和三位数计数的「符文」，避免修改全局字体影响其他界面。

## 异界导航与光柱

- 异界默认打开首个页签「异界导航」。招募列表按客户端品级归并，鼠标悬停或键盘聚焦头像与名称时展示 PoE2DB 资料。旧版龙蜥 ID `Vampire/Chimera` 归并到 `Vampire/ChimeraElite`，关注与光柱分别保留。
- `desktop/src/renderer/src/views/atlas/AtlasNavPanel.tsx` 保存设置时，将 `atlasNav.staticFallback` 同步到 `atlasMarks.conquerors`。`beamColors` 分别保存藏身处、招募、搜索命中和重点地图的颜色，`searchBeam` 单独控制搜索光柱。修改这些设置后要重新应用补丁。
- `desktop/src/main/atlas/` 在本机校验游戏模板，生成独立 Pot bundle。常驻光柱使用图钉模型，搜索命中时由游戏高亮底圈的粒子事件显示短柱。两者共用从宽底向尖端收束的亮芯轮廓。实机 HUD 只显示交互面板，旧设置 `showOffscreenArrows` 不再生效。全屏背景画布仅用于演示与截图。
- `atlasNav.beamTroops` 与收藏列表独立。`desktop/src/shared/atlas-nav.ts` 为选定兵种的普通、老兵和精英品级添加 `◆` 搜索标签。按兵种筛选需开启探针、镜头直跳与搜索光柱，在游戏异界搜索框输入 `◆`。变更兵种后清空并重新搜索。常驻招募光柱按全部未完成招募点生效。
- 「全部招募点常亮」与原生光柱页的 `recruitBeam` 为同一设置。开启并应用补丁后重启游戏，无需搜索即可显示所有未完成招募点的光柱。112 条招募记录共用 `Conquerors_Recruit` 图钉，常亮无法按兵种筛选。常亮时收起搜索设置，保留原来的选择。
- `desktop/src/renderer/src/hud/AtlasHud.tsx` 将高价值藏身处统计与搜索结果放在同一跳转栏。跳转栏、小地图、放大地图各自记忆拖动位置。单击图标或空白网格通过 `atlasNav.jump` 移动镜头，添加书签需单独操作。
- `desktop/src/main/atlas-nav/` 在跳转结束或重新聚焦时，通过 `setInteractive` 上报的面板范围与当前指针位置恢复鼠标交互。异界关闭信号持续 800 毫秒后隐藏浮层，期间收到开启帧则取消隐藏。断开游戏连接时立即隐藏。

在 `desktop/` 运行 `npm run typecheck` 与 `npm test -- atlas`，用 `POT_SHOT` 核对导航页与 HUD。实机验证应覆盖同一兵种开关前后重新搜索、连续跨区定位、拖动后定位和重开浮层的位置。

## 专题设计

- [数据与管线](data-pipeline.md)
- [数据库设计](database/design.md)
- [做装求解器](crafting-solver.md)
- [热门 Build 模块](builds.md)

## 参考

- `desktop/src/main/index.ts`
- `desktop/src/preload/index.ts`
- `desktop/src/shared/ipc.ts`
- `desktop/src/renderer/src/main.tsx`
- `desktop/src/shared/gamedb/load.ts`
