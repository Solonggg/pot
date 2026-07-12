# 官网天赋树页面研究事实（2026-07-12 采集）

来源：pathofexile2.com `/game/passive-skill-tree`（匿名可访问；`/passive-skill-tree` 会跳登录，`/game/` 前缀路由才是真实页面）。本目录内 `rules-*.css` 为官网公开 CSS chunk 中与 skilltree 面板/按钮/下拉/输入框相关规则的原样摘录，`protected-urls.txt` 为 CSS 中出现的全部 `protected/image` 带签名素材 URL（574 条，匿名可下载；`v=` 版本参数与 `key=` 签名成对出现，key 疑似长期稳定但换版会变，重抓时应重新扫 CSS）。

## 渲染架构（树画布）

- 树本体 = **3 层堆叠 canvas**（1056×681@观察时视口），非 SVG/DOM；右侧控制面板为 DOM+CSS。
- 官方渲染器实际加载的图集（web.poecdn.com/image/passive-skill/poe2/*.json）：
  `background`、`line`、`mastery-effect-active`、`group-background`、`skills`、`skills-disabled`、`frame`、`jewel-radius`、`background-monk`（按所选职业加载对应 background-{class}）。
- 关键差异（相对 pot 当前 TreeGraph）：
  1. 节点图标取自 `skills.json` 图集；**未加点节点用 `skills-disabled.json`（预渲染去饱和暗态）**，非运行时滤镜。
  2. 连线使用 `line.json` 纹理（LineConnector 系列 + PSLineDeco 装饰），非纯色描边。
  3. 群组背景 `group-background.json` 按 group.background 绘制。
  4. 职业起点绘制 `background-{class}` 大图。
  5. mastery 激活时叠 `mastery-effect-active`。

## 右侧控制面板（DOM）结构与规格

结构：`.skilltree-controls`（absolute 右上，宽 454px，含 :before/:after 上下装饰花纹）
→ `__top`（panel-top.webp 396×72，天赋点数头）
→ `__weapon-set` ×2（weapon-set-normal/active.webp 332×57.6，I/II 字母图 + 按钮 36×36）
→ `__ascendancy`（ascendancy-panel.webp 337.5×60.3）
→ `__dropdown-container`（黑底，宽 332.1px：职业下拉 + 升华下拉 + 搜索框，均高 3rem，背景 dropdown/select-bg.webp contain）
→ `__buttons`（controls-background-bottom 408.6×123.3，含 Reset Tree / Fullscreen 两钮）
→ `__collapse`（40×40 圆形收起钮 collapse/expand + hover 态）。

### 关键控件规格（可直接照抄）

- **通用按钮 `.poe2-button-general`**：border-image-source `poe2/common/buttons/general-button.webp`，slice `6 12 fill`，width `6px 12px`，outset `4px 8px 5px`；min-height 2.25rem，padding 0 1.5rem，margin 4px 8px 5px；文字色 `#ffe08a`；hover 换 `general-button-hover.webp` 且文字 `#f1e4c2`；active 换 `general-button-active.webp` 且文字 `#6f604a`；disabled `filter:grayscale(60%)`。文字 `__text`：1.25rem，Optimus Princeps Semibold（pot 无此字体，用 Cinzel 近似）。另有 gold-button / ornate-button / sidebar-button 系列素材（见 protected-urls）。
- **下拉 `.poe-select`（skilltree 皮肤）**：背景 `armoury/skilltree/dropdown/select-bg.webp` contain no-repeat，高 3rem，透明底，无边框；浮动 label FontinSmallCaps 16px `#9d9d9d`（有值时 translateY(-.3em) scale(.8)）；选中值 Cinzel 16px `#dcdcdc`；菜单 `#000` 底 + 1px `#6f604a` 边框；选项 Cinzel `#6f604a`、`linear-gradient(to right,transparent,rgba(0,0,0,.4))` 底、12 重黑 text-shadow；选项 hover/active：文字 `#ffe08a`、上下 2px `#ffe08a` 边、背景 `poe2/common/select-box-selected.webp` cover + 左侧 34×56 `select-box-trim.webp` 花饰（:before translate(-100%)）。
- **输入框 `.poe-input--theme-poe2`**：border-image `poe2/common/input-bg.webp` slice `8 14 fill` width `8px 14px` outset 4px，文字 `#b9ad85`，label `#ffe08a`，focus 换 `input-bg-focus.webp`。skilltree 内搜索框同下拉皮肤（select-bg.webp）。
- **点数头字色**：标签 Cinzel 1rem `#b9ad85`，数值 1.5rem `#f1e4c2`。weapon-set 文字 `#b9ad85`，激活 `#ecd68e`，容器首个 span `#fff`。

## 与 pot tokens.css 的映射

官方色与 pot 现有 token 高度重合：`#ffe08a`=--gold-bright、`#f1e4c2`=--fg、`#b9ad85`=--fg-2/--gold-glow、`#6f604a`≈--gold-dim 系。字体 Cinzel/FontinRegular/FontinSmallCaps pot 均已内置。九宫格 border-image 技术天然支持任意缩放，符合"允许适当缩放"的要求。
