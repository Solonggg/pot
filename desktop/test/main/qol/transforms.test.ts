/**
 * 补丁工具（qol）变换器单测：小地图去雾 / 异界去雾（数组清空）/ 视距（character.ot 双锚点 + 相机清场）。
 * 覆盖正常变换、幂等重放、锚点失配报错、相机语句删除边界、UTF-16 往返（BOM/CRLF 保留）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  minimapDefog,
  minimapHighlightTiles,
  minimapTintUnexplored,
  minimapUnmirrorTiles,
  atlasDefog,
  clearJsonArray,
  applyCameraZoom,
  stripCameraCalls,
  stripCameraCallsBytes,
  bufferHasCameraFunc,
  CAMERA_FUNCS
} from '@main/qol/transforms'
import { decodeUtf16, encodeUtf16Bom } from '@main/fx/transforms'

// ============ A. 小地图去迷雾（UTF-8 无 BOM，CRLF） ============

const HLSL = [
  'float4 main() {',
  '\tres_color = float4(1.0f, 0.0f, 0.0f, 1.0f);',
  '\treturn res_color;',
  '}'
].join('\r\n')

describe('minimapDefog', () => {
  it('在锚点行后插入保底可见行，保留 CRLF', () => {
    const out = minimapDefog(Buffer.from(HLSL, 'utf8')).toString('utf8')
    expect(out).toBe(
      [
        'float4 main() {',
        '\tres_color = float4(1.0f, 0.0f, 0.0f, 1.0f);',
        '\tres_color = max(res_color, 0.18f);',
        '\treturn res_color;',
        '}'
      ].join('\r\n')
    )
    // 无 BOM（首字节不是 EF BB BF / FF FE）。
    const b = minimapDefog(Buffer.from(HLSL, 'utf8'))
    expect(b[0]).toBe('f'.charCodeAt(0))
  })

  it('幂等：已含插入标记则原样返回', () => {
    const once = minimapDefog(Buffer.from(HLSL, 'utf8'))
    const twice = minimapDefog(once)
    expect(Buffer.compare(once, twice)).toBe(0)
  })

  it('锚点行找不到 → 抛带功能名的锚点错误', () => {
    expect(() => minimapDefog(Buffer.from('float4 main(){ return 0; }', 'utf8'))).toThrow('小地图去迷雾')
  })
})

const BLEND_HLSL = [
  'float4 main() {',
  '\tfloat4 walkability_map_color = float4(0.0f, 0.0f, 0.0f, 0.0f);',
  '\twalkability_map_color.a *= walkability_opacity;',
  '\treturn walkability_map_color;',
  '}'
].join('\r\n')

describe('minimapTintUnexplored', () => {
  it('在 walkability_opacity 缩放前插入未探索浅冰蓝底色，保留缩进、CRLF 且无 BOM', () => {
    const buf = minimapTintUnexplored(Buffer.from(BLEND_HLSL, 'utf8'))
    expect(buf[0]).toBe('f'.charCodeAt(0))
    expect(buf.toString('utf8')).toBe(
      [
        'float4 main() {',
        '\tfloat4 walkability_map_color = float4(0.0f, 0.0f, 0.0f, 0.0f);',
        '\tfloat pot_unexplored = saturate(walkability_sample.g * 20.0f) * saturate((0.5f - walkability_sample.g) / 0.32f) * (1.0f - edge_to_unwalkable_ratio);',
        '\twalkability_map_color = Uberblend(float4(0.42f, 0.62f, 0.90f, 0.22f * pot_unexplored), walkability_map_color);',
        '\twalkability_map_color.a *= walkability_opacity;',
        '\treturn walkability_map_color;',
        '}'
      ].join('\r\n')
    )
  })

  it('输入为 LF 时保持 LF 换行', () => {
    const lf = BLEND_HLSL.replace(/\r\n/g, '\n')
    const out = minimapTintUnexplored(Buffer.from(lf, 'utf8')).toString('utf8')
    expect(out).not.toContain('\r\n')
    expect(out).toContain('\tfloat pot_unexplored = ')
  })

  it('幂等：已含 pot_unexplored 标记则原样返回', () => {
    const once = minimapTintUnexplored(Buffer.from(BLEND_HLSL, 'utf8'))
    const twice = minimapTintUnexplored(once)
    expect(Buffer.compare(once, twice)).toBe(0)
  })

  it('锚点行找不到 → 抛带功能名的锚点错误', () => {
    expect(() => minimapTintUnexplored(Buffer.from('float4 main(){ return 0; }', 'utf8'))).toThrow('小地图去迷雾')
  })
})

const FULL_BLEND_HLSL = [
  'float4 BlendMinimap() {',
  '\tfloat4 geometry_sample = SAMPLE_TEX2D(geometry_sampler, SamplerLinearClampOffsetNoBias, screen_coord);',
  '\tgeometry_sample.a *= color_key_fade;',
  '\tgeometry_sample.a *= geometry_opacity;',
  '\twalkability_map_color.a *= walkability_opacity;',
  '\tfloat4 res_color = walkability_map_color;',
  '\tres_color = Uberblend(res_color, geometry_sample * float4(1.0f, 1.0f, 1.0f, visibility));',
  '\treturn res_color;',
  '}'
].join('\r\n')

describe('minimapHighlightTiles', () => {
  it('捕获并去预乘解码 6 通道感知 sRGB 徽标（避开橙色门洞与高地形透明度渗底），与 minimapTintUnexplored 复合幂等', () => {
    const both = minimapHighlightTiles(minimapTintUnexplored(Buffer.from(FULL_BLEND_HLSL, 'utf8')))
    const text = both.toString('utf8')
    expect(text).toContain('pot_unexplored')
    expect(text).toContain('float4 pot_geo_raw = geometry_sample;')
    expect(text).toContain('float3 pot_u = pot_geo_raw.rgb / pot_hi;')
    expect(text).toContain('pot_lin_col = pow(max(lerp(pot_srgb_bg, pot_srgb_fg, pot_fg_t), 0.0f), 2.2f);')
    expect(text).toContain('geometry_sample.a = 0.0f;')
    expect(text).toContain('res_color = Uberblend(res_color, float4(pot_lin_col, pot_out_a * pot_tile_mark));')
    // 幂等
    expect(Buffer.compare(both, minimapHighlightTiles(both))).toBe(0)
  })

  it('锚点缺失时抛带功能名的错', () => {
    expect(() => minimapHighlightTiles(Buffer.from('float4 main(){ return 0; }', 'utf8'))).toThrow('小地图未探索区标记')
  })
})

describe('minimapUnmirrorTiles', () => {
  const PIXEL_HLSL = [
    'float4 RenderTiles( const PS_INPUT input ) : PIXEL_RETURN_SEMANTIC',
    '{',
    '\tfloat4 texcolour = SAMPLE_TEX2D( tilemap_sampler, SamplerLinearClampOffsetNoBias, input.texture_uv );',
    '\ttexcolour.rgb = saturate(texcolour.rgb / (texcolour.a + 1e-5));',
    '\treturn OutputSDR(texcolour, sdr_scale);',
    '}',
    'float4 RenderIcons( const PS_INPUT input ) : PIXEL_RETURN_SEMANTIC',
    '{',
    '\tfloat4 texcolour = SAMPLE_TEX2D( tilemap_sampler, SamplerLinearClampOffsetNoBias, input.texture_uv );',
    '\treturn OutputSDR(texcolour, sdr_scale);',
    '}'
  ].join('\r\n')

  it('仅在 RenderTiles 注入 4K 矢量+SDF 解码与水平反镜像逻辑（不触碰 RenderIcons），且幂等', () => {
    const out = minimapUnmirrorTiles(Buffer.from(PIXEL_HLSL, 'utf8'))
    const text = out.toString('utf8')
    expect(text).toContain('float pot_unmirror_du = ddx(input.texture_uv.x);')
    expect(text).toContain('GET_DIMENSIONS_2D(tilemap_sampler, pot_tw, pot_th);')
    expect(text).toContain('float pot_sdf_d = (pot_sdf_a * 1.0282258f - 0.5f) * 4.0f;')
    expect(text).toContain('return OutputSDR(float4(pot_rgb, pot_out_a), sdr_scale);')
    expect(text.indexOf('pot_unmirror_du')).toBeLessThan(text.indexOf('RenderIcons('))
    expect(text.lastIndexOf('pot_unmirror_du')).toBeLessThan(text.indexOf('RenderIcons('))
    expect(Buffer.compare(out, minimapUnmirrorTiles(out))).toBe(0)
  })

  it('锚点缺失时抛锚点错误', () => {
    expect(() => minimapUnmirrorTiles(Buffer.from('float4 RenderTiles(){ return 0; }', 'utf8'))).toThrow('镜像校正')
  })
})

// ============ B. 异界去雾（数组清空，UTF-16 LE + BOM） ============

describe('clearJsonArray', () => {
  it('清空含嵌套方括号的数组（尾随逗号一并替换）', () => {
    const text = '{"nodes":[{"id":1,"a":[2,3]},{"id":2}],"links":[[1,2]]}'
    expect(clearJsonArray(text, 'nodes', 'x')).toBe('{"nodes": [],"links":[[1,2]]}')
  })

  it('属性在末尾无尾逗号：兜底替换为 []（比 tiny 更健壮）', () => {
    const text = '{"a":1,"nodes":[{"x":1},{"y":2}]}'
    expect(clearJsonArray(text, 'nodes', 'x')).toBe('{"a":1,"nodes": []}')
  })

  it('非 ASCII 前缀不错位（按字符而非字节定位）', () => {
    const text = '{"名字":"值 [占位]","nodes":[9,8,7],"links":[]}'
    expect(clearJsonArray(text, 'nodes', 'x')).toBe('{"名字":"值 [占位]","nodes": [],"links":[]}')
  })

  it('方括号出现在字符串内不误配深度', () => {
    const text = '{"nodes":["a]b","c["],"z":1}'
    expect(clearJsonArray(text, 'nodes', 'x')).toBe('{"nodes": [],"z":1}')
  })

  it('幂等：已是 [] 时结果不变', () => {
    const text = '{"nodes": [],"links":[]}'
    expect(clearJsonArray(text, 'nodes', 'x')).toBe(text)
  })

  it('key 找不到 → 抛锚点错误', () => {
    expect(() => clearJsonArray('{"x":1}', 'nodes', '异界地图去迷雾')).toThrow('异界地图去迷雾')
  })
})

describe('atlasDefog（UTF-16 LE + BOM 往返）', () => {
  it('nodes 与 links 均清空，BOM 保留', () => {
    const src = '{"nodes":[{"id":1}],"links":[[1,2]],"meta":"x"}'
    const bytes = encodeUtf16Bom(src)
    const out = atlasDefog(bytes)
    // BOM 保留（FF FE）。
    expect(out[0]).toBe(0xff)
    expect(out[1]).toBe(0xfe)
    expect(decodeUtf16(out)).toBe('{"nodes": [],"links": [],"meta":"x"}')
  })

  it('幂等重放', () => {
    const bytes = encodeUtf16Bom('{"nodes":[1],"links":[2]}')
    const once = atlasDefog(bytes)
    const twice = atlasDefog(once)
    expect(Buffer.compare(once, twice)).toBe(0)
  })

  it('nodes 缺失 → 抛锚点错误', () => {
    expect(() => atlasDefog(encodeUtf16Bom('{"links":[]}'))).toThrow('异界地图去迷雾')
  })
})

// ============ C. 视距 ============

describe('applyCameraZoom（character.ot 双锚点）', () => {
  const ZOOM_LINE = '\ton_initial_position_set = {CreateCameraZoomNode(5000.0, 5000.0, 1.5);} '

  it('存在 team = 1 行 → 在其后插入缩放行（保留 CRLF）', () => {
    const src = ['Character {', '\tteam = 1', '\thp = 100', '}'].join('\r\n')
    const out = decodeUtf16(applyCameraZoom(encodeUtf16Bom(src), '1.5'))
    expect(out).toBe(['Character {', '\tteam = 1', ZOOM_LINE, '\thp = 100', '}'].join('\r\n'))
  })

  it('存在 CreateCameraZoomNode 行 → 整行替换（保留其余）', () => {
    const src = ['A {', '\ton_initial_position_set = {CreateCameraZoomNode(1.0, 1.0, 2.4);}', '\tx = 1', '}'].join(
      '\r\n'
    )
    const out = decodeUtf16(applyCameraZoom(encodeUtf16Bom(src), '1.25'))
    expect(out).toBe(
      ['A {', '\ton_initial_position_set = {CreateCameraZoomNode(5000.0, 5000.0, 1.25);} ', '\tx = 1', '}'].join(
        '\r\n'
      )
    )
  })

  it('倍率格式化：1.1 / 1.25 / 1.5', () => {
    const src = 'team = 1'
    for (const m of ['1.1', '1.25', '1.5']) {
      const out = decodeUtf16(applyCameraZoom(encodeUtf16Bom(src), m))
      expect(out).toContain(`CreateCameraZoomNode(5000.0, 5000.0, ${m});`)
    }
  })

  it('两个锚点都没有 → 抛锚点错误', () => {
    expect(() => applyCameraZoom(encodeUtf16Bom('Character { hp = 1 }'), '1.5')).toThrow('视距')
  })
})

describe('stripCameraCalls（相机语句删除边界）', () => {
  it('删除整条 obj.Func(...); 含接收者，保留其余', () => {
    expect(stripCameraCalls('a.FaceCamera(); keep; b.FaceCamera();')).toBe(' keep; ')
  })

  it('嵌套括号正确配对', () => {
    expect(stripCameraCalls('x.CreateCameraPanNode(foo(1,2),3); y')).toBe(' y')
  })

  it('一行多调用全部删除', () => {
    expect(stripCameraCalls('SetCustomCameraSpeed(2);RemoveCustomCameraSpeed();')).toBe('')
  })

  it('多级接收者 obj.sub.Func() 一并吃掉接收者', () => {
    expect(stripCameraCalls('obj.sub.FaceCamera();rest')).toBe('rest')
  })

  it('无分号不删（作为表达式使用）', () => {
    const src = 'if (FaceCamera()) { doThing(); }'
    expect(stripCameraCalls(src)).toBe(src)
  })

  it('前缀撞名：ClearCameraPanNodes 完整删除、ClearCameraPanNode 也各自删除', () => {
    expect(stripCameraCalls('p.ClearCameraPanNodes(1);')).toBe('')
    expect(stripCameraCalls('p.ClearCameraPanNode(1);')).toBe('')
  })

  it('仅子串命中（非调用）不删', () => {
    const src = 'myFaceCameraHelper = 1; // FaceCamera note'
    expect(stripCameraCalls(src)).toBe(src)
  })

  it('9 个函数名齐备', () => {
    expect(CAMERA_FUNCS).toHaveLength(9)
  })
})

describe('stripCameraCallsBytes（UTF-16 往返 + 幂等 + 容错）', () => {
  it('UTF-16 LE + BOM 往返删除相机调用，BOM 保留', () => {
    const src = 'A {\r\n\ton_start = {a.FaceCamera();}\r\n}'
    const out = stripCameraCallsBytes(encodeUtf16Bom(src))
    expect(out[0]).toBe(0xff)
    expect(out[1]).toBe(0xfe)
    expect(decodeUtf16(out)).toBe('A {\r\n\ton_start = {}\r\n}')
  })

  it('幂等重放', () => {
    const src = encodeUtf16Bom('x.FaceCamera(); y')
    const once = stripCameraCallsBytes(src)
    const twice = stripCameraCallsBytes(once)
    expect(Buffer.compare(once, twice)).toBe(0)
  })

  it('奇数字节长度 → 原样返回（容错）', () => {
    const odd = Buffer.from([0xff, 0xfe, 0x41])
    expect(Buffer.compare(stripCameraCallsBytes(odd), odd)).toBe(0)
  })
})

describe('bufferHasCameraFunc（UTF-16LE 粗筛）', () => {
  it('含相机函数名 → true', () => {
    expect(bufferHasCameraFunc(encodeUtf16Bom('foo bar FaceCamera baz'))).toBe(true)
  })
  it('不含 → false', () => {
    expect(bufferHasCameraFunc(encodeUtf16Bom('plain text no camera'))).toBe(false)
  })
})

describe('UTF-16 编解码往返（BOM / CRLF 保留）', () => {
  it('encode(decode(x)) 保留 BOM 与 CRLF', () => {
    const bytes = encodeUtf16Bom('line1\r\nline2\r\n')
    const round = encodeUtf16Bom(decodeUtf16(bytes))
    expect(Buffer.compare(bytes, round)).toBe(0)
  })
})
