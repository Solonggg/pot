import { decodeUtf16, encodeUtf16Bom } from '../fx/transforms'
import { beamRadius, beamRgb, FILTER_BEAM_HEIGHT } from './filter-beam'

const ROOT = 'Metadata/Effects/Environment/EndGame_World_Map/pins_highlight/'
const MESH_DIR = 'Art/Models/Effects/template_models/normalized_prtcls/'
const PET = ROOT + 'fx/pot_conq_search_beam.pet'
const MAT = ROOT + 'mat/pot_conq_search_lightbeam.mat'
const MESH = MESH_DIR + 'pot_search_column.fmt'
export const CONQ_SEARCH_BEAM_AO = ROOT + 'pot_conq_search_beam.ao'
export const SEARCH_SOURCES = [
  ROOT + 'highlight_circle_small.ao',
  ROOT + 'fx/pin_highlight_small.pet',
  MESH_DIR + 'fx_cyl01_ff.fmt'
].map((p) => p.toLowerCase())

/** 单层粒子圆柱，原模板的半径和高度均为 100。 */
function column(src: Buffer): Buffer {
  const positions = 60 + 160 * 6
  if (src.length < positions + 105 * 24 || src[0] !== 9 || src.readUInt32LE(1) !== 1 ||
      src.toString('ascii', 31, 35) !== 'DOLm' || src[37] !== 1 || src.readUInt16LE(38) !== 1 ||
      src.readUInt32LE(40) !== 56 || src.readUInt32LE(44) !== 160 || src.readUInt32LE(48) !== 105) {
    throw new Error('搜索光柱粒子模型格式已变')
  }
  const out = Buffer.from(src)
  out.writeFloatLE(-FILTER_BEAM_HEIGHT, 23)
  for (let i = 0; i < 105; i++) {
    const at = positions + 24 * i
    const x = src.readFloatLE(at)
    const y = src.readFloatLE(at + 4)
    const z = src.readFloatLE(at + 8)
    const radius = Math.hypot(x, y)
    if (!(Math.abs(radius - 100) < 0.01 && z >= -100 && z <= 0)) {
      throw new Error('搜索光柱粒子顶点不匹配')
    }
    // 模板有五圈顶点，沿负 Z 轴从营火到尖端连续收窄。
    const height = -z / 100
    const scale = beamRadius(height) / radius
    out.writeFloatLE(x * scale, at)
    out.writeFloatLE(y * scale, at + 4)
    out.writeFloatLE(-height * FILTER_BEAM_HEIGHT, at + 8)
  }
  return out
}

/** 游戏按浮点字面量读取颜色，常量曲线也要保留小数点。 */
function particleColor(hex: string): Buffer {
  const rgb = beamRgb(hex)
  const peak = Math.max(...rgb) || 1
  const curves = ['R', 'G', 'B', 'A'].map((ch, i) => {
    const value = ((rgb[i] ?? peak) / peak) ** 2.2
    const points = ['0.0', '1.0'].map((time) =>
      '{"time":' + time + ',"value":' + value.toFixed(6) + ',"type":"Linear"}')
    return '"' + ch + '":{"points":[' + points.join(',') + '],"variance":0.0}'
  })
  const graph = 'Metadata/Effects/Graphs/'
  const text = [
    '{"version":4,"graphinstances":[',
    '{"parent":"' + graph + 'General/ForceNoZWriteAlphaBlend.fxgraph"},',
    '{"parent":"' + graph + 'GpuParticles/Render/VTX/Scale.fxgraph","custom_parameters":[',
    '{"name":"Scale","parameters":[{"value":[1.0,1.0]}]}]},',
    '{"parent":"' + graph + 'General/DisableLighting.fxgraph"},',
    '{"parent":"' + graph + 'General/Channels/Channel_LookUpColor.fxgraph","custom_parameters":[',
    '{"name":"Channel Selection","parameters":[{"value":2}]},',
    '{"name":"Color Look Up RGB","parameters":[{' + curves.join(',') + '}]},',
    '{"name":"Final Color Multiplier","parameters":[{"value":3.25}]},',
    '{"name":"HDR Limiter","parameters":[{"value":150.0}]}]}]}'
  ].join('')
  return Buffer.from(text, 'utf16le')
}

/** 搜索会隐藏常规图钉特效。保留官方底圈，并用同一个粒子事件发射短柱。 */
export function searchBeamAssets(read: (path: string) => Buffer, color: string): { path: string; data: Buffer }[] {
  const [ao, pet, cylinder] = SEARCH_SOURCES.map(read)
  const text = decodeUtf16(ao)
  const source = decodeUtf16(pet)
  const start = source.indexOf('{')
  const ring = source.slice(start).trim().match(/^\{\s*"gpu_emitters":\s*\[\s*(\{[\s\S]*\})\s*\]\s*\}$/)?.[1]
  if (!text.toLowerCase().includes(SEARCH_SOURCES[1]) || !/^version 5\b/.test(source) || !ring ||
      JSON.parse(source.slice(start)).gpu_emitters.length !== 1 ||
      !/"particle_mesh":\s*"[^"]*mp_ringUV_LOD00.fmt"/i.test(ring) ||
      !/"render_material":\s*"[^"]*pin_circle_regular_R.mat"/i.test(ring)) {
    throw new Error('搜索高亮底圈模板不匹配')
  }
  const beam = ring
    .replace(/"particle_mesh":\s*"[^"]+"/, '"particle_mesh": "' + MESH + '"')
    .replace(/"render_material":\s*"[^"]+"/, '"render_material": "' + MAT + '"')
    .replace(/"bounding_size":\s*[\d.]+/, '"bounding_size": 2000.0')
  return [
    { path: CONQ_SEARCH_BEAM_AO, data: encodeUtf16Bom(text.replace(/"[^"]*\/pin_highlight_small\.pet"/i, '"' + PET + '"')) },
    { path: PET, data: encodeUtf16Bom(source.replace(ring, ring + ',\r\n' + beam)) },
    { path: MAT, data: particleColor(color) },
    { path: MESH, data: column(cylinder) }
  ]
}
