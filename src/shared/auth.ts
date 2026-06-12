/**
 * 账号与设置类型
 * author: wangjie
 */

/** renderer 可见的账号状态（令牌本体永不出 main 进程） */
export interface AuthState {
  loggedIn: boolean
  accountName: string | null
  expiresAt: string | null
  /** 是否已配置 GGG OAuth client_id（未配置时设置页显示申请指引） */
  clientConfigured: boolean
}

export interface AppSettings {
  /** GGG OAuth 客户端 id（用户向 GGG 申请后填入） */
  oauthClientId: string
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
