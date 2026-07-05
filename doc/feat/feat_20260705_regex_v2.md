# 正则工具 v2：场景化生成 + 常用公式保存（设计）

作者：wangjie

日期：2026-07-05

状态：设计定稿，待实现

## 背景与竞品结论

对标 poe2re.netlify.app（上游 veiset/poe2.re，React+TS 纯前端）。竞品 5 页：/vendor /waystone /tablet /relic /item。
关键事实：

- **PoE2 游戏内搜索框上限 250 字符**（超限粘不进去；本项目 `GAME_SEARCH_LIMIT` 已是 250 ✓）。
- 游戏搜索语义：空格分隔的 `"引号词"` = AND；引号内 `|` = OR；`"!xxx"` = 排除；支持 `| () [] . \d ^ $`，无环视。
- 竞品算法资产：≥N 数字正则、[min,max] 区间正则（0-99）、十位字符类压缩（`[123]0`）、round10、数值锚括号 `NN\(`（需游戏开启高级模组描述）。
- 竞品痛点 = 我们的机会：**无保存/收藏**（#203 最热门未实现）、无中文、无匹配预览（误报 bug 长尾）、无字符预算可视化。
- 我们已有优势：三语词缀检索、最短唯一子串 + collisions 如实展示、物品文本预览（`previewMatch`）。

竞品源码参考（已下载）：`GenerateNumberRegex.ts`、`VendorResult.ts`、`parseAffixToken.ts`。

## 目标

1. **保存常用正则公式**：命名、增删改、一键载入/复制，跨场景通用。
2. **商店（Vendor）场景**：物品类别、稀有度、品质、插槽、物等（数字范围正则）等结构化条件，与词缀条件组合。
3. **数字范围正则生成器**：≥N、[min,max]、round10，作为 shared 纯函数，供本工具与异界策略共用。
4. **250 字符预算可视化**：每个条件片段显示字符占用，超限时给"删哪个最划算"提示。

## 非目标

- waystone/tablet 场景（归异界策略菜单，见 feat_20260705_atlas_strategy_v2）。
- 中文客户端正则（PoE2 客户端仅英/繁中，现有 en/tw 双语料已覆盖）。
- 全局热键送入游戏（后续版本）。

## 方案

### 数据与存储

保存的公式（复用 atlas.json 原子写模式，新文件 `userData/regex-presets.json`）：

```ts
interface RegexPreset {
  id: string
  name: string             // 用户命名
  scene: 'general' | 'vendor'
  clientLang: 'en' | 'tw'
  highlights: string[]     // 词缀文本（客户端语言）
  excludes: string[]
  vendor?: VendorFilters   // vendor 场景的结构化条件
  output: string           // 生成串快照（载入时重算，快照仅供列表预览）
  createdAt: number
  updatedAt: number
}
```

IPC 惯例照搬 atlas：`regexPresets:list/save/remove` → `src/main/regex-presets/`（service + registerIpc）→ preload → `window.pot.regexPresets`。

### shared 层新增（纯函数 + 单测）

`src/shared/regex-tool/number.ts`：

- `numberGte(n)`：≥N 正则（参考竞品 `(d₀[d₁-9]|[d₀+1-9].|\d..)` 思路，1-3 位数）。
- `numberRange(min, max)`：闭区间（0-999，竞品只做 0-99，我们扩到三位数并单测边界）。
- `roundTo10` 选项：阈值向下取整省字符。

`src/shared/regex-tool/vendor.ts`：

- `VendorFilters` 类型：`{ categories?: string[], rarity?: ('normal'|'magic'|'rare')[], quality?: {min}, sockets?: {min}, itemLevel?: {min?, max?} }`。
- `buildVendorRegex(filters)`：输出片段数组（每片段 = 一个带引号 token），基于游戏物品文本的固定语料（`y: (n|m|r)`、`s: S`、`il:` 等游戏内商店物品行格式——**以竞品 VendorResult.ts 的 token 为准移植**，并保留其被验证过的最短片段）。
- `composeSearchString(fragments[])`：拼接 + 长度统计 + 每片段占用明细（`{fragment, length}[]`），供预算可视化。

### UI（RegexToolView 重构）

顶部场景切换（分类条样式与做装模拟一致）：**通用词缀** | **商店筛选** | **我的公式**。

- 通用词缀：现状保留（高亮/排除/预览/输出）。
- 商店筛选：左侧结构化条件（类别多选 chips、稀有度、品质≥、插槽≥、物等范围）+ 词缀高亮/排除；右侧输出面板同现状。
- 我的公式：保存列表（名称、场景徽标、输出预览、字符数、更新时间），操作：载入（回填对应场景全部状态）、复制、重命名、删除。
- 输出面板通用增强：保存按钮（弹名称输入）、**字符预算条**（分段着色显示每片段占用，超 250 标红并提示占用最大的片段）。
- 预览面板在两个场景都可用（现有 previewMatch）。

### i18n

`regex.scene.*`、`regex.preset.*`、`regex.vendor.*` 三语文案（cn/tw/en）。

## 任务拆解（编码：opus）

1. shared/number.ts + vendor.ts + 单测（数字正则边界、vendor 片段、组合长度）。
2. main：regex-presets service + IPC + preload + 类型。
3. UI：场景切换 + 商店筛选面板 + 我的公式面板 + 预算条。
4. i18n 三语 + 走查（typecheck + vitest 全绿）。

## 验收标准

- [ ] 数字正则单测覆盖 ≥N / 区间 / round10 边界（含 0、9、10、99、100、999）。
- [ ] vendor 生成串在 250 内的典型组合可复制；超限时预算条标红且有删减提示。
- [ ] 保存→重启应用→载入，状态完整回填；删除即时生效。
- [ ] 通用词缀场景行为与 v1 完全一致（无回归）。
- [ ] `npm run typecheck` + `npm test` 全绿。

## 风险

- vendor 语料片段（`y:`、`s:` 等）是否与当前 PoE2 版本商店物品行格式一致，需以竞品最新 token 为准移植后在游戏内抽查一次。
