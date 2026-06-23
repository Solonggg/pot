/**
 * 远程图标 → 本地缓存协议 src（配合 main/icons 的 pocket-icon://）
 * 渲染层所有官方 CDN 图标统一经此包装，不直接写网络链接
 * author: wangjie
 */
export function iconSrc(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  // 已是本地/相对资源直接用；仅把 http(s) 远程图标转交本地缓存协议
  if (!/^https?:\/\//.test(url)) return url
  return `pocket-icon://i/${btoa(url)}`
}
