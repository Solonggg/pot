/**
 * 探险日志特殊遗物 3D 锻金光柱补丁：
 * 为日志内高价值特殊遗物（符文石阵 +1 铭刻槽、阿兹莫里魂灵陷阱、卡鲁图腾、挖掘场灯塔、瓦尔/卡鲁圣物）
 * 挂载独立锻金色 3D 光柱模型（`pot_exp_beam.ao`），在日志大地图里远距离一眼辨识。
 *
 * 与异界关键词地图的橙色光柱（`pot_marked_beam.ao`）使用独立材质与路径，互不冲突。
 * author: wangjie
 */
import { decodeUtf16, encodeUtf16Bom } from '../fx/transforms'
import { BEAM_MATS, tintBeamMat } from './maps'

/** 探险特殊遗物光柱外壳 .ao（extends Metadata/Parent，含 AnimationController，防止父物件同步子挂件动画时空指针崩溃）。 */
export const EXPEDITION_BEAM_AO = 'Metadata/Terrain/Doodads/Leagues/Expedition/pot_exp_beam.ao'
/** 探险特殊遗物实际 3D 城塞光柱网格 .ao（挂在外壳下，独立于父物件动画同步循环）。 */
export const EXPEDITION_BEAM_MESH_AO = 'Metadata/Terrain/Doodads/Leagues/Expedition/pot_exp_beam_mesh.ao'

const TEX = 'Art/Models/Terrain/WorldMap/Maps/Textures/'
const CITADEL_MESH = 'Art/Models/Terrain/WorldMap/Maps/Decorations/CitadelPins/FarudinCitadelMap_pin_01.fmt'
const CITADEL_FX = 'Metadata/Effects/Environment/EndGame_World_Map/Citadel_Themes/Farudin/farudin_midline.ao'
const TRANSPARENT_MAT = 'Art/Textures/masks/transparentobjectsc.mat:0'
const FX_RIG_AMD = 'Art/particles/FXRIGs/fx_start/fxRIG.amd'
const FX_RIG_AST = 'Art/particles/FXRIGs/fx_start/fxRIG.ast'

/** 锻金色（归一化 RGB，对应 #F8C838）。 */
export const EXPEDITION_BEAM_COLOR: [number, number, number] = [248 / 255, 200 / 255, 56 / 255]

/** 探险专用光柱材质（以青铜城塞光柱材质为模板，独立文件名不与关键词地图光柱冲突）。 */
export const EXPEDITION_BEAM_MATS = [
  { source: BEAM_MATS[0].source, target: `${TEX}pot_exp_lightbeam.mat` },
  { source: BEAM_MATS[1].source, target: `${TEX}pot_exp_lightbeam_secondary.mat` }
] as const

/** PoE2 1.0 实机核验的探险特殊遗物 .ao 清单（小写 index 路径）。 */
export const EXPEDITION_SPECIAL_REMNANT_AOS: readonly string[] = [
  // 殞空荒原：符文石阵（+1 铭刻槽）
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/heathhenge01.ao',
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/heathhenge02.ao',
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/heathhenge03.ao',
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/heathhenge04.ao',
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/heathhenge05.ao',
  // 闊牧遼原：阿兹莫里魂灵陷阱（原初 / 鲜活 / 荒野）
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/ezomytewisptrap01.ao',
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/ezomytewisptrap02.ao',
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/ezomytewisptrap03.ao',
  // 焦灼孤島：卡鲁图腾（冈姆祝福）
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/wasteskaruitotem.ao',
  // 廢棄挖掘場：灯塔信标
  'metadata/terrain/doodads/leagues/expedition/miscexplodables/digsite_lighthouse_02.ao',
  // 寒風峭壁 / 蓊鬱群島：区域专属瓦尔/卡鲁圣物
  'metadata/terrain/doodads/leagues/expedition/mapspecificremnants/tundravaalremnant.ao',
  'metadata/terrain/doodads/leagues/expedition/mapspecificremnants/tropicalkaruiremnant.ao'
]

/**
 * 探险专用锻金光柱外壳 .ao：
 * 实机崩溃分析（PathOfExileSteam.exe+0x23a9497）：阔牧辽原 EzomyteWispTrap 等带 AnimationController 的父物件
 * 会遍历所有直属 AttachedAnimatedObject 并直接解引用子物件的 Animated 组件，若直属子物件 extends "Metadata/FmtParent"
 * （无 AnimationController）会触发 0xc0000005 空指针闪退。因此外层使用 Metadata/Parent + fxRIG.amd/ast，
 * 再将静态 3D 城塞光柱网格挂在其下（引擎同步动画仅遍历直属子挂件，不递归孙节点）。
 */
export function expeditionBeamAo(): Buffer {
  return encodeUtf16Bom(
    [
      'version 3',
      'extends "Metadata/Parent"',
      '',
      'AnimationController',
      '{',
      `\tmetadata = "${FX_RIG_AMD}"`,
      '\tview_of = "animationPreSet"',
      '\t\tview_name = "animate"',
      '\t\tview_looping = true',
      '\tdefault_animation = "animate"',
      '}',
      '',
      'AttachedAnimatedObject',
      '{',
      `\tattached_object = "<root> ${EXPEDITION_BEAM_MESH_AO}"`,
      '}',
      '',
      'client',
      '{',
      '\tClientAnimationController',
      '\t{',
      `\t\tskeleton = "${FX_RIG_AST}"`,
      '\t}',
      '}',
      ''
    ].join('\r\n')
  )
}

/** 探险专用锻金光柱 3D 网格 .ao（硬币面透明，仅保留锻金光柱面与闪电粒子）。 */
export function expeditionBeamMeshAo(): Buffer {
  return encodeUtf16Bom(
    [
      'version 3',
      'extends "Metadata/FmtParent"',
      '',
      'AttachedAnimatedObject',
      '{',
      `\tattached_object = "<root> ${CITADEL_FX}"`,
      '}',
      '',
      'client',
      '{',
      '\tFixedMesh',
      '\t{',
      `\t\tfixed_mesh = "${CITADEL_MESH}"`,
      `\t\tloftedSurfaceShape9 = "${EXPEDITION_BEAM_MATS[0].target}:0"`,
      `\t\tloftedSurfaceShape8 = "${EXPEDITION_BEAM_MATS[1].target}:0"`,
      `\t\tloftedSurfaceShape7 = "${EXPEDITION_BEAM_MATS[0].target}:0"`,
      `\t\tEGM_MapPin01Shape = "${TRANSPARENT_MAT}"`,
      '\t}',
      '}',
      ''
    ].join('\r\n')
  )
}

/** 构造锻金光柱新增文件清单（外壳 .ao + 光柱网格 .ao + 2 个着色 .mat）。 */
export function buildExpeditionBeamAssets(readMat: (pathLower: string) => Buffer): { path: string; data: Buffer }[] {
  return [
    { path: EXPEDITION_BEAM_AO.toLowerCase(), data: expeditionBeamAo() },
    { path: EXPEDITION_BEAM_MESH_AO.toLowerCase(), data: expeditionBeamMeshAo() },
    ...EXPEDITION_BEAM_MATS.map((m) => ({
      path: m.target.toLowerCase(),
      data: tintBeamMat(readMat(m.source.toLowerCase()), EXPEDITION_BEAM_COLOR)
    }))
  ]
}

/**
 * 给单个特殊遗物 .ao 挂上锻金光柱（幂等；若已有 AttachedAnimatedObject 块则追加到末尾以保留原挂件索引顺序）。
 */
export function attachExpeditionBeam(ao: Buffer): Buffer {
  const text = decodeUtf16(ao)
  if (text.includes(EXPEDITION_BEAM_AO)) return ao
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const line = `\tattached_object = "<root> ${EXPEDITION_BEAM_AO}"`
  const block = text.match(/^AttachedAnimatedObject\r?\n\{[\s\S]*?\r?\n\}/m)
  if (block && block.index !== undefined) {
    const closeAt = block.index + block[0].length - 1
    return encodeUtf16Bom(text.slice(0, closeAt) + line + nl + text.slice(closeAt))
  }
  const ext = text.match(/^extends "[^"]*"\r?\n/m)
  if (!ext || ext.index === undefined) throw new Error('探险遗物 .ao 缺少 extends 行')
  const at = ext.index + ext[0].length
  return encodeUtf16Bom(text.slice(0, at) + ['', 'AttachedAnimatedObject', '{', line, '}', ''].join(nl) + text.slice(at))
}
