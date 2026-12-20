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

/** 未探索区静态瓦片直绘高亮锚点 1：在 geometry_opacity / max_walkable_fade 衰减前捕获并解码原始几何采样。 */
const MINIMAP_TILE_CAPTURE_ANCHOR = 'geometry_sample.a *= color_key_fade;'
/** 未探索区静态瓦片直绘高亮锚点 2：在最终合成后叠入感知 sRGB 高对比徽标（穿透迷雾与地形透明度）。 */
const MINIMAP_TILE_APPLY_ANCHOR =
  'res_color = Uberblend(res_color, geometry_sample * float4(1.0f, 1.0f, 1.0f, visibility));'
const MINIMAP_TILE_MARK_MARKER = 'pot_tile_mark'
const MINIMAP_TILE_CAPTURE_LINES = [
  'float4 pot_geo_raw = geometry_sample;',
  'float pot_tile_mark = 0.0f;',
  'float3 pot_lin_col = float3(0.0f, 0.0f, 0.0f);',
  'float pot_out_a = 0.0f;',
  'if (pot_geo_raw.a > 0.008f)',
  '{',
  '\tfloat pot_hi = max(pot_geo_raw.r, max(pot_geo_raw.g, pot_geo_raw.b));',
  '\tif (pot_hi >= pot_geo_raw.a * 0.94f && pot_hi > 0.008f)',
  '\t{',
  '\t\tfloat3 pot_u = pot_geo_raw.rgb / pot_hi;',
  '\t\tfloat pot_u_lo = min(pot_u.r, min(pot_u.g, pot_u.b));',
  '\t\tif (pot_u_lo < 0.04f)',
  '\t\t{',
  '\t\t\tfloat pot_fg_t = 0.0f;',
  '\t\t\tfloat3 pot_srgb_fg = float3(0.965f, 0.973f, 0.988f);',
  '\t\t\tif (pot_u.r > 0.94f && pot_u.g < 0.04f && pot_u.b < 0.04f) { pot_tile_mark = 1.0f; pot_fg_t = 0.0f; }',
  '\t\t\telse if (pot_u.b > 0.94f && pot_u.g < 0.04f && pot_u.r <= 0.92f) { pot_tile_mark = 1.0f; pot_fg_t = saturate((0.90f - pot_u.r) / 0.84f); pot_srgb_fg = float3(0.965f, 0.973f, 0.988f); }',
  '\t\t\telse if (pot_u.r > 0.94f && pot_u.g < 0.04f && pot_u.b >= 0.04f) { pot_tile_mark = 1.0f; pot_fg_t = saturate((pot_u.b - 0.06f) / 0.84f); pot_srgb_fg = float3(0.957f, 0.247f, 0.369f); }',
  '\t\t\telse if (pot_u.g > 0.94f && pot_u.b < 0.04f && pot_u.r <= 0.48f) { pot_tile_mark = 1.0f; pot_fg_t = saturate(1.0f - pot_u.r / 0.44f); pot_srgb_fg = float3(0.133f, 0.898f, 0.518f); }',
  '\t\t\telse if (pot_u.g > 0.94f && pot_u.b < 0.04f && pot_u.r >= 0.52f) { pot_tile_mark = 1.0f; pot_fg_t = saturate((pot_u.r - 0.56f) / 0.44f); pot_srgb_fg = float3(0.973f, 0.784f, 0.220f); }',
  '\t\t\telse if (pot_u.b > 0.94f && pot_u.r < 0.04f && pot_u.g >= 0.04f) { pot_tile_mark = 1.0f; pot_fg_t = saturate((pot_u.g - 0.06f) / 0.94f); pot_srgb_fg = float3(0.220f, 0.769f, 0.988f); }',
  '\t\t\tif (pot_tile_mark > 0.5f)',
  '\t\t\t{',
  '\t\t\t\tfloat3 pot_srgb_bg = float3(0.055f, 0.068f, 0.095f);',
  '\t\t\t\tpot_lin_col = pow(max(lerp(pot_srgb_bg, pot_srgb_fg, pot_fg_t), 0.0f), 2.2f);',
  '\t\t\t\tpot_out_a = lerp(0.92f, 0.98f, pot_fg_t) * pot_geo_raw.a;',
  '\t\t\t\tgeometry_sample.a = 0.0f;',
  '\t\t\t}',
  '\t\t}',
  '\t}',
  '}'
] as const
const MINIMAP_TILE_APPLY_LINES = [
  'res_color = Uberblend(res_color, float4(pot_lin_col, pot_out_a * pot_tile_mark));'
] as const

/** 未探索区瓦片渲染着色器（shaders/minimap_pixel.hlsl RenderTiles）4K 解析矢量徽标 + BC3 Alpha SDF 文字 + 实时反镜像。 */
const MINIMAP_PIXEL_ANCHOR =
  'float4 texcolour = SAMPLE_TEX2D( tilemap_sampler, SamplerLinearClampOffsetNoBias, input.texture_uv );'
const MINIMAP_PIXEL_MARKER = 'pot_unmirror'
const MINIMAP_PIXEL_LINES = [
  'int pot_tw = 1;',
  'int pot_th = 1;',
  'GET_DIMENSIONS_2D(tilemap_sampler, pot_tw, pot_th);',
  'float2 pot_tsz = float2(max(pot_tw, 1), max(pot_th, 1));',
  'float2 pot_tp = input.texture_uv * pot_tsz;',
  'float pot_unmirror_du = ddx(input.texture_uv.x);',
  'float pot_tpp = max(length(ddx(pot_tp)), length(ddy(pot_tp)));',
  'float4 pot_pt = SAMPLE_TEX2DLOD(tilemap_sampler, SamplerLinearClampOffsetNoBias, float4((floor(pot_tp) + 0.5f) / pot_tsz, 0.0f, 0.0f));',
  'float3 pot_s = saturate(lerp(pot_pt.rgb * 12.92f, 1.055f * pow(max(pot_pt.rgb, 1e-6f), 0.41666667f) - 0.055f, step(0.0031308f, pot_pt.rgb)));',
  'int pot_code = -1;',
  'if (pot_pt.a < 0.985f && min(pot_s.r, min(pot_s.g, pot_s.b)) < 0.015f && max(pot_s.r, max(pot_s.g, pot_s.b)) > 0.985f)',
  '{',
  '\tint pot_r5 = int(round(pot_s.r * 31.0f));',
  '\tint pot_g6 = int(round(pot_s.g * 63.0f));',
  '\tint pot_b5 = int(round(pot_s.b * 31.0f));',
  '\tif (pot_r5 == 0 && pot_b5 == 31 && pot_g6 >= 1 && pot_g6 <= 62) pot_code = pot_g6 - 1;',
  '\telse if (pot_r5 == 0 && pot_g6 == 63 && pot_b5 >= 1 && pot_b5 <= 30) pot_code = 61 + pot_b5;',
  '\telse if (pot_g6 == 0 && pot_b5 == 31 && pot_r5 >= 1 && pot_r5 <= 30) pot_code = 91 + pot_r5;',
  '\telse if (pot_b5 == 0 && pot_g6 == 63 && pot_r5 >= 1 && pot_r5 <= 30) pot_code = 121 + pot_r5;',
  '\telse if (pot_r5 == 31 && pot_g6 == 0 && pot_b5 >= 23 && pot_b5 <= 30) pot_code = 129 + pot_b5;',
  '}',
  'if (pot_code >= 0)',
  '{',
  '\tint pot_role = pot_code / 40;',
  '\tint pot_rem = pot_code - pot_role * 40;',
  '\tint pot_py = pot_rem / 8;',
  '\tint pot_px = pot_rem - pot_py * 8;',
  '\tfloat pot_dx_raw = fmod(pot_tp.x - float(pot_px) * 16.0f + 192.0f, 128.0f) - 64.0f;',
  '\tfloat pot_dy = fmod(pot_tp.y - float(pot_py) * 20.0f + 150.0f, 100.0f) - 50.0f;',
  '\tfloat pot_dx = (pot_unmirror_du < 0.0f) ? -pot_dx_raw : pot_dx_raw;',
  '\tfloat pot_fw = max(pot_tpp, 0.25f);',
  '\tfloat pot_sdf_a = texcolour.a;',
  '\tif (pot_unmirror_du < 0.0f)',
  '\t{',
  '\t\tfloat2 pot_uv_fix = float2(input.texture_uv.x - (2.0f * pot_dx_raw) / pot_tsz.x, input.texture_uv.y);',
  '\t\tpot_sdf_a = SAMPLE_TEX2DLOD(tilemap_sampler, SamplerLinearClampOffsetNoBias, float4(pot_uv_fix, 0.0f, 0.0f)).a;',
  '\t}',
  '\tfloat2 pot_ep = float2(pot_dx, pot_dy + 17.5f);',
  '\tfloat pot_d_emb = 100.0f;',
  '\tfloat pot_d_sym_role = 100.0f;',
  '\tfloat pot_d_sym_wh = 100.0f;',
  '\tif (pot_role == 0)',
  '\t{',
  '\t\tfloat2 pot_eq = abs(pot_ep) - float2(8.0f, 8.0f);',
  '\t\tpot_d_emb = length(max(pot_eq, 0.0f)) + min(max(pot_eq.x, pot_eq.y), 0.0f) - 4.0f;',
  '\t\tfloat2 pot_dv = abs(pot_ep - float2(-6.3f, 0.0f)) - float2(0.95f, 6.4f);',
  '\t\tfloat2 pot_dt = abs(pot_ep - float2(-4.8f, -5.45f)) - float2(2.45f, 0.95f);',
  '\t\tfloat2 pot_db = abs(pot_ep - float2(-4.8f, 5.45f)) - float2(2.45f, 0.95f);',
  '\t\tpot_d_sym_role = min(max(pot_dv.x, pot_dv.y), min(max(pot_dt.x, pot_dt.y), max(pot_db.x, pot_db.y)));',
  '\t\tfloat2 pot_as = abs(pot_ep - float2(1.0f, 0.0f)) - float2(2.6f, 1.35f);',
  '\t\tfloat pot_d_shaft = max(pot_as.x, pot_as.y);',
  '\t\tfloat pot_d_head = max(2.5f - pot_ep.x, dot(float2(pot_ep.x - 7.5f, abs(pot_ep.y)), float2(0.67706f, 0.73593f)));',
  '\t\tpot_d_sym_wh = min(pot_d_shaft, pot_d_head);',
  '\t}',
  '\telse if (pot_role == 1)',
  '\t{',
  '\t\tfloat pot_er = length(pot_ep);',
  '\t\tpot_d_emb = pot_er - 12.5f;',
  '\t\tfloat2 pot_sp = abs(pot_ep);',
  '\t\tif (pot_sp.y > pot_sp.x) pot_sp = pot_sp.yx;',
  '\t\tfloat pot_d_star = dot(pot_sp - float2(8.8f, 0.0f), float2(0.36885f, 0.92949f));',
  '\t\tpot_d_sym_role = max(pot_d_star, 3.0f - pot_er);',
  '\t\tpot_d_sym_wh = pot_er - 2.1f;',
  '\t}',
  '\telse if (pot_role == 2)',
  '\t{',
  '\t\tfloat pot_er = length(pot_ep);',
  '\t\tpot_d_emb = pot_er - 12.5f;',
  '\t\tfloat pot_d_ring = abs(pot_er - 5.6f) - 1.05f;',
  '\t\tfloat pot_d_v = max(abs(pot_ep.x) - 1.0f, max(3.0f - abs(pot_ep.y), abs(pot_ep.y) - 9.0f));',
  '\t\tfloat pot_d_h = max(abs(pot_ep.y) - 1.0f, max(3.0f - abs(pot_ep.x), abs(pot_ep.x) - 9.0f));',
  '\t\tpot_d_sym_wh = min(min(pot_d_ring, pot_er - 1.95f), min(pot_d_v, pot_d_h));',
  '\t}',
  '\telse',
  '\t{',
  '\t\tfloat2 pot_rp = float2(pot_ep.x + pot_ep.y, pot_ep.x - pot_ep.y) * 0.70710678f;',
  '\t\tfloat2 pot_dq = abs(pot_rp) - float2(8.2f, 8.2f);',
  '\t\tpot_d_emb = length(max(pot_dq, 0.0f)) + min(max(pot_dq.x, pot_dq.y), 0.0f) - 1.6f;',
  '\t\tfloat2 pot_iq = abs(pot_rp) - float2(3.1f, 3.1f);',
  '\t\tpot_d_sym_wh = length(max(pot_iq, 0.0f)) + min(max(pot_iq.x, pot_iq.y), 0.0f) - 0.8f;',
  '\t}',
  '\tfloat pot_phw = (pot_role == 1) ? 46.5f : ((pot_role == 3) ? 38.5f : 33.5f);',
  '\tfloat2 pot_pp = float2(pot_dx, pot_dy - 17.0f);',
  '\tfloat2 pot_pq = abs(pot_pp) - float2(pot_phw - 4.5f, 7.5f);',
  '\tfloat pot_d_pill = length(max(pot_pq, 0.0f)) + min(max(pot_pq.x, pot_pq.y), 0.0f) - 4.5f;',
  '\tfloat pot_d_badge = min(pot_d_emb, pot_d_pill);',
  '\tfloat2 pot_sep = pot_ep - float2(1.0f, 1.6f);',
  '\tfloat pot_sd_emb = (pot_role == 0) ? (length(max(abs(pot_sep) - float2(8.0f, 8.0f), 0.0f)) - 4.0f) : ((pot_role == 3) ? (length(max(abs(float2(pot_sep.x + pot_sep.y, pot_sep.x - pot_sep.y) * 0.70710678f) - float2(8.2f, 8.2f), 0.0f)) - 1.6f) : (length(pot_sep) - 12.5f));',
  '\tfloat2 pot_spq = abs(pot_pp - float2(1.0f, 1.6f)) - float2(pot_phw - 4.5f, 7.5f);',
  '\tfloat pot_sd_pill = length(max(pot_spq, 0.0f)) + min(max(pot_spq.x, pot_spq.y), 0.0f) - 4.5f;',
  '\tfloat pot_sh_cov = 0.44f * (1.0f - smoothstep(-0.5f, 3.2f, min(pot_sd_emb, pot_sd_pill)));',
  '\tfloat pot_hpad = max(1.1f, 0.85f * pot_fw);',
  '\tfloat pot_halo_cov = 1.0f - smoothstep(-0.5f * pot_fw, 0.5f * pot_fw, pot_d_badge - pot_hpad);',
  '\tfloat pot_out_a = saturate(max(pot_halo_cov, pot_sh_cov));',
  '\tif (pot_out_a < 0.005f) return OutputSDR(float4(0.0f, 0.0f, 0.0f, 0.0f), sdr_scale);',
  '\tfloat pot_rim_emb = (1.0f - smoothstep(-0.5f * pot_fw, 0.5f * pot_fw, pot_d_emb)) * smoothstep(-1.55f - 0.5f * pot_fw, -1.55f + 0.5f * pot_fw, pot_d_emb);',
  '\tfloat pot_rim_pill = (1.0f - smoothstep(-0.5f * pot_fw, 0.5f * pot_fw, pot_d_pill)) * smoothstep(-1.40f - 0.5f * pot_fw, -1.40f + 0.5f * pot_fw, pot_d_pill);',
  '\tfloat pot_sym_role = 1.0f - smoothstep(-0.5f * pot_fw, 0.5f * pot_fw, pot_d_sym_role);',
  '\tfloat pot_role_t = saturate(max(max(pot_rim_emb, pot_rim_pill), pot_sym_role));',
  '\tfloat pot_sym_wh = 1.0f - smoothstep(-0.5f * pot_fw, 0.5f * pot_fw, pot_d_sym_wh);',
  '\tfloat pot_sdf_d = (pot_sdf_a * 1.0282258f - 0.5f) * 4.0f;',
  '\tfloat pot_txt_t = (pot_d_pill < -1.8f) ? smoothstep(-0.52f * pot_fw, 0.52f * pot_fw, pot_sdf_d) : 0.0f;',
  '\tfloat pot_wh_t = saturate(max(pot_sym_wh, pot_txt_t));',
  '\tfloat3 pot_rgb = float3(1.0f, 0.0f, 0.0f);',
  '\tif (pot_wh_t > 0.005f) pot_rgb = float3(0.06f + 0.84f * (1.0f - pot_wh_t), 0.0f, 1.0f);',
  '\telse if (pot_role_t > 0.005f)',
  '\t{',
  '\t\tif (pot_role == 0) pot_rgb = float3(0.44f * (1.0f - pot_role_t), 1.0f, 0.0f);',
  '\t\telse if (pot_role == 1) pot_rgb = float3(0.56f + 0.44f * pot_role_t, 1.0f, 0.0f);',
  '\t\telse if (pot_role == 2) pot_rgb = float3(1.0f, 0.0f, 0.06f + 0.84f * pot_role_t);',
  '\t\telse pot_rgb = float3(0.0f, 0.06f + 0.94f * pot_role_t, 1.0f);',
  '\t}',
  '\treturn OutputSDR(float4(pot_rgb, pot_out_a), sdr_scale);',
  '}',
  'float pot_tc_hi = max(texcolour.r, max(texcolour.g, texcolour.b));',
  'float pot_inc = max(texcolour.r - pot_pt.r, max(texcolour.g - pot_pt.g, texcolour.b - pot_pt.b));',
  'if (pot_tc_hi > texcolour.a + 0.02f || (pot_inc > 0.01f && texcolour.a < pot_pt.a - 0.005f)) texcolour = pot_pt;',
  'if (texcolour.a < 0.002f) texcolour = float4(0.0f, 0.0f, 0.0f, 0.0f);'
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
 * 小地图未探索区关键瓦片 6 通道无邻域感知 sRGB 合成：
 *   1. 在 `geometry_sample.a *= color_key_fade;` 后先去预乘（除以 `pot_hi` 兼免疫 `color_key_fade` 衰减），
 *      无损解码 6 条互斥纯霓虹通道（黑曜石底/阴影 + 纯白文字/图标 + 翡翠绿/锻金/绯红/天青 4 色抗锯齿覆盖率），
 *      在感知 sRGB 空间完成文字与边框混合再转线性，同时清零原 `geometry_sample.a` 防止高地形透明度下原哨兵色渗底；
 *   2. 在 `res_color = Uberblend(...)` 后单次 `Uberblend` 叠到顶层——0% 探索、0% 地形透明度下与原生 4K UI 同级清晰。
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
    ? MINIMAP_TILE_CAPTURE_LINES.map((l) => capIndent + l + capEol).join('')
    : capEol + MINIMAP_TILE_CAPTURE_LINES.map((l) => capIndent + l).join(capEol)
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
 * 小地图瓦片渲染着色器（`shaders/minimap_pixel.hlsl` `RenderTiles`）4K 解析矢量徽标 + BC3 Alpha SDF + 实时反镜像：
 * 精确点采样解码 160 码纯霓虹 RGB565 元数据头，逐 4K 屏幕像素解析绘制圆角/圆形/菱形矢量徽标、内部符号、
 * 文字胶囊、1px 暗黑外描边与柔阴影，并用双线性 BC3 Alpha SDF 通道重建高清抗锯齿文字（镜像瓦片同步对称采样）。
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
