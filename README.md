# PoePocket

PoE2（Path of Exile 2）桌面端工具：原生多语言市集查询 + 官方补丁公告。

技术栈：Electron + TypeScript + React + SQLite。Windows 优先，macOS 可打包调试。

## 目录

```text
doc/
├── prd.md                  # 产品需求文档（MVP 范围、已确认决策）
├── research.md             # 技术调研结论（Trade API、限流、多语言数据、政策风险）
├── design-spec.md          # UI 设计规格 v2（token、质感配方、布局、组件状态）→ 实现还原依据
├── implementation-plan.md  # 实现方案 + Goal 拆解（G1-G9，每项带验收标准）→ 实现执行入口
└── prototype-review.md     # 原型评审与迭代记录（去 AI 味清单、v2 重设计说明）
prototype/
├── index.html         # MVP 高保真原型 v2（暗黑奇幻视觉语言 + master-detail 结果页）
└── v1-terminal.html   # v1 备份（OpenDesign 生成的 trading-terminal 风格）
```

## 查看原型

直接用浏览器打开 `prototype/index.html`。结果页点击左侧列表切换 tooltip 详情。

## 进入实现

按 `doc/implementation-plan.md` 的 Goal 顺序执行（G1 脚手架 → G9 收尾），每个 Goal 验收通过再进入下一个；UI 以原型为视觉真值，对照 `doc/design-spec.md` 检查。

## 当前状态

- [x] 需求探索与范围确认
- [x] 官方 API 与第三方实现调研
- [x] MVP 原型 v2（视觉方向已确认）
- [x] 设计规格与实现方案文档
- [x] 需求细节对齐（2026-06-12：数据管线随版本分发、补丁全文+翻译、物品收藏进 MVP、购买保底方案、**Overlay 快捷键查价进 MVP（剪贴板方案）**）
- [x] G1 项目脚手架（electron-vite + 无边框窗口 + tokens 迁移 + macOS DMG 打包验证；Windows nsis 留 G11 实机验证）
- [x] G2 词库构建管线（真实数据：8,047 词缀 / 繁中 69.0% / 56 筛选字段 / 748 静态条目 / 768 条术语表；产物 resources/lexicon.db 2.6MB）
- [x] G3 Trade API 适配层（动态限流器 + 5min 缓存 + 错误码；6/6 测试通过，含真实 search+fetch 集成验证）
- [x] G4 市场搜索视图（词库 JSON + 三语匹配 <50ms + 官方 7 组 56 字段动态构建器 + 词缀建议浮层 + 真实搜索链路；验收走查留 G11 统一过）
- [x] G5 结果 master-detail + 收藏（tooltip 契约卡 + 官方 markup 清洗 + 收藏 JSON 存储/IPC/视图；真实搜索截图验证通过。偏离记录：user.db SQLite → JSON 文件存储，数据量小免 native 依赖）
- [x] G6 词库工作台（真实覆盖率统计 8,047/69.0%/缺失 2,497、三 tab、本地校准即时生效到搜索建议、冲突检测；4 个单测）
- [x] G7 补丁公告（管线抓取 30 帖真实补丁含增量幂等；运行时增量抓新帖；master-detail + 原文/译文 tab UI。**翻译待配置 LLM_API_KEY 后重跑管线增量补齐**）
- [x] G8 OAuth + 购买交接（购买保底方案保留：复制定位 + 聚焦游戏窗口。**OAuth 登录已于 2026-06-12 整体移除**：自用场景无账号 API 需求，市场接口本就无需登录，免去向 GGG 申请 client_id）
- [x] G9 物品解析器（EE2 真实样本 25 条回归；Advanced Mod 兼容；词缀→stat id 真实词库匹配；7 个单测）
- [x] G10 Overlay 快捷键查价（Cmd/Ctrl+D；零 native 按键模拟：win32 PowerShell SendKeys / macOS 读剪贴板调试；端到端实测：解析→匹配 2/2→真实查询→浮层渲染；**Windows 实机验证待用户执行**）
- [x] G11 收尾（macOS DMG 96.2MB 含全部数据资源；Windows 打包与实机走查待 Windows 环境）
- [x] 正则工具（2026-06-12 新增需求）：为游戏内商店/市场/仓库搜索框生成最短高亮正则（参照 poe2.re 思路）——三语检索词缀、最优片段生成（误命中如实展示）、排除项、250 字符限制、物品文本高亮预览、英文/繁中客户端双语料；30/30 测试

- [x] 预留模块入口（2026-06-12）：汉化补丁、特效屏蔽——导航占位 + 规划说明 + 风险提示，功能后续版本开放（prd §3.9）
- [x] 物品名中文检索（2026-06-12 新增需求）：官方接口只认英文名（中文直传 400）。管线融合 poe2db 三语词典（us/cn/tw 页面 slug 配对，cn 为官方简中），物品名/基底输入三语建议浮层 + 发送前**后台静默**转英文（输入框保留用户原文）；传奇覆盖 95%、基底 77%；端到端实测"冈姆的壮志"→ Kaom's Heart 真实结果
- [x] 结果中文化 + T 阶（2026-06-12 新增需求）：列表与详情卡的物品名/基底/属性/需求/词条全量翻译（词条按 fetch extended.hashes 的 stat id 查词库模板回填数值，本地词缀 "(Local)/(部分)" 标记自动剥离，任何不匹配回退英文原文）；词条行尾显示官方 T 阶徽标（P/S 前后缀见悬停提示）；货币图标从 38 个 Currency 扩到全部 748 个静态条目（符文/精华/催化剂等标价均有图标）

## 已知边界（诚实清单）

| 项 | 状态 |
|---|---|
| 补丁翻译 | 待 `LLM_API_KEY`，管线增量补齐 |
| Overlay/购买交接 Windows 实测 | 代码就绪，待 Windows 实机 |
| 物品名翻译 | 3,074/3,815（80.6%）：传奇 728/767、基底 2,346/3,048（poe2db 官方简中词典 + 繁中兜底）；未覆盖条目搜索时给明确提示 |
| Overlay 查价 0 结果 | 真实市场反馈（冷门组合无在售）；后续优化：一键放宽条件 |

## 补丁翻译配置

```bash
# OpenAI 兼容接口均可（如 DeepSeek: LLM_BASE_URL=https://api.deepseek.com/v1 LLM_MODEL=deepseek-chat）
LLM_API_KEY=sk-xxx [LLM_BASE_URL=...] [LLM_MODEL=...] node pipeline/build-patches/index.mjs
# 增量执行：已译补丁跳过，只翻新增
```

## 开发命令

```bash
npm run dev               # 启动开发窗口
npm run typecheck         # 类型检查（main/renderer 双 tsconfig）
npm test                  # 测试（注意：client.real.test.ts 消耗真实官方配额）
npm run pipeline:lexicon  # 重建词库（真实官方数据）
npm run dist:mac          # macOS 免签打包（--dir，仅出 .app 目录）
npm run dist:win          # Windows 免签打包（--dir，仅出未打包目录）
npm run dist              # 双平台正式打包（mac dmg + win nsis）
```
