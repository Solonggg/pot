# 官网天赋树渲染器行为规格（逆向自公开前端 bundle，2026-07-12）

> 素材：`scratchpad/poe2dist/js/tree-renderer.pretty.js`（美化后的 `chunk.Dhwwar5_nDdp.js`，22818 行，下称「R:行号」）；节点 tooltip 组件 `js/chunk.D-1j45JQ163O.js`（下称「T:」，导出 `Kr`=SkillPopup / `hs`=Skill 类）；tooltip 样式 `css/chunk.Du3E7rxzgxMN.css`（下称「CSS-pop」）；markup 颜色 `css/chunk.iIP9UI3nc0Yl.css`。控件 DOM 规格见同目录 README（不重复）。
>
> **核心架构判定（颠覆 README 假设）**：官网天赋树本体是 **PixiJS(WebGL) 渲染器**，用逻辑 RenderLayer 分 z 序，不是 2D canvas 手绘；「3 层 canvas」里只有底层是 WebGL 主画布，另两层是 2D 覆盖层（搜索高亮 / hover 路径 / 屏缘指示）。**连线不是 line.json 纹理，而是 Pixi 矢量描边（Graphics.stroke）**；`line.json` 图集虽被加载（R:18980, R:19588）但全 bundle 无任何 `LineConnector*` / `PSLineDeco*` / `Lines.textures[...]` 引用（已跨 168 chunk 确认为 0）。pot 现行 canvas.ts 的纹理连线实现与官网现状不一致——见 §3 增量。

---

## 0. 三画布分工与主循环

R:20658-20711、R:20779-20799、R:20948-20992。

- 三个 `<canvas>` 同尺寸、`position` 同步（`style.top/left` 都取容器矩形），叠放：
  1. `canvas`（WebGL，Pixi `app`）——树本体全部内容。初始 916×767（R:20426 处 `new zp(...,916,767,...)`；构造入参 a=width,b=height）。`resolution=window.devicePixelRatio`、`antialias:true`、`autoDensity:true`、`powerPreference:"high-performance"`、`eventMode:"passive"`、`eventFeatures:{move,click, wheel:false}`（滚轮官方自管，R:20692-20702）。
  2. `midCanvas` / `midCtx`（2D）——**搜索命中高亮圈** + **hover 最短路径预览**（`midDrawObjects` 列表逐帧重画）。
  3. `topCanvas` / `topCtx`（2D）——**屏幕外目标的边缘指示点**（2px 小点）+ debug HUD。默认几乎全空。
- Pixi 关闭自动渲染（`ke.shared.autoStart=!1`，R:20703），改用 `app.ticker.add` 每帧：设 `stage.boundsArea`（=extent 世界矩形，用于裁剪 cull）、`stage.scale=viewPort.zoom`、`stage.pivot=(position - bounds/2)`，然后 `this.draw()`（R:20976-20989）。即整个 stage 用统一 scale+pivot 做世界变换，与 pot 的 `setTransform(dpr*k,...)` 思路一致但走 WebGL。
- `draw()`（R:21168-21176）：先 `drawMidCanvas()`（清屏 + 逐 midDrawObject.draw），再 `drawTopCanvas()`（仅 topDirty 时清屏；非 debug 时清空即止），再跑 `finalDrawFuncs`（屏缘点延后绘制队列）。
- 脏标志（R:20719-20726）：`dirty`（拖动/缩放触发）、`topDirty`、`dirtyFullRedraw`。WebGL 层每帧都渲染（ticker 常驻），2D 层按脏标志。

### 图层 z 序（自底向上，权威顺序）

`stage.addChild` 顺序即 z 序，R:20728-20740：

1. `BASE_LAYER` —— 职业中心立绘 + MainCircle 底盘（`classRenderable`，R:20971）
2. `MASTERY_LAYER` —— mastery 特效贴图
3. `LINE_LAYER` —— 基础（未激活）连线，矢量描边
4. `ASCENDANCY_LINE_LAYER` —— 升华内部连线
5. `ALLOCATED_LINE_LAYER` —— 已加点 / 可加点连线（含脉冲预览）
6. `Be`（容器，R:19201）—— 已加点连线的实体宿主（`Be.removeChildren()` 每次重建，R:20873）
7. `Pp`、`kp`（两个空容器，R:20734-20735，预留）
8. `HOVER_LINE_LAYER`（R:20736，**stage 已挂但全 bundle 无 `.attach`，实际未用**；hover 路径改走 midCtx）
9. `NODE_LAYER` —— 节点（命中圈 + 图标 + 边框）
10. `xl`（oracleContainer，R:19205/20738）—— Druid Oracle 特殊容器
11. `TEXT_LAYER` —— 升华 flavour 文本
12. `OVERLAY_LAYER` —— keystone 半径圈（entwined realities）

> 合成/清屏：WebGL 层由 Pixi 管理，无手动 `globalCompositeOperation`；文中出现的 `globalCompositeOperation`（R:14395 等）是 Pixi canvas-fallback 内部管线，非树逻辑。2D 覆盖层清屏用 `clearRect(0,0,w,h)`（R:21182、R:21207）。**hover 路径预览的节点圈**用 2D `destination-out`+`source-over` 双绘做「挖洞后填半透明」发光（见 §3）。

---

## 1. 背景层

- **单张 TilingSprite**（`Hf`，R:20955-20965），纹理 = `background` 图集，铺满整个 extent 世界矩形（`x/y=extent.tl`，`width/height=extent.width()/height()`），`cursor:"grab"`、`interactive:true`（承接拖拽）。**无 alpha 设置（=1.0）**，不是 pot 的逐瓦片 0.5 alpha 手铺。
- 增量：pot canvas.ts 用 `BG_TILE=900` 逐格 `globalAlpha=0.5` 平铺（canvas.ts:225-237）。官网是一张全幅 TilingSprite、全不透明。视觉更实、更暗底。

---

## 2. zoom 体系

R:386-471（`Ul` viewport 类）。

- **离散 5 档**：`zoomLevels = [0.1246, 0.2109, 0.2972, 0.3835, 0.5]`（R:399），初始 index 0（最小 0.1246）。`zoom` 即 stage.scale。
- 滚轮：`wheel` → `-deltaY>0 ? zoomIn() : zoomOut()`（R:21117-21123），一次跳一档、到端点返回 false。**无平滑动画、无缓动**——直接换档 + `recalculateBounds()`。
- `min=0.1246`，`max=0.5`。世界→屏幕：`(worldX - bounds.tl.x)*zoom`（R:422-427）。
- 缩放中心：不是鼠标锚点，而是 `bounds.centerAt(position)`（以当前 viewport 中心为准，R:428-445），并对 extent 做边界钳制（超出则把 position 拉回，R:433-445）。
- 图标/连线尺寸随 stage.scale 整体缩放；**节点图标/边框贴图按图集原生像素尺寸绘制**（sprite 只设 `anchor=0.5` 与 x/y，不设 width/height，R:19024-19047），再由 stage.scale 统一缩放。→ 官网无 pot 式的「每类硬编码世界直径」，世界直径 = 图集帧原生尺寸。**这是与 pot ICON_D/FRAME_D 硬编码表的根本差异**。
- imageZoomLevels：**本 bundle 无 `imageZoomLevels` 常量**；图集无多分辨率 zoom 层切换逻辑（单套贴图 + WebGL mipmap/双线性）。若数据 JSON 里有 imageZoom 字段，本渲染器未用。标注：**未见 imageZoomLevels，需实测数据 JSON 是否含分级图集**。

---

## 3. 连线（矢量描边，非纹理）

所有连线 = Pixi `Graphics`（`Bt`），`setStrokeStyle` + `moveTo/lineTo`（直线）或 `arc(cx,cy,r,a0,a1)`（orbit 弧线）。弧线圆心 = orbit 中心（`orbitX/orbitY` 或 group.position），半径 = `ut.getOrbitRadius(orbit)`（R:19736、R:21048）。角度用 `getOrbitAngle`（R:21163）或 `angleTo`。短弧取向逻辑：两角差 >π 时交换端点保证走短弧（R:19798-19803、R:21141-21146）。

路径几何选取（`drawPathBetweenNodes`，R:19792-19824 / R:21138-21167）：
- edge 有 `orbit` 字段且 `orbit===0` → 直线；否则以 `(orbitX,orbitY)` 为心画弧、半径档 = `orbit+1`。
- 无 orbit：跨组或不同 orbit → 直线；同组同 orbit → 以 group 中心画弧，端点角 `getOrbitAngle - π/2`。

### 3.1 基础（未激活）连线 —— `LINE_LAYER`

R:19687-19757。每条 out 边一个 Graphics：
- 颜色 `rgb(65,65,64)`（近黑灰），**width 10**，直线 `alignment:0.5`、弧线 `alignment:1`。
- unlock-constraint（隐藏/条件路径，如 unseen path）：颜色 `rgb(32,32,75)`（深蓝紫），仅在其约束节点全部已点时 `visible=true`（R:19706-19711、R:19638-19641）。
- 升华内部（asc↔asc）：颜色 `rgb(0,0,0)`（纯黑）（R:19712）。
- Chrome 专属：整条线加 `glowFilter`（GlowFilter：`distance:2, outerStrength:1, innerStrength:1, color:"#846b40"(暗金), knockout:true, quality:0.5`，R:19591-19598、R:19725/19744）。非 Chrome 无辉光。
- 跳过绘制：起点为 classStart、终点为 classStart/ascStart/blighted、任一端 `skipPath()`（multipleChoiceOption 等）（R:19694-19702）。

### 3.2 已加点 / 可加点连线 —— `ALLOCATED_LINE_LAYER`（宿主 `Be`）

R:20872-20930 每次分配变化重建。颜色按「分配类型」取自 `Tt.allocationTypeToColor`（R:20189-20194）：
| 类型 | 颜色 |
|---|---|
| BASE_TREE(0) | `rgba(255,222,136,1)` 金 |
| WEAPON_SET_1(2) | `rgba(252,188,164,1)` 桃粉 |
| WEAPON_SET_2(3) | `rgba(101,127,101,1)` 灰绿 |
| ASCENDANCY_TREE(1) | `rgba(255,255,255,1)` 白 |
两端分配类型不同且都属武器组 → 跳过；一端武器组则取该武器组色（R:20887-20892）。

- **已加点**（两端都 allocated）：`drawStraightLine`（R:21031-21046）直线 **width 5** / `drawCurvedLine`（R:21047-21062）弧 **width 10**，`alignment:1`。双重描边：先按分配色描一遍，**再叠一层 `rgba(50,50,255,0.6)` 蓝紫描边 + `rgba(50,50,255,0.5)` 填充**（R:21040-21042、R:21056-21058）——形成分配色外缘 + 蓝紫内芯的观感。
- **可加点**（邻居 canAllocate 但未点）：颜色改 `rgba(126,81,17,.75)`（暗琥珀），加 `pulse` 动画——`alpha = 1 + sin(t*0.1)*0.4`（R:20904-20927、R:20931-20941），约在 0.6~1.4 间脉冲。
- 升华已点线（`Dp.renderLinesBetweenAllocatedNodes`，R:20600-20650）：`stroke({color: BASE_TREE 金, width:12})`，弧 `alignment:1`；升华组带黑色 GlowFilter（`innerStrength:10, color:"#000"`，R:20584-20590）。

### 3.3 hover 路径预览（用户截图那条「白紫」路径）

`Xp` 类（R:22091-22268），**画在 midCtx（2D 覆盖层）**，不用 HOVER_LINE_LAYER。触发：nodehover → `getShortestPathFromActiveNodes(...)`（R:22546/22554）算最短路 → `_a`(PathHighlightGroup, R:22270) → highlighter。
- 颜色：`fillC=rgba(50,50,255,α)`、`strokeC=rgba(50,50,255,α)`（**蓝紫 50,50,255**，α 受动画调制）（R:22099-22100）。
- **路径连线**：逐段 `drawPathBetweenNodes`，直线/弧 `lineWidth:3`，`strokeStyle=strokeC`（R:22240-22258）。世界坐标先 `worldToScreen` 转屏幕再画。
- **路径节点高亮圈**（R:22194-22219）：半径 `node.getNodeRadius()*zoom`。先用 `rgba(255,255,255,1)` 白色 + `globalCompositeOperation="destination-out"` 填充+描边（**挖空**该圆区域），再 `source-over` 用蓝紫 `fillC/strokeC` 回填 —— 即「先抠洞再填半透明蓝紫」，视觉是发光的紫白圈（=用户说的白紫色）。`lineWidth:2`。
- **点数标注**：路径首节点（`s(r,...,0)`，R:22267）绘数字 `0`（点数计数）：字体 `${50*zoom}pt FontinBold`，颜色 = strokeC(+0.3 alpha)，居中（R:22213-22219）。
- 动画三态（R:22124-22193）：state0 淡入(lerp)、state1 脉冲(flipBetween ping-pong)、state2 淡出(lerp)。
- 屏幕外路径节点：在 topCtx 画 2px 边缘指示点（R:22220-22230）。
- **离开清除**：nodehover(node=undefined) → `_e(x.value).end()` 触发淡出后移除（R:22525-22528）。

> 增量：pot 无 hover 路径预览、无可加点脉冲线、连线用纹理三态贴图（sprites.ts:47-55 + canvas.ts:263-291）。官网连线体系是纯矢量 + 分配类型多色 + 蓝紫叠层 + 脉冲/发光滤镜。

---

## 4. 节点（图标 + 边框 + 命中圈）

节点 renderable `nt`（R:18970-19189），子对象顺序（addChild 即 z）：
1. **命中圈**：Graphics 画 `arc(0,0,getNodeRadius())` 填充 alpha=0（不可见），`cursor:"pointer"`、`eventMode:"static"`（R:18995-19002）。命中半径（世界单位，R:18684-18697）：
   | kind | 半径 |
   |---|---|
   | notable | 70 |
   | keystone | 109 |
   | mastery | 90 |
   | jewel | 70 |
   | classStart | 0（不可点） |
   | ascendancyStart | 40 |
   | 普通/其它 | 51 |
   通用节点 `getNodeRadius()=51`（R:18598）。
2. **图标 sprite**（label `skill`）：`anchor=0.5`，原生尺寸。
3. **边框 sprite**（label `frame`）：`anchor=0.5`，原生尺寸。
4. 升华节点额外 **backing** 贴图（R:19049-19058）。

### 4.1 图标图集键（`getSkillSprite`，R:19093-19107）

- 键 = `<类别><态>:<icon 美术路径>`，类别 ∈ `normal|notable|keystone`；态 = `Active`(已点) / `Inactive`(未点)。例：`notableActive:Art/...png`。
- 已点取 `Skills`(skills.json) 图集、未点取 `SkillsDisabled`(skills-disabled.json，预渲染去饱和暗态)（R:19104）。
- jewel、ascendancyStart 节点返回 undefined（无图标，仅框）（R:19099-19100）。未命中 `console.warn`。
- **与 pot 一致**（sprites.ts 已实现三前缀 + 亮暗双图集）。差异：pot 有 tree-icons 逐图回退 + 灰度滤镜（canvas.ts:313-332），官网无回退（缺键即 warn，改画黄色占位圆 R:19030-19036）。

### 4.2 边框键（`getFrameSprite`，R:19116-19185）

态后缀：已点 `Allocated`、可点 `CanAllocate`、否则 `Unallocated`。类别：
- keystone → `frame:KeystoneFrame{态}`
- notable → `frame:NotableFrame{态}`；blighted → `frame:BlightedNotableFrame{态}`
- 升华 startNode → `frame:AscendancyStartNode`（无态）
- 升华普通/大 → `frame:AscendancyFrame{Notable|Normal}{Allocated|Unallocated}`（**升华框只有两态**，无 CanAllocate）
- Druid Oracle（`unlockConstraint.ascendancy==="Druid1"`）→ `frame:OracleFrame{''|Notable|Keystone}{态}`
- jewel → `frame:JewelFrame{态}`
- 普通节点 → 已点 `frame:PSSkillFrameActive`、可点 `frame:PSSkillFrameHighlighted`、否则 `frame:PSSkillFrame`（无态即空后缀）
- 升华 backing（R:19108-19114）：`frame:AscendancyFrame{Notable|Normal}Backing`，画在框下。

> 增量：pot frames.ts 已覆盖 keystone/notable/jewel/normal/ascNormal/ascNotable 三态，但**缺** `BlightedNotableFrame*`、`OracleFrame*`、`AscendancyStartNode`、`AscendancyFrame*Backing`。官网升华框只两态（无 CanAllocate），pot 硬编码了三态键（frames.ts:41-50）——升华节点会取到不存在的 CanAllocate 帧。

### 4.3 hover / 点击态

- **hover 高亮**：官网**不换边框帧、不加发光**——hover 只触发 `nodehover` 事件（→ tooltip + 路径预览），节点本体不变（R:19008-19020）。光标 = 命中圈的 `pointer`。
- **点击**：`click` → dispatch `nodeclick`（R:19066-19078）→ allocationManager 加/减点 → `rerender()`（换 skill+frame 贴图，R:19080-19089）。**无点击动画/涟漪**——即时换帧。
- **可加点态**由边框帧（Highlighted/CanAllocate）体现，非独立发光。

---

## 5. 群组底图

- **官网仅在树心画一套 MainCircle 底盘**（`Rt`=ClassRenderable，R:19886-19944，挂 BASE_LAYER）：
  - `startNode:MainCircle`（`group-background` 图集）—— 基础底盘，`anchor=0.5`，位于 (0,0)，永远绘制（R:19918-19923）。
  - `startNode:MainCircleActive` —— 高亮层，`anchor=0.5` 于 (0,0)，`rotation` 按当前职业角度旋转（R:19909-19916、R:19933-19938）。旋转角 `GetClassHighlightAngle`（R:19978-19998，单位度）：Witch/Sorceress 0、Shadow/Monk 60、Ranger/Huntress 120、Duelist/Mercenary 180、Marauder/Warrior 240、Templar/Druid 300。即高亮扇区指向所选职业起点。
- **无 per-group 小圈底图**：`he`(节点组, R:19583) 不绘制任何 group 背景 sprite；`group-background` 图集经确认只被引用 `MainCircle` / `MainCircleActive` 两帧。→ **官网没有 PoE1 式每簇 orbit 底圈**。
- 增量：pot canvas.ts 用 `GROUP_BG_D=3800` 画 MainCircle/MainCircleActive 单圈（canvas.ts:239-251），方向与官网一致；但 pot 是静态取首个存在帧，未做按职业 `rotation` 旋转 MainCircleActive。补：应把 Active 层按职业角旋转。

---

## 6. 职业与升华图像

### 6.1 中心职业立绘（用户说的「中间职业图像」）

R:19901-19943。`classArt` sprite（`anchor=0.5`，(0,0)）：
- 纹理 = `LoadClassArtTexture(class, ascendancyIndex)`（R:19974-19977）= `background-<class>` 图集里 `class<Class>:Class<ascendancyIndex>` 帧。**只画当前所选职业的立绘**（passiveAllocation `changed` 时刷新，R:19927-19932），不是全 12 职业都画。
- `ascendancyIndex` 决定用哪张（0=未选升华的基础立绘；选了升华用对应帧）。
- 职业枚举 `B`（R:19835-19849）：0 Marauder…11 Druid，各对应 `background-<slug>` 图集（R:19946-19972）。
- z 序：classArt(底) → classHighlight(MainCircleActive) → MainCircle(顶)，都在 BASE_LAYER。

### 6.2 升华子树

- 升华节点组 `Dp`（R:20576-20651）单独构建，`addAscendancyNodeGroups(ascId)`（R:20063-20075）：按当前升华 id 过滤 group，整体平移 `calculateAscendancyOffset`（=负的「升华起点世界坐标 + ascendancyObject.offsetX/Y」，R:21087-21099）——即把升华子树搬到固定牌匾区显示。
- 切换职业/升华时销毁旧升华组重建（R:21063-21065）；`handleAscendancyLoad`（R:20993-21030）处理 override 节点、flavour 文本、清空旧升华分配。
- 升华 flavour 文本（R:20749-20777）：Pixi Text，`fontFamily:"Cinzel"`、`fontSize:50`、`fill=e.flavourTextColour`（数据给色）、`align:center`、`wordWrapWidth=flavourTextRect.width`，`anchor=0.5`，位置 `(flavourTextRect.x, flavourTextRect.y*2)`，挂 TEXT_LAYER。
- 升华「牌匾/底图」：未见独立牌匾贴图键——升华显隐靠节点组的平移显示 + 各节点自己的 `AscendancyFrame*` 框 + backing。选中 vs 未选：仅体现在 `Allocated/Unallocated` 框帧与连线（黑色未点 / 白色已点）。
- 升华起点节点 `frame:AscendancyStartNode`（固定帧）。

---

## 7. 节点 tooltip（SkillPopup 组件 `Kr`）——重点

组件在 T:（`chunk.D-1j45JQ163O.js`），Vue 组件 `SkillPopup`（`__name`，T 内 `W`），props `{ skill }`。经 renderer R:22537 `s.add(event.target, () => pi(Kr,{skill}))` 挂到 hover 目标。数据模型 `hs`(Skill 类，T:24-88)：字段 hash/icon/skillDescription(=stats)/displayName(=name)/flavourText/reminderText/grantedSkill/recipe/type/keystonesInRadius…；`type` ∈ `keystone|jewel|ascendancy|notable|normal|oracle`（oracle = Druid1 约束）（T:49-63）。

### 7.1 DOM 结构（T:112-259）

```
div.skill-popup.skill-popup--poe2-<type>            (root, ref=root)
├─ div.skill-popup__header            (仅 displayName 存在时)
│  ├─ div.skill-popup__header-line  innerHTML=格式化后的名称
│  └─ div.skill-popup__recipe        (仅 recipe 有值)
│     └─ span.skill-popup__recipe-component--<Comp> title=<Comp>   (蒸馏配方图标, ×N)
└─ div.skill-popup__content
   └─ <default slot 或以下默认内容>
      ├─ div.skill-popup__mod--explicit  (每条 stat 一个; 有 keyword 事件捕获)
      │   └─ span.lc  innerHTML=格式化后的 stat 行
      ├─ … (逐条 stat)
      └─ div.skill-popup__flavour-text   (仅 flavourText 有值)
          └─ span.lc  innerHTML=格式化 flavour
```
- `default slot`：点击「通用属性节点」时被 `Zp`（属性 Str/Int/Dex 选择器）填充（R:22480-22501），替代 stat 列表。
- 名称/stat/flavour 都经 `keywords` 格式化器 `k`（`_(x.keywords)`, T:99）把 `<...>` 标记转成 `.markup__*` span，用 `innerHTML` 注入（故含 XSS 前提是可信数据）。

### 7.2 CSS（CSS-pop 全文）

- `.skill-popup`：`--colour-default:#7f7f7f`；`background:#000000bf`（≈75% 黑）；`color:var(--colour-default)`；`font-family:var(--font-styled)`；`font-size-adjust:.54`；`width:min-content`；`min-width:min(400px,100vw)`；`text-align:left`；窄屏(≤820px) `max-width:95vw`。
- `.skill-popup__content`：`padding:1em .3em`；空内容时 padding 0。
- `.skill-popup__mod--explicit`：**`color:#88f`（≈#8888ff 蓝紫，词缀行主色）**；`.lc` 子 `white-space:pre-line`、`max-width:min(820px,90vw)`。
- `.skill-popup__flavour-text`：`font-style:italic`；`color:#af6025`（棕橙）。
- `.skill-popup__desc-text`：italic。
- `.skill-popup__header`：`padding:0 30px`；`color:#f9e6ca`（奶金）；`text-align:center`；`white-space:nowrap`；背景 = 三段式牌匾（left `top left no-repeat` + right `top right no-repeat` + middle `top center repeat-x`），按 type 不同素材（见 §11）。
- `.skill-popup__header-line`：`font-size:22.8px`；`line-height:2em`；`height:54px`；首行 `padding-top:5px`、末行 `padding-bottom:5px`（多行名称竖排在牌匾内）。
- `.skill-popup .lc`：`display:inline-block`；`padding:0 10px`；`text-underline-offset:2px`。
- `.skill-popup .markup__underline`：`text-decoration:underline`；`cursor:pointer`；`pointer-events:all`（关键词可点/悬浮）。
- `.skill-popup__recipe`：inline-block，`margin-left:2rem`，`line-height:2em`。
- `.skill-popup__recipe-component`：`32×32`，`background:center/contain no-repeat`；具体图见 §11（蒸馏液素材）。
- markup 关键词色（build 描述用，参考）：red `red`、orange `#ff7f00`、yellow `#ff0`、green `#0f0`、blue `#00f`、violet `#9400d3`、gold `#efbf04`、unique `#af6025`、bronze `#ce8946`、white `#fff`、grey `gray`（`css/chunk.iIP9UI3nc0Yl.css`）。

### 7.3 出现 / 跟随 / pin / 关闭 / 嵌套（T:90-140、R:22522-22560）

- **出现**：`nodehover(node)` → 若与当前不同则 `s.dismiss` 旧 popup 后 `s.add(S.target, renderFn)`（R:22532-22539）。锚定到事件目标（节点命中圈/canvas）。
- **不跟随鼠标**：popup 由 popup service 定位（floating-ui 风格），锚在节点、非跟随光标。默认无 placement 参数（走 service 默认）。
- **关闭**：`nodehover(undefined)`（mouseleave）→ 无 pin 时 dismiss；若已被点击 pin 的属性 popup（`p.value`）则保留。
- **嵌套关键词提示**（T:104-137）：stat/名称里的 `.markup__underline` 关键词，`mouseenter`/`click` capture → 若节点有 `grantedSkill` → `c.add(target, <B 组件: {model:grantedSkill, realm:POE2}>, isClick, placement)`，配置 `placement:"top"`、offset `mainAxis:7`、fallback `["right","left","bottom"]`（floating-ui `offset`+`flip`）。**点击则 `c.pin` 固定**该嵌套 tooltip；`mouseleave` 关键词则 dismiss（非 pin 时）。组件卸载(`onUnmounted`)清理。
- **属性节点点击 popup**（R:22472-22508）：通用属性节点点击 → `s.add` 一个 SkillPopup，default slot = `Zp` 属性选择器，选择后 `overrideNode` + 加点。

> 增量：pot 的 poe-tooltip 是 100% 游戏内还原族；官网 web tooltip 更简：黑底 75% + 三段牌匾头 + 蓝紫(#88f)词缀 + 棕橙斜体 flavour，无游戏内的稀有度描边/大图区。可作为「web 版」轻量 tooltip 皮肤参考，牌匾素材 URL 见 §11。

---

## 8. mastery 特效

R:19645-19686。
- 键：`masteryEffectActive:<node.activeEffectImage>`（`mastery-effect-active` 图集，R:19651）。
- 尺寸：取贴图原生宽高 **×1.35**（R:19654-19655），`anchor` 手动居中（`x=s.x-w/2, y=s.y-h/2`）。挂 MASTERY_LAYER。
- 叠加条件：所在 group 内任一 mastery/keystone/notable 已点 → `alpha=1` + `setAllocated()`（加亮滤镜）；否则 `alpha=0.2` + `setUnallocated()`（R:19658-19669）。分配变化时 `recalculateMasteryAlpha` 刷新（R:19674-19686）。
- 加亮滤镜 `Vr.allocatedFilter`（ColorMatrix，R:19207-19209）：矩阵给 RGB 各 +0.25 偏移（提亮）。未点则 `alpha=0.2` 无滤镜（R:19218-19220）。
- 增量：pot 加载了 mastery-effect-active（README 提及）但 canvas.ts 未见绘制 mastery 特效——需补：mastery 图标下叠该特效贴图，原生尺寸 ×1.35，按组分配态调 alpha(1/0.2) + 提亮。

---

## 9. jewel / jewel-radius

- `jewel-radius` 图集经确认在本渲染器**只用一帧** `jewelRadius:DruidOracleAscendancy3`（R:20849），用于 keystone 半径圈：`rerenderRadiiCircleOnNode`（R:20836-20867）——仅当已点 entwined realities（`hasAllocatedEntwinedRealities`）且节点已点时，在该节点上放 1370×1370 贴图 + Graphics，`scale.set(2.2)`（≈3014px 世界），`pivot` 居中，持续旋转（`rotate`：`rotation -= 0.001*dt`，R:20942-20947），挂 OVERLAY_LAYER。
- **普通珠宝无半径圈**：jewel 节点自身无图标（getSkillSprite 返回 undefined），仅 `frame:JewelFrame{态}` 边框（R:19169-19178）；socket 半径预览未在本渲染器绘制。
- 增量：pot 有 jewel 帧类（frames.ts:30-34, FRAME_D 108），一致；jewel-radius 官网仅 Druid Oracle 特殊用途，pot 可不实现常规珠宝半径圈（官网也没有）。

---

## 10. 交互杂项

- **加点/取消视觉反馈**：即时换 skill+frame 帧（R:19080-19089），**无动画/涟漪**；可加点邻线脉冲(§3.2)与 hover 路径预览(§3.3)是仅有的动效。
- **搜索命中官方画法**（`Up` 类，R:21238-21406，画在 midCtx）：每个命中节点画填充+描边圆，半径 `getNodeRadius()*zoom`，`lineWidth=min(2, zoomIndex+1)`。**金黄脉冲**：fill 在 `rgba(255,213,47,0.3)↔0.6`、stroke 在 `rgba(255,213,47,0.4)↔0.7` 之间 flip 振荡（speed 1000ms），淡入 50ms、淡出 100ms（R:21252-21273）。屏外命中在 topCtx 画 2px 点。→ **官方搜索圈是金黄(#FFD52F)脉冲实心圆，不是 pot 的静态 `#ffdd88` 描边圈**（canvas.ts:351-367）——增量：改脉冲金圆、半径贴 getNodeRadius。
- **F 全屏**：keydown `keyCode===70`(F) → `P()` 全屏切换（R:22408-22411）。
- **拖拽**：`mousedown`(非右键)→beginMove、`mousemove`→updateMove(直接跟手，`position += Δ/zoom`)、`mouseup`/`mouseout`→endMove（R:21104-21116）。**无惯性/动量**、无双击行为。右键(button 2)不拖。
- **URL hash / build 编码**（`AAAABwoAAAA=` 类）——权威格式：
  - 编码 `Fp`（R:20103-20121）：大端字节流 → `btoa` → base64url（`+→-`, `/→_`）。放在 URL path 末段（router `game.passive-skill-tree` 的 `:id`，R:22512-22519）。
  - 字节布局（当前版本 `wl=7`，R:20097、R:20106-20119）：
    1. `int32` 版本 = 7
    2. `int8` 职业(class, B 枚举 0-11)
    3. `int8` 升华 index
    4. `int16` 节点数
    5. 每节点：`int16` nodeHash、`int16` flags；`flags&1`(IS_WEAPON_SET) → `int8` allocationType；`flags&2`(IS_OVERRIDE) → `int16` override（R:20512-20519）。
  - 解码 `loadEncodedCharacterData`（R:20472-20524）：`atob(decodeURIComponent(replace -→+,_→/))`；大端 `bytesToInt`（R:20156-20159）。版本 0-3 报「旧树」拒绝；4/5/6 为旧布局兼容（R:20493-20508）。
  - 示例 `AAAABwoAAAA=` 解：`00 00 00 07`(版本7) `0A`(class=10 Monk) `00`(升华0) `00 00`(节点数0) → Monk、无升华、空树。**与本 bundle 格式吻合**。
  - flags 枚举 `wr`：IS_WEAPON_SET=1、IS_OVERRIDE=2（R:20098-20101）。allocationType 枚举 `z`：BASE_TREE=0/ASCENDANCY_TREE=1/WEAPON_SET_1=2/WEAPON_SET_2=3（R:18722-18727）。
- **orbit 几何**（R:479-673，供做装/坐标对齐）：`skillsPerOrbit=[1,6,16,16,40,72,72]`、`skillsPerOrbit2=[1,12,24,24,72,72,72,24,72,144]`、`orbitRadii=[0,82,162,335,493,662,846,248,1086,1326]`。节点坐标 `getNodePosition`（R:668-673）：`n = group.pos; n.x -= r*sin(-θ); n.y -= r*cos(-θ)`。`getOrbitAngle` 对 12/16 等分有专用角表（R:约540-662）。**pot geom.ts 应核对此表**。

---

## 11. 素材清单增量（官网用到、pot resources/fx-assets 可能缺）

图集基址由页面数据 JSON 的 `assets`/`data.assets` 提供（`context.assets[name]`，R:20953），非硬编码（README 记为 `web.poecdn.com/image/passive-skill/poe2/*.json`）。加载的图集（R:18977-18981、19588-19589、19898）：`skills`、`skills-disabled`、`frame`、`line`(**实际未用**)、`jewel-radius`、`mastery-effect-active`、`group-background`、`background`、`background-<class>`(×12)。

**tooltip / hover 相关 PNG（带签名 key，匿名可下，来自 CSS-pop）：**
- 头牌（三段，left/right/middle 各一张）：
  - keystone `/protected/image/skill/popup/poe2-header-double-keystone-{left,right,middle}.png?v=1776741204881&key=…`（left `TvHUPUgIIqg2pewOCA0oNA`、right `DyjgJ6CTILDCu2mOs9jMfA`、middle `dDpq39JD3Bd6QTizGZpBfA`）
  - notable `poe2-header-double-notable-{left,right,middle}.png?v=1779400427029&key=…`（`EeSZOG33YmRk_GnaMPK58g`/`Nm2xlY5fHRR7WxjOWgmDYQ`/`tUk_6ko9QxVcd84kiASBRQ`）
  - normal `poe2-header-normal-{left,right,middle}.png?v=1776818492493&key=…`（`_9Oq7nczxfCebP2y8gkaFQ`/`U8QtJNTTrB0TSruMBzYCmA`/`ublp880riWzlsbn2kj5vEw`）
  - jewel `header-double-jewel-{left,right,middle}.png?v=1709582916256&key=…`（`OoRHGFZ7_00ROnWCeQmcBQ`/`LsfCnJlxXwSMeC-idUWXQg`/`kFRrt6K1Cexz3q1r_XXXGQ`）
  - ascendancy `header-double-ascendancy-{left,right,middle}.png?v=1709582916256&key=…`（`L4eLw_IZNqTiGOXxpjpGkQ`/`TRMGuaepl_BS8VrZ8ROEGA`/`-_h-9bbRmyEzxT8mcgBf6w`）
  - oracle `poe2-header-double-oracle-{left,right,middle}.png?v=1776741204881&key=…`（`eNWM-jO0kG4_FL-g1DrFog`/`8RCegYHr7MGCCqZSJz-sxw`/`T4ql7C6qR96tp7E5FfYj8Q`）
- 蒸馏配方图标（`.skill-popup__recipe-component--*`，`/protected/image/skill/popup/component/distilled/*.png?v=1779333905666&key=…`）：diluted-liquid-{ire,guilt,greed}、liquid-{paranoia,envy,disgust,despair}、concentrated-liquid-{fear,suffering,isolation}、potent-liquid-{melancholy,ferocity,contempt}（各自 key 见 CSS-pop 原文）。
- 通用 tooltip 底：`.poe-tooltip{background:#000000b3; font:var(--font-styled) 15px; color:#fff}`（`css/chunk.DZNcxfP11xuu.css`）。

> 签名 `key` 随 `v=` 版本变，重抓时应重扫 CSS（同 README `protected-urls.txt` 策略）。图集本体（skills/frame/group-background/background-*/mastery-effect-active/jewel-radius）URL 在运行时数据 JSON 里，需从 `/game/passive-skill-tree` 页面的 tree data 网络响应实测抓取（本地 dist 无该 JSON）。

---

## 未确定项（需实测）

1. **图集 JSON 的实际 CDN URL 与是否含多分辨率 zoom 层**：`context.assets` 动态注入，本地 dist 无数据 JSON。建议：匿名访问 `/game/passive-skill-tree`，抓 XHR/网络响应里的 tree data，读 `assets`/`imageZoom` 字段。本 bundle 无 `imageZoomLevels`，倾向单套图集。
2. **节点图标/边框原生像素尺寸**：官网按图集帧原生尺寸绘制，需从 skills.json/frame.json 的 frame 矩形读每帧 w/h（pot 已有这些 JSON 应可直接对照；本任务未读 JSON）。建议：对照 pot 现有 tree-sprites/*.json 的 frame 尺寸校准（替换 ICON_D/FRAME_D 硬编码）。
3. **已加点连线蓝紫叠层的实际观感**：R:21040-21042 在分配色上再叠 `rgba(50,50,255,.6)` 描边，逻辑清晰但视觉需截图核对是否真呈蓝紫芯（可能被 WebGL 混合弱化）。建议：官网点几个节点截图取色。
4. **popup service 定位默认值**：SkillPopup 顶层 `s.add` 未传 placement，走 service 默认（floating-ui），具体默认 placement/offset 在 popup service chunk 里，未追。建议：需要精确定位时再逆向 popup service（`c`=usePopup）chunk。
5. **`Zp` 属性选择器 / `B` 关键词组件 DOM**：在其它 chunk，未展开（本任务聚焦树渲染与节点 tooltip）。
