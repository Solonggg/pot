# CLAUDE.md

pot——Path of Exile 2 桌面工具箱（Electron + React + TypeScript）。功能域：市场搜索 / 实时物价 / 词缀库 / 模拟做装 / 异界策略 / 正则工具 / 官方补丁 / 词库工作台 / 汉化补丁 / 特效屏蔽。

## 常用命令

```bash
npm run dev            # electron-vite 开发
npm run typecheck      # tsc 双工程（node + web），提交前必过
npm test               # vitest 全量
npm run check:data     # game.db 数据健康检查（表存在/行数阈值/JSON 列抽样）
POT_SHOT=/tmp/s.png npx electron ./out/main/index.js         # UI 无头静默截图（先 electron-vite build 出 out/）；show:false 不弹窗、截完自退；POT_SHOT_VIEW/POT_SHOT_LANG/POT_SHOT_WAIT 可选
npm run pipeline:modifier | pipeline:craft | pipeline:atlas | pipeline:items   # 数据管线（写 game.db）
node pipeline/build-fx-skills/index.mjs                      # 特效/宝石/通货/暗金详情管线
```

既有测试基线：`test/main/trade/*.real.test.ts`（真实官方接口网络波动）允许失败，其余必须全绿。

## 架构速览

- `src/main`：Electron 主进程。`gamedata/`（game.db 加载，sql.js）、`gamefiles/`（补丁应用编排：先还原基线→双 plan→合并→一次写回，自研 Rust sidecar `resources/bin/pot-bundle.exe` 操作 Bundles2 自建包 + 改写 `_.index.bin`，官方文件零改动）、`l10n/`（datc64/csd 汉化，append-only 写回）、`fx/`（特效字节变换 + 保护白名单）、`prices/`（poe2scout）、`trade/`（官方 trade2 API）。
- `src/renderer`：React 视图。`components/poe-tooltip/` 是游戏内 tooltip 100% 还原族（见 UI 规范）。
- `src/shared`：跨进程类型与纯函数；`gamedb/` 为 game.db 读侧组装。
- `pipeline/`：构建期数据管线，node:sqlite 写 `resources/game.db`；抓取一律走 http.mjs 磁盘缓存（重跑近零流量）。
- 文档：`doc/standards/` 为现行规范（续开发先读这里），`doc/specs/` 为历史设计档案，`doc/feat/` 为特性笔记。

## 硬性纪律（用户明确要求，违反即返工）

1. **游戏数据一律入 game.db**：游戏内容数据（词缀/物品/宝石/通货/暗金详情、特效目录、异界策略等）存 `resources/game.db`（管线 node:sqlite 写、main 进程 sql.js 读），不新增散装 JSON 到 resources/。非内容数据（terms.json 翻译配置、patches.json 公告缓存、素材 manifest、解析 schema）可留 JSON。新表同步进 check-data 健康检查。
2. **金色纪律**：UI 文字颜色一律取 tokens.css 金色系/文字系（已对齐官网提取值），不引入饱和红绿蓝；例外仅两处——稀有度四色（游戏肌肉记忆）与 `poe-tooltip.css`（游戏内观感 100% 还原区，允许游戏原色）。
3. **双列布局统一左宽右窄**：主内容在左（`minmax(0,1fr)`）、控制/列表窄栏在右（固定档）；参考 `.fx-layout` / `.patch-layout`。
4. **调研来源边界**：官网 = pathofexile2.com，交易站 = pathofexile.com/trade2，二者不可混称。交易/查价功能查 trade2；装备 tooltip 样式可查 trade2；技能/通货/整体视觉以官网、游戏内截图与 poe2db 为准。
5. **提交纪律**：每批改动验收通过（typecheck/test/check:data 达基线）后直接 commit + push main，不询问；提交信息 `type(scope): 中文说明`；不标注 AI 生成，作者标注用 `wangjie`。本机 22 端口被阻断，推送用 `GIT_SSH_COMMAND="ssh -o Hostname=ssh.github.com -p 443" git push`（如默认推送失败时）。push 成功后后台跑一次 `npm run dist`（打包耗时长，后台即可，无需等待）。
6. **分工**：主循环模型负责设计/方案定稿/验收/编排；实际编码与单测派 `Agent(model: 'opus')` 子代理执行，附完整设计与验收标准，完成后主循环独立复核。
7. **UI 视觉自验**：改 UI 后自己用 POT_SHOT 静默截图（见常用命令）核对视觉再交付，不让用户去 app 里看、也不用 jsdom 文本 dump 冒充视觉验证。仅 `POT_SHOT_VIEW=results` 会自动发一次真实 trade2 搜索消耗官方配额，其余视图纯本地零消耗。

## 易踩的坑

- **重建做装域**必须带社区快照：`craft_weight/craft_exclusion/craft_tag` 三表数据只活在 game.db 里（assets 三 JSON 已删），重建前先备份旧库并导出 `{weights,tags,exclusions}` 单 JSON，再 `node pipeline/build-craft/index.mjs --community <快照>`，否则 persistCraft ENOENT。
- fx-skills 数据一条 = 一个特效目录，同一技能（gemId）可对应多目录；UI 已按 gemId 聚合，勾选/收藏存储仍是 dir 列表。
- 汉化/特效「应用」按域拆分：本页只提交本页开关，另一侧由 main 沿用 `appliedL10n/appliedFx/appliedFxSkills`（上次实际应用记录，与 UI 编辑态字段分离）。
- poe2db 取样计算样式时，`border` 缩写四边不一致会序列化为空串——逐边查 `borderTopWidth/Color` 等。
- PowerShell 5.1 无 `&&`；Node 内联脚本引号转义地狱——写临时 .mjs 文件执行（node:sqlite 查 game.db 可用）。
- **craft-mdp 性能验证带真实价格**：`src/shared/craft-solver/mdp/solve.ts` 对 costOf 价格结构极敏感——空价格（全回退 1）跑 6 目标全 T1 用例 166s，poe2scout 真实量级（0.01E 蜕变 ~ 90E divine，跨 4 个数量级）同用例曾要 24min。任何 solveMdp 性能/收敛改动，验证必须带真实量级价格表；`MDP_DEBUG=1` 输出每轮 PI 的 Vstart/evalMs/maxComp。
- **POT_SHOT 截图起不来**：`node_modules/electron/dist/` 可能解压不全（只剩 LICENSE/version、缺 `Electron.app` 本体→spawn ENOENT），`node node_modules/electron/install.js` 从 `~/Library/Caches/electron/electron-v<ver>-darwin-arm64.zip` 离线补全，不动项目代码。脱离 Electron 只测纯组件样式的备选方案用 playwright-core + 临时 vite.preview（需 mock `window.pot`）。
