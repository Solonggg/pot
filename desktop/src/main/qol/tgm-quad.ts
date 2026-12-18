/**
 * PoE2 1.0 `.tgm` (v15) 与 `.tgt` (v3) 原生 `"minimaponly": true` 纯矢量几何徽标注入器（方案 B）。
 *
 * 已在 ROG 实时 Bundles2 全部 22 块目标 `.tgm` 及 GGG 原生 `BrambleThinwall/Door_01.tgm` /
 * `InnerWall_Door_01.tgm`（含原生 `mapc.mat` minimaponly 几何）上完成 0 → EOF 逐字节精确验证：
 *   - 文件头（7 B）：`u8 version(15)` + `u16 sx` + `u16 sy` + `u16 numDolms`
 *   - 逐子瓦片头（`sx × sy` 项）：
 *       `u8 flags`（bit0=有 NormalMesh，bit1=有 GroundMesh）+ `f32[6] bbox`
 *       若 `flags != 0`：`u16 subUnk`
 *         + 若 `flags & 1`：24 B `MeshHdr(dolmIdx, nShapes, nv, ni, ioff, u2, vfmt)`
 *         + 若 `flags & 2`：24 B `MeshHdr`
 *         + `nNormShapes × 38 B NormalShape(id, sflags, f32[6] bbox, ioff, icnt)`
 *         + `nGndShapes  × 34 B GroundShape(gidx, f32[6] bbox, ioff, icnt)`
 *   - 逐 `DOLm` 网格体（`numDolms` 项）：
 *       `u8 pre(0=normal, 1=ground)` + `"DOLm"` + `u16 ver(6)` + `u8 u1(1)` + `u16 u2(0)`
 *       + `u32 vfmt` + `u32 nTris` + `u32 nVerts`
 *       + 索引缓冲（`nTris * 3 * (nVerts <= 65535 ? 2 : 4)` B）
 *       + 顶点缓冲（`nVerts * stride(vfmt)` B）
 *       + 8 B 尾注（`u32(0)` + `f32(area)`）
 *
 * 为何用纯矢量三角形网格而非黑底贴图矩形：
 *   - `shaders/minimap_pixel.hlsl` 的 `RenderTiles` 对 `(0,0,0)` 启用不透明黑 color-key（用于抹黑墙体），
 *     用黑底贴图矩形会把徽标外框下方的道路与地形涂成整块实心黑洞，且缩小时 mipmap 混黑会压低哨兵饱和度；
 *   - 改用纯矢量多边形网格 + 240 字节纯色 4×4 `.dds.header`（与 GGG `map.dds.header` 完全同构）：
 *     1. 徽标外零遮挡，下方道路/墙体/崖壁 100% 保留；
 *     2. 任意缩放级别下 100% 纯色无 mip 衰减、矢量化锐利边缘；
 *     3. 4 类图形均为 8 向对称且双面编码，抵抗 PoE2 地形 4 旋转 × 2 镜像翻转且绝不背面剔除。
 *
 * author: wangjie
 */

/** PoE2 单个子瓦片世界坐标边长（实测 250.0）。 */
const SUBTILE_SIZE = 250.0
/** 矢量徽标最大外接半径（480×480 世界单位 ≈ Tab 地图 36px / 右上角小地图 18px，并按瓦片外框自动钳制）。 */
const MAX_EMBLEM_RADIUS = 240.0

/** GGG 水平朝上法线+切线 8 字节（提取自 `forestwaypoint_v01_01.tgm` 地面平面）。 */
const UP_NORM_TAN = Buffer.from([0x00, 0x00, 0x81, 0x80, 0x7f, 0x00, 0x00, 0x81])
/** IEEE 754 float16 常量：0.5 = 0x3800（采样 4×4 纯色贴图正中心）。 */
const F16_HALF = 0x3800

export type MinimapEmblemShape = 'exit' | 'reward' | 'boss' | 'waypoint'

/** 根据 vfmt 位掩码计算单顶点字节步长（与 PoE2 1.0 全部 22 块实机 .tgm 校验 100% 吻合）。 */
export function vertexStrideForFormat(vfmt: number): number {
  let stride = 12 + 8 // float3 pos + 8B normal/tangent
  if (vfmt & 0x08) stride += 4 // float16x2 uv0
  if (vfmt & 0x01) stride += 4 // extra0 (uv1)
  if (vfmt & 0x02) stride += 4 // RGBA8 vertex color
  if (vfmt & 0x04) stride += 4 // extra2
  if (vfmt & 0x40) stride += 4 // extra3
  return stride
}

interface MeshHeader {
  dolmIdx: number
  nShapes: number
  nv: number
  ni: number
  ioff: number
  u2: number
  vfmt: number
}

interface NormalShape {
  id: number
  sflags: number
  bbox: [number, number, number, number, number, number]
  ioff: number
  icnt: number
}

interface SubtileRecord {
  index: number
  flags: number
  bbox: [number, number, number, number, number, number]
  subUnk: number
  normHdr: MeshHeader | null
  gndHdr: MeshHeader | null
  normShapes: NormalShape[]
  gndShapesRaw: Buffer
}

interface DolmBlock {
  pre: number
  ver: number
  u1: number
  u2: number
  vfmt: number
  nTris: number
  nVerts: number
  indicesRaw: Buffer
  verticesRaw: Buffer
  footer: Buffer
}

export interface ParsedTgm {
  version: number
  sx: number
  sy: number
  subtiles: SubtileRecord[]
  dolms: DolmBlock[]
}

function readMeshHdr(buf: Buffer, off: number): MeshHeader {
  return {
    dolmIdx: buf.readUInt16LE(off),
    nShapes: buf.readUInt16LE(off + 2),
    nv: buf.readUInt32LE(off + 4),
    ni: buf.readUInt32LE(off + 8),
    ioff: buf.readUInt32LE(off + 12),
    u2: buf.readUInt32LE(off + 16),
    vfmt: buf.readUInt32LE(off + 20)
  }
}

function writeMeshHdr(h: MeshHeader): Buffer {
  const b = Buffer.alloc(24)
  b.writeUInt16LE(h.dolmIdx, 0)
  b.writeUInt16LE(h.nShapes, 2)
  b.writeUInt32LE(h.nv, 4)
  b.writeUInt32LE(h.ni, 8)
  b.writeUInt32LE(h.ioff, 12)
  b.writeUInt32LE(h.u2, 16)
  b.writeUInt32LE(h.vfmt, 20)
  return b
}

function readBbox(buf: Buffer, off: number): [number, number, number, number, number, number] {
  return [
    buf.readFloatLE(off),
    buf.readFloatLE(off + 4),
    buf.readFloatLE(off + 8),
    buf.readFloatLE(off + 12),
    buf.readFloatLE(off + 16),
    buf.readFloatLE(off + 20)
  ]
}

function writeBbox(bbox: readonly [number, number, number, number, number, number]): Buffer {
  const b = Buffer.alloc(24)
  for (let i = 0; i < 6; i++) b.writeFloatLE(bbox[i], i * 4)
  return b
}

/** 完整解析 PoE2 `.tgm` v15（校验 0 → EOF 无余字节）。 */
export function parseTgm(buf: Buffer): ParsedTgm {
  if (buf.length < 7) throw new Error('TGM 文件过短')
  const version = buf[0]
  if (version !== 15) throw new Error(`不支持的 TGM 版本: ${version}`)
  const sx = buf.readUInt16LE(1)
  const sy = buf.readUInt16LE(3)
  const nDolms = buf.readUInt16LE(5)
  let pos = 7

  const subtiles: SubtileRecord[] = []
  for (let st = 0; st < sx * sy; st++) {
    const flags = buf[pos]
    pos += 1
    const bbox = readBbox(buf, pos)
    pos += 24
    if (flags === 0) {
      subtiles.push({
        index: st,
        flags,
        bbox,
        subUnk: 0,
        normHdr: null,
        gndHdr: null,
        normShapes: [],
        gndShapesRaw: Buffer.alloc(0)
      })
      continue
    }
    const subUnk = buf.readUInt16LE(pos)
    pos += 2
    let normHdr: MeshHeader | null = null
    let gndHdr: MeshHeader | null = null
    if (flags & 1) {
      normHdr = readMeshHdr(buf, pos)
      pos += 24
    }
    if (flags & 2) {
      gndHdr = readMeshHdr(buf, pos)
      pos += 24
    }
    const normShapes: NormalShape[] = []
    if (normHdr) {
      for (let i = 0; i < normHdr.nShapes; i++) {
        const id = buf.readUInt16LE(pos)
        const sflags = buf.readUInt32LE(pos + 2)
        const sbbox = readBbox(buf, pos + 6)
        const ioff = buf.readUInt32LE(pos + 30)
        const icnt = buf.readUInt32LE(pos + 34)
        pos += 38
        normShapes.push({ id, sflags, bbox: sbbox, ioff, icnt })
      }
    }
    const gndLen = (gndHdr?.nShapes ?? 0) * 34
    const gndShapesRaw = Buffer.from(buf.subarray(pos, pos + gndLen))
    pos += gndLen
    subtiles.push({ index: st, flags, bbox, subUnk, normHdr, gndHdr, normShapes, gndShapesRaw })
  }

  const dolms: DolmBlock[] = []
  for (let di = 0; di < nDolms; di++) {
    const pre = buf[pos]
    pos += 1
    if (buf.toString('ascii', pos, pos + 4) !== 'DOLm') {
      throw new Error(`TGM DOLm[${di}] 魔数失配 @0x${pos.toString(16)}`)
    }
    pos += 4
    const ver = buf.readUInt16LE(pos)
    const u1 = buf[pos + 2]
    const u2 = buf.readUInt16LE(pos + 3)
    const vfmt = buf.readUInt32LE(pos + 5)
    const nTris = buf.readUInt32LE(pos + 9)
    const nVerts = buf.readUInt32LE(pos + 13)
    pos += 17
    const idxSz = nVerts <= 65535 ? 2 : 4
    const idxBytes = nTris * 3 * idxSz
    const stride = vertexStrideForFormat(vfmt)
    const vertBytes = nVerts * stride
    const indicesRaw = Buffer.from(buf.subarray(pos, pos + idxBytes))
    pos += idxBytes
    const verticesRaw = Buffer.from(buf.subarray(pos, pos + vertBytes))
    pos += vertBytes
    const footer = Buffer.from(buf.subarray(pos, pos + 8))
    pos += 8
    dolms.push({ pre, ver, u1, u2, vfmt, nTris, nVerts, indicesRaw, verticesRaw, footer })
  }

  if (pos !== buf.length) {
    throw new Error(`TGM 解析未对齐 EOF: parsed=${pos}, total=${buf.length}`)
  }
  return { version, sx, sy, subtiles, dolms }
}

/** 序列化 `ParsedTgm` 回二进制字节流。 */
export function serializeTgm(tgm: ParsedTgm): Buffer {
  const chunks: Buffer[] = []
  const fileHdr = Buffer.alloc(7)
  fileHdr[0] = tgm.version
  fileHdr.writeUInt16LE(tgm.sx, 1)
  fileHdr.writeUInt16LE(tgm.sy, 3)
  fileHdr.writeUInt16LE(tgm.dolms.length, 5)
  chunks.push(fileHdr)

  for (const st of tgm.subtiles) {
    chunks.push(Buffer.from([st.flags]))
    chunks.push(writeBbox(st.bbox))
    if (st.flags === 0) continue
    const unk = Buffer.alloc(2)
    unk.writeUInt16LE(st.subUnk, 0)
    chunks.push(unk)
    if (st.flags & 1) {
      if (!st.normHdr) throw new Error(`subtile[${st.index}] flags 含 NormalMesh 但缺少 normHdr`)
      chunks.push(writeMeshHdr(st.normHdr))
    }
    if (st.flags & 2) {
      if (!st.gndHdr) throw new Error(`subtile[${st.index}] flags 含 GroundMesh 但缺少 gndHdr`)
      chunks.push(writeMeshHdr(st.gndHdr))
    }
    for (const sh of st.normShapes) {
      const sb = Buffer.alloc(38)
      sb.writeUInt16LE(sh.id, 0)
      sb.writeUInt32LE(sh.sflags, 2)
      writeBbox(sh.bbox).copy(sb, 6)
      sb.writeUInt32LE(sh.ioff, 30)
      sb.writeUInt32LE(sh.icnt, 34)
      chunks.push(sb)
    }
    if (st.gndShapesRaw.length > 0) chunks.push(st.gndShapesRaw)
  }

  for (const d of tgm.dolms) {
    const dh = Buffer.alloc(22)
    dh[0] = d.pre
    dh.write('DOLm', 1, 4, 'ascii')
    dh.writeUInt16LE(d.ver, 5)
    dh[7] = d.u1
    dh.writeUInt16LE(d.u2, 8)
    dh.writeUInt32LE(d.vfmt, 10)
    dh.writeUInt32LE(d.nTris, 14)
    dh.writeUInt32LE(d.nVerts, 18)
    chunks.push(dh, d.indicesRaw, d.verticesRaw, d.footer)
  }

  return Buffer.concat(chunks)
}

interface Mesh2D {
  pts: Array<[number, number]>
  tris: Array<[number, number, number]>
}

function addClosedRing2D(mesh: Mesh2D, outer: ReadonlyArray<[number, number]>, inner: ReadonlyArray<[number, number]>): void {
  const n = outer.length
  const baseOut = mesh.pts.length
  for (const p of outer) mesh.pts.push([p[0], p[1]])
  const baseIn = mesh.pts.length
  for (const p of inner) mesh.pts.push([p[0], p[1]])
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    mesh.tris.push([baseOut + i, baseOut + j, baseIn + j])
    mesh.tris.push([baseOut + i, baseIn + j, baseIn + i])
  }
}

function addRect2D(mesh: Mesh2D, x0: number, y0: number, x1: number, y1: number): void {
  const b = mesh.pts.length
  mesh.pts.push([x0, y0], [x1, y0], [x1, y1], [x0, y1])
  mesh.tris.push([b, b + 1, b + 2], [b, b + 2, b + 3])
}

function addDiamond2D(mesh: Mesh2D, r: number): void {
  const b = mesh.pts.length
  mesh.pts.push([0, -r], [r, 0], [0, r], [-r, 0])
  mesh.tris.push([b, b + 1, b + 2], [b, b + 2, b + 3])
}

/**
 * 构造归一化 `[-1, 1]²` 内的 8 向对称纯矢量徽标 2D 网格（零背景填充，下方道路与墙体完整可见）：
 *   - `exit`：粗空心方门框 + 中心实心菱形核（出口/区域切换）
 *   - `reward`：锐利四角星芒（永久属性/天赋书奖励）
 *   - `boss`：八角准星环 + 十字瞄准线（首领竞技场）
 *   - `waypoint`：经典空心粗菱形 + 中心点（传送点）
 */
export function buildEmblemMesh2D(shape: MinimapEmblemShape): Mesh2D {
  const mesh: Mesh2D = { pts: [], tris: [] }
  if (shape === 'exit') {
    const o = 1.0
    const i = 0.56
    addClosedRing2D(
      mesh,
      [
        [-o, -o],
        [o, -o],
        [o, o],
        [-o, o]
      ],
      [
        [-i, -i],
        [i, -i],
        [i, i],
        [-i, i]
      ]
    )
    addDiamond2D(mesh, 0.36)
  } else if (shape === 'reward') {
    const tip = 1.0
    const v = 0.32
    mesh.pts.push(
      [0, 0],
      [0, -tip],
      [v, -v],
      [tip, 0],
      [v, v],
      [0, tip],
      [-v, v],
      [-tip, 0],
      [-v, -v]
    )
    for (let k = 0; k < 8; k++) {
      mesh.tris.push([0, 1 + k, 1 + ((k + 1) % 8)])
    }
  } else if (shape === 'boss') {
    const outer: Array<[number, number]> = []
    const inner: Array<[number, number]> = []
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4 + Math.PI / 8
      outer.push([Math.cos(a) * 0.88, Math.sin(a) * 0.88])
      inner.push([Math.cos(a) * 0.56, Math.sin(a) * 0.56])
    }
    addClosedRing2D(mesh, outer, inner)
    addRect2D(mesh, -1.0, -0.15, 1.0, 0.15)
    addRect2D(mesh, -0.15, -1.0, 0.15, 1.0)
  } else {
    const o = 1.0
    const i = 0.52
    addClosedRing2D(
      mesh,
      [
        [0, -o],
        [o, 0],
        [0, o],
        [-o, 0]
      ],
      [
        [0, -i],
        [i, 0],
        [0, i],
        [-i, 0]
      ]
    )
    addDiamond2D(mesh, 0.22)
  }
  return mesh
}

/** 构造矢量徽标的完整顶点缓冲（自动适配任意 vfmt，显式填充白色 VertexColor 防止 Multiply4 归零）。 */
function buildEmblemVertices(
  pts: ReadonlyArray<[number, number]>,
  cx: number,
  cy: number,
  radius: number,
  z: number,
  vfmt: number
): Buffer {
  const stride = vertexStrideForFormat(vfmt)
  const out = Buffer.alloc(stride * pts.length)
  for (let i = 0; i < pts.length; i++) {
    const off = i * stride
    out.writeFloatLE(cx + pts[i][0] * radius, off)
    out.writeFloatLE(cy + pts[i][1] * radius, off + 4)
    out.writeFloatLE(z, off + 8)
    UP_NORM_TAN.copy(out, off + 12)
    let cur = off + 20
    if (vfmt & 0x08) {
      out.writeUInt16LE(F16_HALF, cur)
      out.writeUInt16LE(F16_HALF, cur + 2)
      cur += 4
    }
    if (vfmt & 0x01) {
      cur += 4 // extra0 (uv1) 保持 0
    }
    if (vfmt & 0x02) {
      // RGBA8 顶点色写纯白 (255,255,255,255)，确保 BasicColour.fxgraph 的 Multiply4 不衰减
      out[cur] = 0xff
      out[cur + 1] = 0xff
      out[cur + 2] = 0xff
      out[cur + 3] = 0xff
    }
  }
  return out
}

/** 构造双面三角形索引缓冲（正反绕序成对输出，保证 8 种地形镜像/旋转下永不触发背面剔除）。 */
function buildDoubleSidedIndices(
  tris: ReadonlyArray<[number, number, number]>,
  baseVert: number,
  use32Bit: boolean
): Buffer {
  const totalIdx = tris.length * 6
  const out = Buffer.alloc(totalIdx * (use32Bit ? 4 : 2))
  let k = 0
  const emit = (v: number): void => {
    if (use32Bit) out.writeUInt32LE(v, k * 4)
    else out.writeUInt16LE(v, k * 2)
    k++
  }
  for (const [a, b, c] of tris) {
    emit(baseVert + a)
    emit(baseVert + b)
    emit(baseVert + c)
    emit(baseVert + a)
    emit(baseVert + c)
    emit(baseVert + b)
  }
  return out
}

/** 将索引缓冲从 16-bit 升级为 32-bit（仅当追加顶点刚好跨过 65535 阈值时使用）。 */
function widenIndices16To32(raw16: Buffer): Buffer {
  const count = raw16.length / 2
  const out = Buffer.alloc(count * 4)
  for (let i = 0; i < count; i++) out.writeUInt32LE(raw16.readUInt16LE(i * 2), i * 4)
  return out
}

/** 选中最靠近瓦片中心的合适子瓦片：优先 flags===2（可零改动原 DOLm 直接追加独立块）。 */
function chooseTargetSubtile(tgm: ParsedTgm): SubtileRecord {
  const centerX = (tgm.sx - 1) / 2
  const centerY = (tgm.sy - 1) / 2
  const dist2 = (idx: number): number => {
    const col = idx % tgm.sx
    const row = Math.floor(idx / tgm.sx)
    return (col - centerX) ** 2 + (row - centerY) ** 2
  }
  const gndOnly = tgm.subtiles.filter((s) => s.flags === 2)
  if (gndOnly.length > 0) {
    gndOnly.sort((a, b) => dist2(a.index) - dist2(b.index))
    return gndOnly[0]
  }
  const withNorm = tgm.subtiles.filter((s) => (s.flags & 1) !== 0 && s.normHdr !== null)
  if (withNorm.length === 0) {
    throw new Error('TGM 不含任何可用子瓦片')
  }
  withNorm.sort((a, b) => dist2(a.index) - dist2(b.index))
  return withNorm[0]
}

/**
 * 自适应计算标记高度（PoE2 负 Z 向上）：
 *   - 高于目标中心子瓦片地面/底座，防止被石墩/道路遮挡；
 *   - 按瓦片短边按比例限高（1×1 瓦片 ≤ 75、大瓦片 ≤ 220），防止斜顶视小地图相机因高 Z 投影偏移裁出瓦片外框。
 */
function computeSafeMarkerZ(tgm: ParsedTgm, target: SubtileRecord): number {
  const centerCol = (tgm.sx - 1) / 2
  const centerRow = (tgm.sy - 1) / 2
  let gndMinZ = target.bbox[4]
  for (const s of tgm.subtiles) {
    if (s.flags !== 2) continue
    const col = s.index % tgm.sx
    const row = Math.floor(s.index / tgm.sx)
    if (Math.abs(col - centerCol) <= 1.5 && Math.abs(row - centerRow) <= 1.5) {
      gndMinZ = Math.min(gndMinZ, s.bbox[4])
    }
  }
  const minSpan = Math.min(tgm.sx, tgm.sy) * SUBTILE_SIZE
  const safeMaxRise = Math.min(220, minSpan * 0.3)
  const desiredZ = minSpan <= SUBTILE_SIZE ? Math.min(gndMinZ - 16, -24) : Math.min(gndMinZ - 40, -140)
  return Math.max(-safeMaxRise, desiredZ)
}

export interface TgmQuadInjectResult {
  tgmBytes: Buffer
  /** 被注入标记平面的子瓦片下标（用于同步更新 `.tgt` 的 `SubTileMaterialIndices`）。 */
  subtileIndex: number
}

/**
 * 在 `.tgm` 瓦片几何正中央注入一个水平双面 `"minimaponly": true` 纯矢量徽标网格。
 * 返回新 `.tgm` 字节及目标子瓦片下标，供 `appendMinimapMatToTgt` 同步追加材质引用。
 */
export function injectMinimapQuadIntoTgm(
  tgmBytes: Buffer,
  shape: MinimapEmblemShape = 'exit'
): TgmQuadInjectResult {
  const tgm = parseTgm(tgmBytes)
  const st = chooseTargetSubtile(tgm)
  const mesh2d = buildEmblemMesh2D(shape)

  // 计算整个瓦片中心在目标子瓦片局部坐标系中的位置，确保图标永远居中且不超瓦片边界
  const col = st.index % tgm.sx
  const row = Math.floor(st.index / tgm.sx)
  const cx = (tgm.sx / 2 - col) * SUBTILE_SIZE
  const cy = (tgm.sy / 2 - row) * SUBTILE_SIZE
  const radius = Math.min(
    MAX_EMBLEM_RADIUS,
    (tgm.sx * SUBTILE_SIZE) / 2 - 10,
    (tgm.sy * SUBTILE_SIZE) / 2 - 10
  )
  const markerZ = computeSafeMarkerZ(tgm, st)
  const x0 = cx - radius
  const x1 = cx + radius
  const y0 = cy - radius
  const y1 = cy + radius
  const qBbox: [number, number, number, number, number, number] = [x0, x1, y0, y1, markerZ, markerZ]

  const addedVerts = mesh2d.pts.length
  const addedTris = mesh2d.tris.length * 2
  const addedIndices = addedTris * 3

  // 扩展子瓦片外包围盒，防止小地图相机视锥裁剪
  st.bbox = [
    Math.min(st.bbox[0], x0),
    Math.max(st.bbox[1], x1),
    Math.min(st.bbox[2], y0),
    Math.max(st.bbox[3], y1),
    Math.min(st.bbox[4], markerZ),
    Math.max(st.bbox[5], markerZ)
  ]

  if (st.flags === 2) {
    // 路径 1（21/22 目标瓦片命中）：末尾追加独立 DOLm，零改动既有网格数据
    const newDolmIdx = tgm.dolms.length
    const vfmt = 0x238
    const footer = Buffer.alloc(8)
    footer.writeUInt32LE(0, 0)
    footer.writeFloatLE((x1 - x0) * (y1 - y0), 4)
    tgm.dolms.push({
      pre: 0,
      ver: 6,
      u1: 1,
      u2: 0,
      vfmt,
      nTris: addedTris,
      nVerts: addedVerts,
      indicesRaw: buildDoubleSidedIndices(mesh2d.tris, 0, false),
      verticesRaw: buildEmblemVertices(mesh2d.pts, cx, cy, radius, markerZ, vfmt),
      footer
    })
    st.flags = 3
    st.normHdr = {
      dolmIdx: newDolmIdx,
      nShapes: 1,
      nv: addedVerts,
      ni: addedIndices,
      ioff: 0,
      u2: 2,
      vfmt
    }
    st.normShapes = [{ id: 0, sflags: 0x400, bbox: qBbox, ioff: 0, icnt: addedIndices }]
  } else {
    // 路径 2（如 1×1 传送点）：在目标子瓦片所属 DOLm 追加矢量顶点 + 双面索引
    const hdr = st.normHdr!
    const dolm = tgm.dolms[hdr.dolmIdx]
    const oldVerts = dolm.nVerts
    const newVerts = oldVerts + addedVerts
    const was32 = oldVerts > 65535
    const now32 = newVerts > 65535
    const baseIdxBuf = !was32 && now32 ? widenIndices16To32(dolm.indicesRaw) : dolm.indicesRaw
    const idxSz = now32 ? 4 : 2

    const insertAtIndex = hdr.ioff + hdr.ni
    const insertByte = insertAtIndex * idxSz
    const newIdxChunk = buildDoubleSidedIndices(mesh2d.tris, oldVerts, now32)
    dolm.indicesRaw = Buffer.concat([
      baseIdxBuf.subarray(0, insertByte),
      newIdxChunk,
      baseIdxBuf.subarray(insertByte)
    ])
    dolm.verticesRaw = Buffer.concat([
      dolm.verticesRaw,
      buildEmblemVertices(mesh2d.pts, cx, cy, radius, markerZ, dolm.vfmt)
    ])
    dolm.nTris += addedTris
    dolm.nVerts = newVerts

    // 若同 DOLm 后方还有其他子瓦片，顺移其 ioff += addedIndices
    for (const other of tgm.subtiles) {
      if (other.index !== st.index && other.normHdr && other.normHdr.dolmIdx === hdr.dolmIdx) {
        if (other.normHdr.ioff >= insertAtIndex) {
          other.normHdr.ioff += addedIndices
          for (const sh of other.normShapes) sh.ioff += addedIndices
        }
      }
    }

    const nextId = st.normShapes.length
    st.normShapes.push({ id: nextId, sflags: 0x400, bbox: qBbox, ioff: insertAtIndex, icnt: addedIndices })
    hdr.nShapes += 1
    hdr.nv += addedVerts
    hdr.ni += addedIndices
  }

  return { tgmBytes: serializeTgm(tgm), subtileIndex: st.index }
}

/**
 * 同步更新 `.tgt`（UTF-16LE 无 BOM）：
 *   1. `NormalMaterials M` → `NormalMaterials M+1`，末尾追加 `"<matRef>"`；
 *   2. 将 `SubTileMaterialIndices` 的第 `subtileIndex` 行追加 1 对 `<M> 1`（原为 `0` 则改为 `1 <M> 1`）。
 */
export function appendMinimapMatToTgt(tgtBytes: Buffer, matRef: string, subtileIndex: number): Buffer {
  const hasBom = tgtBytes.length >= 2 && tgtBytes[0] === 0xff && tgtBytes[1] === 0xfe
  const text = (hasBom ? tgtBytes.subarray(2) : tgtBytes).toString('utf16le')
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)

  // 1. 定位 NormalMaterials <M>
  const nmLineIdx = lines.findIndex((l) => /^NormalMaterials\s+\d+/.test(l.trim()))
  if (nmLineIdx < 0) throw new Error('TGT 缺少 NormalMaterials 头')
  const oldMatCount = Number(lines[nmLineIdx].trim().split(/\s+/)[1])
  lines[nmLineIdx] = `NormalMaterials ${oldMatCount + 1}`
  // 在最后一条材质行之后插入新材质引用
  const insertMatAt = nmLineIdx + 1 + oldMatCount
  lines.splice(insertMatAt, 0, `\t"${matRef}"`)

  // 2. 定位 SubTileMaterialIndices 下的第 subtileIndex 行
  const smiIdx = lines.findIndex((l) => l.trim() === 'SubTileMaterialIndices')
  if (smiIdx < 0) throw new Error('TGT 缺少 SubTileMaterialIndices 段')
  const targetLineIdx = smiIdx + 1 + subtileIndex
  if (targetLineIdx >= lines.length) {
    throw new Error(`TGT SubTileMaterialIndices 越界: subtile=${subtileIndex}`)
  }
  const rawLine = lines[targetLineIdx]
  const indentMatch = rawLine.match(/^(\s*)/)
  const indent = indentMatch ? indentMatch[1] : '\t'
  const tokens = rawLine.trim().split(/\s+/).filter(Boolean)
  const pairCount = Number(tokens[0] ?? '0')
  if (pairCount === 0) {
    lines[targetLineIdx] = `${indent}1 ${oldMatCount} 1`
  } else {
    lines[targetLineIdx] = `${indent}${pairCount + 1} ${tokens.slice(1).join(' ')} ${oldMatCount} 1`
  }

  const outText = lines.join(eol)
  const body = Buffer.from(outText, 'utf16le')
  return hasBom ? Buffer.concat([Buffer.from([0xff, 0xfe]), body]) : body
}
