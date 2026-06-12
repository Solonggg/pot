/**
 * 补丁公告类型
 * author: wangjie
 */
export interface PatchEntry {
  threadId: string
  title: string
  version: string | null
  url: string
  author: string | null
  date: string | null
  htmlEn: string
  /** 简中译文（数据管线预生成；运行时新帖为 null，随下次数据更新补齐） */
  htmlCn: string | null
}
