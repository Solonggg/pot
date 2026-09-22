/**
 * 语言工坊（用户手动校准回退英文文本）跨进程类型：main 与 renderer 共享。
 * 存储职责：userData/l10n-user-overrides.json（用户校准）与 userData/l10n-scan.json（扫描缓存）。
 * author: wangjie
 */

/** 单条用户校准：en 为唯一键（游戏内回退英文原文），tw/cn 为用户手动校准的繁/简译文。 */
export interface L10nUserOverride {
  /** 英文原文（唯一键）：datc64 未翻译 cell 内容或 csd 繁中段英文残留。 */
  en: string
  /** 用户校准的繁中译文。 */
  tw: string
  /** 用户校准的简中译文（保存时由繁中经 opencc tw2cn 生成，可再手改）。 */
  cn: string
  /** 来源：dat=名词类表（mods/baseitemtypes/words）；csd=词缀描述。 */
  source: 'dat' | 'csd'
  /** 最近更新时刻（ISO）。 */
  updatedAt: string
}

/** 扫描聚合后的单条未翻译项：同一 en 多处出现合并计数，dat 与 csd 同现取 dat。 */
export interface L10nScanItem {
  en: string
  source: 'dat' | 'csd'
  /** 出现次数（dat 各表 + csd 各段合并计数）。 */
  count: number
}

/** 扫描结果（落 userData/l10n-scan.json，随扫描返回）。 */
export interface L10nScanResult {
  /** 扫描所依据的当前 index sha（缓存失效键；游戏更新后与现行不一致时提示重扫）。 */
  indexHash: string
  /** 扫描完成时刻（ISO）。 */
  scannedAt: string
  items: L10nScanItem[]
}

/** 扫描 IPC 响应：成功带 result；失败带错误码（no-game-path 供 UI 引导设置页）。 */
export interface L10nScanResponse {
  ok: boolean
  result?: L10nScanResult
  /** 失败码：no-game-path=未配置游戏目录；failed=扫描过程异常。 */
  error?: 'no-game-path' | 'failed'
  /** 失败时的原始信息（调试）。 */
  message?: string
}
