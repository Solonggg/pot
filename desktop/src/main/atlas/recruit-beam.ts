/** 招募点共用同一图钉。按上次识别的异界格坐标，在招募光柱材质的最后一层决定是否可见。 */
import { RECRUIT_GRID_SIZE as SIZE, type RecruitCell } from '@shared/recruit-beam'
import { encodePoe2WorldMapDds } from '../qol/dds-bc7'
import { encodeUtf16Bom } from '../fx/transforms'
import { FILTER_BEAM_HEIGHT } from './filter-beam'

const SCALE = 500
const MASK = 'Art/Models/Terrain/WorldMap/Maps/Textures/pot_recruit_visibility_BC7.dds'
const GRAPH = 'Metadata/Effects/Graphs/General/Channels/pot_recruit_visibility.fxgraph'
export const NAME_TEMPLATE = 'art/models/effects/template_models/normalized_prtcls/fx_decals_square01.fmt'
export const NAME_AO = 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_recruit_name.ao'
const NAME_MESH = 'Art/Models/Effects/template_models/normalized_prtcls/pot_recruit_name.fmt'
const NAME_MAT = 'Art/Models/Terrain/WorldMap/Maps/Textures/pot_recruit_name.mat'
const NAME_GRAPH = 'Metadata/Effects/Graphs/General/Channels/pot_recruit_name.fxgraph'
const NAME_TEXTURE = 'Art/Models/Terrain/WorldMap/Maps/Textures/pot_recruit_names_BC7.dds'
const NAME_SPAN = 1024
const NAME_HEIGHT = 1320
const HALF_HEIGHT = 242

export interface RecruitNameLayout {
  names: string[]
  columns: number
  rows: number
  width: number
  height: number
}
export interface RecruitNameAtlas extends RecruitNameLayout {
  data: Uint8Array
  mesh: Buffer
}

export function recruitNameLayout(cells: RecruitCell[]): RecruitNameLayout {
  const names = [...new Set(cells.map((c) => c.name || ''))]
  if (names.includes('') || names.length > 128 || !names.length) throw new Error('招募名称缺失或数量超限')
  const columns = Math.min(8, 2 ** Math.ceil(Math.log2(names.length)))
  const rows = 2 ** Math.ceil(Math.log2(names.length / columns))
  return { names, columns, rows, width: columns * 512, height: rows * 128 }
}

/** 固定视角下两条地图轴投影相反。将原 5×5 网格竖起，宽度方向沿 (1,-1)。 */
export function recruitNameMesh(src: Buffer): Buffer {
  const start = 60 + 32 * 6
  if (src.length !== 1018 || src[0] !== 9 || src.readUInt32LE(1) !== 1 || src.readUInt32LE(44) !== 32 ||
      src.readUInt32LE(48) !== 25 || !src.toString('utf16le', 864).startsWith('fx_decals_squareShape\0')) {
    throw new Error('招募名称模型格式不匹配')
  }
  const mesh = Buffer.from(src)
  const bounds = [-NAME_SPAN / 2, NAME_SPAN / 2, -NAME_SPAN / 2, NAME_SPAN / 2, -NAME_HEIGHT - HALF_HEIGHT, -NAME_HEIGHT + HALF_HEIGHT]
  bounds.forEach((n, i) => mesh.writeFloatLE(n, 7 + 4 * i))
  for (let i = 0; i < 25; i++) {
    const p = start + 24 * i
    const x = src.readFloatLE(p)
    const y = src.readFloatLE(p + 4)
    if (![x, y].every((v) => Math.abs(v) <= 100 && v % 50 === 0) || src.readFloatLE(p + 8) !== 0) {
      throw new Error('招募名称模型顶点不匹配')
    }
    mesh.writeFloatLE(x * NAME_SPAN / 200, p)
    mesh.writeFloatLE(-x * NAME_SPAN / 200, p + 4)
    mesh.writeFloatLE(-NAME_HEIGHT - y * HALF_HEIGHT / 100, p + 8)
  }
  return mesh
}

/** 每格 2×2 像素，再向四周多留一个像素，覆盖旗帜偏移和光柱底部。 */
export function recruitVisibilityMap(cells: RecruitCell[], layout?: RecruitNameLayout) {
  const width = SIZE * 2
  const data = Buffer.alloc(width * width * 4)
  // 每个 4×4 BC7 块优先容纳本块的兵种。仅在没有别的兵种占用时扩边，防止三个以上端点混色。
  const occupied = new Map<number, string | undefined>()
  const block = (x: number, y: number) => (y >> 2) * (width / 4) + (x >> 2)
  for (const { gridX, gridY, name } of cells) occupied.set(block(2 * gridX + SIZE, 2 * gridY + SIZE), name)
  for (const { gridX, gridY, name } of cells) {
    const slot = layout?.names.indexOf(name || '') ?? -1
    // B 通道表示可见性。RG 保存字形在图集内的起点，255/256 在材质内还原。
    const u = layout && slot >= 0 ? (slot % layout.columns) * 256 / layout.columns + 1 : 255
    const v = layout && slot >= 0 ? Math.floor(slot / layout.columns) * 256 / layout.rows + 1 : 255
    const x = 2 * gridX + SIZE
    const y = 2 * gridY + SIZE
    for (let row = y - 1; row <= y + 2; row++) {
      for (let col = x - 1; col <= x + 2; col++) {
        const key = block(col, row)
        if (occupied.has(key) && occupied.get(key) !== name &&
            (col < x || col > x + 1 || row < y || row > y + 1)) continue
        occupied.set(key, name)
        data.writeUInt32LE(0xffff0000 + (v << 8) + u, (row * width + col) * 4)
      }
    }
  }
  return encodePoe2WorldMapDds({ width, height: width, data }, 6)
}

/** 仅在 Pot 招募模型的发光材质上使用。世界空间坐标来自客户端，与浮窗的等距投影无关。 */
export function recruitVisibilityGraph(layout?: RecruitNameLayout, leaveNameGap = false): Buffer {
  const nodes: object[] = []
  const links: object[] = []
  const add = (type: string, index = 0, options: object = {}) => {
    const id = { type, index, ...(/^(InputUV|UV|InputWorldPos|WorldPos|InputAlbedoColor|AlbedoColor|InputEmissiveColor|EmissiveColor)$/.test(type)
      ? { stage: 'Texturing' } : {}) }
    nodes.push({ ...id, ...options, ui_position: [nodes.length * 200, 0] })
    return (variable: string, swizzle?: string) => ({ ...id, variable, ...(swizzle && { swizzle }) })
  }
  const link = (src: object, dst: object): void => { links.push({ src, dst }) }
  const scalar = (type: string, value: number) => add(type, 0, { parameters: [{ value }] })
  const world = add('InputWorldPos')
  link(world('output'), add('WorldPos')('input'))
  // 先换算成异界格，再转成 UV。两次缩放合并为极小常数后，实测远端据点会采样到错误位置。
  const unit = scalar('MultiplyConst2', 1 / SCALE)
  const scale = add('MultiplyConst2', 1, { parameters: [{ value: 1 / SIZE }] })
  const center = scalar('AddConst2', 0.5 + 0.5 / SIZE)
  link(world('output', 'xy'), unit('a'))
  const local = layout && add('InputUV')
  if (local) {
    link(local('output'), add('UV')('input'))
    // 板宽跨过两个异界格，采样前扣除每个像素相对图钉中心的位置。
    const dx = scalar('AddConst', -0.5)
    link(local('output', 'x'), dx('a'))
    const delta = add('Dummy2', 1)
    for (const [i, axis] of ['x', 'y'].entries()) {
      const part = add('MultiplyConst', i, { parameters: [{ value: (i ? -1 : 1) * NAME_SPAN / SCALE }] })
      link(dx('output'), part('a'))
      link(part('output'), delta('in_value', axis))
    }
    const origin = add('Subtract2')
    link(unit('output'), origin('a'))
    link(delta('out_value'), origin('b'))
    link(origin('output'), scale('a'))
  } else link(unit('output'), scale('a'))
  link(scale('output'), center('a'))
  const uv = add('Dummy2')
  for (const [i, axis] of ['x', 'y'].entries()) {
    const clamp = add('Saturate', i)
    link(center('output', axis), clamp('input'))
    link(clamp('output'), uv('in_value', axis))
  }
  const texture = add('InputTexture', 0, { parameters: [{ path: MASK, srgb: false }] })
  const sample = add('SampleInputTextureLod', 0, { parameters: [{}] })
  link(texture('out_texture'), sample('in_texture'))
  link(uv('out_value'), sample('uv'))
  const zero = add('Zero')
  link(zero('output'), sample('lod'))
  if (layout && local) {
    const decode = add('MultiplyConst2', 2, { parameters: [{ value: 255 / 256 }] })
    link(sample('color', 'xy'), decode('a'))
    const slot = add('AddConst2', 1, { parameters: [{ value: -1 / 256 }] })
    link(decode('output'), slot('a'))
    const within = add('Dummy2', 2)
    for (const [i, axis] of ['x', 'y'].entries()) {
      const size = i ? layout.rows : layout.columns
      const part = add('MultiplyConst', 2 + i, { parameters: [{ value: 1 / size }] })
      link(local('output', axis), part('a'))
      link(part('output'), within('in_value', axis))
    }
    const nameUV = add('Add2')
    link(slot('output'), nameUV('a'))
    link(within('out_value'), nameUV('b'))
    const names = add('InputTexture', 1, { parameters: [{ path: NAME_TEXTURE, srgb: true }] })
    const ink = add('SampleInputTextureLod', 1, { parameters: [{}] })
    link(names('out_texture'), ink('in_texture'))
    link(nameUV('output'), ink('uv'))
    link(add('One')('output'), ink('lod'))
    const alpha = add('Multiply')
    link(sample('color', 'z'), alpha('a'))
    link(ink('color', 'w'), alpha('b'))
    const out = add('AlbedoColor')
    link(ink('color', 'xyz'), out('input', 'xyz'))
    link(alpha('output'), out('input', 'w'))
    link(ink('color', 'xyz'), add('EmissiveColor')('input'))
  } else {
    let visible = sample('color', 'z')
    if (leaveNameGap) {
      // 图钉为加色混合，名牌不能靠深度挡住亮芯。沿网格 UV 在文字下方留一段柔和的暗区。
      const tex = add('InputUV')
      link(tex('output'), add('UV')('input'))
      const y = scalar('AddConst', NAME_HEIGHT / FILTER_BEAM_HEIGHT - 1)
      link(tex('output', 'y'), y('a'))
      const distance = add('Abs')
      link(y('output'), distance('input'))
      const ramp = scalar('MultiplyConst', 48.0)
      link(distance('output'), ramp('a'))
      const edge = add('AddConst', 1, { parameters: [{ value: -4.1 }] })
      link(ramp('output'), edge('a'))
      const fade = add('Saturate', 2)
      link(edge('output'), fade('input'))
      const opacity = add('Multiply')
      link(visible, opacity('a'))
      link(fade('output'), opacity('b'))
      visible = opacity('output')
    }
    const visibility = add('Dummy3')
    for (const axis of ['x', 'y', 'z']) link(visible, visibility('in_value', axis))
    for (const [i, channel] of ['AlbedoColor', 'EmissiveColor'].entries()) {
      const input = add('Input' + channel)
      const output = add(channel)
      const multiply = add('Multiply3', i)
      const rgb = i ? undefined : 'xyz'
      link(input('output', rgb), multiply('a'))
      link(visibility('out_value'), multiply('b'))
      link(multiply('output'), output('input', rgb))
      if (!i) link(input('output', 'w'), output('input', 'w'))
    }
  }
  const graph = { version: 6, shader_group: ['Material', 'Temporary'], nodes, links, unused_links: [] }
  return encodeUtf16Bom(JSON.stringify(graph).replace(/"ui_position":\[(\d+),0\]/g, '"ui_position":[$1.0,0.0]')
    .replace(/"value":(-?\d+)\}/g, '"value":$1.0}'))
}

export function addRecruitVisibility(mat: Buffer): Buffer {
  const text = mat.toString('utf16le')
  if (!/"parent":"[^"]+Channel_LookUpColor\.fxgraph"/i.test(text) || !text.endsWith(']}')) {
    throw new Error('招募光柱材质格式不匹配')
  }
  return Buffer.from(text.slice(0, -2) + ',{"parent":"' + GRAPH + '"}]}', 'utf16le')
}

export function recruitVisibilityAssets(cells: RecruitCell[], names?: RecruitNameAtlas) {
  const { dds, header } = recruitVisibilityMap(cells, names)
  const assets = [
    { path: GRAPH, data: recruitVisibilityGraph(undefined, !!names) },
    { path: MASK, data: dds },
    { path: MASK + '.header', data: header }
  ]
  if (names) {
    const texture = encodePoe2WorldMapDds(names, 6)
    const parents = ['ForceNoZWriteAlphaBlend', 'NoLighting', 'CullModeNone'].map((p) => ({
      parent: 'Metadata/Effects/Graphs/General/' + p + '.fxgraph'
    }))
    parents.push({ parent: NAME_GRAPH })
    const ao = ['version 3', 'extends "Metadata/FmtParent"', '', 'client', '{', '\tFixedMesh', '\t{',
      `\t\tfixed_mesh = "${NAME_MESH}"`, `\t\tfx_decals_squareShape = "${NAME_MAT}:0"`, '\t}', '}', '']
    assets.push(
      { path: NAME_TEXTURE, data: texture.dds },
      { path: NAME_TEXTURE + '.header', data: texture.header },
      { path: NAME_MESH, data: names.mesh },
      { path: NAME_GRAPH, data: recruitVisibilityGraph(names) },
      { path: NAME_MAT, data: Buffer.from(JSON.stringify({ version: 4, graphinstances: parents }), 'utf16le') },
      { path: NAME_AO, data: encodeUtf16Bom(ao.join('\r\n')) }
    )
  }
  return assets
}
