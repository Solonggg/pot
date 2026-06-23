/**
 * 会话 cookie 纯逻辑（不依赖 electron，便于单测）
 * author: wangjie
 */
export interface SessionCookie {
  name: string
  value: string
}

/** cookie 列表 → 请求 Cookie 头（name=value; ...，过滤空值） */
export function cookieHeader(cookies: SessionCookie[]): string {
  return cookies
    .filter((c) => c.name && c.value)
    .map((c) => `${c.name}=${c.value}`)
    .join('; ')
}

/** 是否持有 POESESSID（注意：游客也有，仅作为发 profile 探测前的快速门槛，非登录判定） */
export function hasSession(cookies: SessionCookie[]): boolean {
  return cookies.some((c) => c.name === 'POESESSID' && !!c.value)
}

/**
 * /api/profile 响应是否表示真正登录：200 且响应体含非空 name
 * （游客也持有 POESESSID，只有 profile 返回账号名才算登录态——这是抓 cookie 的唯一判据）
 */
export function profileLoggedIn(status: number, body: string): boolean {
  if (status !== 200) return false
  try {
    return !!(JSON.parse(body) as { name?: string }).name
  } catch {
    return false
  }
}
