# 汉化补丁 + 特效屏蔽 调研结论（2026-07-05）

## 汉化补丁关键事实
- Steam 版无 ggpk：磁盘直接是 Bundles2 目录（_.index.bin + *.bundle.bin，Oodle 压缩）；独立客户端才是 Content.ggpk
- 文本位置：Data/Traditional Chinese/*.datc64（表文本）+ Metadata/StatDescriptions/*.csd（词缀描述，per-stat）
- pathofexile-dat（SnosMe，npm，TS）**支持 PoE2 读取**（datc64、index、bundle 解压），只读不写回
- ooz-wasm（npm）纯 WASM oodle 解压；**压缩无纯 JS 方案**——写回需调游戏目录自带的 oo2core_9_win64.dll（koffi FFI）或 C# LibGGPK3
- LibGGPK3/LibBundle3（C#，AGPL-3.0）：写回成熟方案，波兰补丁架构=Node 编排+C# CLI 打包
- sage-z-cn/poe-bundle-lib：LibBundle3 的 TS 重写（2026-06 新，0 star，成熟度未知）
- tiny-poe2smoother（Rust）bundle.rs：自建新 bundle + 改 index 指向 + 原子写，Steam/独立双支持——**写回机制最佳参考**
- 游戏不校验：替换 bundle 后正常启动（繁中/波兰/A大词缀补丁大规模日用）；PackCheck.exe / Steam 校验=还原手段
- 无 loose file 机制，一切走 bundle index
- 游戏更新会覆盖补丁 → 需版本检测+重打；运行时文件被锁 → 价格注入只能启动前（启动器模式）
- **A大词缀补丁（踩蘑菇）已实现"词缀按 T 阶显色"**（纯文本改动）→ 颜色标记语法解包其成品 diff 即得
- T1 金色必须落在 per-mod 粒度 dat 文本（Mods.datc64），csd 是 per-stat 无法区分 tier
- tier 推导：Mods.datc64 按 domain/generation type/mod group/stat 分组按 required level 排序
- 通货名：Data/Traditional Chinese/BaseItemTypes.datc64（tooltip 来源需实测）
- named_colours.txt 证明引擎有 rgb 颜色条目
- 风险：ToS 禁止改客户端，实际执法宽松（文本补丁多年无封号案例），本地自用风险最低非零；LibGGPK3 AGPL 分发注意
- 推荐栈：读=pathofexile-dat+ooz-wasm（纯TS）；写回=A方案 C# CLI(LibGGPK3) 或 B方案 TS+koffi 调 oo2core dll
- opencc-js 已在项目 devDependencies

## 特效屏蔽关键事实
- **tiny-poe2smoother（kengzzzz，Rust，2026-07-04 仍更新）= 唯一完整开源 PoE2 方案，最佳参考**（src/patches.rs 57KB + bundle.rs 66KB，含单测和 capture diff 验证）
- 16 补丁分类：camera/minimap/atlas-fog/fog/rain/clouds/env-particles/shadow/light/delirium/particles/effects/disable-sounds/skill-sounds/monster-sounds/mtx-soft
- 文件类型（UTF-16 LE+BOM 文本 DSL）：.pet 粒子 / .trl 拖尾 / .epk 特效包 / .ao|.aoc 动画对象 / .ot|.otc 模板 / .env 环境 / .fxgraph / .hlsl
- 路径规律：metadata/effects/spells/<技能内部名>/…；怪物 spells/monsters_effects/…；粒子 metadata/particles/**；地面 ground_effects*/；MTX metadata/effects/microtransactions/**；环境 metadata/environmentsettings/**.env
- 置空写法（实测验证）：
  - .pet/.trl → UTF-16 BOM + "0"（FF FE 30 00）
  - .epk → 纯 BOM 空文件（写 "0" 会崩！）
  - .ao/.aoc → 不整体置空，删 client{} 内除 ClientAnimationController/SoundEvents/BoneGroups/AnimatedRender/SkinMesh 外的块
  - 声音 → SoundEvents{...}→SoundEvents{}
- 保护清单：characterselection 系资产绝不能动（启动崩）；40+ 机制地面特效前缀白名单（chimera烟/caustic/desecrated/Ultimatum 边界等会死人的地板）
- 写回：自建 TinyPoe2Smoother_0.bundle.bin + 改写 index 指向 + 原子写 + 本地备份 Restore；布局不符拒绝应用
- 方案分级：保守=粒子大类+MTX；中等=技能特效大类(.ao 剥client块)+地面特效(带保护)；激进=按技能定向（SkillGems→GrantedEffects→内部名→spells/<名>/ 目录映射，别名表兜底）
- 技能数据源：poe2db.tw、LocalIdentity/poe2-data（dat dump）、repoe-fork/repoe
- 反面教材：poeagent/poe2smoother 等 = 恶意 exe 分发，勿参考
- minimap/atlas-fog 透雾类=信息优势，风险高，不做

## 竞品正则工具关键事实（poe2re）
- poe2re.netlify.app = veiset/poe2.re 的中文化部署（React+TS+Vite+shadcn，纯前端 localStorage）
- 5 页：/vendor /waystone /tablet /relic /item(Beta)
- **PoE2 游戏内搜索框上限 250 字符**（超限粘不进去）；PoE1 才是 50
- 游戏搜索语义："引号词"空格分隔=AND；引号内|=OR；"!xxx"=排除；支持 | () [] . \d ^ $，无环视
- 算法资产：最短唯一子串（人工挑）、锚点防误报(^\+.*ills$)、十位字符类压缩([123]0)、≥N 数字正则、[min,max] 区间正则(0-99)、数值锚括号 NN\(（需游戏开高级模组描述）、round10
- 上游痛点（我们的机会，按价值排序）：
  1. 中文正则生成（无人做，护城河）
  2. 实时匹配预览/剪贴板验证（上游误报 bug 长尾 #201/#189/#164）
  3. 方案保存+命名收藏（#203 最热门未实现）+ 全局热键
  4. 250 字符预算可视化（分段占用+删减建议）
  5. 自动化无误报碰撞测试
  6. 8-mod/词缀数筛选、被禁用武器类别、全站黑名单
  7. Trade 联动全站化+赛季自动识别
- poe2.re 源码已下载：scratchpad/poe2re/src/（GenerateNumberRegex.ts、VendorResult.ts、WaystoneResult.ts、parseAffixToken.ts）
- 桌面竞品验证需求：scalpelpoe/scalpel（保存+热键）、Poe2RegexShortcutManager（AHK）
