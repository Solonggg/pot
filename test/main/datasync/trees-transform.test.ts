/**
 * trees 域 transform 形状单测（应用内数据同步 · 第三阶段）：
 * 用注入的 fetchText（内存 fixtures）驱动共享 buildTrees，覆盖版本解析（渲染脚本 poe2version →
 * 探测确认）、节点预计算坐标、单向邻接归一、三语 name/stats 合并与图标 URL 收集，
 * 与管线产出一致（同一 transform 模块保证）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { pool } from '../../../pipeline/lib/pool.mjs'
import { buildTrees } from '../../../pipeline/lib/trees.mjs'

/** 合成一棵最小可用树（101 节点满足 probeVersion 的 >100 门槛）；节点 50 为显要 + 三语 + 图标 + 邻接。 */
function makeTree(lang: 'us' | 'cn' | 'tw'): unknown {
  const nodes: Record<string, unknown> = {}
  for (let i = 0; i <= 100; i++) {
    nodes[String(i)] = { skill: i, group: 1, orbit: 0, orbitIndex: 0, name: `Node ${i}`, stats: [], out: [] }
  }
  const name = { us: 'Strength', cn: '力量', tw: '力量' }[lang]
  const stats = { us: ['+10 to Strength'], cn: ['+10 力量'], tw: ['+10 力量'] }[lang]
  nodes['50'] = {
    skill: 50,
    group: 1,
    orbit: 0,
    orbitIndex: 0,
    name,
    stats,
    out: ['51'],
    isNotable: true,
    icon: 'https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/passives/Foo.webp'
  }
  return {
    constants: { skillsPerOrbit: [1], orbitRadii: [0] },
    groups: { '1': { x: 0, y: 0 } },
    nodes,
    points: {},
    jewelSlots: [],
    min_x: 0,
    min_y: 0,
    max_x: 0,
    max_y: 0,
    imageZoomLevels: [],
    classes: []
  }
}

/** 按 URL 路由内存 fixtures：渲染脚本 → poe2version；/data/ 端点 → 树 JSON（按语言）；其余 → 树页 html。 */
async function fetchText(url: string): Promise<{ text: string; cached: boolean }> {
  if (url.endsWith('.js')) return { text: 'new X({poe2version:"4.5"})', cached: false }
  if (url.includes('/data/')) {
    const lang = url.includes('data_cn') ? 'cn' : url.includes('data_tw') ? 'tw' : 'us'
    return { text: JSON.stringify(makeTree(lang)), cached: false }
  }
  return { text: '<script src="https://poe2db.tw/_next/passive-skill-tree.abc.js"></script>', cached: false }
}

describe('buildTrees transform 形状', () => {
  it('版本解析 + 双树节点 + 显要节点三语/邻接/图标', async () => {
    const res = await buildTrees({ fetchText, pool })

    expect(res.version).toBe('4.5')
    expect(Object.keys(res.passive.nodes).length).toBe(101)
    expect(Object.keys(res.atlas.nodes).length).toBe(101)

    const n = res.passive.nodes['50']
    expect(n.kind).toBe('notable')
    expect(n.name.en).toBe('Strength')
    expect(n.name.cn).toBe('力量')
    expect(n.stats.en).toEqual(['+10 to Strength'])
    expect(n.stats.cn).toEqual(['+10 力量'])
    // 单向邻接归一：out=[{id,orbit}]
    expect(n.out).toEqual([{ id: '51', orbit: 0 }])
    // 预计算坐标（orbit 0 / radius 0 / group 原点 → 0,0）
    expect(n.x).toBe(0)
    expect(n.y).toBe(0)
    // 图标 URL 收集（本模块内仍为 CDN URL，本地化由调用方处理）
    expect(n.icon).toBe('https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/passives/Foo.webp')
    expect(res.iconUrls.has('https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/passives/Foo.webp')).toBe(true)
    // 图集键美术路径：/image/ 后的相对路径、扩展名归一 .png（供渲染端拼 <类别>Active/Inactive:）
    expect((res.passive.nodes['50'] as { iconPath?: string }).iconPath).toBe(
      'Art/2DArt/SkillIcons/passives/Foo.png'
    )
  })
})
