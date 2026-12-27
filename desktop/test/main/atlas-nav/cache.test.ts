import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { AtlasCacheWriter, loadAtlasGraphCache } from '@main/atlas-nav/cache'
import { emptyAtlasGraph, gridToWorld, mergeAtlasGraph, type AtlasNodeRecord } from '@shared/atlas-nav'

const folders: string[] = []
function cacheDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pot-atlas-cache-'))
  folders.push(dir)
  return dir
}
afterEach(() => { for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const node = (x: number): AtlasNodeRecord => ({
  key: x + ',7', gridX: x, gridY: 7, worldX: 0, worldY: 0, loaded: true, pinVisible: true,
  areaId: 'MapCrypt', name: '静谧陵墓', kind: 'normal', biome: 0, accessible: false,
  completed: x === 3, failed: x === 4, lastSeenAt: 0
})

describe('异界缓存', () => {
  it('分批写入节点与连线，重新打开后保留状态和原始坐标，离线节点不再标为已加载', async () => {
    const dir = cacheDir()
    const nodes = Array.from({ length: 1401 }, (_, i) => node(i - 700))
    const edges = nodes.slice(1).map((n, i): [string, string] => [nodes[i].key, n.key])
    const { graph } = mergeAtlasGraph(emptyAtlasGraph(), nodes, edges, 1234)
    await new AtlasCacheWriter().save(dir, graph)
    const raw = JSON.parse(readFileSync(join(dir, 'atlas-graph-cache.json'), 'utf8'))
    expect(raw.nodes['-116,7']).toMatchObject({ gridX: -116, gridY: 7 })
    for (const prop of ['worldX', 'worldY', 'worldZ', 'loaded', 'pinVisible', 'screenX', 'screenY']) {
      expect(raw.nodes['-116,7']).not.toHaveProperty(prop)
    }
    const loaded = loadAtlasGraphCache(dir)
    expect(loaded.edges).toEqual(graph.edges)
    expect(Object.keys(loaded.nodes)).toHaveLength(nodes.length)
    expect(loaded.nodes['3,7']).toMatchObject({ completed: true, loaded: false, lastSeenAt: 1234 })
    expect(loaded.nodes['4,7'].failed).toBe(true)
    expect(loaded.nodes['-116,7'].worldX).toBe(gridToWorld(-116, 7).x)
  })

  it('清空或退出时旧的异步写入不会覆盖新快照', async () => {
    const dir = cacheDir()
    const writer = new AtlasCacheWriter()
    const pending = writer.save(dir, mergeAtlasGraph(emptyAtlasGraph(), [node(3)], []).graph)
    writer.replace(dir, emptyAtlasGraph())
    await pending
    expect(loadAtlasGraphCache(dir).nodes).toEqual({})
    expect(readdirSync(dir)).toEqual(['atlas-graph-cache.json'])
  })

  it('招募行变更时不复用旧兵种和余量', () => {
    const post = { ...node(5), kind: 'recruit' as const, recruitRow: 93 }
    const old = mergeAtlasGraph(emptyAtlasGraph(), [{ ...post, recruitTroopId: 'A/B', recruitUnits: 3 }], [])
    const fresh = mergeAtlasGraph(old.graph, [{ ...post, recruitRow: 95 }], [])
    expect(fresh.graph.nodes[post.key]).toMatchObject({ recruitTroopId: null, recruitUnits: null, recruitRow: 95 })
  })
})
