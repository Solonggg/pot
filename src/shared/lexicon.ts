/**
 * 用户词库校准类型（implementation-plan §2.2 user_overrides；存储为 JSON 文件）
 * author: wangjie
 */

/** 校准条目：键为 statId + '' + textEn（stats 主键是 (id, text_en) 变体） */
export interface LexiconOverride {
  statId: string
  textEn: string
  /** 用户校准的繁中 / 简中（至少其一） */
  tw: string | null
  cn: string | null
  /** 保存时内置词库的繁中文本与版本（冲突检测基线） */
  baseTw: string | null
  baseVersion: string
  updatedAt: string
}

export function overrideKey(statId: string, textEn: string): string {
  return statId + '' + textEn
}
