/**
 * 带超时的 fetch：默认 15s 内无响应即 abort，避免外部接口建连后挂起
 * 导致 IPC handler 永久 pending、UI loading 永不结束。
 * 纯函数、零 Electron 依赖，便于 Node 直接测试。
 * author: wangjie
 */
export const DEFAULT_TIMEOUT_MS = 15000

/** abort 触发时抛出的错误带 name='AbortError'，调用方可据此给出「请求超时」提示 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** 把 fetch 异常归一化为可读信息，超时单独提示 */
export function describeFetchError(err: unknown): string {
  return (err as Error)?.name === 'AbortError' ? '请求超时' : (err as Error)?.message ?? String(err)
}
