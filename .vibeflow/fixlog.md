# 小修日志（一行一条：日期 | 改了什么 | 为什么）

2026-09-22 | 三个 locale 补 `regex.clientLang`（客户端语言 / 客戶端語言 / Client language） | 异界策略页「仓库过滤串」卡片的客户端语言标签显示原始 key，正则工具页无同义 key 可复用
2026-09-22 | `controls.css` 补回 `.affix-input-wrap` 定位与 `.suggestion-main` / `.suggestion-en` / `.en-fallback` 四条规则，新增样式回归测试 | cc1a4c9 删 market.css 时连带删掉，正则工具与异界策略的词缀联想浮层被 `.main` 裁掉不可见
2026-12-14 | 桌面主进程/共享层/管线全量梳理修复（`game.db` 短时连接池 + `currencyAlias` JOIN 38× 加速 + `schema.mjs` 5 个二级索引 + 路径穿越/协议/原子写/超时/物价除数/FX 叠加/正则括号/古老遗骨 `minFloor` 覆盖修复）与 25 个死文件清理 | 系统性代码审计与响应优化，消除已知安全/逻辑/渲染缺陷并显著缩短启动与查询耗时
2026-12-14 | iOS 端全量梳理修复（市集分页 `fetchedCount` 游标与代际防串台、`StepPicker` 千分位解析、`TradeSession` 退出泄漏与超时、仅 401/403 登出、`PricesCache` 内存复用、`currencyAlias` JOIN 加速、`PotApp` 懒挂载标签页、`medianTries` 防溢出、清理死控件与文案）并换用 Phosphor Icons MIT 开源 `flask-duotone` 图标（默认/深色/色调三态 + `ios/scripts/gen-app-icon.swift`） | 修复移动端多处交互与网络缺陷、降低冷启动开销，并采用开源矢量图标规范呈现三态 AppIcon
2026-12-14 | 仓库设为 Public；升级 `game.db` 至 Schema v5（`item_class` 6 个元数据列解耦双端硬编码 + 5 个二级索引 + `meta` 版本标识 + `check:data` 结构不变量/基线门控）；新增 `patch:radar` 新版本变化雷达与 schema 驱动 `.datc64` 读取器（`shared/data/dat-schema.json`）；实现 `pipeline:manifest` 与 PC/iOS 双端 GitHub Manifest 手动热更新（SHA-256 + `PRAGMA quick_check` + `user_version` 门控 + 差量图标与译文叠加） | 建立严谨且双端兼顾的 PoE2 大版本识别、数据接入与免外部托管的 GitHub 手动热更新链路
2026-12-14 | 真机（iPhone 15 Pro Max, iOS 27.2）安装并执行全量 `PotTests`：为 `PotTests` 补齐自动签名配置、为双端 `uniqueEntries` 查询补 `ORDER BY i.name_en` 消除 SQLite 版本/ANALYZE 导致的返回序漂移，并重导 v5 iOS 比对样例（`shared/fixtures/ios/`） | 真机测试检出无 `ORDER BY` 查询在桌面 `sql.js` 与 iOS 系统 SQLite 下扫描顺序不一致及旧 v4 样例未刷新问题，修复后 26 套件 147 项真机测试全绿
