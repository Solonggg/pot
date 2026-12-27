import type { AtlasHudClick } from '@shared/ipc'

const traceUntil = Number(new URLSearchParams(location.search).get('inputTrace'))
export function traceHudInput(event: string): void {
  if (Date.now() < traceUntil) console.info('[atlas-input] ' + event)
}

type Hit = { x: number; y: number; at: number }
const targetAt = (x: number, y: number): HTMLElement | null =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>(
    '.ahud-panel input.ahud-search, .ahud-panel button:not(.ahud-grip):not(:disabled), .ahud-panel canvas.an-map-canvas[aria-disabled="false"]'
  ) ?? null

/** 非激活窗口可能只有 hover 没有 click。优先使用浏览器点击，用同一次系统按放补漏。 */
export function listenHudMouse(pick: (x: number, y: number) => void): () => void {
  const native: Hit[] = []
  const timers = new Set<number>()
  let handled: AtlasHudClick | undefined
  const matches = (press: AtlasHudClick, hit: Hit): boolean =>
    hit.at >= press.down - 20 && hit.at <= press.up + 100 &&
    Math.hypot(hit.x - press.x, hit.y - press.y) <= 8

  const record = (e: MouseEvent): void => {
    if (e.button !== 0) return
    if (Date.now() < traceUntil) {
      const target = (e.target as Element)?.closest?.('button,canvas,input')
      const disabled = target?.matches(':disabled, [aria-disabled="true"]') ? ' disabled' : ''
      traceHudInput(`${e.type} trusted=${e.isTrusted} ${target?.className}${disabled} ${e.clientX},${e.clientY}`)
    }
    const at = Math.round(e.timeStamp > 1e12 ? e.timeStamp : performance.timeOrigin + e.timeStamp)
    if (e.type === 'pointerdown' && handled && at > handled.up) handled = undefined
    if (e.type !== 'click' || !e.detail) return
    const hit = { at, x: e.clientX, y: e.clientY }
    if (handled && matches(handled, hit)) {
      handled = undefined
      e.stopImmediatePropagation()
      e.preventDefault()
      return
    }
    native.push(hit)
    if (native.length > 8) native.shift()
  }
  const events = ['pointerdown', 'pointerup', 'click'] as const
  for (const type of events) document.addEventListener(type, record, true)
  const clear = (): void => {
    for (const timer of timers) window.clearTimeout(timer)
    timers.clear()
    handled = undefined
    native.length = 0
  }
  document.addEventListener('visibilitychange', clear)
  const off = window.pot?.atlasNav?.onHudClick?.((press) => {
    if (document.hidden || native.some((hit) => matches(press, hit))) return
    const { x, y, endX, endY } = press
    const el = targetAt(x, y)
    if (!el || targetAt(endX, endY) !== el) return
    const timer = window.setTimeout(() => {
      timers.delete(timer)
      if (document.hidden || !el.isConnected || Date.now() - press.up > 400 ||
          native.some((hit) => matches(press, hit)) || targetAt(x, y) !== el || targetAt(endX, endY) !== el) return
      handled = press
      traceHudInput('recovered ' + el.className)
      if (el instanceof HTMLCanvasElement) pick(x, y)
      else el.click()
    }, 60)
    timers.add(timer)
  })
  return () => {
    off?.()
    clear()
    document.removeEventListener('visibilitychange', clear)
    for (const type of events) document.removeEventListener(type, record, true)
  }
}
