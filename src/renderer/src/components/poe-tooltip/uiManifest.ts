/**
 * UI 素材清单（头框/分隔线切片）：逻辑名 → ui/ 目录内裸文件名。
 * 清单是随包分发的静态 JSON（resources/fx-assets/ui/manifest.json），经 pot-icon://r/
 * 协议 fetch 一次、模块级缓存；加载具体资产时自行拼 "ui/" 前缀交给 fxAssetSrc。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import { fxAssetSrc } from '../../lib/icon'

/** 逻辑名 → 裸文件名映射（如 { ui_gemhover_title: "gemhover_title.webp" }）。 */
export type UiManifest = Record<string, string>

let cache: UiManifest | null = null
let inflight: Promise<UiManifest> | null = null

/** 拉取并缓存 manifest；失败返回空表（不阻塞渲染，缺素材时 header 无背景但布局不塌）。 */
function loadManifest(): Promise<UiManifest> {
  if (cache) return Promise.resolve(cache)
  if (inflight) return inflight
  const url = fxAssetSrc('ui/manifest.json')
  inflight = fetch(url as string)
    .then((r) => (r.ok ? (r.json() as Promise<UiManifest>) : {}))
    .catch(() => ({}))
    .then((m) => {
      cache = m
      return m
    })
  return inflight
}

/** 订阅 manifest：加载完成后触发一次重渲染（首帧返回已缓存值或 null）。 */
export function useUiManifest(): UiManifest | null {
  const [manifest, setManifest] = useState<UiManifest | null>(cache)
  useEffect(() => {
    if (cache) {
      if (manifest !== cache) setManifest(cache)
      return
    }
    let alive = true
    void loadManifest().then((m) => {
      if (alive) setManifest(m)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return manifest
}

/**
 * 逻辑名 → 可用的 pot-icon src；manifest 未就绪或缺该键时返回 undefined。
 * 值为 ui/ 内裸文件名，此处补 "ui/" 前缀。
 */
export function uiAssetSrc(manifest: UiManifest | null, logical: string): string | undefined {
  const file = manifest?.[logical]
  if (!file) return undefined
  return fxAssetSrc(`ui/${file}`)
}
