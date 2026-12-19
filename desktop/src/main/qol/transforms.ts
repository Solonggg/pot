/**
 * 补丁工具（qol）文件变换器（纯函数，无 I/O）：小地图去雾 / 异界去雾 / 视距。
 * 规则移植自 tiny-poe2smoother（MIT），字节写法与参考实现对齐并加固。
 *
 * 文件类型与编码（易错点，务必区分）：
 *   shaders/minimap_visibility_pixel.hlsl      —— ASCII / UTF-8 明文，无 BOM，CRLF
 *   metadata/materials/.../worldmap_fogofwar.fxgraph —— UTF-16 LE + BOM（JSON 风格）
 *   metadata/characters/character.ot + 全 metadata *.ot/*.otc —— UTF-16 LE + BOM，CRLF
 *
 * UTF-16 编解码复用 fx 侧同一实现，避免重复维护同一套 BOM / 奇数长度约定。
 * author: wangjie
 */
import { decodeUtf16, encodeUtf16Bom } from '../fx/transforms'

/** 锚点失配错误：构建期抛出（写窗口之前，游戏文件零接触），经 GamePatchResult 上抛到 UI。 */
export function anchorError(feature: string): Error {
  return new Error(`${feature}：游戏文件锚点失配，可能版本未适配，请关闭该开关或等待更新`)
}

// ============ A. 小地图去迷雾（minimap_visibility_pixel.hlsl + minimap_blending_pixel.hlsl，UTF-8 无 BOM，CRLF） ============

/** 锚点行：可见性掩码写红通道处。 */
const MINIMAP_ANCHOR = 'res_color = float4(1.0f, 0.0f, 0.0f, 1.0f);'
/** 插入标记：未探索区域保底 18% 可见（幂等判据即此串）。 */
const MINIMAP_MARKER = 'res_color = max(res_color, 0.18f);'

/** 混合着色器锚点行：在应用小地图全局透明度前叠加未探索浅色背景。 */
const MINIMAP_BLEND_ANCHOR = 'walkability_map_color.a *= walkability_opacity;'
/** 混合着色器幂等标记与未探索浅冰蓝底色（方案 A：线性空间 RGBA，仅填充可行走未探索区域）。 */
const MINIMAP_BLEND_MARKER = 'pot_unexplored'
const MINIMAP_BLEND_LINES = [
  'float pot_unexplored = saturate(walkability_sample.g * 20.0f) * saturate((0.5f - walkability_sample.g) / 0.32f) * (1.0f - edge_to_unwalkable_ratio);',
  'walkability_map_color = Uberblend(float4(0.42f, 0.62f, 0.90f, 0.22f * pot_unexplored), walkability_map_color);'
] as const

/** 未探索区静态瓦片直绘高亮锚点 1：在 geometry_opacity / max_walkable_fade 衰减前捕获原始几何采样。 */
const MINIMAP_TILE_CAPTURE_ANCHOR = 'geometry_sample.a *= color_key_fade;'
/** 未探索区静态瓦片直绘高亮锚点 2：在最终合成后叠入 4 色哨兵高亮（穿透迷雾与地形透明度）。 */
const MINIMAP_TILE_APPLY_ANCHOR =
  'res_color = Uberblend(res_color, geometry_sample * float4(1.0f, 1.0f, 1.0f, visibility));'
const MINIMAP_TILE_MARK_MARKER = 'pot_tile_mark'
const MINIMAP_TILE_APPLY_LINES = [
  'float pot_hi = max(pot_geo_raw.r, max(pot_geo_raw.g, pot_geo_raw.b));',
  'float pot_lo = min(pot_geo_raw.r, min(pot_geo_raw.g, pot_geo_raw.b));',
  'float3 pot_n = pot_geo_raw.rgb / max(pot_hi, 1e-4f);',
  'float pot_hi_m = smoothstep(0.82f, 0.94f, pot_hi) * saturate(pot_geo_raw.a * 2.5f);',
  'float pot_is_bg = (1.0f - smoothstep(0.015f, 0.05f, max(pot_n.g, pot_n.b))) * smoothstep(0.90f, 0.97f, pot_n.r) * pot_hi_m;',
  'float pot_is_white = (1.0f - smoothstep(0.015f, 0.05f, max(pot_n.r, pot_n.g))) * smoothstep(0.90f, 0.97f, pot_n.b) * pot_hi_m;',
  'float pot_is_exit = (1.0f - smoothstep(0.015f, 0.05f, max(pot_n.r, pot_n.b))) * smoothstep(0.90f, 0.97f, pot_n.g) * pot_hi_m;',
  'float pot_is_reward = smoothstep(0.90f, 0.97f, min(pot_n.r, pot_n.g)) * (1.0f - smoothstep(0.015f, 0.05f, pot_n.b)) * pot_hi_m;',
  'float pot_is_boss = smoothstep(0.90f, 0.97f, min(pot_n.r, pot_n.b)) * (1.0f - smoothstep(0.015f, 0.05f, pot_n.g)) * pot_hi_m;',
  'float pot_is_wp = smoothstep(0.90f, 0.97f, min(pot_n.g, pot_n.b)) * (1.0f - smoothstep(0.015f, 0.05f, pot_n.r)) * pot_hi_m;',
  'float2 pot_px = 2.0f / max(viewport_size.xy, float2(1.0f, 1.0f));',
  'float4 pot_s1 = SAMPLE_TEX2D(geometry_sampler, SamplerLinearClampOffsetNoBias, screen_coord + float2(pot_px.x, 0.0f));',
  'float4 pot_s2 = SAMPLE_TEX2D(geometry_sampler, SamplerLinearClampOffsetNoBias, screen_coord - float2(pot_px.x, 0.0f));',
  'float4 pot_s3 = SAMPLE_TEX2D(geometry_sampler, SamplerLinearClampOffsetNoBias, screen_coord + float2(0.0f, pot_px.y));',
  'float4 pot_s4 = SAMPLE_TEX2D(geometry_sampler, SamplerLinearClampOffsetNoBias, screen_coord - float2(0.0f, pot_px.y));',
  'float pot_h1 = max(pot_s1.r, max(pot_s1.g, pot_s1.b)); float pot_l1 = min(pot_s1.r, min(pot_s1.g, pot_s1.b)); float pot_sm1 = pot_s1.r + pot_s1.g + pot_s1.b;',
  'float pot_h2 = max(pot_s2.r, max(pot_s2.g, pot_s2.b)); float pot_l2 = min(pot_s2.r, min(pot_s2.g, pot_s2.b)); float pot_sm2 = pot_s2.r + pot_s2.g + pot_s2.b;',
  'float pot_h3 = max(pot_s3.r, max(pot_s3.g, pot_s3.b)); float pot_l3 = min(pot_s3.r, min(pot_s3.g, pot_s3.b)); float pot_sm3 = pot_s3.r + pot_s3.g + pot_s3.b;',
  'float pot_h4 = max(pot_s4.r, max(pot_s4.g, pot_s4.b)); float pot_l4 = min(pot_s4.r, min(pot_s4.g, pot_s4.b)); float pot_sm4 = pot_s4.r + pot_s4.g + pot_s4.b;',
  'float pot_n1 = step(pot_l1, 0.05f) * saturate(step(0.90f, pot_h1) + step(0.92f, pot_sm1)) * step(0.5f, pot_s1.a);',
  'float pot_n2 = step(pot_l2, 0.05f) * saturate(step(0.90f, pot_h2) + step(0.92f, pot_sm2)) * step(0.5f, pot_s2.a);',
  'float pot_n3 = step(pot_l3, 0.05f) * saturate(step(0.90f, pot_h3) + step(0.92f, pot_sm3)) * step(0.5f, pot_s3.a);',
  'float pot_n4 = step(pot_l4, 0.05f) * saturate(step(0.90f, pot_h4) + step(0.92f, pot_sm4)) * step(0.5f, pot_s4.a);',
  'float pot_near = saturate(pot_n1 + pot_n2 + pot_n3 + pot_n4) * saturate(pot_geo_raw.a * 2.5f);',
  'float pot_sum = pot_geo_raw.r + pot_geo_raw.g + pot_geo_raw.b;',
  'float pot_excess = saturate(pot_sum - 1.0f);',
  'float pot_np = pot_near * (1.0f - smoothstep(0.02f, 0.06f, pot_lo)) * smoothstep(0.84f, 0.95f, pot_sum);',
  'float pot_no_ex = 1.0f - smoothstep(0.01f, 0.04f, pot_excess);',
  'float pot_w_wh = max(pot_is_white, pot_np * (1.0f - smoothstep(0.02f, 0.06f, pot_geo_raw.g)) * pot_no_ex * saturate(pot_geo_raw.b * 1.12f));',
  'float pot_w_ex = max(pot_is_exit, pot_np * (1.0f - smoothstep(0.02f, 0.06f, pot_geo_raw.b)) * pot_no_ex * saturate(pot_geo_raw.g * 1.05f));',
  'float pot_w_rw = max(pot_is_reward, pot_np * (1.0f - smoothstep(0.02f, 0.06f, pot_geo_raw.b)) * smoothstep(0.90f, 0.97f, pot_geo_raw.r) * pot_excess);',
  'float pot_w_bs = max(pot_is_boss, pot_np * (1.0f - smoothstep(0.02f, 0.06f, pot_geo_raw.g)) * smoothstep(0.90f, 0.97f, pot_geo_raw.r) * pot_excess);',
  'float pot_wp_ramp = pot_near * smoothstep(0.84f, 0.95f, pot_geo_raw.r + max(pot_geo_raw.g, pot_geo_raw.b)) * (1.0f - smoothstep(0.04f, 0.12f, abs(pot_geo_raw.g - pot_geo_raw.b))) * smoothstep(0.04f, 0.12f, min(pot_geo_raw.g, pot_geo_raw.b));',
  'float pot_w_wp = max(pot_is_wp, pot_wp_ramp * saturate(min(pot_geo_raw.g, pot_geo_raw.b) * 1.05f));',
  'float pot_wp_wh = pot_near * (1.0f - smoothstep(0.02f, 0.06f, pot_geo_raw.r)) * smoothstep(0.88f, 0.96f, pot_geo_raw.b);',
  'float pot_rw_wh = pot_near * smoothstep(0.84f, 0.95f, max(pot_geo_raw.r, pot_geo_raw.g) + pot_geo_raw.b) * (1.0f - smoothstep(0.04f, 0.12f, abs(pot_geo_raw.r - pot_geo_raw.g))) * smoothstep(0.04f, 0.12f, pot_geo_raw.b);',
  'pot_w_wp = max(pot_w_wp, pot_wp_wh * saturate(pot_geo_raw.g));',
  'pot_w_rw = max(pot_w_rw, pot_rw_wh * saturate(min(pot_geo_raw.r, pot_geo_raw.g)));',
  'pot_w_wh = max(pot_w_wh, max(pot_wp_wh * saturate(1.0f - pot_geo_raw.g), pot_rw_wh * saturate(pot_geo_raw.b * 1.12f)));',
  'float pot_tile_mark = saturate(pot_w_ex + pot_w_rw + pot_w_bs + pot_w_wp + pot_w_wh);',
  'float pot_bg_alpha = max(pot_is_bg, max(pot_np, max(pot_wp_ramp, pot_rw_wh)));',
  'res_color = Uberblend(res_color, float4(0.006f, 0.009f, 0.015f, 0.92f * pot_bg_alpha));',
  'float3 pot_mark_col = (pot_w_ex * float3(0.05f, 0.85f, 0.30f) + pot_w_rw * float3(0.96f, 0.64f, 0.06f) + pot_w_bs * float3(0.92f, 0.08f, 0.14f) + pot_w_wp * float3(0.06f, 0.66f, 0.98f) + pot_w_wh * float3(0.96f, 0.98f, 1.00f)) / max(pot_tile_mark, 1e-4f);',
  'res_color = Uberblend(res_color, float4(pot_mark_col, 0.98f * pot_tile_mark));'
] as const

/** 未探索区瓦片渲染着色器（shaders/minimap_pixel.hlsl RenderTiles）镜像文字实时校正 + 4 级 BC3 抗锯齿线性化锚点。 */
const MINIMAP_PIXEL_ANCHOR =
  'float4 texcolour = SAMPLE_TEX2D( tilemap_sampler, SamplerLinearClampOffsetNoBias, input.texture_uv );'
const MINIMAP_PIXEL_MARKER = 'pot_unmirror'
const MINIMAP_PIXEL_LINES = [
  'float pot_unmirror_du = ddx(input.texture_uv.x);',
  'float3 pot_s = pow(max(texcolour.rgb, 1e-6f), 0.45454545f);',
  'float pot_s_hi = max(pot_s.r, max(pot_s.g, pot_s.b));',
  'bool pot_is_ry = (texcolour.r > 0.98f && texcolour.g > 0.02f && texcolour.b < 0.02f);',
  'bool pot_is_rm = (texcolour.r > 0.98f && texcolour.b > 0.02f && texcolour.g < 0.02f);',
  'bool pot_is_bc = (texcolour.b > 0.98f && texcolour.g > 0.02f && texcolour.r < 0.02f);',
  'bool pot_is_rb = (texcolour.g < 0.02f && (pot_s.r + pot_s.b) > 0.92f);',
  'bool pot_is_rg = (texcolour.b < 0.02f && (pot_s.r + pot_s.g) > 0.92f && pot_s_hi > 0.60f);',
  'bool pot_is_rc = (abs(pot_s.g - pot_s.b) < 0.08f && (pot_s.r + pot_s.g) > 0.92f && pot_s.b > 0.15f);',
  'bool pot_is_yb = (abs(pot_s.r - pot_s.g) < 0.08f && (pot_s.r + pot_s.b) > 0.92f && pot_s.b > 0.15f);',
  'if (texcolour.a > 0.14f && texcolour.a < 0.992f && (pot_is_ry || pot_is_rm || pot_is_bc || pot_is_rb || pot_is_rg || pot_is_rc || pot_is_yb))',
  '{',
  '\tif (pot_unmirror_du < 0.0f)',
  '\t{',
  '\t\tint pot_tw = 1;',
  '\t\tint pot_th = 1;',
  '\t\tGET_DIMENSIONS_2D(tilemap_sampler, pot_tw, pot_th);',
  '\t\tfloat pot_dx = texcolour.a * 255.0f - 145.5f;',
  '\t\tfloat2 pot_uv_fix = float2(input.texture_uv.x - (2.0f * pot_dx) / float(max(pot_tw, 1)), input.texture_uv.y);',
  '\t\tfloat4 pot_fix = SAMPLE_TEX2DLOD(tilemap_sampler, SamplerLinearClampOffsetNoBias, float4(pot_uv_fix, 0.0f, 0.0f));',
  '\t\tfloat3 pot_fs = pow(max(pot_fix.rgb, 1e-6f), 0.45454545f);',
  '\t\tif (pot_fix.a > 0.14f && (pot_fs.r + pot_fs.g + pot_fs.b) > 0.85f)',
  '\t\t{',
  '\t\t\ttexcolour = pot_fix;',
  '\t\t\tpot_s = pot_fs;',
  '\t\t}',
  '\t}',
  '\tif (texcolour.r > 0.98f && texcolour.g > 0.02f && texcolour.b < 0.02f) texcolour.rgb = float3(1.0f, pot_s.g, 0.0f);',
  '\telse if (texcolour.r > 0.98f && texcolour.b > 0.02f && texcolour.g < 0.02f) texcolour.rgb = float3(1.0f, 0.0f, pot_s.b);',
  '\telse if (texcolour.b > 0.98f && texcolour.g > 0.02f && texcolour.r < 0.02f) texcolour.rgb = float3(0.0f, pot_s.g, 1.0f);',
  '\telse if (texcolour.g < 0.02f && (pot_s.r + pot_s.b) > 0.92f) { float pot_t = pot_s.b / max(pot_s.r + pot_s.b, 1e-4f); texcolour.rgb = float3(1.0f - pot_t, 0.0f, pot_t); }',
  '\telse if (texcolour.b < 0.02f && (pot_s.r + pot_s.g) > 0.92f) { float pot_t = pot_s.g / max(pot_s.r + pot_s.g, 1e-4f); texcolour.rgb = float3(1.0f - pot_t, pot_t, 0.0f); }',
  '\telse if (abs(pot_s.g - pot_s.b) < 0.08f && (pot_s.r + pot_s.g) > 0.92f) { float pot_t = pot_s.g / max(pot_s.r + pot_s.g, 1e-4f); texcolour.rgb = float3(1.0f - pot_t, pot_t, pot_t); }',
  '\telse if (abs(pot_s.r - pot_s.g) < 0.08f && (pot_s.r + pot_s.b) > 0.92f) { float pot_t = pot_s.b / max(pot_s.r + pot_s.b, 1e-4f); texcolour.rgb = float3(1.0f - pot_t, 1.0f - pot_t, pot_t); }',
  '\ttexcolour.a = 1.0f;',
  '}'
] as const

/**
 * 小地图去迷雾：在锚点行后插入一行 `\tres_color = max(res_color, 0.18f);`（保留 CRLF）。
 * - 幂等：文件已含插入标记 → 原样返回。
 * - 锚点行找不到 → 抛锚点错误。
 */
export function minimapDefog(bytes: Buffer): Buffer {
  // HLSL 为 ASCII/UTF-8 无 BOM；ASCII 是合法 UTF-8，round-trip 无损。
  const text = bytes.toString('utf8')
  if (text.includes(MINIMAP_MARKER)) return bytes // 幂等
  const idx = text.indexOf(MINIMAP_ANCHOR)
  if (idx < 0) throw anchorError('小地图去迷雾')
  const nl = text.indexOf('\n', idx)
  if (nl < 0) {
    // 锚点在最后一行且无行尾换行：按文件已有换行风格补一行。
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    return Buffer.from(text + eol + '\t' + MINIMAP_MARKER, 'utf8')
  }
  // 匹配锚点行的行尾风格（CRLF：nl-1 为 '\r'）。
  const eol = nl > 0 && text[nl - 1] === '\r' ? '\r\n' : '\n'
  const out = text.slice(0, nl + 1) + '\t' + MINIMAP_MARKER + eol + text.slice(nl + 1)
  return Buffer.from(out, 'utf8')
}

/**
 * 小地图未探索区域浅色背景：在 minimap_blending_pixel.hlsl 的 walkability_opacity 缩放前，
 * 按 walkability_sample.g 区分未探索(0.18)与已探索(1.0)，仅在可行走区域内叠加浅冰蓝半透明底色。
 * - 幂等：文件已含 pot_unexplored 标记 → 原样返回。
 * - 锚点行找不到 → 抛锚点错误。
 */
export function minimapTintUnexplored(bytes: Buffer): Buffer {
  const text = bytes.toString('utf8')
  if (text.includes(MINIMAP_BLEND_MARKER)) return bytes // 幂等
  const idx = text.indexOf(MINIMAP_BLEND_ANCHOR)
  if (idx < 0) throw anchorError('小地图去迷雾')
  const b = lineBounds(text, idx)
  const eol = b.hasCR ? '\r\n' : text.includes('\r\n') ? '\r\n' : '\n'
  const indent = text.slice(b.start, idx)
  const inserted = MINIMAP_BLEND_LINES.map((l) => indent + l + eol).join('')
  return Buffer.from(text.slice(0, b.start) + inserted + text.slice(b.start), 'utf8')
}

/**
 * 小地图未探索区关键瓦片 4 色哨兵直绘（方案 A）：
 *   1. 在 `geometry_sample.a *= color_key_fade;` 后保存 `pot_geo_raw`（不受地形透明度与行走衰减影响）；
 *   2. 在 `res_color = Uberblend(...)` 后识别 4 种纯饱和哨兵色（绿=出口 / 金=永久奖励 / 红=首领 / 青=传送点），
 *      映射为高对比配色并以 88% 不透明度抗锯齿叠到顶层——0% 探索、0% 地形透明度下仍直接可见。
 * - 可与 `minimapTintUnexplored` 任意顺序复合；幂等；锚点缺失抛错。
 */
export function minimapHighlightTiles(bytes: Buffer): Buffer {
  let text = bytes.toString('utf8')
  if (text.includes(MINIMAP_TILE_MARK_MARKER)) return bytes // 幂等

  const capIdx = text.indexOf(MINIMAP_TILE_CAPTURE_ANCHOR)
  if (capIdx < 0) throw anchorError('小地图未探索区标记')
  const capB = lineBounds(text, capIdx)
  const capEol = capB.hasCR ? '\r\n' : text.includes('\r\n') ? '\r\n' : '\n'
  const capIndent = text.slice(capB.start, capIdx)
  const capLine = capB.hasEol
    ? capIndent + 'float4 pot_geo_raw = geometry_sample;' + capEol
    : capEol + capIndent + 'float4 pot_geo_raw = geometry_sample;'
  text = text.slice(0, capB.afterEnd) + capLine + text.slice(capB.afterEnd)

  const appIdx = text.indexOf(MINIMAP_TILE_APPLY_ANCHOR)
  if (appIdx < 0) throw anchorError('小地图未探索区标记')
  const appB = lineBounds(text, appIdx)
  const appEol = appB.hasCR ? '\r\n' : text.includes('\r\n') ? '\r\n' : '\n'
  const appIndent = text.slice(appB.start, appIdx)
  const appBlock = appB.hasEol
    ? MINIMAP_TILE_APPLY_LINES.map((l) => appIndent + l + appEol).join('')
    : appEol + MINIMAP_TILE_APPLY_LINES.map((l) => appIndent + l).join(appEol)
  text = text.slice(0, appB.afterEnd) + appBlock + text.slice(appB.afterEnd)

  return Buffer.from(text, 'utf8')
}

/**
 * 小地图瓦片渲染着色器（`shaders/minimap_pixel.hlsl` `RenderTiles`）水平反镜像校正：
 * PoE2 生成镜像瓦片时会反转水平 UV（`ddx(input.texture_uv.x) < 0`），导致预烘焙图集中的文字胶囊镜像倒写；
 * 本变换读取 BC3 精灵 Alpha 通道无损编码的水平中心偏移 `dx = a*255 - 191.5`，在镜像瓦片上实时采样对称坐标
 * 并恢复 `texcolour.a = 1.0f`，使所有未探索图文地标 100% 正向清晰渲染（正向瓦片零额外采样）。
 * 仅作用于 `RenderTiles`（首处匹配，不触碰 `RenderIcons`）；幂等；锚点缺失抛错。
 */
export function minimapUnmirrorTiles(bytes: Buffer): Buffer {
  const text = bytes.toString('utf8')
  if (text.includes(MINIMAP_PIXEL_MARKER)) return bytes // 幂等
  const fnIdx = text.indexOf('RenderTiles(')
  const searchFrom = fnIdx >= 0 ? fnIdx : 0
  const idx = text.indexOf(MINIMAP_PIXEL_ANCHOR, searchFrom)
  if (idx < 0) throw anchorError('小地图未探索区镜像校正')
  const b = lineBounds(text, idx)
  const eol = b.hasCR ? '\r\n' : text.includes('\r\n') ? '\r\n' : '\n'
  const indent = text.slice(b.start, idx)
  const block = b.hasEol
    ? MINIMAP_PIXEL_LINES.map((l) => indent + l + eol).join('')
    : eol + MINIMAP_PIXEL_LINES.map((l) => indent + l).join(eol)
  return Buffer.from(text.slice(0, b.afterEnd) + block + text.slice(b.afterEnd), 'utf8')
}

// ============ B. 异界地图去迷雾（worldmap_fogofwar.fxgraph，UTF-16 LE + BOM） ============

/** 从字符串位置 i（指向开引号）跳到配对闭引号下标（含 \\ 转义）；未闭合则钳到末位。 */
function skipString(text: string, i: number): number {
  let j = i + 1
  while (j < text.length) {
    if (text[j] === '\\') {
      j += 2
      continue
    }
    if (text[j] === '"') return j
    j++
  }
  return text.length - 1
}

/**
 * 把 `"<key>": [ ... ]` 数组整体清空为 `[]`（移植 tiny replace_array_property 并加固）：
 *   定位 `"key":` → 其后第一个 `[` → 方括号深度配对到闭合 `]`（跳过字符串内的括号）
 *   → 若其后 5 字符内（允许空白）紧随逗号，则连逗号一起替换为 `"key": [],`；
 *   → 兜底：无尾逗号（属性在末尾）也处理为 `"key": []`（比 tiny 更健壮）。
 * 幂等：已是 `[]` 时替换结果与原串一致。key 找不到 → 抛锚点错误。
 * 在解码后的 JS 字符串（UTF-16 码元）上操作，非 ASCII 前缀不会字节错位。
 */
export function clearJsonArray(text: string, key: string, feature: string): string {
  const keyTok = `"${key}":`
  const k = text.indexOf(keyTok)
  if (k < 0) throw anchorError(feature)
  const open = text.indexOf('[', k + keyTok.length)
  if (open < 0) throw anchorError(feature)
  let depth = 0
  let close = -1
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      i = skipString(text, i)
      continue
    }
    if (c === '[') depth++
    else if (c === ']') {
      depth--
      if (depth === 0) {
        close = i
        break
      }
    }
  }
  if (close < 0) throw anchorError(feature)
  // 探测 close 之后 5 字符内的尾逗号（允许中间空白）。
  let replaceEnd = close + 1
  let hasComma = false
  for (let j = close + 1; j < text.length && j <= close + 5; j++) {
    const c = text[j]
    if (c === ',') {
      hasComma = true
      replaceEnd = j + 1
      break
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') continue
    break
  }
  const replacement = hasComma ? `"${key}": [],` : `"${key}": []`
  return text.slice(0, k) + replacement + text.slice(replaceEnd)
}

/**
 * 异界去雾：清空 fxgraph 的 nodes 与 links 两个数组 → 迷雾材质图失效、异界全亮。
 * nodes/links 任一找不到 → 抛锚点错误；已清空则幂等。
 */
export function atlasDefog(bytes: Buffer): Buffer {
  const text = decodeUtf16(bytes) // 去 BOM
  let out = clearJsonArray(text, 'nodes', '异界地图去迷雾')
  out = clearJsonArray(out, 'links', '异界地图去迷雾')
  return encodeUtf16Bom(out)
}

// ============ C. 视距（character.ot 主开关 + 全 metadata 相机脚本清场，UTF-16 LE + BOM） ============

/** 视距清场删除的 9 个相机脚本函数（对照 tiny）。 */
export const CAMERA_FUNCS: readonly string[] = [
  'CreateCameraZoomNode',
  'ClearCameraZoomNodes',
  'CreateCameraLookAtNode',
  'CreateCameraPanNode',
  'ClearCameraPanNode',
  'ClearCameraPanNodes',
  'SetCustomCameraSpeed',
  'RemoveCustomCameraSpeed',
  'FaceCamera'
]

/** 相机函数名的 UTF-16 LE 字节串（粗筛用：原始 Buffer.includes 命中才完整解码）。 */
const CAMERA_FUNC_UTF16: readonly Buffer[] = CAMERA_FUNCS.map((n) => Buffer.from(n, 'utf16le'))

/** 粗筛：原始（UTF-16 LE）Buffer 是否含任一相机函数名，避免对海量非目标文件做完整解码。 */
export function bufferHasCameraFunc(buf: Buffer): boolean {
  return CAMERA_FUNC_UTF16.some((b) => buf.includes(b))
}

/** 是否接收者标识符字符（`obj.Func` 的 obj. 部分）：字母/数字/下划线/点。 */
function isReceiverChar(c: string): boolean {
  return (
    (c >= 'a' && c <= 'z') ||
    (c >= 'A' && c <= 'Z') ||
    (c >= '0' && c <= '9') ||
    c === '_' ||
    c === '.'
  )
}

/** 是否 ASCII 空白（含换行）。 */
function isWs(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v'
}

/**
 * 从 from 起找下一个相机函数名出现位置（最小下标），无则 null。
 * 同一起点多名匹配时取最长（ClearCameraPanNode ↔ ClearCameraPanNodes 前缀撞名，
 * 须取最长才能让"名后须跟 ("的校验正确落到真实标识符上）。
 */
function nextCameraFunc(text: string, from: number): { index: number; len: number } | null {
  let best = -1
  for (const name of CAMERA_FUNCS) {
    const p = text.indexOf(name, from)
    if (p >= 0 && (best < 0 || p < best)) best = p
  }
  if (best < 0) return null
  let len = 0
  for (const name of CAMERA_FUNCS) {
    if (text.startsWith(name, best) && name.length > len) len = name.length
  }
  return { index: best, len }
}

/**
 * 删除完整相机调用语句 `<接收者.>Func(...)?;`（移植 tiny remove_function_calls）：
 *   函数名出现处 → 向前吃掉 `[A-Za-z0-9_.]`（含 obj. 接收者）→ 跳空白到 `(`
 *   → 圆括号深度配对到 `)` → 跳空白 → 必须紧跟 `;` 才删除 `起点..=';'` 整段；
 *   否则跳过该出现处继续（如无分号、prefix 撞名 ClearCameraPanNode↔s 由"名后须跟 ("拦下）。
 * 内容不含调用（仅注释/子串命中）时原样返回。
 */
export function stripCameraCalls(text: string): string {
  let out = ''
  let cursor = 0 // 已确定保留并拷出的位置
  let scanFrom = 0
  for (;;) {
    const hit = nextCameraFunc(text, scanFrom)
    if (!hit) break
    const p = hit.index
    // 名后跳空白，必须是 '('（拦下 prefix 撞名与非调用用法）。
    let e = p + hit.len
    let j = e
    while (j < text.length && isWs(text[j])) j++
    if (text[j] !== '(') {
      scanFrom = p + 1
      continue
    }
    // 圆括号深度配对到 ')'。
    let depth = 0
    let k = j
    let closed = -1
    for (; k < text.length; k++) {
      const c = text[k]
      if (c === '"') {
        k = skipString(text, k)
        continue
      }
      if (c === '(') depth++
      else if (c === ')') {
        depth--
        if (depth === 0) {
          closed = k
          break
        }
      }
    }
    if (closed < 0) {
      scanFrom = p + 1
      continue
    }
    // ')' 后跳空白，必须紧跟 ';'。
    let m = closed + 1
    while (m < text.length && isWs(text[m])) m++
    if (text[m] !== ';') {
      scanFrom = p + 1
      continue
    }
    // 向前吃掉接收者 `obj.`。
    let start = p
    while (start > 0 && isReceiverChar(text[start - 1])) start--
    // 删除 [start, m]（含分号）：拷出 cursor..start，游标跳到分号后。
    out += text.slice(cursor, start)
    cursor = m + 1
    scanFrom = m + 1
  }
  out += text.slice(cursor)
  return out
}

/**
 * 相机清场变换（字节版）：解码 → 删相机调用 → 重新编码 UTF-16 LE + BOM。
 * 奇数长度 / 解码异常 → 原样返回（不进 plan），与 fx soundsEmpty 语义一致。
 */
export function stripCameraCallsBytes(bytes: Buffer): Buffer {
  if (bytes.length % 2 !== 0) return bytes
  let text: string
  try {
    text = decodeUtf16(bytes)
  } catch {
    return bytes
  }
  return encodeUtf16Bom(stripCameraCalls(text))
}

/**
 * character.ot 主开关：写入 `\ton_initial_position_set = {CreateCameraZoomNode(5000.0, 5000.0, <倍率>);} `
 * （行首一个 tab、行尾一个空格，与参考实现字节一致）。
 *   - 存在含 CreateCameraZoomNode 的行 → 整行替换（保留原行尾）；
 *   - 否则存在含 `team = 1` 的行 → 在其后插入该行；
 *   - 两个锚点都没有 → 抛锚点错误。
 * 倍率格式化 String(v)：1.1→'1.1'、1.25→'1.25'、1.5→'1.5'。
 */
export function applyCameraZoom(bytes: Buffer, multiplier: string): Buffer {
  const text = decodeUtf16(bytes)
  const line = `\ton_initial_position_set = {CreateCameraZoomNode(5000.0, 5000.0, ${multiplier});} `

  const zoomIdx = text.indexOf('CreateCameraZoomNode')
  if (zoomIdx >= 0) {
    const b = lineBounds(text, zoomIdx)
    // 整行替换：content 段（不含行尾）换成新行，保留原行尾及其后内容。
    return encodeUtf16Bom(text.slice(0, b.start) + line + text.slice(b.contentEnd))
  }
  const teamIdx = text.indexOf('team = 1')
  if (teamIdx >= 0) {
    const b = lineBounds(text, teamIdx)
    const eol = b.hasCR ? '\r\n' : '\n'
    if (b.afterEnd >= text.length && !b.hasEol) {
      // team 行是最后一行且无行尾：补行尾后追加。
      return encodeUtf16Bom(text + eol + line)
    }
    // 在 team 行（含其行尾）之后插入新行 + 行尾。
    return encodeUtf16Bom(text.slice(0, b.afterEnd) + line + eol + text.slice(b.afterEnd))
  }
  throw anchorError('视距')
}

/**
 * 定位 pos 所在行的边界：
 *   start      行首下标；
 *   contentEnd 行内容结束（不含 '\r'/'\n'）；
 *   afterEnd   行结束（含 '\n'）；无行尾时 = 文本长度；
 *   hasCR      行尾是否 CRLF；hasEol 是否有行尾换行。
 */
function lineBounds(
  text: string,
  pos: number
): { start: number; contentEnd: number; afterEnd: number; hasCR: boolean; hasEol: boolean } {
  let start = text.lastIndexOf('\n', pos)
  start = start < 0 ? 0 : start + 1
  const nl = text.indexOf('\n', pos)
  if (nl < 0) {
    return { start, contentEnd: text.length, afterEnd: text.length, hasCR: false, hasEol: false }
  }
  const hasCR = nl > start && text[nl - 1] === '\r'
  return { start, contentEnd: hasCR ? nl - 1 : nl, afterEnd: nl + 1, hasCR, hasEol: true }
}
