/**
 * 异界探索节点与连线持久化缓存（userData/atlas-graph-cache.json）：
 * 解决 PoE2 1.0 流式视口卸载导致视野外区块消失的问题，支持跨会话记住已扫区块、招募兵种与藏身处奖励。
 * author: wangjie
 */
import { join } from 'path'
import { emptyAtlasGraph, type PersistedAtlasGraph } from '@shared/atlas-nav'
import { readJson, writeJsonAtomic } from '../lib/storage'

const CACHE_NAME = 'atlas-graph-cache.json'

export function atlasGraphCachePath(userDataDir: string): string {
  return join(userDataDir, CACHE_NAME)
}

export function loadAtlasGraphCache(userDataDir: string): PersistedAtlasGraph {
  const raw = readJson<PersistedAtlasGraph | null>(atlasGraphCachePath(userDataDir), null)
  if (!raw || raw.version !== 1 || typeof raw.nodes !== 'object' || !Array.isArray(raw.edges)) {
    return emptyAtlasGraph()
  }
  return raw
}

export function saveAtlasGraphCache(userDataDir: string, graph: PersistedAtlasGraph): void {
  writeJsonAtomic(atlasGraphCachePath(userDataDir), graph)
}

export function clearAtlasGraphCache(userDataDir: string): PersistedAtlasGraph {
  const empty = emptyAtlasGraph()
  saveAtlasGraphCache(userDataDir, empty)
  return empty
}
