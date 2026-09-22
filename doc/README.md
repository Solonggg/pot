# Pot 文档中心

这里是项目文档的唯一入口。文档按用途分类，不再通过文件名猜测状态。

## 阅读顺序

| 任务 | 必读文档 |
|---|---|
| 第一次理解项目 | [产品概览](product/README.md) → [系统架构](architecture/README.md) → [工程规范](standards/engineering.md) |
| 修改界面 | [UI 设计规范](standards/ui-design.md) → 对应视图代码与 CSS |
| 修改数据库或数据管线 | [数据与管线](architecture/data-pipeline.md) → [数据库设计](architecture/database/design.md) → `desktop/pipeline/lib/schema.mjs` |
| 修改做装规则 | [做装规则层](architecture/crafting-solver.md) → 对应源码与测试 |
| 追溯已完成需求 | [需求索引](requirements/README.md) |
| 查外部事实或竞品结论 | [调研索引](research/README.md) |
| 查旧方案为什么被替换 | [历史归档](archive/README.md) |

## 目录职责

| 目录 | 状态 | 用途 |
|---|---|---|
| `standards/` | 现行 | 开发必须遵守的工程与 UI 规则 |
| `architecture/` | 现行 | 当前系统边界、数据流和关键技术设计 |
| `product/` | 现行 + 历史基线 | 产品定位、功能域和早期 MVP 范围 |
| `requirements/completed/` | 历史 | 已完成需求、实现计划与验收记录，不作为当前架构依据 |
| `research/` | 事实快照 | 外部调研结论；可能随游戏版本和第三方站点变化 |
| `research/evidence/` | 原始证据 | 抓取的 CSS、URL、JSON 等，不作为阅读入口 |
| `archive/` | 失效 | 已被当前实现替代但仍有追溯价值的旧方案 |

## 可信度顺序

发生冲突时按以下顺序判断，并修正文档：

1. 当前源码、数据库 schema 和可重复测试结果。
2. `standards/` 与 `architecture/` 中的现行文档。
3. `product/` 中的产品约束。
4. `requirements/completed/` 与 `research/` 中的历史记录。
5. `archive/` 中的旧方案。

## 仓库目录

仓库按端拆分：`desktop/` 为桌面工程，`shared/` 为两端共用的数据与素材，`ios/` 为 iOS 工程，详见[iOS App](product/ios-app.md)。
`requirements/completed/`、`research/`、`archive/` 等历史文档中的源码路径是 2026-09-22 拆分前的位置，
对应关系见[工程规范](standards/engineering.md)的目录一节。

## 维护规则

- 新文档只能落入上述一个分类；`doc/` 根目录只保留本入口。
- 现行文档必须写清源码入口、验证方式和边界；历史文档不反向覆盖现行设计。
- 临时报告、空模板、重复交接稿不入库；原始抓取材料统一放 `research/evidence/`。
- 移动文档时必须全仓修复引用；删除文档前确认其有效信息已被现行文档或历史归档覆盖。
