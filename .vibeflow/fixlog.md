# 小修日志（一行一条：日期 | 改了什么 | 为什么）

2026-09-22 | 三个 locale 补 `regex.clientLang`（客户端语言 / 客戶端語言 / Client language） | 异界策略页「仓库过滤串」卡片的客户端语言标签显示原始 key，正则工具页无同义 key 可复用
2026-09-22 | `controls.css` 补回 `.affix-input-wrap` 定位与 `.suggestion-main` / `.suggestion-en` / `.en-fallback` 四条规则，新增样式回归测试 | cc1a4c9 删 market.css 时连带删掉，正则工具与异界策略的词缀联想浮层被 `.main` 裁掉不可见
