# 小地图去雾 / 视距调整 / 异界去雾 补丁调研结论（2026-07-19）

背景：汉化菜单将改造为"补丁工具"，新增三类游戏文件补丁。本文记录社区/开源实现的文件级事实，供设计与实现引用。三者均为纯文件补丁（无内存注入），与现有汉化/特效走同一条 bundle 写回管线。

## 参考实现

- **tiny-poe2smoother（kengzzzz，Rust，MIT）= 三个功能齐备的最佳参考**：`src/patches/targeting.rs`（目标文件选择）、`src/patches/transform.rs`（内容变换）、`src/patches/text.rs`（UTF-16 编解码与结构化文本工具）。MIT 协议，可自由移植。
- PoEformance（imm0r，`ggpk-tools/PoePatcher/Patches/MinimapPatch.cs`）：小地图全亮版实现 + 锚点失配拒绝应用的安全检查。
- SneedSmoother / PoeFixer（`src/patches/ZoomPatch.cs`、`RevealPatch.cs`）：相机与小地图的 C# 同类实现，逻辑与 tiny 一致。
- 中文社区（踩蘑菇 A大功能补丁、2倍视野距离补丁帖 caimogu.cc/post/2212321）：证实三类补丁在国服/国际服被大规模日用，但帖内不含实现细节。

## 1. 小地图去迷雾

改两个明文 HLSL shader（**ASCII/UTF-8，无 BOM**，CRLF——注意与 metadata 系 UTF-16 文件不同）：

- `shaders/minimap_visibility_pixel.hlsl`：该 shader 写小地图可见性掩码（`curr_visibility_sampler` 红通道）。两种改法：
  - **保底半透明（tiny 做法，推荐）**：在 `res_color = float4(1.0f, 0.0f, 0.0f, 1.0f);` 行后插入 `res_color = max(res_color, 0.18f);`——未探索区域保底 18% 可见，视觉干扰小，幂等（重复应用前先查该行是否已存在）。
  - **全亮（PoEformance 做法）**：替换锚点行 `float ratio = saturate((1.0f - dist / visibility_radius) * 2.0f);` 强制 ratio=1.0，未探索区域与已探索完全一致。
- `shaders/minimap_blending_pixel.hlsl`（可选，提升辨识度）：替换两个硬编码颜色字面量：
  - `float4 walkable_color = float4(1.0f, 1.0f, 1.0f, 0.01f);` → `float4(0.0f, 0.0f, 0.0f, 0.3f)`（可行走区填充）
  - lerp 第二参 `float4(0.5f, 0.5f, 1.0f, 0.5f)` → `float4(12.0f, 12.0f, 12.0f, 0.1f)`（墙体轮廓，>1 值利用 HDR 提亮）

## 2. 视距调整

改 `metadata/` 下 UTF-16 LE+BOM、CRLF 的模板文本（`.ot`/`.otc`），两步：

- **主开关**：`metadata/characters/character.ot`——若存在含 `CreateCameraZoomNode` 的行则整行替换，否则插到 `team = 1` 行后：
  `\ton_initial_position_set = {CreateCameraZoomNode(5000.0, 5000.0, <倍率>);} `
  第三参即缩放倍率（原版部分区域脚本用 1.6 等值；tiny 默认 2.4）。**1.1/1.25/1.5 直接填第三参；1 倍 = 不打此补丁**。前两参 5000.0 为节点作用半径，取大值使其恒定生效。
- **清场**：其余全部 `metadata/**/*.ot|*.otc` 中删除区域相机脚本调用（整条 `xxx.Func(...);` 语句），防止区域脚本覆盖玩家视距。tiny 清除 9 个函数：`CreateCameraZoomNode / ClearCameraZoomNodes / CreateCameraLookAtNode / CreateCameraPanNode / ClearCameraPanNode / ClearCameraPanNodes / SetCustomCameraSpeed / RemoveCustomCameraSpeed / FaceCamera`。不含这些函数名的文件原样跳过（内容判断，非路径判断）。
- 副作用：清场会一并去掉剧情/Boss 演出镜头（LookAt/Pan）。扫描面大（全 metadata 模板），构建期成本高于其他补丁。

## 3. 异界地图去迷雾

改一个文件：`metadata/materials/environment/worldmap/worldmap_fogofwar.fxgraph`（UTF-16 LE+BOM）。

- 做法：把文本中 `"nodes": [...]` 与 `"links": [...]` 两个数组整体清成 `[]`（tiny `replace_array_property`：定位 `"nodes":` 后的 `[`，括号配深度匹配到闭合 `]`，连同尾随逗号替换）。迷雾材质图无节点即失效，异界地图（worldmap）全亮。
- 异界界面在游戏资源内叫 **worldmap**，不叫 atlas；atlas 关键词搜不到该文件。

## 接入 Pot 管线的事实

- sidecar（`resources/bin/pot-bundle.exe`）字节级、类型无关，**零改动**。所有变换在 TS 侧新增。
- `PatchPlan` 是"index 路径 → 磁盘文件整字节替换"，三类补丁都是先 extract → transform → 临时文件 → plan，与现有 l10n/fx 完全同构；`mergePlans` 后仍是单一 Pot bundle 一次写回。
- 现有变换器模板：`src/main/fx/transforms.ts`（UTF-16 处理）、`src/main/fx/categories.ts`（listFilter/selects/isProtected/transform 四件套）。新增 `.hlsl`（UTF-8）与 `.fxgraph` 类型即可。
- 视距倍率是**带参选项**，与 fx categories 的布尔开关列表不同构，选项结构需照 `L10nOptions` 模式带值。
- 锚点脆弱性：三类补丁全依赖字面量锚点（shader 行、`float4` 字面量、`team = 1`、`"nodes":`），游戏版本更新可能失配。必须仿 PoEformance：**应用前逐锚点校验，任一失配即拒绝应用并提示等待适配**，不能写坏半套。
- 双客户端（Steam loose + 独立 ggpk）均需实测验证（既有纪律）。

## 风险与决策记录

- **本调研对应的需求推翻了 20260705-localization-effects.md 的非目标声明**（"透雾类信息优势补丁不做"）。实现时需更新该文档并记录取舍。
- 风险分级：汉化/特效=纯视觉；**小地图去雾/异界去雾=信息优势**（显示未探索布局），被举报/检测的后果重于前者；视距居中。社区共识：本地自用多年无批量封号案例，直播展示是主要举报渠道（caimogu 原帖明确警告）。
- 修改 bundle/index 原则上可被任何反作弊检测（PoEformance README 措辞）；PoE2 当前客户端无主动校验，PackCheck/Steam 校验即还原手段。
