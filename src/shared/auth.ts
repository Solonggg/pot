/**
 * 设置、登录态与购买交接类型
 * 登录方案：设置页调起官方网页登录 → 抓 pathofexile.com cookie 存本地 → 接口请求注入
 * author: wangjie
 */

/** 公告翻译器：调用本地 CLI（claude -p / codex exec）翻译官方公告 */
export type TranslatorTool = 'claude' | 'codex'

export interface AppSettings {
  defaultLeague: string
  displayLang: 'cn' | 'tw' | 'en'
  translator: TranslatorTool
  /** 后台自动同步物价（默认 true）：冷启动/超 4h 自动全量同步 poe2scout 行情；关闭则仅手动同步 */
  autoSyncPrices: boolean
}

/** 官方网站登录态（基于本地缓存的 POESESSID 会话 cookie） */
export interface AuthStatus {
  loggedIn: boolean
}

/** 购买交接结果（保底方案，implementation-plan D6） */
export interface HandoffResult {
  /** 定位信息是否已写入剪贴板 */
  copied: boolean
  /** 游戏窗口是否找到并聚焦 */
  gameFocused: boolean
}
