/**
 * 远程图标 → 本地缓存协议 src（配合 main/icons 的 pot-icon://）
 * 渲染层所有官方 CDN 图标统一经此包装，不直接写网络链接
 * author: wangjie
 */
export function iconSrc(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  // 已是本地/相对资源直接用；仅把 http(s) 远程图标转交本地缓存协议
  if (!/^https?:\/\//.test(url)) return url
  return `pot-icon://i/${btoa(url)}`
}

/**
 * 特效素材 src（随包分发的本地文件，走 pot-icon 的 r 分支）。
 * 入参为 fx-skills.json / fx-gem-details.json 里的本地文件名（resources/fx-assets/），
 * 空值返回 undefined；文件名 encodeURIComponent 后拼接，主进程解码取盘。
 * author: wangjie
 */
export function fxAssetSrc(name?: string): string | undefined {
  if (!name) return undefined
  return `pot-icon://r/${encodeURIComponent(name)}`
}
