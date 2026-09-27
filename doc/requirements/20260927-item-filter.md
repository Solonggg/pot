# 工具 · 过滤器

> 状态：进行中（首版已实现，待进游戏验证）。作者：wangjie。调研：[物品过滤器](../research/game/item-filter.md)。

## 目标

在「工具」下新增过滤器页，一次编辑一批过滤器（剧情阶段、异界升级、异界后期、速刷），随时调整，点「应用」写进游戏过滤器目录，支持语音包。

## 评审结论（画板，2026-09-27）

- 采用方案 A：四份并排，每行一条规则，每列一份过滤器的档位。
- 档位名称：S 顶级 · A 稀有 · B 高价 · C 中价 · D 常用 · E 普通，另有弱化、隐藏。
- 文字、边框、背景、字号、小地图图标、光柱不开放自定义，由档位统一决定；小地图图标形状按规则分组固定。
- 深度定制指过滤条件：每条规则的条件可改比较符和值、可删、可添加；分档组可逐项改档。
- 不开放新建规则；不接实时物价（分档用 Pot 预设）；不做按构筑选武器 / 护甲的开荒规则。
- 任务物品单独成组放在最前，剧情阶段为 S 档。
- 语音按名称匹配所选语音包，找不到时用游戏内置提示音。

## 实现

| 部分 | 源码 |
|---|---|
| 模型与档位样式 | `desktop/src/shared/filter/model.ts` |
| 规则表（顺序即优先级） | `desktop/src/shared/filter/rules.ts` |
| 分档清单（NeverSink 4.5.0 分档整理） | `desktop/src/shared/filter/presets.ts` |
| 生成 .filter | `desktop/src/shared/filter/generate.ts` |
| 目录读写、语音包扫描、物品名目录 | `desktop/src/main/filter/` |
| 页面 | `desktop/src/renderer/src/views/FilterView.tsx`、`views/filter/`、`styles/filter.css` |

- 玩家修改存在 `settings.itemFilter`，只存改过的部分（档位、条件、分档、语音）；「恢复默认」删掉该规则的修改。
- 「应用」把四份写成 `我的文档/My Games/Path of Exile 2/Pot-剧情阶段.filter` 等四个文件（UTF-8、CRLF），不动玩家自己的过滤器和在线订阅；「移除 Pot 过滤器」删除这四个文件。
- 状态按文件内容与当前配置生成结果是否一致判断（未应用 / 已应用 / 有改动未应用）。
- 语音包：过滤器目录下含 `.mp3` 的子目录；未选过时自动选规则语音匹配最多的一个。「自动」语音先按物品中文名找同名文件（如 神圣石），再按规则候选名找，都没有时用内置提示音；D、E 档和弱化默认不播放。
- 物品名写英文（`game.db` 的 `item.name_en` / `base_type_en`），界面显示中文；测试校验规则里的名称都能在 `game.db` 或已知能加载的过滤器里找到。

## 验证

- `npx vitest run test/shared/filter.test.ts test/renderer/views/FilterView.test.tsx`
- `POT_SHOT_VIEW=filter` 截图核对页面。

## 待验证

- 进游戏加载四份过滤器，确认没有 `No {0} found matching` 报错。
- `/itemfilter Pot-剧情阶段` 能否切换中文文件名。
