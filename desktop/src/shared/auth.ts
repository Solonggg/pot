/**
 * 设置类型
 * author: wangjie
 */

/** 公告翻译器：调用本地 CLI（claude -p / codex exec）翻译官方公告 */
export type TranslatorTool = 'claude' | 'codex'

/** 游戏客户端类型：steam=Steam 版 / standalone=官方独立客户端 / unknown=未识别 */
export type GameClientKind = 'steam' | 'standalone' | 'unknown'

/** 游戏客户端文本语言（值用游戏数据目录风格的小写标识，供汉化补丁 / 特效模块定位语言数据目录，如 data/balance/traditional chinese/） */
export type GameClientLang =
  | 'english'
  | 'french'
  | 'german'
  | 'spanish'
  | 'japanese'
  | 'korean'
  | 'portuguese'
  | 'russian'
  | 'thai'
  | 'traditional chinese'

/** 游戏路径探测候选 */
export interface GamePathCandidate {
  /** 游戏安装目录（含 PathOfExile.exe 的目录） */
  path: string
  /** 客户端类型 */
  client: GameClientKind
  /** 目录内是否找到 PathOfExile.exe */
  exeFound: boolean
}

/** 界面主题：dark=深色（默认）/ light=浅色 */
export type AppTheme = 'dark' | 'light'

/** 图内开荒导航 HUD 浮窗配置（零读内存，监听 Client.txt）。 */
export interface CampaignHudConfig {
  /** 鼠标穿透锁定（游戏内开启后点击不拦截操作，默认 false，热键 Alt+Shift+L 切换）。 */
  clickThrough?: boolean
  /** 浮窗透明度（0.55–1.0，默认 0.92）。 */
  opacity?: number
  /** 记忆窗口屏幕坐标。 */
  bounds?: { x: number; y: number }
  /** 可选手动指定 Client.txt 路径（留空则自动读 <gamePath>/logs/Client.txt）。 */
  logPathOverride?: string
}

export interface AppSettings {
  defaultLeague: string
  displayLang: 'cn' | 'tw' | 'en'
  /** 界面主题（缺省 dark）；物品 tooltip 等游戏还原区任何主题下都保持深色 */
  theme?: AppTheme
  translator: TranslatorTool
  /** 后台自动同步物价（默认 true）：冷启动/超同步间隔自动全量同步 poe.ninja 行情；关闭则仅手动同步 */
  autoSyncPrices: boolean
  /** 后台自动同步频率（小时，默认 3，范围 1-24）：距上次全量同步超过此时长即触发下一轮 */
  priceSyncHours: number
  /** 游戏安装目录（''=未设置），供后续汉化补丁 / 特效屏蔽使用 */
  gamePath: string
  /** 游戏客户端类型（未设置时为 unknown） */
  gameClient: GameClientKind
  /** 游戏客户端文本语言（游戏内选择的语言，供汉化补丁等定位语言数据目录），默认繁体中文 */
  clientLang: GameClientLang
  /** 异界标记配置（UI 编辑态，即改即存；缺省见 DEFAULT_ATLAS_MARKS） */
  atlasMarks?: import('./atlas-marks').AtlasMarksConfig
  /** 异界导航配置（全局小地图、招募搜索、高价值藏身处与独立探针开关；缺省见 DEFAULT_ATLAS_NAV_CONFIG） */
  atlasNav?: import('./atlas-nav').AtlasNavConfig
  /** 上次实际应用（写回游戏）时的异界标记配置；还原后清空 */
  appliedAtlasMarks?: import('./atlas-marks').AtlasMarksConfig
  /** 上次应用时实际写入的异界标记内容（随 appliedAtlasMarks 写入与清空） */
  appliedAtlasSnapshot?: import('./atlas-marks').AppliedAtlasSnapshot
  /** 物品过滤器配置（UI 编辑态，即改即存；缺省见 DEFAULT_ITEM_FILTER） */
  itemFilter?: import('./filter/model').ItemFilterConfig
  /** 补丁工具页选项持久化（UI 编辑态，视图开关即改即存；缺省视为全关，见 gamefiles 默认值） */
  l10nOptions?: import('./gamefiles').L10nOptions
  /** 图内开荒导航 HUD 浮窗配置（鼠标穿透 / 透明度 / 窗口位置 / 自定义日志路径） */
  campaignHud?: CampaignHudConfig
  /** 快捷键浮窗查价器配置（热键 / 市集默认态 / 折叠防钓鱼 / 宽松比例） */
  priceCheck?: import('./price-check/types').PriceCheckConfig
  /** 特效开关集合持久化（UI 编辑态，视图开关即改即存） */
  fxOptions?: import('./gamefiles').FxOptions
  /** 定向屏蔽技能目录持久化（UI 编辑态） */
  fxSkills?: string[]
  /** 全局屏蔽维度（UI 编辑态）：作用于全部已勾选技能；缺省视为 DEFAULT_FX_DIMS */
  fxDims?: import('./gamefiles').FxDim[]
  /** 每技能自定义屏蔽维度（UI 编辑态）：key 为技能目录，有条目即完全按自定义覆盖全局；缺省 {} */
  fxSkillDims?: Record<string, import('./gamefiles').FxDim[]>
  /** 用户收藏的技能目录（dir 列表），供技能网格「收藏」筛选与星标高亮，与屏蔽选择互不影响 */
  fxFavorites?: string[]
  /** 上次实际应用（写回游戏）时的汉化开关，与 UI 编辑态 l10nOptions 分离；还原后清空 */
  appliedL10n?: import('./gamefiles').L10nOptions
  /** 上次实际应用（写回游戏）时的特效开关，与 UI 编辑态 fxOptions 分离；还原后清空 */
  appliedFx?: import('./gamefiles').FxOptions
  /** 上次实际应用（写回游戏）时的定向屏蔽技能目录，与 UI 编辑态 fxSkills 分离；还原后清空 */
  appliedFxSkills?: string[]
  /** 上次实际应用（写回游戏）时的每技能自定义屏蔽维度，与 UI 编辑态 fxSkillDims 分离；还原后清空 */
  appliedFxSkillDims?: Record<string, import('./gamefiles').FxDim[]>
  /** 上次成功应用补丁的时刻（ISO）；用于侧栏持久显示上次应用时间（不随游戏更新失配而丢失） */
  appliedPatchAt?: string
}
