/**
 * 异界探索节点与连线持久化缓存（userData/atlas-graph-cache.json）：
 * 解决 PoE2 1.0 流式视口卸载导致视野外区块消失的问题，支持跨会话记住已扫区块、招募兵种与藏身处奖励。
 * author: wangjie
 */
import { join } from 'path'
import { renameSync } from 'fs'
import { mkdir, open, unlink } from 'fs/promises'
import { emptyAtlasGraph, gridToWorld, type AtlasNodeRecord, type PersistedAtlasGraph } from '@shared/atlas-nav'
import { readJson, writeJsonAtomic } from '../lib/storage'

const CACHE_NAME = 'atlas-graph-cache.json'

export function atlasGraphCachePath(userDataDir: string): string {
  return join(userDataDir, CACHE_NAME)
}

export function loadAtlasGraphCache(userDataDir: string): PersistedAtlasGraph {
  const raw = readJson<PersistedAtlasGraph | null>(atlasGraphCachePath(userDataDir), null)
  if (!raw || raw.version !== 1 || !raw.nodes || typeof raw.nodes !== 'object' || !Array.isArray(raw.edges)) {
    return emptyAtlasGraph()
  }
  // 升级旧缓存的世界坐标为 45° 等距屏幕对齐坐标，并清理旧版探针产生的全 0 假招募索引
  for (const [key, node] of Object.entries(raw.nodes)) {
    if (!node || !Number.isInteger(node.gridX) || !Number.isInteger(node.gridY) ||
        key !== node.gridX + ',' + node.gridY || typeof node.areaId !== 'string') {
      delete raw.nodes[key]
    } else node.key = key
  }
  const nodes = Object.values(raw.nodes)
  const recruits = nodes.filter((n) => n.kind === 'recruit' && n.recruitRow != null)
  const allZeroRecruits = recruits.length >= 5 && recruits.every((n) => n.recruitRow === 0)
  for (const n of nodes) {
    const w = gridToWorld(n.gridX, n.gridY)
    Reflect.deleteProperty(n, 'worldZ')
    n.worldX = w.x
    n.worldY = w.y
    n.loaded = false
    n.screenX = null
    n.screenY = null
    if (allZeroRecruits && n.kind === 'recruit') n.recruitRow = null
  }
  return raw
}

// 只保存原始网格与业务数据。小地图投影和当前视野随会话变化，加载时重建。
function storedNode(node: AtlasNodeRecord) {
  const { worldX, worldY, screenX, screenY, loaded, pinVisible, ...record } = node
  return record
}

export function saveAtlasGraphCache(userDataDir: string, graph: PersistedAtlasGraph): void {
  const nodes = Object.fromEntries(Object.entries(graph.nodes).map(([key, n]) => [key, storedNode(n)]))
  writeJsonAtomic(atlasGraphCachePath(userDataDir), { ...graph, nodes })
}

/** 图合并时生成新对象。保存旧快照分批序列化，异步写盘，清空和退出时让未提交的旧写入作废。 */
export class AtlasCacheWriter {
  private generation = 0
  private saving = false

  get busy(): boolean { return this.saving }

  replace(dir: string, graph: PersistedAtlasGraph): void {
    this.generation++
    saveAtlasGraphCache(dir, graph)
  }

  async save(dir: string, graph: PersistedAtlasGraph): Promise<void> {
    if (this.saving) throw new Error('Atlas cache write in progress')
    this.saving = true
    const id = ++this.generation
    const file = atlasGraphCachePath(dir)
    const temp = file + '.' + process.pid + '.' + id + '.tmp'
    try {
      await mkdir(dir, { recursive: true })
      const out = await open(temp, 'w')
      try {
        const keys = Object.keys(graph.nodes)
        await out.writeFile('{"version":1,"updatedAt":' + JSON.stringify(graph.updatedAt) + ',"nodes":{')
        for (let i = 0; i < keys.length && id === this.generation; i += 384) {
          const chunk = keys.slice(i, i + 384).map((k) => JSON.stringify(k) + ':' + JSON.stringify(storedNode(graph.nodes[k])))
          await out.writeFile((i ? ',' : '') + chunk.join(','))
        }
        await out.writeFile('},"edges":[')
        for (let i = 0; i < graph.edges.length && id === this.generation; i += 1024) {
          await out.writeFile((i ? ',' : '') + JSON.stringify(graph.edges.slice(i, i + 1024)).slice(1, -1))
        }
        await out.writeFile(']}')
      } finally {
        await out.close()
      }
      if (id === this.generation) renameSync(temp, file)
    } finally {
      this.saving = false
      await unlink(temp).catch(() => {})
    }
  }
}
