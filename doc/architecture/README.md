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
- `desktop/src/renderer/src/views/atlas/AtlasNavPanel.tsx` 将 `atlasNav.staticFallback` 同步到 `atlasMarks.conquerors`。招募页用一个下拉菜单切换所选常亮、全部常亮与搜索光柱。`atlasNav.beamTroops` 与收藏独立，按基础兵种覆盖普通、老兵和精英品级。切换模式保留选择。
- 新配置默认「所选兵种常亮」。`desktop/src/shared/recruit-beam.ts` 按探索缓存选出尚有可用兵力或余量未知的未完成据点，排除失败、无效和超出 ±510 格的点。补丁记录生成时的 `appliedAtlasSnapshot.recruitKeys`。选择、颜色、语言或已识别据点变化后，退出游戏重新应用补丁并启动。客户端不会热加载这些资源。
- 112 条招募记录共用 `Conquerors_Recruit` 图钉。`desktop/src/main/atlas/recruit-beam.ts` 在图钉材质内把世界坐标依次除以 500 和 1024。BC7 表的 B 通道控制显隐，RG 通道定位兵种名。名称按 Pot 显示语言排版，随游戏内图钉渲染。关闭 HUD 不影响已生成的图钉。缺少有效坐标时跳过招募光柱，模型不匹配时跳过名牌并报告警告。
- 「全部招募点常亮」直接给全部未完成招募点加光柱，无需缓存。两种常亮模式都无需搜索。只有选择原有搜索模式才用 `◆` 标签筛选兵种，需要探针、镜头直跳与搜索光柱，切换兵种后重新搜索。`searchBeam` 也可独立控制一般搜索高亮。
- 常驻图钉用外晕、彩色主体与亮芯三层锥形网格，搜索命中时用原生高亮底圈的粒子事件。默认藏身处、招募、重点地图、搜索分别取物品过滤器 `TIER_STYLE` 的 S 红、A 粉、B 紫、C 橙标签底色，保留自定义取色。游戏内 HUD 仅显示交互面板。小地图默认开启，`restoreHud` 记住玩家手动开启或关闭 HUD 的选择，退出 Pot 不重置。
- `desktop/src/renderer/src/hud/AtlasHud.tsx` 将高价值藏身处统计与搜索结果放在同一跳转栏。跳转栏、小地图、放大地图各自记忆拖动位置。单击图标或空白网格通过 `atlasNav.jump` 移动镜头，添加书签需单独操作。
- 「城堡」页和 HUD 共享 Pot 独立标记，支持按官方编号、领主和前线筛选。展开时小地图以蓝点标示艾兹麦城堡、金点标示前线，放大后显示编号。点击列表或地图只触发 `atlasNav.jump`，不写入游戏的 16 个书签位。
- `desktop/src/main/atlas-nav/castles.ts` 在城堡页或异界 HUD 打开期间按联盟查询 [官方城堡接口](https://www.pathofexile.com/developer/docs/reference#endgamecastles)，成功结果缓存 5 分钟，失败时标明离线并保留上次数据。只选择官方归属为 `Ezomyte` 的未毁城堡，编号使用原始 `index`。按两轴 `floor(grid / 16)` 对应官方区块，仅匹配区块内唯一的 PvP 城堡。建筑样式与领主账号均不作为定位依据。
- `desktop/src/main/atlas-nav/` 在跳转结束或重新聚焦时，通过 `setInteractive` 上报的面板范围与当前指针位置恢复鼠标交互。异界关闭信号持续 800 毫秒后隐藏浮层，期间收到开启帧则取消隐藏。断开游戏连接时立即隐藏。

在 `desktop/` 运行 `npm run typecheck` 与 `npm test -- atlas`，用 `POT_SHOT` 核对导航页与 HUD。实机验证应覆盖搜索框为空时的目标与非目标据点、隐藏 HUD 后的名称与光柱、缩放与跨区定位、切换兵种重新应用，以及重开浮层的位置。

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
