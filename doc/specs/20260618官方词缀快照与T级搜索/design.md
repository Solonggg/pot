# 官方词缀快照与 T 级搜索设计

## 1. 设计结论

PoePocket 由用户选择并持久化 Path of Exile 2 安装目录，在用户点击“同步客户端数据”后，由 Electron 主进程调用安装包内置的 Rust 解析器，直接读取 `Bundles2/_.index.bin` 及对应 bundle。同步产物包含 SQLite 权威快照、渲染端运行时 JSON 和来源清单；全部校验通过后再切换为当前数据。

客户端 `mod_id` 始终作为原始词缀身份。T 级和 Trade stat 映射均为独立派生数据，无法唯一映射时不生成猜测性市场条件。

### 1.1 方案取舍

- 外部工具手工导出：验证成本低，但不满足应用直接同步和可重复更新要求，淘汰。
- Electron/TypeScript 直接解析：集成简单，但 Oodle、bundle 和 DAT 二进制解析会把原生依赖与故障面引入主进程，淘汰。
- Rust Node 原生插件：调用直接，但 Electron ABI、构建和崩溃隔离成本较高，暂不采用。
- 安装包内置 Rust 辅助程序：用户无感、解析职责独立、便于流式进度和故障隔离，作为最终方案。

## 2. 总体架构

```text
SettingsView
  │ 选择安装目录 / 手动同步
  ▼
Electron Main: ClientDataService
  │ 校验路径、管理进度、调用子进程
  ▼
内置 Rust 解析器 poepocket-data.exe
  │ index → bundle → Oodle → DAT → SQLite/runtime JSON
  ▼
userData/client-data/snapshots/<snapshot-id>/
  ├── client-data.db
  ├── runtime.json
  └── manifest.json
  │ 校验成功后原子更新 current.json 指针
  ▼
Renderer Lexicon Store
  │ userData 当前数据优先，内置 lexicon.json 兜底
  ▼
市场词缀下拉、T 级选择、Trade 查询生成
```

### 2.1 Renderer

- 设置页负责展示安装目录、最近同步信息、同步进度和错误，不直接访问文件系统。
- 词库从运行时 store 获取，不再由各组件直接依赖构建期静态常量。
- 启动时通过 IPC 加载当前 `runtime.json`；不存在可用同步数据时加载应用内置词库。
- 同步成功后通过 IPC 事件重新加载 store，市场、词库工作台、正则工具和结果翻译使用同一数据版本。

### 2.2 Electron 主进程

- `ClientDataService` 是同步流程唯一协调者，负责目录选择、配置持久化、子进程启动、进度转发、结果校验和快照切换。
- 安装目录保存到现有 `userData/settings.json` 的 `poeInstallDir` 字段。
- 主进程根据安装目录固定定位 `Bundles2/_.index.bin`，并校验所需 bundle 可读。
- 同一时间只允许一个同步任务；窗口关闭时终止解析器并保留旧快照。
- Renderer 只能通过类型化 IPC 调用选择目录、读取同步状态、触发同步和加载运行时数据。

### 2.3 Rust 解析器

- 解析器随 PoePocket 安装包分发，用户无需安装或操作其他工具。
- 职责仅包括读取 index/bundle、解压、按固定 schema 解析目标 DAT、构建关系数据和生成快照文件。
- 通过标准输出发送逐行 JSON 进度事件；标准错误写诊断日志；退出码表示整体成功或失败。
- 解析器只读取游戏安装目录，所有输出写入主进程指定的 staging 目录。
- 不复制或链接 GPL 工具源码；仅采用许可允许随当前应用分发的实现与依赖，并在打包前生成依赖许可清单。

## 3. 同步流程

1. 用户首次选择游戏安装目录，主进程验证 `Bundles2/_.index.bin` 后保存目录。
2. 用户点击“同步客户端数据”，主进程创建独立 staging 目录并锁定同步按钮。
3. Rust 解析器读取 index，仅解包词缀快照需要的 DAT 和描述资源，不遍历或导出全部游戏资产。
4. 解析器在一个 SQLite 事务内写入官方原始数据、标准化关系和派生结果。
5. 同步阶段尝试刷新官方 Trade stat 元数据；网络不可用时使用最近一次缓存或应用内置元数据，并在快照中标记映射数据版本。新增词缀无法可靠映射时进入 `sync_issues`，但不阻止客户端官方快照更新。
6. 解析器生成面向界面的紧凑 `runtime.json` 和来源 `manifest.json`。
7. 主进程检查文件校验值、数据库完整性、必需表数量、映射状态统计和 JSON schema。
8. 校验通过后，将 staging 目录改名为新的 snapshot 目录，并以“临时文件 + rename”方式原子更新 `current.json` 指针。
9. Renderer 收到版本变更事件后重新加载词库；确认新版本已加载后删除旧 snapshot。项目不提供历史版本浏览。
10. 任一步骤失败均删除 staging，解除同步锁并保留旧快照。

## 4. SQLite 权威快照

SQLite 由 Rust 解析器创建，正常渲染流程不直接查询数据库，因此 Electron 暂不引入 `better-sqlite3`。数据库用于完整保存、关系校验、问题诊断和未来扩展。

核心表如下：

| 表 | 职责 |
|---|---|
| `snapshot_meta` | 游戏版本、index 哈希、schema 与 Trade 元数据版本、提取时间和统计值 |
| `mods` | 以 `mod_id` 为主键保存词缀核心字段和完整原始行 |
| `mod_stats` | 每个 mod 的官方 stat、顺序和数值上下限 |
| `mod_tags` | mod 自身标签、隐式标签及关系 |
| `mod_spawn_weights` | 适用标签、生成权重和生成限制 |
| `item_classes` | 官方物品类别 |
| `base_items` | 官方基底、类别及核心字段 |
| `base_item_tags` | 基底到官方标签的关系 |
| `affix_ladders` | 按上下文分组后的词缀梯度 |
| `affix_tiers` | 梯度中的 T 级、mod ID、等级和范围 |
| `trade_stats` | 同步时取得的官方 Trade stat 元数据 |
| `affix_trade_map` | mod 或梯度到一个或多个 Trade stat 的映射及状态 |
| `sync_issues` | 无法映射、歧义、异常数据和校验失败原因 |

所有镜像的官方源表都保留完整原始行或等价无损字段，官方原始字段与派生字段分开保存。同步只产生最新数据库，不向表中追加历史版本。

## 5. T 级推导

T 级解析输入为：

```text
ItemContext + SelectedAffix + Tier
```

处理顺序：

1. 根据 `itemClass`、`baseType` 和基底官方标签得到当前上下文。
2. 使用生成类型、词缀家族、stat 组合和适用标签建立候选词缀梯度；普通、精华专属、亵渎等来源分别建梯度，不混排。
3. 过滤生成权重为零、不满足等级区间或明确限制当前类别的 mod。
4. 同一梯度按官方需求等级由高到低编号，最高可生成档为 T1；同等级记录使用数值区间和客户端原始行顺序保持确定性。
5. 将结果与游戏 Advanced Mod 文本中的 Tier、Trade 返回的 `extended.mods[].tier` 做交叉验证；验证不一致的梯度进入 `sync_issues`，不提供自动查询。

`itemLevel` 为空时仍可浏览该基底的全部梯度；提供 `itemLevel` 后只展示该等级能够生成的 T 级。

## 6. Trade stat 映射

- 同步时获取官方 Trade stat 的英文和繁中元数据，现有简中转换与用户校准继续叠加在显示层。
- 映射依据为 scope、官方 stat 身份、stat 组合、标准化英文模板和参数位置，不能只按中文文本匹配。
- 单行词缀输出一个 Trade stat 条件；复合词缀允许输出多个条件，并保留组合关系。
- 每条映射状态只能是：
  - `verified`：唯一且通过样本验证，可生成查询；
  - `ambiguous`：存在多个候选，禁止自动生成；
  - `unmapped`：官方 Trade 未提供对应项；
  - `unsupported`：Trade 查询结构无法表达该客户端词缀。
- “生命 T1”实际表示用户先从下拉中选择具体生命词缀，再由上下文定位梯度和 T1，最终生成对应 Trade stat ID 及官方数值范围。
- Trade 只能按数值筛选时，查询使用推导出的 min/max；返回结果继续以 `extended.mods[].tier` 展示和校验实际阶级。

## 7. runtime.json

`runtime.json` 只保存界面和查询需要的紧凑索引：

- 快照版本及来源摘要；
- Trade 元数据版本及是否使用缓存；
- 物品类别、基底和上下文标签；
- 可搜索的词缀显示信息；
- 每个上下文适用的梯度与 T 级；
- 已验证的 Trade stat ID、范围和复合条件；
- 原有 Trade filters、货币、联盟、物品名和多语言字段。

现有 `src/renderer/src/assets/lexicon.json` 继续作为首次启动和同步失败时的只读兜底。运行时 store 优先使用当前 snapshot，不修改安装目录中的打包资源。

## 8. 界面与交互

### 8.1 设置页

- 新增“游戏客户端数据”卡片。
- 展示安装目录，提供“选择目录”和“更改目录”。
- 展示当前数据版本、最近同步时间、index 哈希摘要和映射统计。
- “同步客户端数据”按钮仅由用户触发；同步中禁用重复操作并显示当前阶段。
- 失败时显示可行动错误，例如目录无效、文件不可读、客户端版本不支持或数据库校验失败；Trade 元数据刷新失败作为映射版本警告展示，不中断客户端快照更新。

### 8.2 市场搜索

- 用户先选择物品类别和基底，形成 `ItemContext`。
- 词缀输入框按当前上下文展示候选，下拉项显示中文、英文、前后缀及适用信息。
- 选定具体词缀后显示可用 T 级；选中 T 级后自动填入 Trade stat ID 与范围，用户仍可在发送前查看条件。
- `ambiguous`、`unmapped` 和 `unsupported` 词缀可以查看，但不能生成自动查询，并显示原因。

## 9. 错误处理与安全边界

- Renderer 不接收任意文件读取能力，只能请求主进程打开目录选择器和执行受控同步。
- 安装目录必须通过规范化路径与固定相对路径定位资源，解析器不得接受来自 DAT 内容的任意输出路径。
- 解析器崩溃、输出格式错误、磁盘空间不足、schema 不匹配或数据库校验失败都视为整次同步失败。
- 同步日志写入 `userData/client-data/logs`，不包含账号、市场会话或其他用户隐私数据。
- 客户端更新过程中出现文件变化时，中止同步并提示用户等待 Steam 更新完成后重试。

## 10. 测试与验收

- Rust 单元测试：index 路径表、bundle 分块、解压边界、DAT 字段和 SQLite 事务回滚。
- Rust 集成测试：使用可生成的小型合成 fixture 完成 index → bundle → DAT → snapshot 全流程，不提交完整游戏资产。
- TypeScript 单元测试：设置持久化、同步状态机、runtime schema、上下文过滤、T 级解析和复合 Trade 条件。
- IPC 契约测试：目录选择、同步进度、取消/崩溃、版本变更事件和运行时词库加载。
- 回归测试：现有市场搜索、词库覆盖、正则工具、结果翻译、收藏和 Overlay 均使用同一运行时词库。
- Windows 实机验收：使用 Steam 安装目录同步真实客户端，并抽取 Advanced Mod 样本与 Trade 返回结果交叉比对。

## 11. 打包与交付记录

- Windows 安装包在 ASAR 外携带 `poepocket-data.exe`、固定 DAT schema 和必要原生依赖。
- 当前只要求 Windows Steam 客户端读取；macOS 构建保留内置词库兜底，不展示不可用的客户端同步操作。
- 实现完成后补充 `/doc/feat/feat_xxxx.md`，feat 文件名待用户确认。
- feat 需记录：
  - SQLite 内部表结构及 runtime JSON schema；
  - 新增本地设置 `poeInstallDir`；
  - 新增 IPC 契约和 Rust 辅助程序；
  - electron-builder 资源与 ASAR 解包配置；
  - DAT schema、Oodle 解压实现及依赖许可版本；
  - 官方 Trade 元数据同步行为；
  - Windows Steam 客户端版本依赖和实机验证结果。
- 本需求不涉及服务端 SQL、业务参数平台、服务接口发布或远程资源编码变更。
