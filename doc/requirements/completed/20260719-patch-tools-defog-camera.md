# 补丁工具：小地图去雾 / 异界去雾 / 视距（2026-07-19）

## 需求

1. "汉化"页改造为"补丁工具"页（视图 key `l10n` 不变，三语标题更名）。
2. 简中化开关暂时停用：UI 保留但禁用并标注"暂时停用"，编辑态与提交值强制 `false`（下次应用移除已打的简中化）。
3. 新增三个游戏文件补丁（同页"视野与地图"分区，随 `l10n` 域一次提交写回）：
   - 小地图去迷雾：未探索区域保底 18% 可见（用户定案，弃全亮方案）。
   - 异界地图去迷雾。
   - 视距：1×（默认，不打补丁）/ 1.1× / 1.25× / 1.5×。

本需求推翻 [20260705-localization-effects.md](20260705-localization-effects.md) 的"透雾类不做"非目标（已在该文档批注）。文件级改法与风险取舍见调研 [patch-tools-defog-camera](../../research/game/patch-tools-defog-camera.md)。

## 实现要点

- **变换器**（`src/main/qol/transforms.ts`，纯函数，规则移植自 tiny-poe2smoother，MIT）：
  - 小地图：`shaders/minimap_visibility_pixel.hlsl`（UTF-8 无 BOM）锚点行后插 `res_color = max(res_color, 0.18f);`，幂等。
  - 异界：`metadata/materials/environment/worldmap/worldmap_fogofwar.fxgraph`（UTF-16 LE+BOM）清空 `nodes`/`links` 数组（含无尾逗号兜底，较参考实现加固）。
  - 视距：`metadata/characters/character.ot` 写 `CreateCameraZoomNode(5000.0, 5000.0, <倍率>)` 行（双锚点：替换既有 zoom 行或插到 `team = 1` 后）；其余全 `metadata/**/*.ot|.otc` 删 9 个相机脚本函数调用（UTF-16LE 字节粗筛 + 语句级删除）。
- **计划生成**（`src/main/qol/plan.ts`）：`buildQolPlan` 注入式 IO；qol 选项属 `l10n` 域（`L10nOptions` 加 `minimapReveal`/`atlasReveal`/`viewDistance` 可选字段，向后兼容）。
- **冲突复合**（关键设计）：视距清场的 `.ot/.otc` 与特效声音大类目标重叠，而 `mergePlans` 同路径后者覆盖。故 `buildMergedPlan`（`src/main/gamefiles/apply.ts`）在 l10n+fx 合并**之后**构建 qol，以合并结果为 overlay：同路径以 fx 变换产物为输入再删相机脚本，qol plan 放最后一位覆盖，产物同时保留两侧改动。
- **锚点失配语义**：构建期抛含功能名的中文错误（写窗口之前，游戏文件零接触）；开关关闭 = 文件不进 plan，每次应用从干净基线重建。
- **还原语义**：还原 `l10n` 域撤整页（汉化 + 视野补丁）；还原 `fx` 域保留本页补丁。

## 验证记录

- `npm run typecheck` 通过；`npm test` 1053 通过 / 0 失败（新增 qol 单测 39 例：变换幂等、锚点失配、语句删除边界、UTF-16 往返、fx 路径冲突前提断言）。
- `POT_SHOT_VIEW=l10n` 截图核验：标题"补丁工具"、简中化置灰 +"暂时停用"、新分区两开关 + 视距 Select（复用全应用标准控件）+ 暖橙风险提示，金色纪律无违规。
- 游戏内双客户端（Steam loose + 独立 ggpk）实测待用户开关后确认（锚点失配会在应用时显式报错，不会写坏）。
