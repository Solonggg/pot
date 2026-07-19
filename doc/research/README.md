# 调研索引

调研文档记录外部事实、竞品实现和版本快照，不直接定义当前系统架构。涉及游戏版本、接口或第三方站点的结论在复用前必须重新核验。

## 调研总结

| 主题 | 文档 |
|---|---|
| Trade API、多语言、补丁源与政策边界 | [平台集成与政策调研](platform-and-policy.md) |
| PoE2 0.5 做装机制 | [做装机制参考](crafting/mechanics-0.5.md) |
| 两个做装参考仓库 | [源码与算法分析](crafting/reference-repositories.md) |
| 异界机制 0.5 | [异界机制调研](game/atlas-mechanics-0.5.md) |
| 汉化、特效屏蔽与正则工具 | [调研总结](game/localization-effects-regex.md) |
| 小地图去雾、视距调整、异界去雾补丁 | [补丁工具调研](game/patch-tools-defog-camera.md) |

## 原始证据

- `evidence/tooltip/`：官方物品弹窗的 DOM 与几何事实快照。
- `evidence/poe2-skilltree-ui/`：官网技能树页面抓取的 CSS、受保护资源 URL 和说明。

原始证据只用于复核调研结论，不应被当成项目编码规范。
