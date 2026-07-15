# PoE2 Tooltip 100% 还原：调研与设计定稿

日期：2026-07-11　作者：wangjie
范围：技能宝石 / 通货 / 装备（普通、魔法、稀有、传奇）的悬浮详情样式，全量对齐游戏内观感。

---

## 1. 调研结论

### 1.1 三个参照系与各自职责（实证核验过）

| 来源 | 性质 | 用途 |
|---|---|---|
| 官网 `pathofexile2.com`（如 /ancients 页） | 物品展示为**官方像素级渲染 PNG**（`web.poecdn.com/protected/image/poe2/announcements/.../items/*.png`，带 key 的受保护地址），页面本身无 HTML tooltip 样式（已用真实浏览器核验：popup 相关 CSS 规则数为 0） | **视觉校准基准**：像素级对照头框、字号、行距、颜色；不能做运行时资产（key 会过期） |
| 交易网站 `pathofexile.com/trade2` | 官方 HTML/CSS 版装备 tooltip（popup 样式在登录后懒加载 chunk 内） | **装备样式参照**（按项目约定：仅装备样式与交易功能可查此站）；实现期登录后从 live DOM 提取计算样式做二次校准 |
| poe2db `cdn.poe2db.tw` | 再托管**游戏原版 UI 资产**（`Art/2DArt/UIImages/InGame/ItemsHeader*` 等，webp 格式）+ 成熟还原规则 | **运行时资产来源**：素材可下载入库（与既有 fx-assets 管线一致，防盗链加 Referer 已验证可行） |

关键判断：poe2db 的头框/分隔线切片**就是游戏客户端里的原图**（路径即客户端内部路径 `Art/2DArt/UIImages/InGame/...`），用它等价于用官方资产；官网 PNG 用来仲裁最终像素效果。

### 1.2 资产事实清单（cdn.poe2db.tw 相对路径，全部已确认存在）

头框三段切片（左/中/右，中段横向平铺；原图高 107px，游戏内按 54px 高显示，即 2x 资产）：

```
/image/Art/2DArt/UIImages/InGame/ItemsHeader{White,Magic,Rare,Unique,Gem,Currency,Quest,Foil}{Left,Middle,Right}.webp
/image/Art/2DArt/UIImages/InGame/ItemsHeader{Rare,Unique}SingleLine{Left,Middle,Right}.webp   ← 单行变体
/image/Art/2DArt/UIImages/InGame/RunicItemsHeaderRare{Left,Middle,Right}.webp                 ← 符文装变体
/image/item/popup2/header-{normal,currency,quest,keystone}-{left,middle,right}.webp           ← poe2 处理版
/image/item/popup2/header-double-{unique,runic-unique}-{left,middle,right}.webp
```

分隔线（原图 362×12，显示高约 8px，`center no-repeat`，不平铺）：

```
/image/item/popup/seperator-{normal,gem,currency,unique}.webp    （注意官方拼写就是 seperator）
```

宝石 smart hover 专属：

```
/image/art/textures/interface/2d/2dart/uiimages/ingame/smarthover/gemhovertitle.webp      ← 标题条，高 54px
/image/art/.../smarthover/gemhoverimage/gemhoverimage<skill>.webp                          ← 右上艺术图（已入库 95 张）
```

角饰/特殊标记：`/image/item/popup2/desecrated-symbol.webp`、`/image/item/popup2/mod-decorator-abyss.webp`。

预估新增素材 ~45 张，体积 < 1MB。

### 1.3 颜色规范（游戏标准色，tooltip 组件域内使用，与全局金色纪律隔离——先例：GemTooltip）

| 语义 | 色值 | 用处 |
|---|---|---|
| normal | `#c8c8c8`（popup 内物品名 `#d6d6d6`） | 普通装名、白字 |
| magic / augmented | `#8888ff` | 魔法装名、蓝词缀、被强化数值 |
| rare | `#ffff77` | 稀有装名 |
| unique | `#af6025` | 传奇装名、flavour 文本 |
| gem | `#1ba29b` | 宝石名、宝石描述区标签 |
| currency | `#aa9e82` | 通货名 |
| crafted / rune | `#b4b4ff` | 工艺/符文词缀 |
| corrupted | `#d20000` | 已腐化标记 |
| fractured | `#a29162` | 分裂词缀 |
| default | `#7f7f7f` | 属性行基色 |
| 数值 | `#ffffff` | property 内 hl 段 |
| gem property（poe2 特有） | `#6e9a97` | 宝石 tooltip 属性行（青灰，左对齐） |
| gem desc（poe2 特有） | `#baad85` | 宝石描述（斜体 + 1px 黑描边） |

### 1.4 字体事实

- 游戏内 tooltip 的**名称行与词缀行 = Fontin SmallCaps**（官方 web 版用 `fontin-smallcaps-webfont.woff`）；
- 宝石描述段 = Fontin Regular 斜体；
- Fontin 系 exljbris 免费授权（项目已内嵌 Regular/Bold/Italic），补 **Fontin-SmallCaps.ttf** 即可；CJK 回退沿用 Noto Serif SC（游戏简中同为宋体系衬线）。

### 1.5 几何与对齐规范（2026-07-11 官网 live DOM + 官方样式块实证修订，见 `doc/research/evidence/tooltip/official-item-popup-facts.json`）

- 容器：背景 `rgba(0,0,0,0.95)`（官网实测）；宽度自适应内容（官网展示页 ~618px），本项目取 440px 基准；
- 头框：**单行 34px / 双行 54px**；单行 padding 0 30px、双行 padding 0 45px；名字行 19px / line-height 22px（单行头 line-height 24px）；双行首行 padding-top 5px、末行 padding-bottom 5px；双行头两端切片显示宽 46px（`top left/46px auto`）；**头部文字居中**；
- **对齐总则（定案）**：装备/通货 tooltip 头部与全部内容行**居中**（官网 `.item-popup__property` 计算值 text-align:center，FontinSmallCaps 16px `#7f7f7f`）；宝石 tooltip：property/requirements/标签行**左对齐**（`#6e9a97`），desc/词缀/品质区/hint **居中**（游戏内 smart hover 与 poe2db 规则一致）；
- 分隔线：装备/通货用 `seperator-*` 系（高 8px、margin 1px 0、居中不平铺）；**宝石用官方专属 `popup2/gem-background/divider-{small,big}`**（small 高 8px 常规、big 用于大区块分隔）；
- 宝石 desc 两侧 padding 30px；宝石标题条 `gemhovertitle.webp`（高 54px，左对齐布局）；
- 补充色：mutated 词缀 `#ad3340`；官方资产 URL 带 key 保护 → 运行时一律用 poe2db 同名镜像（webp）。

### 1.6 现有 GemTooltip 与官方的差距（本次要消除的）

| 项 | 现状 | 官方 |
|---|---|---|
| 头部 | 青字居中 + 底部 1px 线 | `gemhovertitle.webp` 标题条图，名字左对齐 |
| property 行 | `#7f7f7f` 居中 | `#6e9a97` 左对齐 |
| desc | `#c8c8c8` 斜体居中 | `#baad85` FontinRegular 斜体 + 黑描边，两侧 30px |
| 分隔线 | CSS 1px 线 | `seperator-gem.webp` 菱心装饰线 |
| 字体 | Fontin Regular | 名称/词缀 Fontin SmallCaps |

---

## 2. 设计

### 2.1 组件体系：PoeTooltip 家族

```
src/renderer/src/components/poe-tooltip/
  PoeTooltipFrame.tsx   ← 容器：440px 黑底 + variant 头框（三段切片）+ variant 分隔线
  ItemTooltip.tsx       ← 装备/通货：行模型渲染（复用 Line/Seg 思想）
  GemTooltip.tsx        ← 现组件迁入并换装 Frame
  poe-tooltip.css       ← 全部游戏原色落 --poe-* token；本文件域内豁免金色纪律（同现 gem-tooltip.css 先例）
```

- `variant: 'normal' | 'magic' | 'rare' | 'unique' | 'gem' | 'currency'`，决定头框切片组、分隔线图、名字颜色；
- 头框实现：`background: url(left) top left no-repeat, url(right) top right no-repeat, url(middle) top center repeat-x; background-size: contain; height: 54px`；双行/单行按 variant + 是否有基底行选择资产；
- 行模型扩展 kind：现有 `prop/req/sep/desc/title/mod/qhead/hint` 基础上增 `implicit / enchant / rune / fractured / corrupted / flavour / unmet`。

### 2.2 资产与字体落地（全本地，随包分发）

- 管线：`pipeline/build-fx-skills` 增 UI 资产清单（§1.2 固定清单，非爬取），复用既有缓存/Referer/校验机制；运行时经既有 `pot-icon://r/` 协议加载（放行一级白名单子目录），零外网请求；
- **素材分类分目录存储**（2026-07-11 用户要求）：`resources/fx-assets/skill-icons/`（技能图标）、`hover-art/`（宝石悬浮艺术图）、`ui/`（头框/分隔线切片 + manifest.json），根目录不留平铺文件；JSON 引用值为带分类前缀的相对路径（如 `skill-icons/toxicgrenade.webp`）；
- 字体：`Fontin-SmallCaps` 入 `src/renderer/src/assets/fonts/`，tokens.css 注册 `--font-smallcaps`；
- `electron-builder.yml` 的 `resources/**` 配置已覆盖，无需改动。

### 2.3 数据适配

| 类型 | 数据源 | 适配 |
|---|---|---|
| 装备 | trade API 结果（MarketView/ResultsView 已有完整分段：properties/requirements/implicit/explicit/corrupted/sockets…，ItemCard 在消费） | adapter → 行模型；名称/基底/稀有度已有 |
| 通货 | prices entry + modifier 三语名 | 阶段一只做头框+名称+价格上下文；flavour/用途描述可在阶段三由 poe2db 管线补 `currency-details` 数据 |
| 宝石 | `fx-gem-details.json`（不变） | 仅渲染层换装 |

### 2.4 校准流程（验收标准）

1. 以官网 Ancients 页官方 PNG（传奇/符文物品）与游戏内截图为像素基准；
2. 每个 variant 一张对照截图：头框拼接无缝、名字行字号/字距、分隔线位置、词缀行距一一对齐；
3. 装备细节允许登录交易网站提取 live DOM 计算样式做二次校准（项目约定允许装备样式查 trade2）。

### 2.5 分期实施

- **T1 基座**：UI 资产下载入库 + SmallCaps 字体 + PoeTooltipFrame + GemTooltip 换装（消除 §1.6 全部差距）；
- **T2 装备**：ItemTooltip 四稀有度接入 MarketView/ResultsView 悬浮与 CraftSim；
- **T3 通货**：currency 头框接入 PricesView 悬浮；通货描述数据管线（可选）。

### 2.6 风险与边界

- poe2db 资产可用性已实测（Referer 头绕防盗链）；固定清单一次拉取入库，不依赖运行时外网；
- 官方 PNG 为最终视觉仲裁，出现与 poe2db 规则冲突时以 PNG/游戏内为准；
- 交易网站仅用于装备样式核对，不引入其任何运行时依赖。
