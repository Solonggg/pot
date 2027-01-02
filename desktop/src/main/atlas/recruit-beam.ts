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

export interface VisibilityBeamPaths {
  mask: string
  graph: string
  nameAo: string
  nameMesh: string
  nameMat: string
  nameGraph: string
  nameTexture: string
}

export const RECRUIT_VISIBILITY_PATHS: VisibilityBeamPaths = {
  mask: MASK,
  graph: GRAPH,
  nameAo: NAME_AO,
  nameMesh: NAME_MESH,
  nameMat: NAME_MAT,
  nameGraph: NAME_GRAPH,
  nameTexture: NAME_TEXTURE
}

/** 异界玩法坐标掩码光柱独立资产路径，与招募点坐标掩码互不冲突。 */
export const MECHANIC_VISIBILITY_PATHS: VisibilityBeamPaths = {
  mask: 'Art/Models/Terrain/WorldMap/Maps/Textures/pot_mech_visibility_BC7.dds',
  graph: 'Metadata/Effects/Graphs/General/Channels/pot_mech_visibility.fxgraph',
  nameAo: 'Metadata/Terrain/WorldMaps/Maps/Doodads/Pins/pot_mech_name.ao',
  nameMesh: 'Art/Models/Effects/template_models/normalized_prtcls/pot_mech_name.fmt',
  nameMat: 'Art/Models/Terrain/WorldMap/Maps/Textures/pot_mech_name.mat',
  nameGraph: 'Metadata/Effects/Graphs/General/Channels/pot_mech_name.fxgraph',
  nameTexture: 'Art/Models/Terrain/WorldMap/Maps/Textures/pot_mech_names_BC7.dds'
}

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
  return namePlateLayout(cells.map((c) => c.name || ''))
}

export function namePlateLayout(labels: string[]): RecruitNameLayout {
  const names = [...new Set(labels)]
  if (names.includes('') || names.length > 128 || !names.length) throw new Error('名牌文字缺失或数量超限')
  const columns = Math.min(8, 2 ** Math.ceil(Math.log2(names.length)))
  const rows = 2 ** Math.ceil(Math.log2(names.length / columns))
  return { names, columns, rows, width: columns * 512, height: rows * 128 }
}

/** 固定视角下两条地图轴投影相反。将原 5×5 网格竖起，宽度方向沿 (1,-1)。 */
export function recruitNameMesh(src: Buffer): Buffer {
  const start = 60 + 32 * 6
  if (src.length !== 1018 || src[0] !== 9 || src.readUInt32LE(1) !== 1 || src.readUInt32LE(44) !== 32 ||
      src.readUInt32LE(48) !== 25 || !src.toString('utf16le', 864).startsWith('fx_decals_squareShape\0')) {
    throw new Error('名牌模型格式不匹配')
  }
  const mesh = Buffer.from(src)
  const bounds = [-NAME_SPAN / 2, NAME_SPAN / 2, -NAME_SPAN / 2, NAME_SPAN / 2, -NAME_HEIGHT - HALF_HEIGHT, -NAME_HEIGHT + HALF_HEIGHT]
  bounds.forEach((n, i) => mesh.writeFloatLE(n, 7 + 4 * i))
  for (let i = 0; i < 25; i++) {
    const p = start + 24 * i
    const x = src.readFloatLE(p)
    const y = src.readFloatLE(p + 4)
    if (![x, y].every((v) => Math.abs(v) <= 100 && v % 50 === 0) || src.readFloatLE(p + 8) !== 0) {
      throw new Error('名牌模型顶点不匹配')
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

/** 仅在 Pot 坐标掩码模型的发光材质上使用。世界空间坐标来自客户端，与浮窗的等距投影无关。 */
export function recruitVisibilityGraph(
  layout?: RecruitNameLayout,
  leaveNameGap = false,
  paths: Pick<VisibilityBeamPaths, 'mask' | 'nameTexture'> = RECRUIT_VISIBILITY_PATHS
): Buffer {
  const { add, link, scalar, finish } = materialGraph()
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
  const texture = add('InputTexture', 0, { parameters: [{ path: paths.mask, srgb: false }] })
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
    const names = add('InputTexture', 1, { parameters: [{ path: paths.nameTexture, srgb: true }] })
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
      const fade = beamGap({ add, link, scalar })
      const opacity = add('Multiply')
      link(visible, opacity('a'))
      link(fade('output'), opacity('b'))
      visible = opacity('output')
    }
    scaleBeam({ add, link }, visible)
  }
  return finish()
}

export function addRecruitVisibility(mat: Buffer, graph = GRAPH): Buffer {
  const text = mat.toString('utf16le')
  if (!/"parent":"[^"]*Channel_LookUpColor\.fxgraph"/i.test(text) || !text.endsWith(']}')) {
    throw new Error('招募光柱材质格式不匹配')
  }
  return Buffer.from(text.slice(0, -2) + ',{"parent":"' + graph + '"}]}', 'utf16le')
}

export function recruitVisibilityAssets(
  cells: RecruitCell[],
  names?: RecruitNameAtlas,
  paths: VisibilityBeamPaths = RECRUIT_VISIBILITY_PATHS
) {
  const { dds, header } = recruitVisibilityMap(cells, names)
  const assets = [
    { path: paths.graph, data: recruitVisibilityGraph(undefined, !!names, paths) },
    { path: paths.mask, data: dds },
    { path: paths.mask + '.header', data: header }
  ]
  if (names) {
    const texture = encodePoe2WorldMapDds(names, 6)
    assets.push(
      { path: paths.nameTexture, data: texture.dds },
      { path: paths.nameTexture + '.header', data: texture.header },
      { path: paths.nameMesh, data: names.mesh },
      ...namePlate(paths.nameAo, paths.nameMesh, paths.nameMat, paths.nameGraph, recruitVisibilityGraph(names, false, paths))
    )
  }
  return assets
}

// 招募名牌从坐标查找兵种，地图名牌在图钉上绑定固定字形。二者共用版式和光柱留白。
function materialGraph() {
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
  const finish = (): Buffer => {
    const graph = { version: 6, shader_group: ['Material', 'Temporary'], nodes, links, unused_links: [] }
    return encodeUtf16Bom(JSON.stringify(graph).replace(/"ui_position":\[(\d+),0\]/g, '"ui_position":[$1.0,0.0]')
      .replace(/"value":(-?\d+)\}/g, '"value":$1.0}'))
  }
  return { add, link, scalar, finish }
}

type MaterialGraph = ReturnType<typeof materialGraph>

function beamGap({ add, link, scalar }: Omit<MaterialGraph, 'finish'>) {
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
  return fade
}

function scaleBeam({ add, link }: Pick<MaterialGraph, 'add' | 'link'>, visible: object): void {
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

function namePlate(aoPath: string, mesh: string, mat: string, graph: string, source: Buffer) {
  const parents = ['ForceNoZWriteAlphaBlend', 'NoLighting', 'CullModeNone'].map((p) => ({
    parent: 'Metadata/Effects/Graphs/General/' + p + '.fxgraph'
  }))
  parents.push({ parent: graph })
  const ao = ['version 3', 'extends "Metadata/FmtParent"', '', 'client', '{', '\tFixedMesh', '\t{',
    `\t\tfixed_mesh = "${mesh}"`, `\t\tfx_decals_squareShape = "${mat}:0"`, '\t}', '}', '']
  return [
    { path: graph, data: source },
    { path: mat, data: Buffer.from(JSON.stringify({ version: 4, graphinstances: parents }), 'utf16le') },
    { path: aoPath, data: encodeUtf16Bom(ao.join('\r\n')) }
  ]
}

export const MAP_GAP_GRAPH = GRAPH.replace('recruit_visibility', 'map_label_gap')
const MAP_TEXTURE = NAME_TEXTURE.replace('recruit_names', 'map_labels')
const MAP_MESH = NAME_MESH.replace('recruit_name', 'map_label')

/** 每种显示文字共用一个图钉变体。材质只采样一次固定图集，不依赖探索缓存或屏幕坐标。 */
function mapNameGraph(layout: RecruitNameLayout, slot: number): Buffer {
  const { add, link, finish } = materialGraph()
  const local = add('InputUV')
  link(local('output'), add('UV')('input'))
  const uv = add('Dummy2')
  for (const [i, axis] of ['x', 'y'].entries()) {
    const size = i ? layout.rows : layout.columns
    const offset = i ? Math.floor(slot / layout.columns) : slot % layout.columns
    const scaled = add('MultiplyConst', i, { parameters: [{ value: 1 / size }] })
    const translated = add('AddConst', i, { parameters: [{ value: offset / size }] })
    link(local('output', axis), scaled('a'))
    link(scaled('output'), translated('a'))
    link(translated('output'), uv('in_value', axis))
  }
  const names = add('InputTexture', 0, { parameters: [{ path: MAP_TEXTURE, srgb: true }] })
  const ink = add('SampleInputTextureLod', 0, { parameters: [{}] })
  link(names('out_texture'), ink('in_texture'))
  link(uv('out_value'), ink('uv'))
  link(add('One')('output'), ink('lod'))
  const out = add('AlbedoColor')
  link(ink('color', 'xyz'), out('input', 'xyz'))
  link(ink('color', 'w'), out('input', 'w'))
  link(ink('color', 'xyz'), add('EmissiveColor')('input'))
  return finish()
}

export function mapNameAssets(names: RecruitNameAtlas) {
  const texture = encodePoe2WorldMapDds(names, 6)
  const graph = materialGraph()
  scaleBeam(graph, beamGap(graph)('output'))
  const assets = [
    { path: MAP_TEXTURE, data: texture.dds },
    { path: MAP_TEXTURE + '.header', data: texture.header },
    { path: MAP_MESH, data: names.mesh },
    { path: MAP_GAP_GRAPH, data: graph.finish() }
  ]
  const plates = new Map<string, { slot: number; ao: string }>()
  for (const [slot, name] of names.names.entries()) {
    const path = (template: string): string => template.replace('recruit_name', 'map_label_' + slot)
    const ao = path(NAME_AO)
    assets.push(...namePlate(ao, MAP_MESH, path(NAME_MAT), path(NAME_GRAPH), mapNameGraph(names, slot)))
    plates.set(name, { slot, ao })
  }
  return { assets, plates }
}
