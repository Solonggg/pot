# doc 索引

作者：wangjie

**续接开发从 `doc/standards/` 三篇 + 根目录 `CLAUDE.md` 读起。** standards 是现行规范（准确描述当前实现），specs / feat 是历史设计档案与特性笔记（保留供追溯，非现行约束）。

## 现行规范（standards/）

- **ui-design.md**——UI 设计规范：金色纪律与色彩 token、字体栈、导航分组、双列布局、poe-tooltip 还原家族（Line/Seg 行模型与 CSS 对照）、组件惯例。
- **data-pipeline.md**——数据与管线规范：game.db 全表清单与 schema、"游戏数据一律入库"纪律与 JSON 白名单、四条构建管线、做装域 `--community` 重建步骤、check:data 校验项。
- **engineering.md**——工程规范：目录与进程边界、IPC 契约位置、命令与测试基线、提交纪律、补丁应用架构不变式、调研来源边界。

## 保留档案

### doc/ 根

| 文档 | 主题 | 参考价值 |
|---|---|---|
| CRAFT_ALGO_HANDOFF.md | 模拟做装算法与设计交接单一事实源 | 高；§0–3 beam/guaranteed 叙事已过时，现行内核见附录 I（MDP）+ specs/20260701 |
| poe2-crafting-repos-design-analysis.md | 两个参考仓库（POE2-PathOfCrafting / pyoe2-craftpath）建模与算法分析 | 中；做装设计取舍参考 |
| prd.md | 产品需求（MVP，2026-06-12） | 中；产品范围/合规仍有效，部分技术细节已被 game.db 实现取代 |
| research.md | 技术调研：Trade API 端点/限流、OAuth、补丁源、多语言数据、政策风险 | 高；外部事实与政策边界仍现行 |
| research/official-item-popup-facts.json | tooltip 几何/对齐事实源（feat_20260711 引用） | 高；tooltip 管线运行时依据 |

### doc/feat/（特性笔记，均描述现行实现）

| 文档 | 主题 |
|---|---|
| feat_20260623_logo.md | 应用图标 / 品牌标志交付 |
| feat_20260705_atlas_strategy_v2.md | 异界策略 v2（八机制页 + 石板/圣物推荐 + 市场联动） |
| feat_20260705_l10n_fx.md | 汉化补丁 + 特效屏蔽（Rust sidecar 写回，含 T1 实施修正） |
| feat_20260705_regex_v2.md | 正则工具 v2（场景化生成 + 公式保存） |
| feat_20260711_poe_tooltip_fidelity.md | PoE2 tooltip 100% 还原调研与设计（现行 tooltip 样式依据） |

### doc/specs/（历史设计档案）

| 档案 | 主题 | 参考价值 |
|---|---|---|
| 20260701全枚举状态图求解器/ | 做装求解内核 MDP 方法论 | 高；现行架构定稿 |
| 20260704游戏数据SQLite化/ | game.db 存储设计 | 高；现行数据地基 |
| 20260704词缀打通与做装调整/ | 词缀库分组 / stat 去前缀归一 / 做装调整 | 高；近期现行调整 |
| 20260705异界策略与汉化特效调研/ | 异界机制 / 本地架构事实 / 汉化特效正则 三份调研底稿 | 中；对应 feat 设计的事实来源 |
| 做装样例集/ | 做装 golden case 校准题库（cases + candidate-cases） | 中；回归测试与算法校准来源 |
| 模拟做装方案求解器/crafting-reference.md | PoE2 0.5 做装机制百科 | 高；机制事实底座，被 20260701 引用 |
</content>
