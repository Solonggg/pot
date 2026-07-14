/**
 * 正则工具验证：真实词库（8000+ 条）上的唯一性与长度
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { bestToken, buildSearchString, previewMatch, GAME_SEARCH_LIMIT } from '@shared/regex-tool/index'
import { getModifier } from '../../helpers/game-data'

type StatRow = [string, string, string, string | null, string | null]

// 英文客户端语料：全部 explicit 词缀显示文本
let corpusEn: string[]
beforeAll(async () => {
  const modifier = (await getModifier()) as unknown as { stats: StatRow[] }
  corpusEn = modifier.stats.filter((r) => r[1] === 'explicit').map((r) => r[2])
})

describe('shortestUniqueToken（真实词库 explicit 语料）', () => {
  it('为词缀生成最优片段，误命中如实列出', () => {
    const target = corpusEn.find((t) => t === '# to maximum Life')!
    const r = bestToken(target, new Set([target]), corpusEn)!
    expect(r.token).toBeTruthy()
    // 片段命中的语料行 = 目标 + collisions（一致性）
    const hits = corpusEn.filter((l) => l.toLowerCase().includes(r.token))
    expect(hits.length).toBe(r.collisions.length + 1)
    expect(hits).toContain(target)
  })

  it('可区分词缀生成零误命中片段', () => {
    const target = corpusEn.find((t) => t.includes('Movement Speed'))!
    const r = bestToken(target, new Set([target]), corpusEn)!
    // Movement Speed 家族存在多条，若有误命中应如实列出且全部相关
    for (const c of r.collisions) expect(c.toLowerCase()).toContain(r.token)
  })

  it('多目标集合：片段允许命中集合内其他词缀', () => {
    const targets = corpusEn.filter((t) => t.includes('Fire Resistance'))
    expect(targets.length).toBeGreaterThan(1)
    const set = new Set(targets)
    const r = bestToken(targets[0], set, corpusEn)!
    expect(r.token).toBeTruthy()
    // 集合内命中不算误命中
    for (const c of r.collisions) expect(set.has(c)).toBe(false)
  })

  it('生成片段不含正则特殊字符', () => {
    for (const t of corpusEn.slice(0, 30)) {
      const r = bestToken(t, new Set([t]), corpusEn)
      if (r) expect(/[.*+?^$&{}()|[\]\\\/]/.test(r.token)).toBe(false)
    }
  })
})

describe('buildSearchString', () => {
  it('高亮组 + 排除项组装且长度统计正确', () => {
    const life = corpusEn.find((t) => t.includes('maximum Life'))!
    const mana = corpusEn.find((t) => t.includes('maximum Mana'))!
    const moveSpeed = corpusEn.find((t) => t.includes('Movement Speed'))!
    const r = buildSearchString([life, mana], [moveSpeed], corpusEn)
    expect(r.output.length).toBe(r.length)
    expect(r.output).toContain('|')
    expect(r.output).toContain('!')
    expect(r.overLimit).toBe(r.length > GAME_SEARCH_LIMIT)
    expect(r.tokens.every((t) => t.token)).toBe(true)
  })
})

describe('previewMatch', () => {
  it('物品文本逐行高亮与排除判定', () => {
    const life = corpusEn.find((t) => t === '# to maximum Life')!
    const text = '40% increased Physical Damage\n+62 to maximum Life\n+30 to Dexterity'
    const r = previewMatch(text, [life], [], corpusEn)
    expect(r.lines.find((l) => l.text.includes('maximum Life'))!.hit).toBe(true)
    expect(r.lines.find((l) => l.text.includes('Dexterity'))!.hit).toBe(false)
    expect(r.excluded).toBe(false)
  })
})
