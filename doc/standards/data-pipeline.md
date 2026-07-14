# 数据与管线规范

作者：wangjie

> pot 游戏数据存储纪律、`resources/game.db` 表结构、构建管线职责与做装域重建流程。表名/行数量级用 `node:sqlite` 实查 `resources/game.db` 生成（Schema v3，`user_version=3`），随数据重跑会变动，量级供对账参考。

## 1. 硬性纪律：游戏数据一律入 game.db

游戏内容数据（词缀/物品/宝石/通货/暗金详情、特效目录、异界策略等）一律存 `resources/game.db`——**管线用 `node:sqlite` 写、main 进程用 sql.js 读**，不新增散装 JSON 到 `resources/`。新表同步进 `check:data` 健康检查。

**JSON 白名单**（非内容数据，可留 JSON）：

- `resources/terms.json`——翻译术语覆盖表（build-modifier 消费）。
- `resources/patches.json`——补丁公告缓存。
- `resources/fx-assets/ui/manifest.json`——UI 切片素材清单。
- `resources/dat-schema-slim.json`——datc64 解析 schema（l10n/gamefiles 用）。
- `src/shared/craft-data/*.json`——通货机制规则（可用性/效果语义，与 solver 纯函数强耦合、被 Web Worker 参数链消费，留代码侧；其三语名冗余进 `currency_alias` 供显示层）。
- 用户数据（favorites/settings/overrides/atlas 存档等）——userData 目录 JSON 原子读写，升级永不覆盖。

## 2. game.db 表清单（Schema v3）

sql.js 读侧组装为 `GameData`（`src/shared/gamedb/types.ts`：词库域 `ModifierData` + 做装域 `CraftData` + 异界 `AtlasStrategyData` + meta）。三语列惯例 `*_en`（必填）/ `*_cn` / `*_tw`（可空，运行时回退 en）。

| 表 | 行量级 | 职责 / 关键列 |
|---|---|---|
| `meta` | 5 | 构建元信息（key/value） |
| `stat_group` | 11 | 词缀组（id/sort/name_*） |
| `stat_base` | 4959 | 词库主表：`hash`（去前缀核心 id）+ text_en + translated + text_cn/tw + `in_*` 归属布尔（pseudo/explicit/implicit/fractured/crafted/enchant/rune/desecrated/sanctum/skill，各列求和合计 8054） |
| `stat_tag` | 5467 | 词缀 tag（hash→tag） |
| `item` | 3815 | 物品基底（category/is_unique/type_*/name_*） |
| `currency` | 748 | 通货（id/sort/name_*/image 官方图标相对路径） |
| `currency_alias` | 808 | 通货英文名→三语（modifier/craft-data/manual 合并） |
| `currency_effect` | 181 | 通货英文名→游戏内表述三语（poe2db/wiki 原文） |
| `currency_detail` | 661 | 通货 tooltip 三语正文（tt_* JSON + stack_max），覆盖 poe2scout 非宝石全部子分类 |
| `filter` | 56 | 官方结构化筛选字段（group_id/id/sort/name_*） |
| `filter_option` | 141 | 筛选字段选项 |
| `league` | 4 | 联盟（id/realm/sort/text） |
| `craft_class` | 58 | 做装基底类目（code/group_code/sort/name_*） |
| `craft_mod` | 7376 | 做装词缀：pool(normal/desecrated/corrupted) × gen(prefix/suffix/implicit) × family/tier/ilvl/weight/stat_id/text_* |
| `craft_essence` | 884 | 精华（gen/name_*/is_perfect/removes/stat_id/text_*） |
| `craft_socketable` | 4065 | 符文/魂晶镶嵌（name_*/stat_id/text_*） |
| `craft_family_label` | 18 | 家族标题人工覆盖（family→cn/tw） |
| `craft_weight` | 7745 | 社区真实权重（base×gen×tmpl_key×tier→weight） |
| `craft_exclusion` | 102 | 互斥组（group_no/tmpl_key） |
| `craft_tag` | 4338 | 词条 tag（kind stat/family × key → tag） |
| `fx_skill` | 667 | 技能目录→宝石（dir/name_*/common/gem_id/icon/color 力敏智=red/green/blue） |
| `fx_gem_detail` | 407 | 宝石详情（gem_id/icon/hover_bg/tt_* GemTooltip JSON） |
| `unique_detail` | 445 | 暗金 tooltip（name_en/base_en/tt_* JSON） |
| `atlas_payload` | 1 | 异界八机制策略全量 JSON 单行（key='data'） |

## 3. 构建管线（发版前跑，产物随包分发）

抓取一律走磁盘缓存（`pipeline/build-fx-skills/http.mjs` 按 URL sha1 落 `cache/`，重跑近零流量；poe2db 加 Referer 绕防盗链）。

| 管线 | 命令 | 职责 |
|---|---|---|
| build-modifier | `npm run pipeline:modifier` | 官方 trade2 数据（en + zh-TW）→ 合并 → OpenCC 简中 → game.db 词库域（stat_*/item/currency*/filter*/league） |
| build-craft | `npm run pipeline:craft` | poe2db 抓做装词缀 + 社区权重/互斥/tag → game.db 做装域（craft_*）。见 §4 |
| build-atlas-strategies | `npm run pipeline:atlas` | poe2db 双语抓 8 类石板/圣物词缀 + `recommend.mjs` 推荐配置合并 → atlas_payload |
| build-fx-skills | `node pipeline/build-fx-skills/index.mjs` | poe2db 三语宝石库 + sidecar 目录匹配 → fx_skill/fx_gem_detail/currency_detail/unique_detail + `resources/fx-assets/`（技能图标/悬浮图/UI 切片）|

辅助脚本：`pipeline/build-i18n-tw.mjs`（i18n 繁中）、`pipeline/probe-l10n.mjs`（汉化探针）、`pipeline/lib/`（术语翻译/通货名/schema 共用）。

## 4. 做装域重建必须带社区快照

`craft_weight` / `craft_exclusion` / `craft_tag` 三表数据只活在 game.db 里（`src/renderer/src/assets/` 三 JSON 已删）。重建前先备份旧库并从旧库导出 `{weights, tags, exclusions}` 单 JSON 快照，否则 `persistCraft` 因缺省读已删的 assets 三 JSON 而 ENOENT。

标准步骤：

1. 备份现 `resources/game.db`。
2. 从旧库导出社区数据快照 `{weights, tags, exclusions}` 到单 JSON。
3. 联网重建：`node pipeline/build-craft/index.mjs --community <快照路径>`。
4. `npm run check:data` 校验。

其它入口：`--from-json <craft 快照>`（离线引导，读 craft.json 同形状对象喂同一 writer）；位置参数=子集类目（只重建部分类目，合并既有产物，勿与 `--community` 值混淆）。

## 5. check:data 健康检查（`pipeline/check-data-consistency.mjs`）

打包前 `npm run check:data`，任一失败非零码中断。校验项：

0. `PRAGMA user_version = 3`。
1. 19 张预期表存在且行数 > 0；`stat_base` 精确对账 4959；各 `in_*` 列求和对齐组行数（合计 8054）。
2. `PRAGMA foreign_key_check` 干净。
3. `craft_mod.text_cn` 覆盖率 ≥ 98%。
4. 五张详情表（fx_skill/fx_gem_detail/currency_detail/unique_detail/atlas_payload）存在且行数达阈值，JSON 列抽样 `JSON.parse` 通过。
5. 异界 atlas_payload：8 机制齐全、有石板/圣物机制词缀池非空、statId 回填率 ≥ 60%。

新增内容表须同步扩 `EXPECTED_TABLES` / 阈值。
</content>
