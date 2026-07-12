/**
 * trees 域 transform 形状单测（应用内数据同步 · 第三阶段）：
 * 用注入的 fetchText（内存 fixtures）驱动共享 buildTrees，覆盖版本解析（渲染脚本 poe2version →
 * 探测确认）、节点预计算坐标、单向邻接归一、三语 name/stats 合并与图标 URL 收集，
 * 与管线产出一致（同一 transform 模块保证）。另覆盖官网 internal-api 权威合并
 * （x/y 覆盖、masteryEffect/mco/unlock、升华 offset/unused/flavour；官方缺失时降级同旧版）。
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

/** 合成带职业/升华与特征节点的 poe2db 树（供官网合并用例；三语同形，本用例不校验 cn/tw 差异）。 */
function makeTreeWithClass(): unknown {
  const nodes: Record<string, unknown> = {}
  for (let i = 0; i <= 100; i++) {
    nodes[String(i)] = { skill: i, group: 1, orbit: 0, orbitIndex: 0, name: `Node ${i}`, stats: [], out: [] }
  }
  nodes['50'] = { skill: 50, group: 1, orbit: 0, orbitIndex: 0, name: 'Notable', stats: [], out: [], isNotable: true }
  nodes['60'] = { skill: 60, group: 1, orbit: 0, orbitIndex: 0, name: 'Mastery', stats: [], out: [], isMastery: true }
  nodes['70'] = { skill: 70, group: 1, orbit: 0, orbitIndex: 0, name: 'Choice', stats: [], out: [] }
  nodes['80'] = { skill: 80, group: 1, orbit: 0, orbitIndex: 0, name: 'Locked', stats: [], out: [] }
  const cls = {
    name: 'Ranger',
    base_str: 14,
    base_dex: 26,
    base_int: 14,
    // Ranger2 为废弃升华：poe2db en 名带 [DNT-UNUSED]（三语文件均如此）
    ascendancies: [
      { id: 'Ranger1', name: 'Deadeye' },
      { id: 'Ranger2', name: '[DNT-UNUSED]Ranger2' }
    ]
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
    classes: [cls]
  }
}

/** 官网 internal-api 权威 fixture（结构 {context:{data:{nodes,classes,...}}}）。 */
const officialFixture = {
  context: {
    data: {
      nodes: {
        // 精确坐标覆盖预计算（预计算恒为 0,0；官方给非零 → Math.round）
        '50': { skill: 50, x: 1234.4, y: -5678.6 },
        // mastery 专精特效贴图
        '60': {
          skill: 60,
          x: 10,
          y: 20,
          activeEffectImage: 'Art/2DArt/UIImages/InGame/PassiveMastery/MasteryX.png'
        },
        // 多选升华选项
        '70': { skill: 70, x: 0, y: 0, isMultipleChoiceOption: true, isBlighted: true },
        // 解锁约束（升华 + 前置节点，数字 id 转字符串）
        '80': { skill: 80, x: 0, y: 0, unlockConstraint: { nodes: [5571], ascendancy: 'Ranger1' } }
      },
      classes: [
        {
          name: 'Ranger',
          image_offset_x: -536,
          image_offset_y: -281.92,
          ascendancies: [
            {
              id: 'Ranger1',
              name: 'Deadeye',
              offsetX: -1153.55,
              offsetY: -666,
              flavourText: 'A woman can change the world with a single well-placed arrow.',
              flavourTextColour: 'cecdff',
              flavourTextSize: 135,
              flavourTextRect: { x: 0, y: -600, width: 1000, height: 500 }
            },
            { id: 'Ranger2', name: null }
          ]
        }
      ]
    }
  }
}

/** 路由：官网端点 → officialFixture；渲染脚本/data/树页同旧。 */
function fetchTextOfficial(withOfficial: boolean) {
  return async (url: string): Promise<{ text: string; cached: boolean }> => {
    if (url.includes('/internal-api/')) {
      if (!withOfficial) throw new Error('official endpoint 502') // 模拟官网不可达 → 降级
      return { text: JSON.stringify(officialFixture), cached: false }
    }
    if (url.endsWith('.js')) return { text: 'new X({poe2version:"4.5"})', cached: false }
    if (url.includes('/data/')) {
      return { text: JSON.stringify(makeTreeWithClass()), cached: false }
    }
    return { text: '<script src="https://poe2db.tw/_next/passive-skill-tree.abc.js"></script>', cached: false }
  }
}

describe('buildTrees 官网 internal-api 权威合并', () => {
  it('x/y 官方优先 + masteryEffect/mco/blighted/unlock + 升华 offset/unused/flavour + artOffset', async () => {
    const res = await buildTrees({ fetchText: fetchTextOfficial(true), pool })

    // 官方 x/y 覆盖预计算（预计算恒 0,0）
    const n50 = res.passive.nodes['50'] as { x: number; y: number }
    expect(n50.x).toBe(1234) // Math.round(1234.4)
    expect(n50.y).toBe(-5679) // Math.round(-5678.6)

    // mastery 专精特效贴图
    const n60 = res.passive.nodes['60'] as { masteryEffect?: string }
    expect(n60.masteryEffect).toBe('Art/2DArt/UIImages/InGame/PassiveMastery/MasteryX.png')

    // 多选选项 + blighted
    const n70 = res.passive.nodes['70'] as { mco?: true; blighted?: true }
    expect(n70.mco).toBe(true)
    expect(n70.blighted).toBe(true)

    // 解锁约束归一：nodes 数字转字符串
    const n80 = res.passive.nodes['80'] as { unlock?: { ascendancy?: string; nodes?: string[] } }
    expect(n80.unlock).toEqual({ ascendancy: 'Ranger1', nodes: ['5571'] })

    // 职业立绘偏移 + 升华 offset/flavour/unused
    const cls = res.passive.classes[0] as {
      artOffsetX?: number
      artOffsetY?: number
      ascendancies: Array<{
        id: string
        offsetX?: number
        offsetY?: number
        unused?: true
        flavour?: { text: string; colour?: string; size?: number; rect?: unknown }
      }>
    }
    expect(cls.artOffsetX).toBe(-536)
    expect(cls.artOffsetY).toBe(-281.92)
    const r1 = cls.ascendancies[0]
    expect(r1.offsetX).toBeCloseTo(-1153.55)
    expect(r1.offsetY).toBe(-666)
    expect(r1.flavour?.colour).toBe('cecdff')
    expect(r1.flavour?.size).toBe(135)
    expect(r1.flavour?.rect).toEqual({ x: 0, y: -600, width: 1000, height: 500 })
    // 废弃升华：官方 name===null（Ranger2）标 unused
    const r2 = cls.ascendancies[1]
    expect(r2.unused).toBe(true)

    // stats 记 officialMerged
    expect((res.stats as { passive: { officialMerged: boolean } }).passive.officialMerged).toBe(true)
  })

  it('官网端点不可达时优雅降级（x/y 回退预计算，无官方独有字段，行为同旧版）', async () => {
    const res = await buildTrees({ fetchText: fetchTextOfficial(false), pool })

    // 无官方 → x/y 回退预计算（orbit0/radius0/group 原点 → 0,0）
    const n50 = res.passive.nodes['50'] as { x: number; y: number; masteryEffect?: string }
    expect(n50.x).toBe(0)
    expect(n50.y).toBe(0)
    expect(n50.masteryEffect).toBeUndefined()

    // mco/unlock/blighted 均不落
    const n70 = res.passive.nodes['70'] as { mco?: true }
    expect(n70.mco).toBeUndefined()

    // 升华仅保留三语 name（无 offset/flavour）；但 poe2db en 名含 [DNT 的 Ranger2 仍标 unused（不依赖官方）
    const cls = res.passive.classes[0] as {
      artOffsetX?: number
      ascendancies: Array<{ offsetX?: number; unused?: true }>
    }
    expect(cls.artOffsetX).toBeUndefined()
    expect(cls.ascendancies[0].offsetX).toBeUndefined()
    expect(cls.ascendancies[1].unused).toBe(true)

    expect((res.stats as { passive: { officialMerged: boolean } }).passive.officialMerged).toBe(false)
  })
})
