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

---

## 第二轮：按官网渲染器源码逆向规格书全面对齐（2026-07-12）

权威依据 `doc/research/poe2-skilltree-ui/renderer-spec.md`（逆向官网 PixiJS 渲染器 bundle）。第一轮的
纹理连线 / 硬编码直径 / 静态搜索圈方案与官网现状不符，本轮逐条重做。

### 逐项落地

1. **连线改矢量描边（推翻纹理）**：`canvas.ts` 删除 `drawTexturedPolyline` + line.json 取帧，改 Pixi 式
   `beginPath + moveTo/lineTo`（直线）/ `arc`（圆弧，圆心由 `geom.arcCenter` 求）批量描边。三类：
   基础灰 `rgb(65,65,64)` width 10；可加点暗琥珀 `rgba(126,81,17,α)` 脉冲；已加点金 `rgb(255,222,136)`/
   升华白 `rgb(255,255,255)` + 蓝紫叠层 `rgba(50,50,255,.6)`。`sprites.classifyLine` 纯函数判类（替换 `lineState`）。
2. **节点尺寸改图集帧原生像素**：废除 `ICON_D`/`FRAME_D`，图标/边框一律按图集帧 `w/h`×`SPRITE_SCALE(=1)` 居中绘制
   （官网 1:1 落世界）；命中/搜索半径改用 `frames.getNodeRadius`（notable70/keystone109/mastery90/jewel70/
   ascStart40/其它51）。`frames.frameKey` 重写：升华框仅两态（can 回退 Unallocated）、补
   `AscendancyStartNode`/`AscendancyFrame*Backing`（`backingKey`，画于框下）/`Blighted*`/`Oracle*`（Druid1）。
3. **搜索命中官方画法**：金黄脉冲实心圆 `rgba(255,213,47,α)`（fill 0.3↔0.6 / stroke 0.4↔0.7，period≈1000ms），
   半径 `getNodeRadius`（替换旧金色描边圈）。
4. **hover 最短路径预览**：悬浮未加点可达节点 → `shortestPath(model,id,allocated)` → 蓝紫线 width3 + 路径节点
   发光圈（半透明蓝紫填充 + 白芯，单 canvas 用 source-over 近似官网 destination-out 挖洞，避免抹掉树本体）+
   末节点点数标注（屏幕空间 Cinzel 文本）。移开即清。
5. **tooltip 重做官方 DOM**：`.skill-popup` 黑底 `#000000bf` + 三段头牌（六类型 keystone/notable/normal/jewel/
   ascendancy/oracle，`tooltipPlaqueType` 选牌）+ 词缀 `#88f`。头牌 PNG（18 张）经 `pipeline:ui-assets` 落
   `resources/fx-assets/ui-kit/`，CSS 三段 background（left/right/middle repeat-x）。tooltip 属游戏原色豁免区。
6. **中心图像**：`showCenter`（passive 选职业）→ 职业立绘 `class<Name>:Class<ascIdx>`（`classArtKey`+`ascArtIndex`，
   居中 (0,0)）→ `MainCircleActive`（按 `classHighlightAngle` 旋转指向职业扇区）→ `MainCircle`（顶）。
7. **mastery 特效**：`masteryEffectKey` 由 mastery 节点 iconPath 主题词模糊匹配 `mastery-effect-active` 图集键，
   命中则原生 ×1.35 叠于图标下，组内已加点 α=1 否则 0.2；无映射（poe2db 无直接对应）则回退不叠。
8. **缩放离散档**：`ZOOM_LEVELS=[0.06,0.1246,0.2109,0.2972,0.3835,0.5]`（官网 5 档 + 一档 0.06 总览增强），
   滚轮按档步进（就近档 `nearestzoomindex`），保留鼠标锚点（优于官网中心锚点）。
9. **jewel/jewel-radius**：官网仅 Druid Oracle 特殊用途（`jewelRadius:DruidOracleAscendancy3`），常规珠宝无半径圈——
   按规格书跳过（pot 与官网一致不实现常规珠宝半径圈）。

### 未确定项的假设（规格书「未确定项」+ 数据缺口）

- **中心图像世界直径为标定估值**：`MAIN_CIRCLE_D=3400`/`CLASS_ART_D=2500`（图集原生 2000/1500，按职业起点环
  ~1470 半径放大）。官网 sprite 名义 1:1 落世界，但 pot 世界坐标与官网 sprite 原生 px 的中心区标定存在
  出入，实景目测取此值；如需更贴合再微调两常量。
- **升华立绘变体索引**：由升华 id 末尾数字推得（Monk3→Class3）；witch 图集有 5 变体而升华仅 3，越界回退 Class0。
- **可加点线脉冲仅在动画帧运转**：连续 rAF 循环仅在搜索命中或 hover 路径激活时启动（避免全树永久重绘）；
  空闲时可加点线取脉冲中值静态呈现（官网 WebGL 常驻 ticker，pot 2D 折中）。
- **hover 路径节点发光用 source-over 近似**：官网在独立 2D 覆盖层用 destination-out 挖洞回填；pot 单 canvas
  改半透明蓝紫填充 + 白芯，避免挖洞抹掉树本体，观感为发光紫白圈（与官网同类）。
- **mastery 特效映射为主题词模糊匹配**：poe2db 无 mastery 节点→特效图案键映射，按 iconPath 基名剥装饰词后
  与 56 图案 token 最长子串命中；命中率非 100%，未命中的专精不叠特效（回退图标暗→亮）。
- **背景平铺 alpha 0.85**（官网名义 1.0）：贴合 pot 暗底容器 radial-gradient，略降避免过亮。
- **升华内部连线未取黑色**（规格书 §3.1 asc↔asc 为纯黑）：本轮升华内部线并入白色已加点/基础灰处理，未单列黑色。
- **Chrome glowFilter 辉光未实现**（规格书 §3.1 连线 GlowFilter）：2D canvas 无等价低成本滤镜，省略。

### 验证

typecheck / 全量 vitest（876 passed，trade *.real 豁免）/ check:data 全绿；新增/改写单测
`tree-frames.test.ts`(12) / `tree-sprites.test.ts`(classifyLine) / `tree-canvas.test.ts`（矢量线/搜索脉冲/hover 路径）。
CDP 实拍：hover 路径预览 + notable tooltip（#88f 词缀）同框、搜索「暴击」金黄脉冲圆、atlas 树兼容不崩。

---

## 第三轮：官网 internal-api 权威数据并入 + 幽灵节点 / 升华树错位修复（2026-07-12）

用户实测反馈三问题：① 树上出现官网没有的「幽灵节点」（如「投射物专精」）；② 切升华后升华树
显示在原始数据坐标（树外围东侧），官网是显示在中心圆盘内；③ 右栏官方化皮肤退回 app 组件风格并可收起。

### 根因（对照官网数据与渲染器实测）

- 官网 `internal-api/content/game-passive-skill-tree` 与 poe2db 节点集合**完全一致**（5153=5153）——
  幽灵不是数据多余，而是官网渲染器**选择性不画**：mastery 368 个只画 activeEffectImage 特效底纹、
  不画节点图标（官方 skills 图集根本无 mastery 帧；pot 的 tree-icons 回退把它们画成了实体节点）；
  `isMultipleChoiceOption` 15 个跳过；`unlockConstraint` 200 个（197 Druid1 隐藏路径 + 3 节点条件）按条件隐藏。
- 升华定位：官网按升华元数据 `offsetX/offsetY` 把子树整体平移——**升华起点落到世界 `(-offsetX,-offsetY)`**
  （Deadeye 实测 (15613,5472)→(1153.55,666)，恰在 Ranger 职业起点 (1275,736) 内侧、中心圆盘内），
  poe2db 数据无此字段。

### 落地

1. **管线**（`pipeline/lib/trees.mjs`，提交 aee7c48）：passive 三语抓取后并入官网 JSON（fetchText 磁盘缓存、
   失败优雅降级）——节点精确 x/y（官方渲染器对 12/16 等分轨道有专用角表，poe2db 均匀等分公式最大偏差 11 世界单位）、
   `masteryEffect`（368/368 精确映射，替代模糊匹配）、`hideConn`/`mco`/`blighted`/`unlock` 标志、
   升华 `offsetX/offsetY` + `flavour{text,colour,size,rect}` + `unused`（官方 name=null 或 [DNT）、
   职业立绘 `artOffsetX/Y`。官网升华 offset 仅 25 条（4 个 PoE1 遗留职业官方为空壳升华），check-data 阈值 ≥20。
2. **渲染**（components/tree/*）：isVisible 排除 mastery/mco/unlock 未满足；mastery 不可点（isClickable）、
   特效独立遍历 masteryIds；升华子树平移 `ascShift`（节点/连线/搜索圈/hover/pickNode 全链路 + centerOn 目标改
   `(-offsetX,-offsetY)`）；升华未点线纯黑 width10、已点线纯金 width12 无蓝紫叠层（§3.1/§3.2）；升华 flavour
   文本（Cinzel 50、'#'+colour、(rect.x, rect.y*2)、按 rect.width 词级断行 `wrapText`）；职业立绘 offset
   等比标定（× CLASS_ART_D/帧原生宽）；连线跳过规则 `shouldSkipEdge`（from=classStart / to∈classStart,ascStart /
   to.blighted / mco / hideConn，只拦绘制几何不动 inOut 拓扑）；`BlightedNotableFrame{态}` 边框。
3. **右栏**（views/*、tree.css、i18n、ui-design.md §7.1）：回归 app 组件风格（`.ui-select`/`.btn`），仅留
   点数/职业/升华（过滤 `unused`）/重置 + 提示，删除搜索与词缀汇总；右栏可收起（`.tree-layout--full` +
   画布右上角切换钮，z 低于 skill-popup）；atlas 页同步去皮肤 + 可收起（功能保留）。poe2-ui 套件全仓已无引用，
   文件与素材保留备后续复用。

### 验证

typecheck / 全量 vitest 896 passed / check:data（新增 4 项官方合并校验）全绿。Electron 实机走查：
游侠+锐眼——升华树扇形入中心圆盘、黑线、flavour 文本 (0,-1200) 淡紫、升华起点贴职业起点内侧，与官网截图一致；
平移后节点点击加点成功（升华点数 1/8、金色升华线、升华头牌 tooltip）；主树无 mastery 幽灵节点；
升华下拉无 [DNT] 占位（无/锐眼/追猎者）；右栏收起/展开正常。

### 遗留假设

- 职业立绘 offset 采用等比标定（×1.667）；Ranger 实测立绘轻微溢出中心圆缘（官网立绘本为偏置人物像，允许 overhang），
  如后续对照官网截图觉得溢出过多，可下调 `CLASS_ART_D` 或改用原始世界偏移。
- atlas 树 38 个 mastery 为无词缀无连线的内部占位（`AtlasGenericMastery*`），维持渲染旧行为、
  仅随 isClickable 全局排除不可点；官网无 atlas 端点（404），atlas 不做官方合并。
