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

## 异界过滤器与征服

- 异界首个页签「过滤器」使用内置 S、A、B、C 配色。高价值藏身处默认 S 红，招募兵种默认 A 粉。自定义过滤的每条规则由关键词和可选的显示文字组成。旧配置保留 `mapKeywords`，文字存入 `mapKeywordLabels`。桌面预览、浮窗与游戏补丁共用 `resolveMapFilters`，简中、繁中或英文地图名命中任一关键词就用 C 橙。区域 ID 去重，优先全名，再按关键词长度和添加顺序选出唯一规则。
- Pot 的收藏、地图列表、搜索索引、小地图标记与自定义文字随设置实时更新。小地图同名标签去重，避让重叠，点击标签定位对应网格。客户端原生图钉与地名来自已加载的游戏资源。需要退出游戏、应用补丁并重启，才会加载新版图钉及 `WorldAreas` 标题，例如「★乌特雷boss战 · 静谧陵墓」。该标题随原生提示框等界面显示，Pot 不在游戏场景上绘制替代图钉或常驻地名。
- 「征服」分为高价值藏身处、招募前哨和城堡。探索缓存按网格自动收录藏身处、招募点、地图、连线及完成与失败状态。兵种按基础 ID 合并品级，悬停或聚焦可查看 PoE2DB 资料。关注同时控制兵种着色与招募光柱。`desktop/src/shared/recruit-beam.ts` 选取兵力有余或未知的未完成据点，排除失败、无效和超出 ±510 格的点。补丁将生成时的坐标写入 `appliedAtlasSnapshot.recruitKeys`。
- 招募记录共用 `Conquerors_Recruit` 图钉。图钉材质的 BC7 表以 B 通道控制显隐，RG 通道定位兵种名。缺少有效坐标时跳过招募光柱。关键词地图、藏身处和招募点保留原图钉及状态材质，另挂外晕、彩色主体与亮芯三层锥形光柱，隐藏光柱模板自带的城塞底座和高位硬币。旧补丁需重新应用一次，模型版本记录在 `appliedAtlasSnapshot.beamVersion`。关闭 HUD 不影响游戏原生图钉。
- 浮窗默认打开「玩家藏身处」，后续依次为「城堡」「招募前哨」「其他」。切页展开，允许手动折叠。招募页默认按已关注兵种及最低品级显示本次异界确认的未耗尽前哨。「其他」列出自定义过滤匹配的未完成地图。小地图蓝点跟随招募列表，金点标记庇护所，H 返回庇护所。
- `desktop/src/shared/atlas-nav-search.ts` 支持按奖励、兵种、官方城堡编号、原始地图名及自定义文字全局模糊搜索。搜索时可查未收藏兵种、未设规则的地图、已完成与失败记录。输入期间按区域 ID 分组复用三语名称索引，中文输入法组词完毕后再切页，清空回到原页。仅有历史缓存的前哨保留坐标供查询，禁用跳转。原版图钉隐藏、当前区块未加载和不可进入是三种不同情况。开启去迷雾后，已读到的隐藏图钉仍可定位，原版显隐只用于列表提示与同优先级排序。
- 浮窗在游戏异界前台通过 `focusable: false` 和 `showInactive` 显示。点击搜索框时才暂时接收键盘，回车、点击其他控件或失焦时结束输入。普通点击意外激活浮窗时，探针校验窗口与进程，在鼠标松开后尝试一次归还焦点。切换至 Pot 主窗或其他应用时正常隐藏。`Alt+Shift+M` 开关浮窗，`Alt+Shift+V` 放大或收起地图，`Alt+Shift+[` 与 `Alt+Shift+]` 顺序选择目标。大地图不绑定 Esc。浮窗记忆开关和面板位置，超出当前屏幕时临时恢复默认停靠。
- Windows 通过 `setShape` 按面板实际边界接收点击，折叠和缩放时同步更新，面板外穿透给游戏。放大地图或拖动面板时覆盖全屏。异界开启且游戏或对应的 Pot 浮窗位于前台时，探针通过 `GetAsyncKeyState` 检查左键按放，校验浮窗句柄、所属进程、窗口裁剪区和移动距离。主进程按 DPI 与网页缩放换算两端坐标，只向可见浮窗发送输入事件。普通点击优先，收到 `atlasNav:hudClick` 60 毫秒后仍未收到对应点击时，渲染层复核同一可用按钮或地图画布并补一次操作。拖动条、过期事件、隐藏窗口和跨控件按放均排除。
- 两块面板的顶部拖动条优先使用浏览器指针捕获。左键从面板内按下后移动超过 6 个设备无关像素时，探针改发 `atlasNav:hudDrag`，指针移出原面板仍跟踪，不再补发点击。切回游戏后若缺失按下事件，`DraggableHudPanel` 根据起点区分拖动条、标题空白和列表滚动条。松手时保存各面板的位置并恢复点击区域，切窗或浮窗隐藏时结束拖动。滚动条只滚动列表。
- 存储、列表、悬停与跳转统一使用游戏原生二维整数网格 `gridX,gridY`。庇护所仅作回程点，不作显示偏移。例如庇护所在 `(8,7)` 时，旧界面显示的 `(-124,114)` 改为原始 `(-116,121)`。沿用旧缓存的原始网格，用网格派生小地图投影，点击空白处反算到最近的整数格。庇护所金点不带原点文字。
- 点击列表、图标或空白格触发 `atlasNav.jump`。镜头直跳一次设置目标平面位置，保留高度和缩放，不移动系统指针。到达阶段只读核对相机所在网格、目标区域 ID 及前哨兵种，区块未加载、兵种变化或前哨不可招募时返回对应状态。地势会影响图钉投影，不按屏幕像素居中判定成功，不进行二次微调、滚轮缩放或相邻区块中转。安全拖动模式仍通过指针拖动，结束时仅在指针仍停在拖动终点且游戏仍在前台时还原。
- 探针静止时约每秒复查整图，每帧复用图钉父控件数据。图数据未变时只在视口变化时同步视口，焦点、跳转进度单独处理。跳转保留浮窗，切换选择后清除旧错误。关闭信号持续 800 毫秒才隐藏，重新打开可取消隐藏，断开连接立即隐藏。
- `userData/atlas-graph-cache.json` 按网格键合并已探索信息。兵种发生变化时不复用旧兵种 ID 和余量。图变化后每两秒检查是否需要保存，节点与边分批异步写入临时文件，再原子替换。清空或退出时废弃旧的在途写入。投影、实时加载状态和图钉显隐不写盘，下次开启异界重新确认。
- `desktop/src/main/atlas-nav/castles.ts` 在城堡页或异界 HUD 打开期间按联盟查询[官方城堡接口](https://www.pathofexile.com/developer/docs/reference#endgamecastles)。成功结果缓存 5 分钟，离线保留上次数据。只保存艾兹麦未毁城堡的官方编号、区块与前线状态，首次读取旧缓存时移除城主及原始响应。按两轴 `floor(grid / 16)` 匹配区块内唯一的 PvP 城堡。
- 探险岛屿传言与预览共用 `annotateRumourText`。按约 14 个全宽字优先显示评级、地图和岛屿特性，剩余宽度显示个人备注，编辑器保留全文。关闭所有注释后使用原文。

在 `desktop/` 运行 `npm run typecheck`、`npm test -- atlas` 和 `cargo test --locked --manifest-path tools/atlas-probe/Cargo.toml`，用 `POT_SHOT` 核对过滤器、征服、传言和 HUD。实机在游戏前台用实体鼠标点击页签、列表和小地图，检查模糊搜索、清空、收藏及跨区跳转。对照原生坐标、地图名和同名不同品级兵种，分别覆盖原版图钉可见、隐藏和仅有历史记录的格子。确认高度、缩放和指针位置保持稳定且无二次镜头移动。检查空搜索框下的光柱、地形加载、开关大地图和游戏焦点。切出再切回游戏，分别拖动跳转框、小地图的顶部横条和列表滚动条，松手后检查新位置的点击和原位置的穿透。工具可能先激活浮窗，工具点击需与实体鼠标结果分开记录。诊断时可用 `POT_HUD_TRACE=1` 启动 Pot，前 15 分钟内将浮窗按放、拖动、点击、跳转阶段、光标位置与焦点状态记录到本机 `%TEMP%\pot-atlas-mouse-<PID>.log`，默认关闭。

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
