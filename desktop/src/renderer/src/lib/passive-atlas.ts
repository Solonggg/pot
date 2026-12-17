/**
 * PoE2 1.0 官方天赋树图集单例加载器（桌面端）：
 *   - 懒加载 shared/assets/passive-tree/atlas-meta.json 与官方图集 WebP（skills / skills-disabled /
 *     frame / background / main-circle / main-circle-active / mastery），按需加载当前固定升华的
 *     官方油画圆盘 asc-<ascId>.webp；
 *   - 全程经 pot-icon://r/ 本地读盘，零外网请求；在 jsdom 单测环境下自动优雅降级为 null。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import { fxAssetSrc } from './icon'

export type SpriteRect = [number, number, number, number]

export interface PassiveAtlasMeta {
  version: string
  skillsSize: [number, number]
  frameSize: [number, number]
  masterySize: [number, number]
  skills: Record<string, SpriteRect>
  frames: Record<string, SpriteRect>
  mastery: Record<string, SpriteRect>
  ascIds: string[]
}

export interface PassiveAtlasBundle {
  meta: PassiveAtlasMeta | null
  skills: HTMLImageElement | null
  skillsDisabled: HTMLImageElement | null
  frame: HTMLImageElement | null
  background: HTMLImageElement | null
  mainCircle: HTMLImageElement | null
  mainCircleActive: HTMLImageElement | null
  mastery: HTMLImageElement | null
  ascImages: Record<string, HTMLImageElement>
  ready: boolean
}

const bundle: PassiveAtlasBundle = {
  meta: null,
  skills: null,
  skillsDisabled: null,
  frame: null,
  background: null,
  mainCircle: null,
  mainCircleActive: null,
  mastery: null,
  ascImages: {},
  ready: false
}

let bootStarted = false
const ascLoading = new Set<string>()
const listeners = new Set<() => void>()

function emit(): void {
  for (const fn of listeners) fn()
}

function loadImg(relPath: string, onLoad: (img: HTMLImageElement) => void): void {
  const src = fxAssetSrc(relPath)
  if (!src || typeof Image === 'undefined') return
  const img = new Image()
  img.decoding = 'async'
  img.onload = () => {
    onLoad(img)
    emit()
  }
  img.src = src
}

function ensureCoreBoot(): void {
  if (bootStarted || typeof window === 'undefined' || typeof fetch === 'undefined') return
  // jsdom 单测不发协议请求，保留优雅矢量回退
  if (navigator.userAgent.toLowerCase().includes('jsdom')) return
  bootStarted = true

  const metaUrl = fxAssetSrc('passive-tree/atlas-meta.json')
  if (metaUrl) {
    fetch(metaUrl)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: PassiveAtlasMeta | null) => {
        if (!json) return
        bundle.meta = json
        if (bundle.skills && bundle.frame) bundle.ready = true
        emit()
      })
      .catch(() => {})
  }

  loadImg('passive-tree/skills.webp', (img) => {
    bundle.skills = img
    if (bundle.meta && bundle.frame) bundle.ready = true
  })
  loadImg('passive-tree/skills-disabled.webp', (img) => {
    bundle.skillsDisabled = img
  })
  loadImg('passive-tree/frame.webp', (img) => {
    bundle.frame = img
    if (bundle.meta && bundle.skills) bundle.ready = true
  })
  loadImg('passive-tree/background.webp', (img) => {
    bundle.background = img
  })
  loadImg('passive-tree/main-circle.webp', (img) => {
    bundle.mainCircle = img
  })
  loadImg('passive-tree/main-circle-active.webp', (img) => {
    bundle.mainCircleActive = img
  })
  loadImg('passive-tree/mastery.webp', (img) => {
    bundle.mastery = img
  })
}

export function ensureAscImage(ascendancyId: string | null | undefined): void {
  if (!ascendancyId || typeof window === 'undefined') return
  if (navigator.userAgent.toLowerCase().includes('jsdom')) return
  if (bundle.ascImages[ascendancyId] || ascLoading.has(ascendancyId)) return
  ascLoading.add(ascendancyId)
  loadImg(`passive-tree/asc-${ascendancyId}.webp`, (img) => {
    bundle.ascImages[ascendancyId] = img
  })
}

/** 查询节点在 skills.webp / skills-disabled.webp 中的官方裁剪框 */
export function lookupSkillRect(
  meta: PassiveAtlasMeta | null,
  iconPath: string | null | undefined,
  kind: string
): SpriteRect | null {
  if (!meta || !iconPath) return null
  if (kind === 'keystone') {
    return (
      meta.skills[`keystoneActive:${iconPath}`] ??
      meta.skills[`notableActive:${iconPath}`] ??
      meta.skills[`normalActive:${iconPath}`] ??
      null
    )
  }
  if (kind === 'notable' || kind === 'asc_notable') {
    return meta.skills[`notableActive:${iconPath}`] ?? meta.skills[`normalActive:${iconPath}`] ?? null
  }
  return meta.skills[`normalActive:${iconPath}`] ?? meta.skills[`notableActive:${iconPath}`] ?? null
}

/** 订阅图集加载状态并按需触发当前升华油画加载 */
export function usePassiveAtlas(ascendancyId?: string | null): { atlas: PassiveAtlasBundle; tick: number } {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    ensureCoreBoot()
    if (ascendancyId) ensureAscImage(ascendancyId)
    const onUpdate = () => setTick((t) => t + 1)
    listeners.add(onUpdate)
    return () => {
      listeners.delete(onUpdate)
    }
  }, [ascendancyId])
  return { atlas: bundle, tick }
}

/** 六大起始点对应的中央 MainCircleActive 旋转角度（弧度，12 点钟 Witch 为 0） */
export const CLASS_START_ANGLE: Record<string, number> = {
  Witch: 0,
  Sorceress: 0,
  Shadow: Math.PI / 3,
  Monk: Math.PI / 3,
  Ranger: (Math.PI * 2) / 3,
  Huntress: (Math.PI * 2) / 3,
  Duelist: Math.PI,
  Mercenary: Math.PI,
  Warrior: (Math.PI * 4) / 3,
  Marauder: (Math.PI * 4) / 3,
  Druid: (Math.PI * 5) / 3,
  Templar: (Math.PI * 5) / 3
}
