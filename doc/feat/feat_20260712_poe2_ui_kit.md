# feat 20260712 · 官网 UI 控件套件 + 树页右栏官方化

作者：wangjie

> **范围修订（同日）**：全应用换肤（`.btn`/`.input`/select 基类反皮）经用户实测**否决已回滚**，
> poe2-ui 套件仅在树页右栏使用；其他视图欲引入须先实拍评审。
>
> **后续（本文档历史留存）**：天赋树/异界树渲染功能其后已整体删除，本文档中涉及树页右栏
> 官方化、`classFilter` 职业下拉、树视图实拍的部分均已随之失效；poe2-ui 套件当前全仓无页面
> 引用，仅保留素材与 `poe2-ui.css` 备后续游戏还原区复用（详见 `doc/standards/ui-design.md` §7.1）。

## 目标

app 整体 UI 更贴近 PoE2 游戏原味。照搬官网 pathofexile2.com skilltree 面板的按钮/下拉/输入框/
面板装饰控件（配色与 tokens.css 逐值重合、字体 Cinzel/Fontin 均已内置），两个树视图右栏官方化。

## 素材来源与管线

- 事实源：`doc/research/poe2-skilltree-ui/`（README + rules-*.css + protected-urls.txt，2026-07-12
  实测采集）。素材为 CSS chunk 中出现的带签名 `protected/image` URL，主机 `https://web.poecdn.com`，
  匿名可下载；`key=` 签名换版会失效，届时按 README「重扫方法」重新扫 CSS 取新 key。
- 新脚本 `pipeline/fetch-ui-assets/`（`assets.mjs` 清单 + 纯函数 `landingName`；`index.mjs` 抓取器，
  自带磁盘缓存 cache/，webp 魔数校验）。下载 15 个素材入 `resources/fx-assets/ui-kit/` + `manifest.json`
  （`name→{file,source}`，非游戏内容数据允许 JSON）。命令 `npm run pipeline:ui-assets`（一次性，不入常规管线）。
- **目录隔离决策**：tooltip 的 `fx-assets/ui/` 由 `build-fx-skills` 管理并会 prune 非清单文件、且写自己的
  `manifest.json`——与本套件同放会互相清除/覆盖。故本套件用 `ui-kit/` 子目录，并在 `src/main/icons/index.ts`
  的 `ASSET_DIRS` 白名单新增 `ui-kit`（pot-icon 协议只放行一级子目录）。

### 素材清单（15 个，172.7 KB）

general-button{,-hover,-active}、select-bg、select-box-selected、select-box-trim、
input-bg{,-focus}、panel-top、panel-bottom、ascendancy-panel、
controls-background-bottom-2x、controls-decoration-top-2x、controls-decoration-bottom-2x、title-bar。

## 实现

- **`src/renderer/src/styles/poe2-ui.css`**（bootstrap 全局引入）：`.poe2-btn` / `.poe2-select` /
  `.poe2-input`。素材经 `url('pot-icon://r/ui-kit/...')` 字面量。官方按钮字体 Optimus Princeps Semibold
  pot 无内置 → 拍板用 Cinzel（`--font-display`）近似。
- **树页右栏**（`PassiveTreeView.tsx` / `AtlasTreeView.tsx` + `tree.css` `.tree-controls`）：点数头官方化
  （标签 Cinzel 次金、数值 1.5rem 右对齐大字），职业/升华下拉换 `.poe2-select`，搜索换 select-bg 皮，
  重置换 `.poe2-btn`，面板加 controls-decoration-top 花纹 + controls-background-bottom 底纹。
- **职业下拉修正**（`components/tree/classFilter.ts`）：只列 8 个真 PoE2 职业（`spriteAssets['background-<slug>']`
  存在判定），排除 4 个 PoE1 遗留占位（Marauder/Duelist/Shadow/Templar），value 保留原 classIndex，默认 Monk。
- **全应用换肤（已回滚）**：曾把 `market.css` `.btn`/`.input` 与 `tokens.css` select 换官网皮，
  用户实测否决（密集表单场景观感差），已手工恢复原细金线样式；poe2-ui 套件仅树页右栏保留。

## 验收

- typecheck / npm test（839 通过，2 real 网络豁免）/ check:data 全过。
- 新单测：`test/pipeline/ui-assets.test.ts`（landingName + 清单，8 例）、
  `test/renderer/components/tree-classfilter.test.ts`（8 职业过滤/默认 Monk，6 例）。
- 实拍 market / fx 及（当时尚存的）两个树视图，按钮/下拉/输入框换肤生效，无布局爆裂。
