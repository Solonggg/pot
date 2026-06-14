/**
 * 设置与购买交接类型（OAuth 登录已移除：自用场景无账号 API 需求，市场接口本就无需登录）
 * author: wangjie
 */

export interface AppSettings {
  defaultLeague: string
  displayLang: 'cn' | 'tw' | 'en'
}

/** 购买交接结果（保底方案，implementation-plan D6） */
export interface HandoffResult {
  /** 定位信息是否已写入剪贴板 */
  copied: boolean
  /** 游戏窗口是否找到并聚焦 */
  gameFocused: boolean
}
