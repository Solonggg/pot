/**
 * PatchPlan 生成单测：mock sidecar 的 list/extract，验证一次 list 合并 filter、
 * TS 侧分发（选择器展开）、保护过滤、去重、统计、indexFile 透传与变换进度推送。
 * author: wangjie
 */
import { readFileSync } from 'fs'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { ListResult } from '@main/gamefiles/types'
import { encodeUtf16Bom, decodeUtf16 } from '@main/fx/transforms'

// mock sidecar：list 返回预置文件表（新契约：filter 为前缀数组，一次调用列全，TS 侧分发）；
// extractMapped 把请求的路径当作"已提取"，磁盘内容由内存表提供
// （变换循环会 readFileSync，故用真实临时文件承载）。
const listMock = vi.fn<(dir: string, filter?: string | string[]) => Promise<ListResult>>()
const extractMappedMock = vi.fn<
  (dir: string, work: string, paths: string[], indexFile?: string) => Promise<Record<string, string>>
>()
vi.mock('@main/gamefiles/sidecar', () => ({
  list: (...a: [string, (string | string[])?]) => listMock(...a),
  extractMapped: (...a: [string, string, string[], string?]) => extractMappedMock(...a)
}))

import { buildFxPlan } from '@main/fx/plan'
import { mkdtempSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

/** 内存文件系统：路径 → 字节；extract 时按 basename 平铺写盘。 */
let vfs: Record<string, Buffer>
let workDir: string

beforeEach(() => {
  listMock.mockReset()
  extractMappedMock.mockReset()
  vfs = {}
  workDir = mkdtempSync(join(tmpdir(), 'pot-fx-test-'))

  // extractMapped：模拟真实实现——每路径写到独立子目录（避免同 basename 覆盖），
  // 返回 { path → 磁盘绝对路径 } 的下标映射。缺失文件按真实契约会导致数量不符抛错，
  // 但本测试的 vfs 覆盖所有 list 出的路径，故此处只映射存在的文件。
  extractMappedMock.mockImplementation(async (_dir, work, paths) => {
    const out: Record<string, string> = {}
    paths.forEach((p, i) => {
      const bytes = vfs[p]
      if (!bytes) return
      const dir = join(work, String(i))
      mkdirSync(dir, { recursive: true })
      const disk = join(dir, p.split('/').pop() as string)
      writeFileSync(disk, bytes)
      out[p] = disk
    })
    return out
  })
})

function listResult(paths: string[]): ListResult {
  return {
    ok: true,
    count: paths.length,
    files: paths.map((p) => ({ path: p, size: (vfs[p]?.length ?? 0), bundle: 'B' }))
  }
}

describe('buildFxPlan', () => {
  it('particles 类：命中 .pet/.trl，保护前缀跳过，统计正确', async () => {
    const clean = 'metadata/particles/fireball/a.pet'
    const protectedP = 'metadata/particles/monster_effects/league_legion/rewardsystem/b.pet'
    vfs[clean] = encodeUtf16Bom('particle data here')
    vfs[protectedP] = encodeUtf16Bom('protected')
    // 也放一个非目标 .ao，确认选择器不选它
    vfs['metadata/particles/fireball/a.ao'] = encodeUtf16Bom('anim')

    listMock.mockImplementation(async () =>
      listResult([clean, protectedP, 'metadata/particles/fireball/a.ao'])
    )

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: ['particles'],
      skillDirs: [],
      workDir
    })

    const stat = res.categoryStats[0]
    expect(stat.matched).toBe(2) // 两个 .pet（.ao 不算命中）
    expect(stat.protectedSkipped).toBe(1) // rewardsystem 被保护
    expect(stat.changed).toBe(1) // 只有 clean 进 plan
    expect(res.plan.replacements).toHaveLength(1)
    expect(res.plan.replacements[0].path).toBe(clean)
    // 置空产物 = BOM+"0"
    const out = readFileSync(res.plan.replacements[0].srcFile)
    expect([...out]).toEqual([0xff, 0xfe, 0x30, 0x00])
  })

  it('effects 类：真实剥块，无变化文件不进 plan', async () => {
    // 有非白名单块 → 会变
    const withParticle =
      'version 3\nclient\n{\n\tClientAnimationController\n\t{\n\t}\n\tParticleEffects\n\t{\n\t\tx=1\n\t}\n}'
    // 无 client 块 → 不变，不该进 plan
    const noClient = 'version 3\nBaseAnimationEvents\n{\n}'
    const p1 = 'metadata/effects/spells/fireball/a.ao'
    const p2 = 'metadata/effects/spells/frost/b.ao'
    vfs[p1] = encodeUtf16Bom(withParticle)
    vfs[p2] = encodeUtf16Bom(noClient)
    listMock.mockImplementation(async () => listResult([p1, p2]))

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: ['effects'],
      skillDirs: [],
      workDir
    })

    expect(res.categoryStats[0].matched).toBe(2)
    expect(res.categoryStats[0].changed).toBe(1) // 只有 p1 变了
    expect(res.plan.replacements.map((r) => r.path)).toEqual([p1])
    const t = decodeUtf16(readFileSync(res.plan.replacements[0].srcFile))
    expect(t).not.toContain('ParticleEffects')
  })

  it('去重：同一路径被多类命中只进一次 plan（一次 list 合并两类 filter）', async () => {
    // allSounds 与 skillSounds 都会命中 spells 下的 .ao
    const p = 'metadata/effects/spells/fireball/a.ao'
    vfs[p] = encodeUtf16Bom(
      'client\n{\n\tSoundEvents\n\t{\n\t\tx=1\n\t}\n}'
    )
    listMock.mockImplementation(async () => listResult([p]))

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: ['allSounds', 'skillSounds'],
      skillDirs: [],
      workDir
    })

    // list 只调一次，filter 为两类 listFilter 合并数组。
    expect(listMock).toHaveBeenCalledTimes(1)
    expect(listMock).toHaveBeenCalledWith('F:/g/Bundles2', [
      'metadata/',
      'metadata/effects/spells/'
    ])
    // 两类都 matched=1，但 plan 只有 1 条替换（去重），提取也只有一次、一条路径。
    expect(res.categoryStats[0].matched).toBe(1)
    expect(res.categoryStats[1].matched).toBe(1)
    expect(res.plan.replacements).toHaveLength(1)
    expect(res.totalReplacements).toBe(1)
    expect(extractMappedMock).toHaveBeenCalledTimes(1)
    expect(extractMappedMock.mock.calls[0][2]).toEqual([p])
  })

  it('大类 + 技能合并为一次 list（filter = 各类 listFilter + 技能 dir/），提取聚合为一次', async () => {
    const pet = 'metadata/particles/fireball/a.pet'
    const skillAo = 'metadata/effects/spells/arc/b.ao'
    vfs[pet] = encodeUtf16Bom('particle data')
    vfs[skillAo] = encodeUtf16Bom('client\n{\n\tParticleEffects\n\t{\n\t\tx=1\n\t}\n}')
    listMock.mockImplementation(async () => listResult([pet, skillAo]))

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: ['particles'],
      skillDirs: ['metadata/effects/spells/arc'],
      workDir
    })

    expect(listMock).toHaveBeenCalledTimes(1)
    expect(listMock).toHaveBeenCalledWith('F:/g/Bundles2', [
      'metadata/particles/',
      'metadata/effects/spells/arc/'
    ])
    // 大类与技能 targets 聚合为一次提取。
    expect(extractMappedMock).toHaveBeenCalledTimes(1)
    expect(extractMappedMock.mock.calls[0][2]).toEqual([pet, skillAo])
    expect(res.categoryStats[0].changed).toBe(1)
    expect(res.skillStat.changed).toBe(1)
  })

  it('indexFile 透传 extractMapped（patched 态从备份基线提原始内容）', async () => {
    const pet = 'metadata/particles/fireball/a.pet'
    vfs[pet] = encodeUtf16Bom('particle data')
    listMock.mockImplementation(async () => listResult([pet]))

    await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: ['particles'],
      skillDirs: [],
      workDir,
      indexFile: 'C:/bak/_.index.bin'
    })

    expect(extractMappedMock.mock.calls[0][3]).toBe('C:/bak/_.index.bin')
  })

  it('onProgress：变换循环节流推送，最后一定推 done=total', async () => {
    // 7 个 .pet：step = max(1, min(200, ceil(7/20))) = 1 → 每文件推一次。
    const paths = Array.from({ length: 7 }, (_, i) => `metadata/particles/x/p${i}.pet`)
    for (const p of paths) vfs[p] = encodeUtf16Bom(`data ${p}`)
    listMock.mockImplementation(async () => listResult(paths))
    const events: [number, number][] = []

    await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: ['particles'],
      skillDirs: [],
      workDir,
      onProgress: (done, total) => events.push([done, total])
    })

    expect(events.length).toBeGreaterThan(0)
    // 单调不减，最后一条 done === total === 7。
    for (let i = 1; i < events.length; i++) {
      expect(events[i][0]).toBeGreaterThanOrEqual(events[i - 1][0])
    }
    expect(events[events.length - 1]).toEqual([7, 7])
  })

  it('onProgress：空目标也推终态 (0,0) 让 UI 收尾', async () => {
    listMock.mockImplementation(async () => listResult([]))
    const events: [number, number][] = []
    await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: ['particles'],
      skillDirs: [],
      workDir,
      onProgress: (done, total) => events.push([done, total])
    })
    expect(events).toEqual([[0, 0]])
  })

  it('skillDims：trails 关时 .trl 不入选，particles 开时 .pet 入选', async () => {
    const dir = 'metadata/effects/spells/arc'
    const pet = `${dir}/a.pet`
    const trl = `${dir}/b.trl`
    vfs[pet] = encodeUtf16Bom('pet')
    vfs[trl] = encodeUtf16Bom('trl')
    listMock.mockImplementation(async () => listResult([pet, trl]))

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: [],
      skillDirs: [dir],
      skillDims: { [dir]: ['particles'] }, // 仅 particles：.trl 不选
      workDir
    })

    const paths = res.plan.replacements.map((r) => r.path)
    expect(paths).toContain(pet)
    expect(paths).not.toContain(trl)
  })

  it('skillDims：空维度数组 → 该目录零目标', async () => {
    const dir = 'metadata/effects/spells/arc'
    const pet = `${dir}/a.pet`
    const ao = `${dir}/c.ao`
    vfs[pet] = encodeUtf16Bom('pet')
    vfs[ao] = encodeUtf16Bom('client\n{\n\tParticleEffects\n\t{\n\t\tx=1\n\t}\n}')
    listMock.mockImplementation(async () => listResult([pet, ao]))

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: [],
      skillDirs: [dir],
      skillDims: { [dir]: [] }, // 空维度：无目标
      workDir
    })

    expect(res.plan.replacements).toHaveLength(0)
    expect(res.skillStat.changed).toBe(0)
  })

  it('skillDims：缺省条目走 DEFAULT_FX_DIMS（全视觉→.ao 剥 client 块）', async () => {
    const dir = 'metadata/effects/spells/arc'
    const ao = `${dir}/c.ao`
    vfs[ao] = encodeUtf16Bom(
      'client\n{\n\tClientAnimationController\n\t{\n\t\tk=1\n\t}\n\tParticleEffects\n\t{\n\t\tx=1\n\t}\n}'
    )
    listMock.mockImplementation(async () => listResult([ao]))

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: [],
      skillDirs: [dir], // 无 skillDims → DEFAULT_FX_DIMS（含全部视觉维度）
      workDir
    })

    const t = decodeUtf16(readFileSync(res.plan.replacements[0].srcFile))
    // 全视觉维度 → 剥 client 非白名单块：ParticleEffects 整块删除，白名单块保留。
    expect(t).not.toContain('ParticleEffects')
    expect(t).toContain('ClientAnimationController')
  })

  it('skillDims：部分维度 .ao 按 aoStripDims 只清对应块体', async () => {
    const dir = 'metadata/effects/spells/arc'
    const ao = `${dir}/c.ao`
    vfs[ao] = encodeUtf16Bom(
      'client\n{\n\tParticleEffects\n\t{\n\t\tx=1\n\t}\n\tLights\n\t{\n\t\ty=1\n\t}\n}'
    )
    listMock.mockImplementation(async () => listResult([ao]))

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: [],
      skillDirs: [dir],
      skillDims: { [dir]: ['particles'] }, // 仅 particles：清 ParticleEffects 块体，Lights 保留
      workDir
    })

    const t = decodeUtf16(readFileSync(res.plan.replacements[0].srcFile))
    expect(t).toContain('ParticleEffects {}')
    expect(t).toContain('y=1') // Lights 块体保留
  })

  it('技能定向：屏蔽某技能目录，按扩展名选变换器；开机场景跳过', async () => {
    const ao = 'metadata/effects/spells/fireball/a.ao'
    const pet = 'metadata/effects/spells/fireball/b.pet'
    const epk = 'metadata/effects/spells/fireball/c.epk'
    const startup = 'metadata/effects/spells/fireball/char_selection/d.pet'
    vfs[ao] = encodeUtf16Bom('client\n{\n\tParticleEffects\n\t{\n\t\tx=1\n\t}\n}')
    vfs[pet] = encodeUtf16Bom('pet data')
    vfs[epk] = encodeUtf16Bom('epk data')
    vfs[startup] = encodeUtf16Bom('startup')
    listMock.mockImplementation(async () => listResult([ao, pet, epk, startup]))

    const res = await buildFxPlan({
      bundles2Dir: 'F:/g/Bundles2',
      categories: [],
      skillDirs: ['metadata/effects/spells/fireball'],
      workDir
    })

    expect(res.skillStat.dirs).toBe(1)
    expect(res.skillStat.protectedSkipped).toBe(1) // char_selection 跳过
    const byPath = Object.fromEntries(
      res.plan.replacements.map((r) => [r.path, readFileSync(r.srcFile)])
    )
    expect(byPath[startup]).toBeUndefined()
    // .epk → 纯 BOM
    expect([...byPath[epk]]).toEqual([0xff, 0xfe])
    // .pet → BOM+"0"
    expect([...byPath[pet]]).toEqual([0xff, 0xfe, 0x30, 0x00])
    // .ao → 剥块（含 BOM，去掉 ParticleEffects）
    expect(decodeUtf16(byPath[ao])).not.toContain('ParticleEffects')
  })
})
