# 工程规范

作者：wangjie

> pot 目录边界、命令与测试基线、提交纪律、补丁应用架构不变式、调研来源边界。技术栈：Electron（electron-vite）+ React + TypeScript。

## 1. 目录结构与进程边界

```
src/
├── main/        # Electron 主进程（Node）
├── preload/     # index.ts：contextBridge 白名单，类型从 shared 导入
├── renderer/    # React 视图（views/ + components/ + styles/ + modifier/ + i18n/ + store.ts）
└── shared/      # 跨进程类型与纯函数（无 Electron/React 依赖）
pipeline/        # 构建期数据管线（node:sqlite 写 resources/game.db）
resources/       # game.db + JSON 白名单 + fx-assets + bin/pot-bundle.exe
test/            # main / preload... 对应 shared/renderer/main/pipeline
doc/             # standards（现行规范）+ specs（历史档案）+ feat（特性笔记）
```

- **IPC 契约唯一来源 `src/shared/ipc.ts`**：通道名集中于 `IPC` 常量对象，禁止散落字符串；请求/响应类型定义在 shared，main 与 preload 共用。
- `src/main/` 按域分子目录：`trade/`（官方 trade2 API + 限流 + 缓存）、`gamedata/`（game.db 加载 sql.js → 组装 GameData → IPC）、`gamefiles/`（补丁应用编排）、`l10n/`（汉化）、`fx/`（特效）、`prices/`（poe2scout）、`overlay/`、`auth/`、`favorites/`、`atlas/`、`history/`、`patches/`、`regex-presets/`、`settings/`、`icons/`、`game/`。
- `src/shared/` 纯函数分层不可破：`craft-solver/`（含 `mdp/` 当前求解内核）、`craft-data/`、`craft-model/`、`craft-sim/`、`gamedb/`（game.db 读侧组装）、`modifier/`、`regex-tool/`、`parser/`（物品文本解析）。求解器无 I/O，被 Web Worker 参数链消费。
- `src/renderer/src/components/poe-tooltip/` 是游戏内 tooltip 100% 还原族（见 ui-design.md §6）。

## 2. 命令与测试基线

```bash
npm run dev            # electron-vite 开发
npm run typecheck      # tsc 双工程（tsconfig.node.json + tsconfig.web.json），提交前必过
npm test               # vitest run 全量
npm run check:data     # game.db 数据健康检查（见 data-pipeline.md §5）
npm run dist:win       # check:data + build + electron-builder --win + 写 exe 图标
```

**既有测试基线**（允许失败，其余必须全绿）：

- `test/main/patches/translator.test.ts` 3 例——Windows PATH 分隔符环境差异。
- `test/main/trade/*.real.test.ts`（`client.real` / `search.real`）——真实官方接口网络波动。

## 3. 提交纪律

- 每批改动验收通过（typecheck / test / check:data 达基线）后**直接 commit + push main，不询问**。
- 提交信息 `type(scope): 中文说明`（Conventional Commits）。
- **不标注 AI 生成**；需作者标注用 `wangjie`。
- 本机 22 端口被阻断，默认推送失败时用 443：`GIT_SSH_COMMAND="ssh -o Hostname=ssh.github.com -p 443" git push`。
- 分工：主循环模型负责设计/方案定稿/验收/编排；实际编码与单测派 `Agent(model:'opus')` 子代理，附完整设计与验收标准，完成后主循环独立复核。

## 4. 补丁应用架构不变式（gamefiles / l10n / fx）

自研 Rust sidecar `resources/bin/pot-bundle.exe`（vendored ooz 静态编译，JSON CLI 契约 list/extract/apply）操作 Bundles2 自建包 + 改写 `_.index.bin`，**官方文件零改动**。不变式：

1. **先还原基线再写**：应用前先还原到备份 index，双 plan（l10n + fx）合并为一个 PatchPlan 一次写回，避免 index 反复重写互相覆盖。
2. **sidecar 隔离**：所有改动文件打进单一 `Bundles2/Pot/N` 子目录 bundle，与外来补丁（Tiny.*/LibGGPK3/）隔离；原始 `_.index.bin` 备份到 `userData/gamefiles-backup/<indexHash>/`；还原 = 写回备份 index + 删 Pot bundle（字节级等于备份）。
3. **备份 / 游戏更新检测**：应用前校验游戏进程未运行（文件锁）、index hash 与上次一致（不一致=游戏更新，提示重打）、检测外来补丁时提示先 Steam 校验获干净基线（不强制）。
4. **应用按域拆分**：本页只提交本页开关，另一侧由 main 沿用上次实际应用记录 `appliedL10n` / `appliedFx` / `appliedFxSkills`（`src/shared/auth.ts` AppSettings，与 UI 编辑态字段分离）。任一侧"应用"都重算全量 plan。
5. 汉化 T1 金色落 per-mod 粒度（Mods.datc64）；价格注入只能启动前（文件锁）；透雾/小地图信息优势补丁不做。

## 5. 调研来源边界

- **官网** = pathofexile2.com；**交易站** = pathofexile.com/trade2，二者不可混称。
- 交易/查价功能查 trade2；装备 tooltip 样式可查 trade2。
- 技能/通货/整体视觉以官网、游戏内截图与 **poe2db** 为准（poe2db 再托管游戏原版 UI 资产，等价官方资产；官网受保护 PNG 仅作像素级视觉仲裁，不做运行时资产）。
- `/api/trade2` 属未文档化接口（灰色区），适配层隔离可替换；正式发布前的政策与版权风险见 `doc/research.md`。
</content>
