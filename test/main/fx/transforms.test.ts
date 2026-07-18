/**
 * 特效变换器单测：字节级断言 + 真实游戏 fixture roundtrip。
 * fixtures/ 内文件由 sidecar 从真实游戏只读提取（均 < 20KB）。
 * author: wangjie
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  aoStripClient,
  aoStripDims,
  collectNonEmptyBlocks,
  decodeUtf16,
  emptyNamedBlocks,
  encodeUtf16Bom,
  envCalm,
  envEmpty,
  epkEmpty,
  petTrlEmpty,
  soundsEmpty,
  stripClientBlocks,
  EFFECT_KEEP_BLOCKS,
  SOUND_EMPTY_BLOCKS
} from '@main/fx/transforms'

const FIX = join(__dirname, 'fixtures')
const fix = (name: string): Buffer => readFileSync(join(FIX, name))

describe('置空写法（字节级锁死）', () => {
  it('petTrlEmpty = FF FE 30 00（BOM + "0"）', () => {
    expect([...petTrlEmpty()]).toEqual([0xff, 0xfe, 0x30, 0x00])
  })

  it('epkEmpty = FF FE（纯 BOM，写 "0" 会崩）', () => {
    expect([...epkEmpty()]).toEqual([0xff, 0xfe])
  })

  it('encodeUtf16Bom 空串 = 纯 BOM', () => {
    expect([...encodeUtf16Bom('')]).toEqual([0xff, 0xfe])
  })

  it('encode/decode UTF-16 往返（含非 ASCII）', () => {
    const s = 'version 3\r\n中文测试'
    expect(decodeUtf16(encodeUtf16Bom(s))).toBe(s)
  })

  it('decodeUtf16 去前导 BOM', () => {
    expect(decodeUtf16(Buffer.from([0xff, 0xfe, 0x30, 0x00]))).toBe('0')
  })

  it('decodeUtf16 奇数字节抛错', () => {
    expect(() => decodeUtf16(Buffer.from([0xff, 0xfe, 0x30]))).toThrow()
  })
})

describe('stripClientBlocks（client 块剥离）', () => {
  it('保留白名单块、剥掉其余块', () => {
    const input =
      'version 3\nclient\n{\n  AnimatedRender\n  {\n  }\n  ParticleEffects\n  {\n  }\n}'
    const out = stripClientBlocks(input, EFFECT_KEEP_BLOCKS)
    expect(out).toContain('AnimatedRender')
    expect(out).not.toContain('ParticleEffects')
  })

  it('无 client 块原样返回', () => {
    const input = 'version 3\nBaseAnimationEvents\n{\n}'
    expect(stripClientBlocks(input, EFFECT_KEEP_BLOCKS)).toBe(input)
  })

  it('client 内含 [] 数组（数组里有花括号）时花括号平衡不被破坏', () => {
    const input =
      'client\n{\n  SoundEvents\n  {\n    animations = \'[ { "a": 1 } ]\'\n  }\n  ParticleEffects\n  {\n  }\n}'
    const out = stripClientBlocks(input, EFFECT_KEEP_BLOCKS)
    expect(out).toContain('SoundEvents')
    expect(out).not.toContain('ParticleEffects')
    expect((out.match(/{/g) || []).length).toBe((out.match(/}/g) || []).length)
  })
})

describe('emptyNamedBlocks（声音块清空）', () => {
  it('SoundEvents{...} → SoundEvents {}，其余不动', () => {
    const input =
      'client\n{\n\tSoundEvents\n\t{\n\t\tx = 1\n\t}\n\tAnimatedRender\n\t{\n\t\tkeep = true\n\t}\n}'
    const out = emptyNamedBlocks(input, SOUND_EMPTY_BLOCKS)
    expect(out).toContain('SoundEvents {}')
    expect(out).not.toContain('x = 1')
    expect(out).toContain('keep = true')
  })

  it('已空块体保持原样（不重复替换）', () => {
    const input = 'SoundEvents\n{\n}'
    expect(emptyNamedBlocks(input, SOUND_EMPTY_BLOCKS)).toBe(input)
  })

  it('数组内花括号不误判（array-aware brace matching）', () => {
    const input =
      "SoundEvents\n{\n\tanimations = '[\n\t{\n\t\"type\": \"x\"\n\t}\n\t]'\n}"
    const out = emptyNamedBlocks(input, SOUND_EMPTY_BLOCKS)
    expect(out).toBe('SoundEvents {}')
  })
})

describe('aoStripDims（维度化屏蔽）', () => {
  // 含全部维度对应块的 client fixture（每块非空块体）。
  const CLIENT = [
    'version 3',
    'client',
    '{',
    '\tClientAnimationController',
    '\t{',
    '\t\tkeep = 1',
    '\t}',
    '\tParticleEffects',
    '\t{',
    '\t\tp = 1',
    '\t}',
    '\tWindEvents',
    '\t{',
    '\t\tw = 1',
    '\t}',
    '\tDecalEvents',
    '\t{',
    '\t\td = 1',
    '\t}',
    '\tTrailsEffects',
    '\t{',
    '\t\tt = 1',
    '\t}',
    '\tLights',
    '\t{',
    '\t\tl = 1',
    '\t}',
    '\tScreenShake',
    '\t{',
    '\t\ts = 1',
    '\t}',
    '\tSoundEvents',
    '\t{',
    '\t\tsnd = 1',
    '\t}',
    '\tEffectPack',
    '\t{',
    '\t\tep = 1',
    '\t}',
    '}'
  ].join('\n')
  const bytes = encodeUtf16Bom(CLIENT)

  it('部分维度：只清对应块体，他块保留', () => {
    // 仅 particles → ParticleEffects/WindEvents/DecalEvents 块体置空，其余块内容保留。
    const t = decodeUtf16(aoStripDims(bytes, ['particles']))
    expect(t).toContain('ParticleEffects {}')
    expect(t).toContain('WindEvents {}')
    expect(t).toContain('DecalEvents {}')
    // 他维度块保留内容。
    expect(t).toContain('t = 1') // TrailsEffects
    expect(t).toContain('l = 1') // Lights
    expect(t).toContain('s = 1') // ScreenShake
    expect(t).toContain('snd = 1') // SoundEvents
    expect(t).toContain('ep = 1') // EffectPack
    // 块名仍在（emptyNamedBlocks 不删块，只清体）。
    expect(t).toContain('TrailsEffects')
  })

  it('五视觉维度全选：输出与 aoStripClient 逐字节一致', () => {
    const dims = aoStripDims(bytes, ['particles', 'trails', 'lights', 'shake', 'epk'])
    expect(Buffer.compare(dims, aoStripClient(bytes))).toBe(0)
  })

  it('五视觉 + sounds：SoundEvents 块体也被清空', () => {
    const t = decodeUtf16(
      aoStripDims(bytes, ['particles', 'trails', 'lights', 'shake', 'epk', 'sounds'])
    )
    // 剥 client 非白名单块后 SoundEvents（白名单）仍在，但被声音维度清空块体。
    expect(t).toContain('SoundEvents {}')
    expect(t).not.toContain('snd = 1')
    // 非白名单视觉块被整块剥除。
    expect(t).not.toContain('ParticleEffects')
    expect(t).not.toContain('TrailsEffects')
  })

  it('非法 UTF-16（奇数字节）原样返回', () => {
    const bad = Buffer.from([0xff, 0xfe, 0x30])
    expect(aoStripDims(bad, ['particles'])).toBe(bad)
  })

  it('空维度数组：无块被清（等价 emptyNamedBlocks 空集）', () => {
    const t = decodeUtf16(aoStripDims(bytes, []))
    expect(t).toContain('p = 1')
    expect(t).toContain('snd = 1')
  })
})

describe('collectNonEmptyBlocks（非空块名收集）', () => {
  it('空块体不计、非空计入', () => {
    const text = 'Lights\n{\n}\nParticleEffects\n{\n\tx = 1\n}'
    const set = collectNonEmptyBlocks(text)
    expect(set.has('Lights')).toBe(false)
    expect(set.has('ParticleEffects')).toBe(true)
  })

  it('嵌套块（含 client 内）任意深度均收集', () => {
    const text = 'client\n{\n\tParticleEffects\n\t{\n\t\tx = 1\n\t}\n\tLights\n\t{\n\t}\n}'
    const set = collectNonEmptyBlocks(text)
    expect(set.has('client')).toBe(true)
    expect(set.has('ParticleEffects')).toBe(true)
    expect(set.has('Lights')).toBe(false)
  })

  it('字符串/方括号内花括号不干扰', () => {
    const text = "SoundEvents\n{\n\tanimations = '[ { \"a\": 1 } ]'\n}"
    const set = collectNonEmptyBlocks(text)
    expect(set.has('SoundEvents')).toBe(true)
    // 字符串内的伪块名不应被收录。
    expect(set.has('a')).toBe(false)
  })
})

describe('envCalm（环境天气）', () => {
  it('rain/clouds 强度归零、保留尾逗号', () => {
    const input = '"rain_intensity": 1.5,\n"clouds_intensity": 0.8,'
    const out = envCalm(input)
    expect(out).toContain('"rain_intensity": 0.0,')
    expect(out).toContain('"clouds_intensity": 0.0,')
  })

  it('fog/area 等键名首字母破坏', () => {
    const out = envCalm('"fog"\n"area"\n"post_processing"')
    expect(out).toContain('"xog"')
    expect(out).toContain('"xrea"')
    expect(out).toContain('"xost_processing"')
  })
})

describe('真实 fixture roundtrip（从真实游戏提取）', () => {
  it('fireball_new2.ao 剥块：去 ParticleEffects/TrailsEffects，留 5 白名单块，花括号平衡', () => {
    const before = fix('fireball_new2.ao')
    const out = aoStripClient(before)
    const t = decodeUtf16(out)
    // 白名单块全部保留
    expect(t).toContain('ClientAnimationController')
    expect(t).toContain('SoundEvents')
    expect(t).toContain('SkinMesh')
    expect(t).toContain('BoneGroups')
    // 非白名单块被剥
    expect(t).not.toContain('ParticleEffects')
    expect(t).not.toContain('TrailsEffects')
    // 结构完整
    expect((t.match(/{/g) || []).length).toBe((t.match(/}/g) || []).length)
    // 输出仍是 BOM + UTF-16
    expect(out[0]).toBe(0xff)
    expect(out[1]).toBe(0xfe)
  })

  it('fireball_new2.ao 声音清空：SoundEvents 置空、ParticleEffects 保留', () => {
    const out = soundsEmpty(fix('fireball_new2.ao'))
    const t = decodeUtf16(out)
    expect(t).toContain('SoundEvents {}')
    // 声音清空只动 Sound 块，粒子块保留（区别于剥块）
    expect(t).toContain('ParticleEffects')
    expect((t.match(/{/g) || []).length).toBe((t.match(/}/g) || []).length)
  })

  it('1_1_1.env 环境平静化：fog 键被破坏', () => {
    const out = envEmpty(fix('1_1_1.env'))
    const t = decodeUtf16(out)
    expect(t).toContain('"xog"')
    expect(t).not.toContain('"fog"')
  })

  it('真实 .pet/.trl/.epk 提取物解码正常（fixture 完整性）', () => {
    // 提取的 fixture 均为合法 UTF-16（能解码）——保证测试基线可信。
    expect(() => decodeUtf16(fix('animate_armour_base.pet'))).not.toThrow()
    expect(() => decodeUtf16(fix('arc_02_midtrlline.trl'))).not.toThrow()
    expect(() => decodeUtf16(fix('angelic_aura.epk'))).not.toThrow()
  })

  it('第二个真实 .ao（fireballexplosion_aoe.ao）剥块后结构完整', () => {
    const out = aoStripClient(fix('fireballexplosion_aoe.ao'))
    const t = decodeUtf16(out)
    expect((t.match(/{/g) || []).length).toBe((t.match(/}/g) || []).length)
    expect(out[0]).toBe(0xff)
    expect(out[1]).toBe(0xfe)
  })
})
