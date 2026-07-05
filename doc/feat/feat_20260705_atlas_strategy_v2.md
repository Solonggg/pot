# 异界策略 v2：八机制策略页 + 石板/圣物推荐 + 市场联动（设计）

作者：wangjie

日期：2026-07-05

状态：设计定稿，待实现

## 背景与调研结论（版本基准 0.5.x「Return of the Ancients」）

- 0.5 终局重做：异界天赋树 311 点可全点满，八机制各有独立子树；Vaal Temple 转正核心机制。
- 石板（Precursor Tablet）8 类：Breach / Expedition / Delirium / Ritual / Abyss / Irradiated / Overseer / Temple；所有石板共享 7 条通用前缀（Quantity/Rarity/Pack Size/Magic/Rare/Gold/Exp），机制后缀各不同。
- 丝克玛试炼无石板，走**圣物（Relic）**词缀体系；混沌试炼无石板无圣物（入场券 + Fates 体系，页面做攻略性说明）。
- 用户口中的"祭坛"= Ritual（仪式），"神庙"= Vaal Temple。已确认。
- 词缀明细已调研（英文原文见 research 附录），缺口：Temple 石板后缀全表、Abyss 部分——实现时从 poe2db.tw 补抓。
- 天赋树无官方 JSON（GGG 只导出 PoE1），不做树图渲染，做**关键节点清单推荐**。

## 目标

1. 八个机制子页签：裂隙、深渊、祭坛（仪式）、迷雾、混沌试炼、探险、神庙、丝克玛试炼。
2. 每机制内置**推荐词缀组合**（毕业/性价比预设），一键套用；也可自定义增删词缀（沿用现有自定义存档）。
3. 石板/圣物推荐组合**一键跳转市场搜索**（applyPrefill 预填词缀条件）。
4. 天赋关键节点推荐清单（文本卡片 + 加点顺序说明）。
5. 保留现有换界石/碑牌仓库过滤正则能力，整合进对应机制页。

## 非目标

- 天赋树图形化渲染（无官方数据源，后续版本再评估 poe2-tools 快照）。
- 石板做装模拟（craft 模块已覆盖同类能力）。

## 方案

### 数据：内置策略数据文件 `resources/atlas-strategies.json`

手工整理（数据来自调研 + poe2db 补抓），pipeline 新增 `pipeline/build-atlas-strategies/index.mjs` 负责：从 poe2db.tw（us + tw 双语言页）抓取 8 类石板与圣物词缀全表，与手工推荐配置（`pipeline/build-atlas-strategies/recommend.mjs`，代码化维护）合并产出。结构：

```ts
interface MechanicStrategy {
  key: 'breach'|'abyss'|'ritual'|'delirium'|'chaos-trial'|'expedition'|'temple'|'sekhema'
  nameEn: string                    // Breach / Trial of Chaos ...
  tabletBaseType?: string           // 石板基底英文名（无石板机制省略）
  overview: { cn: string; tw: string; en: string }   // 策略一句话 + 核心循环说明
  affixPool: StrategyAffix[]        // 该机制石板/圣物可出词缀（en + tw 文本，含通用前缀）
  presets: StrategyPreset[]         // 推荐组合（毕业/性价比/省钱 等）
  passives: { name: string; desc: { cn: string; tw: string; en: string }; priority: number }[]
  notes?: { cn: string; tw: string; en: string }     // 版本注记（如 0.5 Clasped Hand 贬值）
}
interface StrategyAffix { en: string; tw?: string; statId?: string; kind: 'prefix'|'suffix'; note?: {cn;tw;en} }
interface StrategyPreset { name: {cn;tw;en}; affixes: string[] /* en 文本引用 */; rationale: {cn;tw;en} }
```

statId 在构建期用现有词库匹配逻辑（en 文本 → trade stat id）预回填，匹配不上的置 null（跳市场时跳过并提示）。

### 市场联动

`跳转市场搜索`按钮：机制预设/自定义组合 → 构造 `SearchPayload`（词缀 stat 条件 + 物品类别=对应石板/圣物基底）→ `applyPrefill(payload)`（复用 store.ts 现有机制，参照 copyFavoriteToSearch）。statId 为 null 的词缀不进查询，UI 上以浅色标注"未联动"。

### UI（AtlasStrategyView 重构）

- 顶部机制页签条（8 个，图标 + 三语名）。
- 机制页布局（master-detail 风格与全局一致）：
  - 左：策略概览卡（overview + notes + 版本徽标）、推荐组合卡列表（组合名、词缀 chips、rationale、按钮：套用到自定义 / 跳市场 / 生成过滤正则）。
  - 右：自定义组合区（沿用现有 AtlasStrategy 存档模型，扩展 `kind: 'waystone'|'tablet'|'relic'`；词缀选择器语料 = 该机制 affixPool + waystone 池）+ 仓库过滤正则输出（现有能力平移）。
  - 天赋推荐：折叠卡，按 priority 排序的节点清单（名称英文 + 三语说明 + 必点/推荐/避雷徽标）。
- 混沌试炼/丝克玛试炼页：无石板 → 左侧为攻略说明卡（入场券、奖励结构、Fates/挑战圣物表）；丝克玛右侧为圣物词缀自定义组合（可跳市场搜圣物）。

### 类型与存档兼容

`src/shared/atlas.ts`：`AtlasKind` 增 `'relic'`；`AtlasStrategy` 增可选 `mechanic?: MechanicKey`。旧存档无 mechanic 字段 → 归"通用"，列表照常显示（向后兼容，不迁移）。

## 任务拆解（编码：opus）

1. pipeline/build-atlas-strategies（poe2db 双语抓取 + 推荐配置合并 + statId 回填）→ resources/atlas-strategies.json；数据一致性并入 check:data。
2. main/gamedata 加载策略数据 → IPC 传 renderer（并入现有 GameData 通道）。
3. shared/atlas.ts 类型扩展 + 存档兼容。
4. UI 重构（页签、概览、预设卡、跳市场、自定义、天赋清单、i18n 三语）。
5. 单测：statId 回填匹配率断言（≥80% 有 statId）、SearchPayload 构造、存档兼容。

## 验收标准

- [ ] 8 机制页签齐全，每页有 overview + ≥1 个推荐组合（Temple/Abyss 词缀表补抓成功）。
- [ ] 任一推荐组合可一键跳市场，市场页正确预填词缀条件并能真实搜索。
- [ ] 自定义组合可保存/编辑/删除，旧 atlas.json 存档打开不丢失。
- [ ] 仓库过滤正则生成能力与 v1 一致（无回归）。
- [ ] typecheck + vitest 全绿；check:data 校验策略数据完整性（8 机制、词缀非空或明确标记缺失）。

## 风险

- poe2db 页面结构变动导致抓取失败 → pipeline 报错即止，不产出残缺数据（与现有管线原则一致）。
- 0.5 数值区间部分沿用 0.2~0.4 库表 → UI 不展示具体数值区间，只展示词缀文本与说明，规避过时数值。
- 天赋节点名来自聚合站 → 标注"社区整理"字样，pipeline 对 poe2db atlas 页做存在性校验，校验不过的节点降级为"待核实"。
