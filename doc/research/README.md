# 调研索引

调研文档记录外部事实、竞品实现和版本快照，不直接定义当前系统架构。涉及游戏版本、接口或第三方站点的结论在复用前必须重新核验。

## 调研总结

| 主题 | 文档 |
|---|---|
| Trade API、多语言、补丁源与政策边界 | [平台集成与政策调研](platform-and-policy.md) |
| PoE2 0.5 做装机制 | [做装机制参考](crafting/mechanics-0.5.md) |
| 两个做装参考仓库 | [源码与算法分析](crafting/reference-repositories.md) |
| 做装自动方案：旧 MDP 资源实测与候选路线 | [做装自动方案再研究](crafting/auto-plan-solver-2026-09-22.md) |
| 做装自动方案：10% 单核口径实测、方法与 AI skill 评审 | [方法与可行性复审](crafting/auto-plan-method-2026-09-23.md) |
| PoE2 1.0 热门装备需求与实时正利润做装方案调研 | [1.0 热门装备与正利润做装](crafting/meta-profit-1.0.md) |
| 异界机制 0.5 | [异界机制调研](game/atlas-mechanics-0.5.md) |
| 汉化、特效屏蔽与正则工具 | [调研总结](game/localization-effects-regex.md) |
| 小地图去雾、视距调整、异界去雾补丁 | [补丁工具调研](game/patch-tools-defog-camera.md) |
| 游戏文件解包与各目录用途 | [游戏文件目录地图](game/game-files-layout.md) |
| 探险日志岛屿传言与地图对照 | [岛屿传言](game/expedition-rumours.md) |
| 换界石与碑牌词缀在 csd 中的规则与数值匹配 | [词缀描述规则](game/affix-marks-csd.md) |
| 8 种碑牌的词缀池与高价值预设 | [碑牌预设调研](game/tablet-presets.md) |
| 异界地图重点标记：光柱与提示框备注 | [异界地图光柱](game/atlas-map-beacon.md) |
| 物品过滤器：机制、加载、切换命令与语音包 | [物品过滤器](game/item-filter.md) |
| 通货交换页签内嵌物品图标 | [页签图标](game/currency-exchange-tab-icons.md) |
| 手柄模式下交易市集改用键鼠布局（不可行） | [市集输入模式](game/trade-market-input-mode.md) |

## 原始证据

- `evidence/tooltip/`：官方物品弹窗的 DOM 与几何事实快照。
- `evidence/poe2-skilltree-ui/`：官网技能树页面抓取的 CSS、受保护资源 URL 和说明。
- `evidence/crafting-mdp-bench-20260922/`：旧 MDP 求解器在 6 条 T1 目标上的基准脚本、profile 摘要、补测结果与粗抽象对照日志。
- `evidence/tablet-affixes-20260926/`：从游戏文件导出的碑牌词缀池（词缀 Id、所属碑牌、前后缀、stat、取值范围、三语规则原文）。
- `evidence/crafting-auto-plan-20260923/`：新内核在 10%/7% 节拍下的实测、目标条数规模曲线、粗模型热启动与只在可达状态改进的对照。

原始证据只用于复核调研结论，不应被当成项目编码规范。
