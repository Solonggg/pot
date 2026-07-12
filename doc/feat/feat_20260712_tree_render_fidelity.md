# 天赋树 / 异界树渲染 100% 还原官网（2026-07-12）

作者：wangjie

## 背景与差距清单

pot 原 TreeGraph 为 SVG 渲染：连线纯色描边、未加点节点用 CSS 滤镜/无处理、normal 节点无框、无群组/职业底图。
对照官网（pathofexile2.com `/game/passive-skill-tree`，canvas + 官网图集）四大差距：

1. **未加点图标暗态**：官网未加点节点用 `skills-disabled` 图集预渲染暗态（非运行时滤镜），已加点用 `skills` 亮态。
2. **连线纹理**：官网用 `line.json` 的 LineConnector 系列纹理三态，非纯色描边。
3. **normal 节点框**：`frame.json` 的 PSSkillFrame 系列（原 pot 未用，normal 无框）。
4. **群组 / 职业底图**：`group-background`（MainCircle 中心圈）、`background-{class}` 职业起点大图。

另 5153 节点 × ~1.1 万边的连线纹理化 SVG 画不动（DOM 爆），需 canvas。

## 方案

### A. 管线扩充（`pipeline/build-trees/index.mjs`、`src/main/datasync/trees-domain.ts`、`pipeline/lib/trees.mjs`）

- `SPRITE_NAMES` 新增 `skills` / `skills-disabled` / `mastery-effect-active` 三图集。实测三者均为标准单 zoom
  `{frames, meta}` 格式（与既有 14 图集一致），沿用现有下载 + `meta.image` 改写逻辑，无需多 zoom 裁剪。
- `trees.mjs mergeTree` 为每个有图标的节点预存 `iconPath`——由原始 CDN URL 反推图集键美术路径
  （`/image/` 后相对路径、扩展名归一 `.png`，例 `Art/2DArt/SkillIcons/passives/Foo.png`）。渲染端拼
  `<类别>Active:` / `<类别>Inactive:` 前缀在图集 frames 里查裁剪区。节点本地化后 `icon` 只剩裸文件名
  （丢子目录/大小写），故路径必须在本地化前于管线预存。
- `check-data`：新增图集清单齐（含三新图集）、passive `iconPath` 覆盖 ≥ 4500 两校验。

落盘统计（`resources/fx-assets/tree-sprites/`，17 图集共 34 文件 ≈ 5.9 MB）：
- `skills.webp` 436 KB / `skills.json` 79 KB（677 帧）
- `skills-disabled.webp` 287 KB / `skills-disabled.json` 80 KB（677 帧）
- `mastery-effect-active.webp` 644 KB / `mastery-effect-active.json` 8.8 KB（56 帧）

图标图集覆盖（实测）：passive `normal/notable/keystone` 命中 4782/5149（≈93%）；mastery（365）与 atlas 树
（`AtlasTrees/*` 路径不在 passive 图集）无键 → 回退 tree-icons 逐图 + 灰度暗态。

### B. 渲染升级——改为单 `<canvas>` 底层（`src/renderer/src/components/tree/`）

原 SVG 全量节点/连线/帧 DOM 换为一块与视口 transform 共用（`translate+scale`）的 canvas，分层绘制：

1. 背景平铺（`background`，900 世界瓦片，视口裁剪）
2. 群组中心底图（`group-background` startNode:MainCircle，绘于树心 (0,0)）
3. 职业底图（passive 当前职业 `background-{slug}` 整图，绘于职业起点）
4. **纹理连线**（`line.json` LineConnector 三态：双端已分配 Active / 单端 Intermediate / 皆无 Normal）——
   直线一段贴图、圆弧按屏幕弧长自适应细分为折线逐段旋转贴图（`geom.tessellateArc`，SVG 端点参数化求圆心）
5. **节点图标**：图集裁剪优先（已分配 `skills` 亮态 / 未分配 `skills-disabled` 暗态），未命中回退
   tree-icons 逐图（未分配统一 `ctx.filter` 灰度压暗一次，批量减状态切换）
6. **节点框**（`frame.json` 三态：keystone/notable/jewel/normal(PSSkillFrame)/asc 系列；mastery 无框）
7. 搜索命中金色描边圈（`shadowBlur` 发光）

命中测试（点击/悬浮）改为 `pickNode`：屏幕点 → 世界坐标 → 最近可见节点（图标半径内，线性扫描亚毫秒）。
缩放范围 / 加点算法（`shortestPath`/`removeBrokenHashes`/`reachableSet`）/ 自动居中 / tooltip / 搜索 全保留。
AtlasTreeView 兼容：atlas 树无职业图、图集图标无键，走灰度回退，不崩。

性能：平移/缩放 rAF 节流单帧重绘；视口裁剪 + 圆弧自适应细分限制开销；加点/搜索变化触发重绘。

### 模块划分

- `geom.ts`：SVG 圆弧端点参数化求圆心 + 按弦长细分折线（纯，单测 `tree-geom.test.ts`）。
- `sprites.ts`：图集键映射 `lookupIconFrame` + 连线三态 `lineState` + 职业 slug（纯，单测 `tree-sprites.test.ts`）。
- `canvas.ts`：`drawTreeCanvas` 主绘制 + `pickNode` 命中 + `createImageStore` 惰性图片仓库（单测 `tree-canvas.test.ts` mock ctx 驱动）。
- `model.ts`：连线 `edgePath`(SVG 串) → `edgeGeom`(几何原语，直线/圆弧供 canvas 细分)。
- `frames.ts`：新增 normal 帧类（PSSkillFrame/Active/Highlighted），移除已死的金环兜底 `RING_D` 与 `ALL_FRAME_KEYS`。
- `TreeGraph.tsx`：SVG → canvas，交互迁到 canvas + `pickNode`。

## 素材来源

- 图集：`https://web.poecdn.com/image/passive-skill/poe2/{skills,skills-disabled,mastery-effect-active}.json` + webp（官网 CDN，匿名可取；走 http.mjs 磁盘缓存）。
- 图集键 → 节点映射：节点 CDN URL（poe2db `cdn.poe2db.tw/image/Art/2DArt/SkillIcons/...`）美术路径与官网图集键冒号后路径同源，仅扩展名 .webp/.png 之差。

## 遗留 / 待官网实景微调

- **mastery-effect-active 未接入渲染**：poe2db 树数据无「mastery 节点 → 特效图案键」映射（56 特效对不上 365 专精节点），
  图集已下载入册，渲染待补映射来源。当前专精加点表现为图标由暗转亮。
- **群组中心底图 / 职业底图的尺寸与定位为按坐标推算的最佳估计**（`GROUP_BG_D`/`CLASS_BG_D` 及树心 (0,0) 定位），
  官网 group.background 字段 poe2db 数据未提供，需在运行实景中目测微调常量。
- **连线纹理厚度 `CONN_THICK`、圆弧细分段长 `CONN_SEG`** 为观感估值，可运行时微调。
- **圆弧连线用 LineConnector 分段贴图**（非官网 Orbit 环纹理）——观感为沿轨道的连续发光线，与官网同类；
  Orbit 环纹理（line.json Orbit1-9 三态）为后续更高保真的可选增强。
