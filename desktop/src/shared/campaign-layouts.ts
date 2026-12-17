/**
 * PoE2 1.0.0 战役地形图模板与 Layer 2 零探索 Tab 小地图识别覆盖层共享类型定义。
 *
 * 数据源：shared/data/campaign-layouts.json（由 pipeline/build-campaign-layouts 从 Bundles2 提取）。
 * 严守零读内存边界：仅结合 Client.txt 区域日志 + 屏幕截图轮廓匹配，输出屏幕坐标标注点。
 * author: wangjie
 */

export type LayoutPoiKind = 'entrance' | 'exit' | 'reward' | 'boss' | 'waypoint'

export interface LayoutPoi {
  /** 地标类别。 */
  k: LayoutPoiKind
  /** 归一化 X（0..1000，对应非虚空地形外包框）。 */
  x: number
  /** 归一化 Y（0..1000，对应非虚空地形外包框）。 */
  y: number
  /** 可读短标签（如 `★ +2天賦`、`出口→canopy`、`首領`）。 */
  l: string
}

export interface CampaignLayoutTemplate {
  /** 源 .dgr/.tgr 文件名（去后缀）。 */
  id: string
  /** 非虚空拓扑原始长宽比 (spanX / spanY)。 */
  aspect: number
  /** 非虚空房间节点归一化坐标 [x, y]（0..1000）。 */
  nodes: Array<[number, number]>
  /** 非虚空连通边 [u, v]（节点数组下标）。 */
  edges: Array<[number, number]>
  /** 语义地标清单。 */
  pois: LayoutPoi[]
}

export interface CampaignLayoutsFile {
  version: number
  gameVersion: string
  generatedAt: string
  areaCount: number
  templateCount: number
  areas: Record<string, CampaignLayoutTemplate[]>
}

/** 投影到覆盖层屏幕坐标（CSS 像素）的单个小地图标注点。 */
export interface MinimapOverlayMarker {
  kind: LayoutPoiKind
  label: string
  /** 覆盖层窗口内 X 坐标（px）。 */
  x: number
  /** 覆盖层窗口内 Y 坐标（px）。 */
  y: number
  /** 在识别外包框内的归一化坐标（0..1）。 */
  nx: number
  ny: number
}

export type MinimapOverlayStatus =
  | 'idle'
  | 'scanning'
  | 'matched'
  | 'low-confidence'
  | 'no-template'
  | 'no-contour'
  | 'error'

/** Layer 2 全屏透明点击穿透覆盖层状态（main → overlay & HUD & 主窗口）。 */
export interface MinimapOverlayState {
  active: boolean
  scanning: boolean
  areaId: string | null
  zoneName: string | null
  lang: 'cn' | 'tw' | 'en'
  status: MinimapOverlayStatus
  matchedTemplateId: string | null
  transformLabel: string | null
  /** 轮廓匹配置信度（0..1）。 */
  confidence: number
  /** 识别到的 Tab 小地图屏幕外包框（CSS 像素）。 */
  bbox: { x: number; y: number; w: number; h: number } | null
  markers: MinimapOverlayMarker[]
  error?: string
  updatedAt: number
}
