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

- 异界首个页签「过滤器」使用内置 S、A、B、C 配色。高价值藏身处默认 S 红，招募兵种默认 A 粉。自定义过滤规则由关键词和可选显示文字组成，分别保存在 `mapKeywords`、`mapKeywordLabels`。预览、浮窗与补丁共用 `resolveMapFilters`，按区域 ID 合并地图与探险传言，包含脱离普通生成池的首领岛屿；同时经 `resolveMechanicFilters` 匹配异界玩法（如宏伟之镜、谵妄迷雾、能量地脉等），既实时常驻显示在浮窗「其他」页签与小地图 C 档标记中，也在生成 Bundles2 补丁时按探索缓存中的未完成玩法坐标（`selectMechanicCells`）构建独立的坐标掩码 3D 光柱与浮动名牌（`pot_mech_*`），坐标写入 `appliedAtlasSnapshot.mechanicKeys`。简中、繁中、英文或国服别名命中任一关键词就用 C 橙。每个区域或玩法优先全名，再按关键词长度和添加顺序选取唯一规则。
- Pot 中的关注、搜索、浮窗与小地图随设置即时更新。小地图同名标签去重，避让重叠，点击标签定位对应网格。游戏内的光柱和文字使用客户端加载的 Bundles2 资源，变更后需要退出游戏、应用补丁并重新启动。地图补丁按显示文字分组复制图钉，避免共用模板的地图串字；玩法补丁只复制命中的玩法节点所在区域原图钉，挂载独立 BC7 坐标掩码与名牌材质且不修改 `WorldAreas`，确保同区域其余无该玩法的节点保持原貌，并在发现新玩法点或规则变更时提示重新应用。未填文字时地图只加光柱、玩法默认显示本地化玩法名。完成状态保留原图钉，关闭 HUD 不影响游戏内名牌。
- 「征服」分为高价值藏身处、招募前哨和城堡。收录前哨按网格统计全部位置，完成、失败或耗尽仍可在分页列表查询。关注兵种按基础 ID 计数，聚合同种的不同品级。悬停或聚焦可查看 PoE2DB 资料。品级筛选分为全部品级、老兵和精英、仅精英，作用于兵种目录、前哨、浮窗、兵种着色和原生招募光柱。筛选不会删除收录或关注。匹配数排除已完成、失败或耗尽的前哨。补丁用 `desktop/src/shared/recruit-beam.ts` 选取符合品级的关注兵种，排除无效和超出 ±510 格的点，坐标写入 `appliedAtlasSnapshot.recruitKeys`。
- 招募记录共用 `Conquerors_Recruit` 图钉。图钉材质的 BC7 表以 B 通道控制显隐，RG 通道定位兵种名。缺少有效坐标时跳过招募光柱。关键词地图、藏身处和招募点保留原图钉及状态材质，另挂外晕、彩色主体与亮芯三层锥形光柱，隐藏光柱模板自带的城塞底座和高位硬币。旧补丁需重新应用一次，模型版本记录在 `appliedAtlasSnapshot.beamVersion`。关闭 HUD 不影响游戏原生图钉。
- 浮窗默认打开「玩家藏身处」，后续依次为「城堡」「招募前哨」「其他」。切页展开，允许手动折叠。招募页默认显示符合关注和品级条件的未耗尽前哨。「全部可用」包含未关注兵种，按需展开列表。小地图平时只标出关注点，搜索时改为标出匹配结果。App 的「收录前哨」保留所有兵种和不可用记录，「当前地图」统计游戏此刻加载的前哨。新前哨单独保存首次收录时间 `recruitAddedAt`，同状态和加载条件下优先展示新点。「其他」列出自定义过滤匹配的未完成地图。金点标记庇护所，H 返回庇护所。
- `desktop/src/shared/atlas-nav-search.ts` 支持按奖励、兵种、品级、城堡编号、异界玩法（如宏伟之镜、谵妄迷雾、裂隙、祭祀、深渊、探险等）、原始地图名及自定义文字全局模糊搜索。空格、半角或全角加号分隔的条件必须全部命中同一条记录，例如 `招募前哨+狡活 菁英` 或 `旱原 宏伟之镜`。搜索可查未关注的兵种、未设规则的地图和已完成或失败的普通地图。输入时复用按区域 ID 与玩法组合分组的三语名称索引。中文输入法组词完毕后再切页，清空回到原页。跨会话的记录可以直接跳转，抵达后核对实时数据。去迷雾后可见但原版隐藏的图钉标为「迷雾外」，与是否可进入、目标区块是否已加载分别判定。
- 桌面正常启动使用 Electron 单实例锁，重复打开时唤起主窗口，避免两套浮窗、探针和缓存写入器。截图模式不接管主窗口或注册异界全局热键。浮窗在游戏异界前台通过 `focusable: false` 和 `showInactive` 显示。点击搜索框时将浮窗切换为可聚焦，由探针在游戏或浮窗前台条件下经 `AttachThreadInput` 置前以突破 Windows 前台锁并消除归还焦点竞态，窗口激活后重新聚焦输入框挂接中文 TSF 输入法；切输入法短暂失焦保留缓冲，回车、点击其他控件、切回游戏或持续失焦时结束输入并归还焦点。普通点击意外激活浮窗时，探针校验窗口与进程，在鼠标松开后尝试一次归还焦点。切换至 Pot 主窗或其他应用时正常隐藏。`Alt+Shift+M` 开关浮窗，`Alt+Shift+V` 放大或收起地图，`Alt+Shift+[` 与 `Alt+Shift+]` 顺序选择目标。大地图不绑定 Esc。浮窗记忆开关和面板位置，超出当前屏幕时临时恢复默认停靠。
- Windows 通过 `setShape` 按面板实际边界接收点击，折叠和缩放时同步更新，面板外穿透给游戏。放大地图或拖动面板时覆盖全屏。异界开启且游戏或对应的 Pot 浮窗位于前台时，探针通过 `GetAsyncKeyState` 检查左键按放，校验浮窗句柄、所属进程、窗口裁剪区和移动距离。主进程按 DPI 与网页缩放换算两端坐标，只向可见浮窗发送输入事件。普通点击优先，收到 `atlasNav:hudClick` 60 毫秒后仍未收到对应点击时，渲染层复核同一可用按钮或地图画布并补一次操作。拖动条、过期事件、隐藏窗口和跨控件按放均排除。
- 两块面板的顶部拖动条优先使用浏览器指针捕获。左键从面板内按下后移动超过 6 个设备无关像素时，探针改发 `atlasNav:hudDrag`，指针移出原面板仍跟踪，不再补发点击。切回游戏后若缺失按下事件，`DraggableHudPanel` 根据起点区分拖动条、标题空白和列表滚动条。松手时保存各面板的位置并恢复点击区域，切窗或浮窗隐藏时结束拖动。滚动条只滚动列表。
- 存储、列表、悬停与跳转统一使用游戏原生二维整数网格 `gridX,gridY`。庇护所仅作回程点，不作显示偏移。例如庇护所在 `(8,7)` 时，旧界面显示的 `(-124,114)` 改为原始 `(-116,121)`。沿用旧缓存的原始网格，用网格派生小地图投影，点击空白处反算到最近的整数格。庇护所金点不带原点文字。
- 点击列表、图标或空白格触发 `atlasNav.jump`。镜头直跳一次设置目标平面位置，保留高度和缩放，不移动系统指针。镜头到位后只向前台游戏视口发送零增量刷新通知，请求客户端加载地形。通知不会保证远端区块一定返回。之后分次只读核对相机所在网格、目标区域 ID 及前哨兵种，区块未加载、兵种变化或前哨不可招募时返回对应状态。地势会影响图钉投影，不按屏幕像素居中判定成功，不进行二次微调、滚轮缩放或相邻区块中转。安全拖动模式仍通过指针拖动，结束时仅在指针仍停在拖动终点且游戏仍在前台时还原。
- 探针静止时约每秒复查整图，每帧复用图钉父控件数据。图数据未变时只在视口变化时同步视口，焦点、跳转进度单独处理。跳转保留浮窗，切换选择后清除旧错误。关闭信号持续 800 毫秒才隐藏，重新打开可取消隐藏，断开连接立即隐藏。
- `userData/atlas-graph-cache.json` 按原生网格键合并点位、状态、异界玩法 `mechanics`（`EndgameMapContent` 与节点状态派生的宏伟之镜/谵妄迷雾/六大机制，词典见 `desktop/src/shared/atlas-mechanics.ts`）和连线。保留招募表行号 `recruitRow` 和直接读到的 `recruitTroopId`。通过兵种 ID 或招募表行号关联兵种表，保存 `recruitTroop.id`、`recruitTroop.name` 三语名称和 `recruitTroop.tier`。每格的 `searchText` 收录地图名、类型、异界玩法、兵种、品级或奖励。启动时补齐旧记录，新探明或内容变化的节点增量更新。换兵时作废旧兵种与余量。投影、实时加载状态和图钉显隐不写盘。
- 每两秒检查图变化，分批异步写临时文件，完成后以 `atlas-graph-cache.pending.json` 暂存并原子替换主文件。Windows 编辑器占用主文件时，查询、生成补丁和重新启动优先读取有效的暂存快照。后续只重试替换，解锁后自动发布。清空或退出时废弃旧的在途写入。
- `desktop/tools/atlas-probe/src/scanner.rs` 在异界打开时只读原生城堡列表表头，校验阵营名称与控制数，支持艾兹麦、卡鲁和马拉克斯。标题或总数变化时单发 `castles` 事件，无需地图移动。主进程按游戏进程号校验，重连后等待新表头，未确认时把缓存阵营标为「上次」。游戏尚未生成标题时可打开原生城堡列表。建筑名称、已探索城堡数量和兵种所属阵营均不参与玩家阵营判断。
- `desktop/src/main/atlas-nav/castles.ts` 在识别阵营、打开城堡页或异界 HUD 时按联盟查询[官方城堡接口](https://www.pathofexile.com/developer/docs/reference#endgamecastles)。成功结果缓存 5 分钟，游戏总数与官方不一致时缩短至 1 分钟，失败保留上次数据。`userData/atlas-castles-<编码联盟名>.json` 按官方编号增量合并阵营、前线、区块和已核对的原生坐标。旧艾兹麦单阵营缓存首次同步前仍保留，不保存城主或原始响应。按两轴 `floor(grid / 16)` 匹配区块内唯一的 PvP 城堡，尚未识别时保留编号，多个候选时禁用跳转。
- 默认列出当前阵营的未毁城堡。易主更新归属，切换阵营不清空位置。App 和浮窗的「全部收录」保留已定位的各阵营城堡，已摧毁或官方暂缺的编号标明状态。搜索覆盖当前阵营和全部收录，按编号去重。
- 城堡的绿色 ✓ 仅由玩家手动勾选或取消。标记功能不读取周边地图的完成状态，也不导入旧版自动判定的结果。在 App 或浮窗中点击勾选框不会跳转，未打开游戏也能在 App 中标记。主进程将官方编号单独保存到 `userData/atlas-castle-marks-<编码联盟名>.json`，写入成功后按编号同步两端的列表和小地图绿环。切换阵营、城堡易主和清除探索坐标都保留标记。
- `desktop/src/renderer/src/components/AtlasCastles.tsx` 为 App 和浮窗提供「已标记」「未标记」两种互斥筛选。再次点击选中项取消筛选。计数以当前阵营、全部收录或搜索结果为范围，开启「前线」后只统计前线城堡。更改标记时，列表、小地图和浮窗跳转目标随筛选结果更新。验证见 `test/shared/atlas-castles.test.ts`、`test/main/atlas-castles.test.ts`、`test/renderer/views/AtlasMarksView.test.tsx` 和 `test/renderer/AtlasHud.test.tsx`。
- 探险岛屿传言与预览共用 `annotateRumourText`。按约 14 个全宽字优先显示评级、地图和岛屿特性，剩余宽度显示个人备注，编辑器保留全文。关闭所有注释后使用原文。

在 `desktop/` 运行 `npm run typecheck`、`npm test -- atlas` 和 `cargo test --locked --manifest-path tools/atlas-probe/Cargo.toml`，用 `POT_SHOT` 核对过滤器、征服、传言和 HUD。实机在游戏前台用实体鼠标点击页签、列表和小地图，检查模糊搜索、清空、收藏及跨区跳转。对照原生坐标、地图名和同名不同品级兵种，分别覆盖原版图钉可见、隐藏和仅有历史记录的格子。确认高度、缩放和指针位置保持稳定且无二次镜头移动。检查空搜索框下的光柱、地形加载、开关大地图和游戏焦点。切出再切回游戏，分别拖动跳转框、小地图的顶部横条和列表滚动条，松手后检查新位置的点击和原位置的穿透。工具可能先激活浮窗，工具点击需与实体鼠标结果分开记录。诊断时可用 `POT_HUD_TRACE=1` 启动 Pot，前 15 分钟内将浮窗按放、拖动、点击、跳转阶段、光标位置与焦点状态记录到本机 `%TEMP%\pot-atlas-mouse-<PID>.log`，默认关闭。

## 探险日志符文石标记

「异界 → 探险 → 符文 → 强化小地图图标」启用后，`desktop/src/main/atlas/expedition-minimap.ts` 为 `ExpeditionLogBook_*` 区域生成游戏原生小地图和 Tab 地图标记。游戏图集与 Pot 图例共用 `desktop/src/shared/expedition-marker.ts` 的 12 种造型。图案约为原版的 1.2 倍，5 孔及以下用蓝色，6–8 孔用金色，9–10 孔用红色。未选配方为空心，已选为实心。未覆盖显示菱形，已覆盖显示炸弹。

放置预览只短暂记录候选石碑。炸药创建时确认附近的候选，并记下这枚炸药首次覆盖的石碑。退出放置模式保留标记。游戏按放置的逆序撤回，近处撤回只清除该枚新增的覆盖，避免误清重叠区域。远处卸载对象时不清空整图。重连已有炸药的副本后，需进入一次布置模式（键鼠默认 `V`），让游戏重新报告已有覆盖。快速移过边界或高延迟时也可重新进入布置模式复核。

图集、英文及客户端语言的图标表和三个客户端事件脚本成套构建。若资源失配，保留普通图标并报告警告。通用小地图强化在已有产物上叠加，成功应用后才记录 `appliedAtlasSnapshot.remnantIconVersion`。

验证见 `desktop/test/main/atlas/expedition-minimap.test.ts` 和 `desktop/test/renderer/views/AtlasMarksView.test.tsx`。使用 `POT_SHOT` 核对三语图例。实机在同一块石碑上依次试放、确认、退出布置、重叠放置和逐枚撤回，核对颜色与空实心不变、最后一枚覆盖撤回后才恢复菱形。离开布置范围再返回，检查其他已覆盖标记仍在。

## 快捷键浮窗查价器

- 主窗口入口位于「实时物价 → 查价器」（`desktop/src/renderer/src/views/prices/PriceCheckTab.tsx`），游戏内独立浮窗运行于 `?mode=price-check`（`desktop/src/renderer/src/hud/PriceCheckHud.tsx`），两侧共用 4 层极简结构的 `PriceCheckPanel.tsx`（合并拖拽物品头 → 预设与扁平词缀勾选 → 单行筛选条 → 报价摘要与本地化挂单）与 `desktop/src/shared/price-check/` 纯函数解析/查询模块。
- Windows 通过常驻隐藏 Win32 桥（`desktop/src/main/price-check/win32-input.ts`）轮询前台进程，仅在 `PathOfExile*.exe` 或查价浮窗处于前台时动态注册热键（默认 `Ctrl+D` 快速查价、`Ctrl+Alt+D` 固定查价），切往其他应用自动注销热键。热键触发后向游戏前台发送 `Ctrl+Alt+C`（失败回退 `Ctrl+C`）抓取含 T 阶与实滚区间的物品文本，随后还原原剪贴板并在鼠标旁弹出置顶浮窗。
- 词库层（`desktop/src/main/price-check/catalog-store.ts`）采用「`game.db` + PoE2 1.0 离线热修词缀表 + 官方 live `/api/trade2/data/stats` & `/items` 6 小时持久化缓存」双轨架构，自动做跨前缀繁简回填、OpenCC 繁→简转换与 `passive_node` 国服译名桥接，并自动剥离 Pot 物价注入后缀。
- 解析器（`desktop/src/shared/price-check/parser.ts`）覆盖 EN / 繁中 / 简中与 `Ctrl+C` / `Ctrl+Alt+C`（自动剥离不可缩放后缀 `(...) — 無法變動的值` / `Unscalable Value` 与枚举区间括号），区分 Local/Global 与 `explicit`/`enchant`/`desecrated`/`fractured`/`implicit`/`rune`/`skill` 域，内置 13 类高变体传奇珠宝的精准默认勾选与降级预设（含苍白王谕 97 条低/中/高阶亲和、从无到有、妄想症、信念的棱镜、可控变形、抗衡黑暗、泉井之心、不朽之恨、英雄的悲歌、浮华、聚光之石等），同时提供 `localizeTradeModLine()` 将官方英文挂单词缀按当前界面语言本地化展示。
- 查询层（`desktop/src/main/price-check/trade-client.ts`）经 Electron `net.fetch` 直连官方 `/api/trade2/search/poe2/{league}` 与 `/fetch`，支持直购（`securable`）/ 线上（`available`）/ 全部（`any`）与腐化/同底材筛选，词缀与筛选切换即时自动重查，结合 `prices-cache.json` 实时汇率计算去钓鱼中位价，并在报价摘要行内联展示 0ms 本地 `poe.ninja` 参考底价与官方无状态市集直链。验证见 `desktop/test/shared/price-check/parser.test.ts`、`desktop/test/main/price-check/trade-client.test.ts`、`desktop/test/renderer/PriceCheckPanel.test.tsx` 与 `POT_SHOT_PRICE_CHECK=1`。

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
