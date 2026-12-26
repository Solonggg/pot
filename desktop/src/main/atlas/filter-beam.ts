/** 异界图钉细光柱。只在生成 Pot bundle 时处理客户端本地模板。 */
export const FILTER_BEAM_HEIGHT = 1840
export const BEAM_TEMPLATE = 'art/models/terrain/worldmap/maps/decorations/citadelpins/farudincitadelmap_pin_01.fmt'
export const FILTER_BEAM_MESH = 'Art/Models/Terrain/WorldMap/Maps/Decorations/CitadelPins/pot_filter_beam.fmt'

/**
 * FMT v9 的第一、二组为原图钉和底座，后三组为同心光柱。
 * 从各自的三角形索引取顶点，缩短并收细光柱，保留法线、UV 和原包围盒。
 * 仅接受已核对的单 LOD 模板，版本或几何布局变化时不可往未知位置写。
 */
export function buildFilterBeamMesh(src: Buffer): Buffer {
  const invalid = (): never => { throw new Error('异界光柱网格与当前客户端不匹配') }
  const sections = 5
  const indexStart = 52 + 8 * sections
  const stride = 24
  if (src.length < indexStart || src[0] !== 9 || src.readUInt32LE(1) !== sections ||
      src.toString('ascii', 31, 35) !== 'DOLm' || src[37] !== 1 || src.readUInt16LE(38) !== sections) invalid()
  const indexCount = src.readUInt32LE(44) * 3
  const vertexCount = src.readUInt32LE(48)
  const positions = indexStart + indexCount * 2
  const end = positions + vertexCount * stride
  if (end + 52 > src.length || vertexCount > 65535) invalid()
  const names = src.toString('utf16le', end + 52).split('\0')
  if (names[0] !== 'EGM_MapPin01Shape' || names[2] !== 'MapPinBase07_04Shape' ||
      names.slice(3, 6).join(',') !== 'loftedSurfaceShape7,loftedSurfaceShape8,loftedSurfaceShape9') invalid()

  const result = Buffer.from(src)
  // 外层光晕从营火向上收窄，中层线芯渐细，内层在顶端留下一小段余光。
  const seen = new Set<number>()
  let nextIndex = 0
  for (let i = 0; i < sections; i++) {
    const start = src.readUInt32LE(52 + 8 * i)
    const count = src.readUInt32LE(56 + 8 * i)
    if (start !== nextIndex || !count || count % 3 || start + count > indexCount) invalid()
    nextIndex += count
    const vertices = new Set<number>()
    for (let j = start; j < nextIndex; j++) {
      const v = src.readUInt16LE(indexStart + j * 2)
      if (v >= vertexCount || seen.has(v)) invalid()
      vertices.add(v)
    }
    for (const v of vertices) {
      seen.add(v)
      if (i < 2) continue
      const offset = positions + stride * v
      const x = src.readFloatLE(offset)
      const y = src.readFloatLE(offset + 4)
      const z = src.readFloatLE(offset + 8)
      const radius = Math.hypot(x, y)
      if (!(radius > 30 && radius < 85 && ((z >= -4600 && z < -3800) || Math.abs(z) < 1))) invalid()
      const top = z < -3000
      const scale = top ? [0.035, 0.085, 0.015][i - 2] : [0.39, 0.22, 0.18][i - 2]
      result.writeFloatLE(x * scale, offset)
      result.writeFloatLE(y * scale, offset + 4)
      result.writeFloatLE(top ? -FILTER_BEAM_HEIGHT * [0.84, 0.95, 1][i - 2] : z, offset + 8)
    }
  }
  if (nextIndex !== indexCount || seen.size !== vertexCount) invalid()
  return result
}

export function beamRgb(hex: string): [number, number, number] {
  const rgb = Number.parseInt(hex.slice(1), 16)
  return [(rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255]
}
