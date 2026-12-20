/**
 * qol PatchPlan 生成单测（注入假 IO，不触真实 sidecar）：
 *   - 开关组合 → 哪些文件进 plan；
 *   - 视距清场只选含相机调用的 .ot（粗筛跳过无相机文件）；
 *   - 与 fx 的路径冲突审计：小地图/异界目标与 fx 大类选择器不相交（断言证明）；
 *     .ot/.otc 与 fx 声音大类可能重叠（断言证明前提），故 character.ot / 清场以 overlay(fx产物)
 *     为输入复合，qol 输出同时保留 fx 声音清空与相机改动。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { buildQolPlan, QOL_PATHS, type QolPlanIO } from '@main/qol/plan'
import type { PatchPlan } from '@main/gamefiles/types'
import { encodeUtf16Bom, decodeUtf16 } from '@main/fx/transforms'
import { CATEGORY_RULES } from '@main/fx/categories'

/** 假 IO：index 为 { path → 基线字节 }；store 记录所有 srcFile（提取/临时/overlay）。 */
function fakeIo(index: Record<string, Buffer>): { io: QolPlanIO; store: Map<string, Buffer> } {
  const store = new Map<string, Buffer>()
  let n = 0
  const io: QolPlanIO = {
    list: async (filters) => Object.keys(index).filter((p) => filters.some((f) => p.startsWith(f))),
    extract: async (paths) => {
      const out: Record<string, string> = {}
      for (const p of paths) {
        if (index[p] !== undefined) {
          const key = `ex:${p}`
          store.set(key, index[p])
          out[p] = key
        }
      }
      return out
    },
    readFile: (f) => {
      const b = store.get(f)
      if (!b) throw new Error('unknown srcFile ' + f)
      return b
    },
    writeTemp: (name, data) => {
      const key = `tmp:${n++}:${name}`
      store.set(key, data)
      return key
    }
  }
  return { io, store }
}

const HLSL = ['float4 main() {', '\tres_color = float4(1.0f, 0.0f, 0.0f, 1.0f);', '}'].join('\r\n')
const HLSL_BLEND = ['float4 main() {', '\twalkability_map_color.a *= walkability_opacity;', '}'].join('\r\n')
const CHAR_OT = ['Character {', '\tteam = 1', '}'].join('\r\n')

/** 取 plan 中某 path 的输出字节（经 store 反查 srcFile）。 */
function outOf(plan: PatchPlan, store: Map<string, Buffer>, path: string): Buffer | undefined {
  const r = plan.replacements.find((x) => x.path === path)
  return r ? store.get(r.srcFile) : undefined
}
const paths = (plan: PatchPlan): string[] => plan.replacements.map((r) => r.path).sort()

describe('buildQolPlan 开关组合', () => {
  it('仅小地图：visibility 与 blending 两个 hlsl 进 plan', async () => {
    const { io, store } = fakeIo({
      [QOL_PATHS.minimap]: Buffer.from(HLSL, 'utf8'),
      [QOL_PATHS.minimapBlend]: Buffer.from(HLSL_BLEND, 'utf8')
    })
    const plan = await buildQolPlan({ minimapReveal: true, atlasReveal: false, viewDistance: 1 }, io)
    expect(paths(plan)).toEqual([QOL_PATHS.minimapBlend, QOL_PATHS.minimap])
    expect(outOf(plan, store, QOL_PATHS.minimap)!.toString('utf8')).toContain(
      'res_color = max(res_color, 0.18f);'
    )
    expect(outOf(plan, store, QOL_PATHS.minimapBlend)!.toString('utf8')).toContain(
      'Uberblend(float4(0.42f, 0.62f, 0.90f, 0.22f * pot_unexplored), walkability_map_color);'
    )
  })

  it('仅异界：只有 fxgraph 进 plan', async () => {
    const { io } = fakeIo({ [QOL_PATHS.atlas]: encodeUtf16Bom('{"nodes":[1],"links":[2]}') })
    const plan = await buildQolPlan({ minimapReveal: false, atlasReveal: true, viewDistance: 1 }, io)
    expect(paths(plan)).toEqual([QOL_PATHS.atlas])
  })

  it('视距=1：不打视距补丁（无 character.ot、无清场）', async () => {
    const { io } = fakeIo({
      [QOL_PATHS.character]: encodeUtf16Bom(CHAR_OT),
      'metadata/monsters/a.ot': encodeUtf16Bom('x.FaceCamera();')
    })
    const plan = await buildQolPlan({ minimapReveal: false, atlasReveal: false, viewDistance: 1 }, io)
    expect(plan.replacements).toHaveLength(0)
  })

  it('视距=1.5：character.ot 主开关 + 只清含相机调用的 .ot（粗筛跳过无相机文件）', async () => {
    const { io, store } = fakeIo({
      [QOL_PATHS.character]: encodeUtf16Bom(CHAR_OT),
      'metadata/monsters/a.ot': encodeUtf16Bom('doStuff();\r\nx.FaceCamera();\r\n'),
      'metadata/monsters/b.ot': encodeUtf16Bom('doStuff();\r\nnoCamHere();\r\n'),
      'metadata/other/c.txt': encodeUtf16Bom('FaceCamera();') // 非 .ot/.otc 不进清场
    })
    const plan = await buildQolPlan({ minimapReveal: false, atlasReveal: false, viewDistance: 1.5 }, io)
    expect(paths(plan)).toEqual([QOL_PATHS.character, 'metadata/monsters/a.ot'])
    // character.ot 写入缩放行。
    expect(decodeUtf16(outOf(plan, store, QOL_PATHS.character)!)).toContain(
      'CreateCameraZoomNode(5000.0, 5000.0, 1.5);'
    )
    // a.ot 相机调用被删。
    expect(decodeUtf16(outOf(plan, store, 'metadata/monsters/a.ot')!)).not.toContain('FaceCamera(')
  })

  it('锚点失配或文件缺失（小地图 visibility / blending）→ 构建期抛错', async () => {
    const { io: badVis } = fakeIo({
      [QOL_PATHS.minimap]: Buffer.from('no anchor here', 'utf8'),
      [QOL_PATHS.minimapBlend]: Buffer.from(HLSL_BLEND, 'utf8')
    })
    await expect(
      buildQolPlan({ minimapReveal: true, atlasReveal: false, viewDistance: 1 }, badVis)
    ).rejects.toThrow('小地图去迷雾')

    const { io: badBlend } = fakeIo({
      [QOL_PATHS.minimap]: Buffer.from(HLSL, 'utf8'),
      [QOL_PATHS.minimapBlend]: Buffer.from('no anchor here', 'utf8')
    })
    await expect(
      buildQolPlan({ minimapReveal: true, atlasReveal: false, viewDistance: 1 }, badBlend)
    ).rejects.toThrow('小地图去迷雾')

    const { io: missBlend } = fakeIo({ [QOL_PATHS.minimap]: Buffer.from(HLSL, 'utf8') })
    await expect(
      buildQolPlan({ minimapReveal: true, atlasReveal: false, viewDistance: 1 }, missBlend)
    ).rejects.toThrow('游戏文件缺失')
  })
})

describe('路径冲突审计：与 fx 的相交性', () => {
  it('小地图 .hlsl 与异界 .fxgraph 不被任何 fx 大类选择器命中（证明不相交）', () => {
    for (const rule of Object.values(CATEGORY_RULES)) {
      expect(rule.selects(QOL_PATHS.minimap)).toBe(false)
      expect(rule.selects(QOL_PATHS.minimapBlend)).toBe(false)
      expect(rule.selects(QOL_PATHS.atlas)).toBe(false)
    }
  })

  it('character.ot 与 metadata monsters .ot 确实是 fx 声音大类目标（证明 .ot 重叠前提成立）', () => {
    // 前提成立才需要 overlay 复合：这两个文件既是 qol 视距目标、又是 fx 声音目标。
    expect(CATEGORY_RULES.allSounds.selects(QOL_PATHS.character)).toBe(true)
    expect(CATEGORY_RULES.monsterSounds.selects('metadata/monsters/a.ot')).toBe(true)
  })
})

describe('overlay 复合（qol 以 fx 产物为输入，避免同路径互相覆盖）', () => {
  it('清场 .ot：以 overlay(fx 已清声音) 为输入删相机，输出同时保留 SoundEvents{} 与去相机', async () => {
    const baseline = encodeUtf16Bom('SoundEvents { evt1 evt2 }\r\nx.FaceCamera();\r\n')
    const fxOut = encodeUtf16Bom('SoundEvents {}\r\nx.FaceCamera();\r\n') // fx 清空声音块
    const { io, store } = fakeIo({ [QOL_PATHS.character]: encodeUtf16Bom(CHAR_OT), 'metadata/monsters/a.ot': baseline })
    store.set('ov:a', fxOut)
    const overlay: PatchPlan = { replacements: [{ path: 'metadata/monsters/a.ot', srcFile: 'ov:a' }] }
    const plan = await buildQolPlan(
      { minimapReveal: false, atlasReveal: false, viewDistance: 1.5, overlay },
      io
    )
    const out = decodeUtf16(outOf(plan, store, 'metadata/monsters/a.ot')!)
    // fx 声音清空保留（来自 overlay），相机调用被 qol 删除（复合两次编辑）。
    expect(out).toContain('SoundEvents {}')
    expect(out).not.toContain('SoundEvents { evt1') // 未回退到基线
    expect(out).not.toContain('FaceCamera(')
  })

  it('character.ot 主开关同样以 overlay 为输入复合（fx 声音清空 + 缩放行）', async () => {
    const fxChar = encodeUtf16Bom('Character {\r\n\tteam = 1\r\n\tSoundEvents {}\r\n}')
    const { io, store } = fakeIo({ [QOL_PATHS.character]: encodeUtf16Bom(CHAR_OT) })
    store.set('ov:char', fxChar)
    const overlay: PatchPlan = { replacements: [{ path: QOL_PATHS.character, srcFile: 'ov:char' }] }
    const plan = await buildQolPlan(
      { minimapReveal: false, atlasReveal: false, viewDistance: 1.25, overlay },
      io
    )
    const out = decodeUtf16(outOf(plan, store, QOL_PATHS.character)!)
    expect(out).toContain('SoundEvents {}') // 来自 overlay
    expect(out).toContain('CreateCameraZoomNode(5000.0, 5000.0, 1.25);') // qol 追加
  })

  it('世界地图永久奖励标记：与 atlas 的 worldareas overlay 复合，同时保留异界地图名标记与战役永久奖励标', async () => {
    const boundary = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])
    const makeDat = (rowLen: number, rows: Array<Record<number, string>>): Buffer => {
      const fixed = Buffer.alloc(4 + rows.length * rowLen)
      fixed.writeUInt32LE(rows.length, 0)
      const chunks: Buffer[] = [boundary]
      let off = 8
      for (let r = 0; r < rows.length; r++) {
        for (const [k, v] of Object.entries(rows[r])) {
          fixed.writeBigUInt64LE(BigInt(off), 4 + r * rowLen + Number(k))
          const b = Buffer.from(`${v}\0`, 'utf16le')
          chunks.push(b)
          off += b.length
        }
      }
      return Buffer.concat([fixed, ...chunks])
    }
    const pinsEn = makeDat(136, [
      { 0: 'G1_12_KingInTheMists', 40: 'The King in the Mists', 48: '...voices...', 124: 'WorldMapContentBossUpgrade' }
    ])
    const pinsTw = makeDat(136, [
      { 0: 'G1_12_KingInTheMists', 40: '迷霧之王', 48: '……低語……', 124: 'WorldMapContentBossUpgrade' }
    ])

    const { io, store } = fakeIo({
      'data/balance/mappins.datc64': pinsEn,
      'data/balance/traditional chinese/mappins.datc64': pinsTw
    })
    const plan = await buildQolPlan(
      { minimapReveal: false, atlasReveal: false, viewDistance: 1, campaignRewards: true },
      io
    )
    // 不再改写 worldareas.datc64，杜绝纯文本出入口标签泄漏 <rgb(...)> 代码
    expect(outOf(plan, store, 'data/balance/traditional chinese/worldareas.datc64')).toBeUndefined()
    const pinsOut = outOf(plan, store, 'data/balance/traditional chinese/mappins.datc64')!
    const pinsText = pinsOut.toString('utf16le')
    expect(pinsText).toContain('<white>{★ 永久獎勵：+30 精魂')
    expect(pinsText).not.toContain('<rgb(')
    expect(plan.additions?.length).toBe(56)
  })

  it('客户端字体替换（semibold 预设）：同时生成 uisettings.xml 与繁中语言 XML 替换项', async () => {
    const baseXml = encodeUtf16Bom(
      '<Props>\r\n\t<InstalledFont id="NotoSansCJKTC" typeface="Noto Sans CJK TC" value="Art/2DArt/Fonts/NotoSansCJKtc-Regular.ttf"/>\r\n</Props>'
    )
    const twXml = encodeUtf16Bom('<Props>\r\n\t<Font id="Normal" typeface="Noto Sans CJK TC" size="38"/>\r\n</Props>')
    const { io, store } = fakeIo({
      'metadata/ui/uisettings.xml': baseXml,
      'metadata/ui/uisettings.traditional chinese.xml': twXml
    })
    const plan = await buildQolPlan(
      { minimapReveal: false, atlasReveal: false, viewDistance: 1, fontReplace: { preset: 'semibold' } },
      io
    )
    const outBase = decodeUtf16(outOf(plan, store, 'metadata/ui/uisettings.xml')!)
    const outTw = decodeUtf16(outOf(plan, store, 'metadata/ui/uisettings.traditional chinese.xml')!)
    expect(outBase).toContain('Art/2DArt/Fonts/NotoSansSC-SemiBold.ttf')
    expect(outTw).toContain('typeface="Noto Sans SC SemiBold"')
  })

  it('小地图图标强化：仅改 minimapicons.datc64 与 player.dds，不触碰未探索迷雾着色器与副索引', async () => {
    const boundary = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])
    const rowLen = 42
    const fixed = Buffer.alloc(4 + rowLen)
    fixed.writeUInt32LE(1, 0)
    fixed.writeBigUInt64LE(8n, 4)
    fixed.writeInt32LE(2, 4 + 8)
    fixed.writeInt32LE(2, 4 + 12)
    fixed[4 + 16] = 1
    fixed[4 + 17] = 0
    fixed.writeUInt32LE(250, 4 + 18)
    const iconsDat = Buffer.concat([fixed, boundary, Buffer.from('Entrance\0', 'utf16le')])

    const { io } = fakeIo({
      'data/balance/minimapicons.datc64': iconsDat,
      [QOL_PATHS.minimapBlend]: Buffer.from(HLSL_BLEND, 'utf8')
    })
    const plan = await buildQolPlan(
      { minimapReveal: false, atlasReveal: false, viewDistance: 1, minimapIconsBoost: true },
      io
    )
    expect(paths(plan)).toEqual(['data/balance/minimapicons.datc64'])
    expect(plan.auxIndexes).toBeUndefined()
  })
})
