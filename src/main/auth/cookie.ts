/**
 * 会话 cookie 纯逻辑（不依赖 electron，便于单测）
 * author: wangjie
 */
export interface SessionCookie {
  name: string
  value: string
}

/** 登录窗当前 URL 是否已进入 PoE2 交易市场页（cf_clearance 在通过 Cloudflare 后才齐） */
export function isMarketUrl(url: string): boolean {
  return /:\/\/(?:www\.)?pathofexile\.com\/trade2(?:[/?#]|$)/i.test(url)
}

/** cookie 列表 → 请求 Cookie 头（name=value; ...，过滤空值） */
export function cookieHeader(cookies: SessionCookie[]): string {
  return cookies
    .filter((c) => c.name && c.value)
    .map((c) => `${c.name}=${c.value}`)
    .join('; ')
}

/** 是否已登录：存在非空 POESESSID 会话 cookie */
export function hasSession(cookies: SessionCookie[]): boolean {
  return cookies.some((c) => c.name === 'POESESSID' && !!c.value)
}
