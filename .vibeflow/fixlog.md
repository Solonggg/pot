# 小修日志（一行一条：日期 | 改了什么 | 为什么）

2026-09-22 | 三个 locale 补 `regex.clientLang`（客户端语言 / 客戶端語言 / Client language） | 异界策略页「仓库过滤串」卡片的客户端语言标签显示原始 key，正则工具页无同义 key 可复用
2026-09-22 | `controls.css` 补回 `.affix-input-wrap` 定位与 `.suggestion-main` / `.suggestion-en` / `.en-fallback` 四条规则，新增样式回归测试 | cc1a4c9 删 market.css 时连带删掉，正则工具与异界策略的词缀联想浮层被 `.main` 裁掉不可见
2026-12-14 | 桌面主进程/共享层/管线全量梳理修复（`game.db` 短时连接池 + `currencyAlias` JOIN 38× 加速 + `schema.mjs` 5 个二级索引 + 路径穿越/协议/原子写/超时/物价除数/FX 叠加/正则括号/古老遗骨 `minFloor` 覆盖修复）与 25 个死文件清理 | 系统性代码审计与响应优化，消除已知安全/逻辑/渲染缺陷并显著缩短启动与查询耗时
2026-12-14 | iOS 端全量梳理修复（市集分页 `fetchedCount` 游标与代际防串台、`StepPicker` 千分位解析、`TradeSession` 退出泄漏与超时、仅 401/403 登出、`PricesCache` 内存复用、`currencyAlias` JOIN 加速、`PotApp` 懒挂载标签页、`medianTries` 防溢出、清理死控件与文案）并重设计极简四面锻金棱晶 AppIcon（默认/深色/色调三态 + `ios/scripts/gen-app-icon.swift`） | 修复移动端多处交互与网络缺陷、降低冷启动开销，并升级为符合 iOS 18/26 规范的简约图标
