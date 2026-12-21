/**
 * 做装工坊实操 I/O 工具（渲染层，零原生依赖）：
 *   1. Web Audio 合成清脆防点过头提示音（出货三音上行 / 歪货双音 / 止损低音）；
 *   2. 标准 Gamepad API 手柄组合键监听（支持 Xbox / DualSense，1 次按下严格触发 1 次解析）与双马达震动反馈。
 *
 * author: wangjie
 */
import type { GamepadComboId } from '@shared/workshop'

export type CraftAlertKind = 'hit' | 'collateral' | 'stop'

/** 标准 Gamepad API 映射（Xbox / DualSense 通用）：LB=4, RB=5, LT=6, RT=7, A/Cross=0, X/Square=2, Y/Triangle=3 */
export const GAMEPAD_COMBO_BUTTONS: Record<GamepadComboId, { buttons: number[]; label: string }> = {
  lb_rb_y: { buttons: [4, 5, 3], label: 'LB + RB + Y' },
  lb_rb_x: { buttons: [4, 5, 2], label: 'LB + RB + X' },
  lt_rt_y: { buttons: [6, 7, 3], label: 'LT + RT + Y' },
  lb_rb_a: { buttons: [4, 5, 0], label: 'LB + RB + A' }
}

let audioCtx: AudioContext | null = null

function getAudio(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) audioCtx = new Ctor()
  if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {})
  return audioCtx
}

/** 播放无外部音频依赖的合成提示音（出货/歪货/止损不同音高辨识）。 */
export function playCraftAlert(kind: CraftAlertKind): void {
  const ctx = getAudio()
  if (!ctx) return
  const notes =
    kind === 'hit'
      ? [
          { f: 659.25, t: 0, d: 0.11 },
          { f: 880, t: 0.12, d: 0.12 },
          { f: 1174.66, t: 0.25, d: 0.22 }
        ]
      : kind === 'collateral'
        ? [
            { f: 587.33, t: 0, d: 0.12 },
            { f: 783.99, t: 0.14, d: 0.18 }
          ]
        : [{ f: 220, t: 0, d: 0.28 }]

  const now = ctx.currentTime
  for (const n of notes) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = kind === 'stop' ? 'sawtooth' : 'triangle'
    osc.frequency.setValueAtTime(n.f, now + n.t)
    gain.gain.setValueAtTime(0.001, now + n.t)
    gain.gain.exponentialRampToValueAtTime(0.18, now + n.t + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.d)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now + n.t)
    osc.stop(now + n.t + n.d + 0.02)
  }
}

/** 触发手柄双马达震动防点过头（出货三连震 / 歪货双震 / 止损长震）。 */
export function rumbleGamepad(kind: CraftAlertKind): void {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return
  const pads = navigator.getGamepads()
  const pulse = (strong: number, weak: number, duration: number, delayMs: number): void => {
    setTimeout(() => {
      for (const p of pads) {
        const act = (p as unknown as { vibrationActuator?: { playEffect?: (type: string, opts: Record<string, number>) => Promise<unknown> } } | null)?.vibrationActuator
        if (act?.playEffect) {
          void act.playEffect('dual-rumble', {
            startDelay: 0,
            duration,
            weakMagnitude: weak,
            strongMagnitude: strong
          }).catch(() => {})
        }
      }
    }, delayMs)
  }

  if (kind === 'hit') {
    pulse(0.9, 0.7, 130, 0)
    pulse(0.9, 0.7, 130, 180)
    pulse(1.0, 0.85, 220, 360)
  } else if (kind === 'collateral') {
    pulse(0.75, 0.6, 140, 0)
    pulse(0.75, 0.6, 160, 200)
  } else {
    pulse(0.95, 0.4, 340, 0)
  }
}

/** 读取当前已连接的手柄名称（无手柄返回 null）。 */
export function detectConnectedGamepad(): string | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null
  const pads = navigator.getGamepads()
  for (const p of pads) {
    if (p && p.connected) return p.id
  }
  return null
}

/**
 * 启动手柄组合键轮询（上升沿防抖：按住不重复触发，松开后再按触发下一次）。
 * 返回停止函数。
 */
export function startGamepadComboWatcher(
  getCombo: () => GamepadComboId,
  onTrigger: () => void,
  onConnectionChange?: (padName: string | null) => void
): () => void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return () => {}
  }

  let alive = true
  let wasPressed = false
  let lastPadName: string | null = null
  let rafId = 0

  const tick = (): void => {
    if (!alive) return
    const pads = navigator.getGamepads()
    let activePad: Gamepad | null = null
    for (const p of pads) {
      if (p && p.connected) {
        activePad = p
        break
      }
    }
    const padName = activePad?.id ?? null
    if (padName !== lastPadName) {
      lastPadName = padName
      onConnectionChange?.(padName)
    }

    if (activePad) {
      const cfg = GAMEPAD_COMBO_BUTTONS[getCombo()] ?? GAMEPAD_COMBO_BUTTONS.lb_rb_y
      const allDown = cfg.buttons.every((idx) => {
        const b = activePad!.buttons[idx]
        return b && (b.pressed || b.value > 0.5)
      })
      if (allDown && !wasPressed) {
        wasPressed = true
        onTrigger()
      } else if (!allDown) {
        wasPressed = false
      }
    } else {
      wasPressed = false
    }

    rafId = window.requestAnimationFrame(tick)
  }

  rafId = window.requestAnimationFrame(tick)
  return () => {
    alive = false
    window.cancelAnimationFrame(rafId)
  }
}
