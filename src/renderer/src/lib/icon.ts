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
 * 通货图标 src：poe2db 优先、官方 CDN 回退的双源路径统一入口。
 * 入参为 GameData 的通货 image 值——'item-icons/xxx.webp'（poe2db 本地，随包分发）或
 * '/gen/image/...'（官方 CDN 相对路径，poe2db 无图的 177 个碎片/裂片类回退源）。
 */
export function currencyIconSrc(path: string | null | undefined): string | undefined {
  if (!path) return undefined
  if (path.startsWith('/')) return iconSrc('https://web.poecdn.com' + path)
  return fxAssetSrc(path)
}

/**
 * 特效素材 src（随包分发的本地文件，走 pot-icon 的 r 分支）。
 * 入参为 resources/fx-assets/ 下的相对路径：裸文件名或一级分类子目录
 * （如 "skill-icons/xxx.webp"、"hover-art/yyy.webp"、"ui/zzz.webp"）。
 * 按 '/' 分段 encodeURIComponent 后再用 '/' 连回，保留分隔符字面量、
 * 与主进程 decodeURIComponent 校验往返一致；空值返回 undefined。
 * author: wangjie
 */
export function fxAssetSrc(name?: string): string | undefined {
  if (!name) return undefined
  const encoded = name.split('/').map(encodeURIComponent).join('/')
  return `pot-icon://r/${encoded}`
}
