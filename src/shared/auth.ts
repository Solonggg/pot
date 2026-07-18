/**
 * 设置、登录态与购买交接类型
 * 登录方案：设置页调起官方网页登录 → 抓 pathofexile.com cookie 存本地 → 接口请求注入
 * author: wangjie
 */

/** 公告翻译器：调用本地 CLI（claude -p / codex exec）翻译官方公告 */
export type TranslatorTool = 'claude' | 'codex'

/** 游戏客户端类型：steam=Steam 版 / standalone=官方独立客户端 / unknown=未识别 */
export type GameClientKind = 'steam' | 'standalone' | 'unknown'

/** 正则速取浮层默认热键（settings.regexQuickHotkey 缺省值；''=禁用） */
export const REGEX_QUICK_HOTKEY_DEFAULT = 'CommandOrControl+Shift+F'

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

export interface AppSettings {
  defaultLeague: string
  displayLang: 'cn' | 'tw' | 'en'
  translator: TranslatorTool
  /** 后台自动同步物价（默认 true）：冷启动/超同步间隔自动全量同步 poe2scout 行情；关闭则仅手动同步 */
  autoSyncPrices: boolean
  /** 后台自动同步频率（小时，默认 3，范围 1-24）：距上次全量同步超过此时长即触发下一轮 */
  priceSyncHours: number
  /** 游戏安装目录（''=未设置），供后续汉化补丁 / 特效屏蔽使用 */
  gamePath: string
  /** 游戏客户端类型（未设置时为 unknown） */
  gameClient: GameClientKind
  /** 游戏客户端文本语言（游戏内选择的语言，供汉化补丁等定位语言数据目录），默认繁体中文 */
  clientLang: GameClientLang
  /** 正则速取浮层全局热键（Electron accelerator；''=禁用；缺省 = REGEX_QUICK_HOTKEY_DEFAULT） */
  regexQuickHotkey?: string
  /** 汉化三开关持久化（UI 编辑态，视图开关即改即存；缺省视为全关，见 gamefiles 默认值） */
  l10nOptions?: import('./gamefiles').L10nOptions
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
  /** 用户已忽略的第三方补丁痕迹文件名（状态卡「忽略」按钮写入）；差集后不再提示，新出现的痕迹仍会命中 */
  ignoredForeignPatches?: string[]
}

/** 官方网站登录态（基于本地缓存的 POESESSID 会话 cookie） */
export interface AuthStatus {
  loggedIn: boolean
}

/** 购买交接结果：复制定位信息并聚焦游戏窗口 */
export interface HandoffResult {
  /** 定位信息是否已写入剪贴板 */
  copied: boolean
  /** 游戏窗口是否找到并聚焦 */
  gameFocused: boolean
}
