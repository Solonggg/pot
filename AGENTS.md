# AGENTS.md

## 文档入口

开始任务先读 `doc/README.md`，再按其中的任务路由读取对应文档。

- 现行规则：`doc/standards/`
- 当前系统设计：`doc/architecture/`
- 产品定位：`doc/product/`
- 已完成需求：`doc/requirements/completed/`
- 调研结论：`doc/research/`
- 失效旧方案：`doc/archive/`

发生冲突时，以当前源码、数据库 schema 和测试结果为准，并同步修正文档。`requirements/completed/`、`research/` 和 `archive/` 不得覆盖现行架构。

## UI 修改

任何界面改动先读 `doc/standards/ui-design.md`：

- 优先复用 `tokens.css`、`controls.css` 和已有组件。
- 不在视图 CSS 中重复实现已有控件，不直接引入新的颜色体系。
- 用简洁明了的命名表达页面元素；除非不得不写（如真实错误、高风险后果、不可推断快捷键），否则不添加任何说明段、开关副文案、括号注释或实现思路。
- 补齐默认、悬停、按下、焦点、禁用、加载、空和错误状态中与改动相关的部分。
- 完成后运行类型检查和相关测试；视觉改动使用 `POT_SHOT` 截图核验。

## 文档维护

- `doc/` 根目录只保留 `README.md`。
- 新文档必须归入一个明确分类并从相应索引链接。
- 不提交临时报告、空模板或重复交接稿。
- 移动或删除文档后使用全仓搜索修复引用。

## Git 交付

- 每次完成修改并通过相关验证后，提交全部本次确认过的改动并推送到 `main`。
- 推送后确认本地 `main` 与 `origin/main` 一致，不把已完成改动遗留在工作区。
