/**
 * 天赋树 / 异界树三语数据构建（poe2db data_{us|cn|tw}.json 三语版 GGG 官方树格式）——
 * 纯抓取 + 解析 + 组装层，无 node:sqlite / 固定磁盘缓存依赖；抓取（fetchText）与并发池（pool）
 * 由调用方注入（管线 pipeline/build-trees/index.mjs 注入 http.mjs 磁盘缓存），与 fx-gems.mjs 同风格。
 *
 * 产出 buildTrees() → { passive: TreePayload, atlas: TreePayload, iconUrls: Set<string>, version, versionSource, stats }。
 * 两棵树各产出一份「合并三语」的 TreePayload：
 *   - 节点坐标（x/y）由 group.x/y + orbit/orbitIndex + constants 预计算（公式抄 poe2db 树渲染 JS
 *     setNodesXY/getOrbitAngles，见下），渲染端零计算；
 *   - 节点邻接归一为单向 out=[{id,orbit}]（source 侧记 connection 目标 + 弧线 orbit），
 *     渲染端对全部节点的 out 取并即得无向 inOut（抄 poe2db JS setInOut：out∪connections.id，
 *     反向 in / inOut 由渲染端计算，此处不预存以省体积）；
 *   - 三语 name/stats 按节点键（= String(skill)，三语文件键完全一致）对齐合并，cn/tw 缺失则省略、读侧回退 en。
 * icon 在本模块仍为 poe2db CDN URL；素材本地化（下载 + 改写为本地文件名）与 spriteAssets 由调用方处理。
 *
 * 官网权威合并（2026-07-12 起，仅 passive 树）：poe2db 树格式缺渲染端修「幽灵节点」/「升华树错位」
 *   所需的若干字段，故 passive 三语抓完后再抓官网 internal-api 端点
 *   `https://pathofexile2.com/internal-api/content/game-passive-skill-tree`
 *   （匿名 GET，结构 {context:{data:{nodes,classes,...}}}；节点键与 poe2db 完全一致），
 *   将其独有字段并入合并结果：节点 x/y 精确坐标（覆盖预计算值）、mastery 专精特效贴图
 *   activeEffectImage、hideConnection / isMultipleChoiceOption / isBlighted 布尔标志、
 *   unlockConstraint 解锁约束；职业立绘偏移 image_offset_x/y、升华树平移锚点 offsetX/offsetY、
 *   升华 flavourText 及废弃升华（官方 name===null 或 poe2db en 名含 [DNT]）。
 *   官网抓取失败一律优雅降级（official=null，行为回退旧版），不中断构建。atlas 树无对应端点，不合并。
 *
 * 版本号来源（2026-07-12 实测）：poe2db 树页 HTML 引用 passive-skill-tree.<hash>.js 渲染脚本，
 *   脚本内 `new PassiveSkillTree({poe2version:"4.5",...})` 常量即当前树版本；数据端点
 *   `https://poe2db.tw/data/${target}/${version}/data_${lang}.json?5`（target=passive-skill-tree|atlas-skill-tree）。
 *   版本会随游戏版本变——resolveVersion() 优先动态从渲染脚本抽取 poe2version，失败回退内置常量
 *   DEFAULT_VERSION；再由 probeVersion() 用候选版本表实际探测数据端点确认可用（内置常量仅作探测优先项）。
 * author: wangjie
 */

const LANGS = ['us', 'cn', 'tw']
// 树页 HTML（候选，用于动态抽取渲染脚本 URL → poe2version）。任一命中即可。
// 2026-07-12 实测：小写连字符 slug 的树页才内嵌 passive-skill-tree.<hash>.js 渲染脚本；
// 首字母大写下划线页（Passive_Skill_Tree）为另一版壳页、不含脚本，故排后作最后兜底。
const TREE_PAGES = [
  'https://poe2db.tw/us/passive-skill-tree',
  'https://poe2db.tw/us/atlas-skill-tree',
  'https://poe2db.tw/us/Passive_Skill_Tree'
]
// 2026-07-12 实测的渲染脚本 poe2version 常量；仅作动态抽取失败时的兜底与探测优先项。
const DEFAULT_VERSION = '4.5'
// 探测候选（primary 优先，其余覆盖 4.4→5.0 的可能跳变）。
const VERSION_CANDIDATES = ['4.5', '4.6', '4.7', '4.8', '4.9', '5.0', '4.4']
const DATA_URL = (target, version, lang) =>
  `https://poe2db.tw/data/${target}/${version}/data_${lang}.json?5`
// 官网权威 passive 树端点（匿名 GET，结构 {context:{data:{...}}}）。仅 passive 有此端点，atlas 无（404）。
const OFFICIAL_PASSIVE_URL =
  'https://pathofexile2.com/internal-api/content/game-passive-skill-tree'

/**
 * 轨道角度表（抄 poe2db 树渲染 JS getOrbitAngles）：返回 orbit → 弧度角数组。
 * 每条轨道的角度个数 = skillsPerOrbit[orbit]；orbitIndex 索引进该数组。
 * 16 / 40 格轨道用特殊角度表（非均匀，PoE 树经典布局），其余均匀等分 360°。
 * @param {number[]} skillsPerOrbit
 * @returns {number[][]}  弧度制
 */
function getOrbitAngles(skillsPerOrbit) {
  const table16 = [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330]
  const table40 = [
    0, 10, 20, 30, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 130, 135, 140, 150, 160, 170,
    180, 190, 200, 210, 220, 225, 230, 240, 250, 260, 270, 280, 290, 300, 310, 315, 320, 330, 340, 350
  ]
  return skillsPerOrbit.map((count) => {
    let deg
    if (count === 16) deg = table16
    else if (count === 40) deg = table40
    else {
      deg = []
      for (let i = 0; i < count; i++) deg.push((360 * i) / count)
    }
    return deg.map((d) => (d * Math.PI) / 180)
  })
}

/**
 * 节点坐标（抄 setNodesXY）：x = group.x + r·sin(θ)，y = group.y − r·cos(θ)。
 * r = orbitRadii[orbit]，θ = orbitAngles[orbit][orbitIndex]。返回整数坐标。
 */
function nodeXY(node, group, orbitAngles, orbitRadii) {
  const r = orbitRadii[node.orbit] ?? 0
  const angles = orbitAngles[node.orbit] ?? [0]
  const theta = angles[node.orbitIndex] ?? 0
  return {
    x: Math.round(group.x + r * Math.sin(theta)),
    y: Math.round(group.y - r * Math.cos(theta))
  }
}

/**
 * 由节点图标 CDN URL 反推官网 skills/skills-disabled 图集键的美术路径部分。
 * 图集键形如 `normalActive:Art/2DArt/SkillIcons/passives/LightningDamagenode.png`——
 * 冒号后即游戏内美术路径（相对 `/image/`），扩展名统一 .png（图集键恒用 .png，节点 URL 为 .webp）。
 * 保留原始大小写与子目录（图集键区分大小写）。取不到（非 /image/ 前缀）返回 null。
 * @param {string} url  形如 https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/....webp
 * @returns {string|null}  形如 Art/2DArt/SkillIcons/....png
 */
function spriteIconPath(url) {
  if (typeof url !== 'string') return null
  const i = url.indexOf('/image/')
  if (i < 0) return null
  const rel = url.slice(i + 7).split('?')[0]
  if (!rel) return null
  return rel.replace(/\.(webp|png|jpg|jpeg)$/i, '.png')
}

/** 节点类别归一（字段来自 GGG 树格式布尔标志 + classStartIndex）。优先级：具体 → 一般。 */
function nodeKind(n) {
  if (n.classStartIndex !== undefined) return 'classStart'
  if (n.isAscendancyStart) return 'ascendancyStart'
  if (n.isJewelSocket) return 'jewel'
  if (n.isMastery) return 'mastery'
  if (n.isKeystone) return 'keystone'
  if (n.isNotable) return 'notable'
  return 'normal'
}

/**
 * 单向邻接归一（抄 setInOut 的 out 构造）：out = 既有 out（root 的字符串 id）∪ connections（携 orbit 供弧线）。
 * 按目标 id 去重，orbit 取首见值（弧线曲率半径用；同组同轨的弧由渲染端据 group/orbit 另算）。
 * @returns {{id:string,orbit:number}[]}
 */
function normalizeOut(node) {
  const map = new Map()
  for (const t of node.out || []) {
    const id = String(t)
    if (!map.has(id)) map.set(id, { id, orbit: 0 })
  }
  for (const c of node.connections || []) {
    const id = String(c.id)
    if (!map.has(id)) map.set(id, { id, orbit: c.orbit ?? 0 })
  }
  return [...map.values()]
}

/**
 * 官网 unlockConstraint 归一：`{ ascendancy?, nodes? }`。nodes 数字 id 转字符串（与节点键同域）。
 * 两字段皆空则返回 null（不落 entry.unlock）。
 * @param {{ascendancy?:string, nodes?:number[]}|undefined} uc
 * @returns {{ascendancy?:string, nodes?:string[]}|null}
 */
function normalizeUnlock(uc) {
  if (!uc || typeof uc !== 'object') return null
  const out = {}
  if (uc.ascendancy) out.ascendancy = uc.ascendancy
  if (Array.isArray(uc.nodes) && uc.nodes.length) out.nodes = uc.nodes.map(String)
  return out.ascendancy || out.nodes ? out : null
}

/** 语言化字段收集：仅在存在且非空时附 cn/tw（读侧回退 en）。 */
function triName(en, cn, tw) {
  const o = { en: en ?? '' }
  if (cn != null && cn !== '') o.cn = cn
  if (tw != null && tw !== '') o.tw = tw
  return o
}
function triStats(en, cn, tw) {
  const o = { en: Array.isArray(en) ? en : [] }
  if (Array.isArray(cn) && cn.length) o.cn = cn
  if (Array.isArray(tw) && tw.length) o.tw = tw
  return o
}

/**
 * 三语 classes 合并（atlas 无 classes → 空数组）。official 存在时并入官网权威字段：
 *   职业按 en 名匹配 → artOffsetX/artOffsetY（立绘偏移 image_offset_x/y）；
 *   升华按 id 匹配 → offsetX/offsetY（升华树平移锚点）、flavour（flavourText 系）、
 *   unused（官方 name===null 或 poe2db en 名含 '[DNT'）。官方多出的 id（无 poe2db 对应）忽略。
 * @param {object} us
 * @param {object} cn
 * @param {object} tw
 * @param {object|null} [official]  官网 {classes:[{name,image_offset_x,image_offset_y,ascendancies:[...]}]}
 */
function mergeClasses(us, cn, tw, official = null) {
  const list = us.classes || []
  // 官网索引：class en 名 → class；ascendancy id → ascendancy（跨全部职业扁平化）。
  const offClassByName = new Map()
  const offAscById = new Map()
  if (official?.classes) {
    for (const oc of official.classes) {
      if (oc?.name != null) offClassByName.set(oc.name, oc)
      for (const oa of oc.ascendancies || []) offAscById.set(oa.id, oa)
    }
  }
  return list.map((uc, i) => {
    const cc = cn.classes?.[i]
    const tc = tw.classes?.[i]
    const oc = offClassByName.get(uc.name)
    const entry = {
      name: triName(uc.name, cc?.name, tc?.name),
      base_str: uc.base_str,
      base_dex: uc.base_dex,
      base_int: uc.base_int,
      ascendancies: (uc.ascendancies || []).map((ua, j) => {
        const asc = {
          id: ua.id,
          name: triName(ua.name, cc?.ascendancies?.[j]?.name, tc?.ascendancies?.[j]?.name)
        }
        const oa = offAscById.get(ua.id)
        if (oa) {
          if (typeof oa.offsetX === 'number') asc.offsetX = oa.offsetX
          if (typeof oa.offsetY === 'number') asc.offsetY = oa.offsetY
          if (oa.flavourText) {
            const flavour = { text: oa.flavourText }
            if (oa.flavourTextColour) flavour.colour = oa.flavourTextColour // 原样 hex 串（不带 #）
            if (typeof oa.flavourTextSize === 'number') flavour.size = oa.flavourTextSize
            if (oa.flavourTextRect) flavour.rect = oa.flavourTextRect
            asc.flavour = flavour
          }
        }
        // 废弃升华：官方 name===null，或 poe2db en 名含 [DNT（[DNT-UNUSED] 占位）。
        if ((oa && oa.name === null) || (typeof ua.name === 'string' && ua.name.includes('[DNT'))) {
          asc.unused = true
        }
        return asc
      })
    }
    if (oc) {
      if (typeof oc.image_offset_x === 'number') entry.artOffsetX = oc.image_offset_x
      if (typeof oc.image_offset_y === 'number') entry.artOffsetY = oc.image_offset_y
    }
    return entry
  })
}

/**
 * 合并单棵树三语 → TreePayload。三语节点键完全一致（= String(skill)），按 us 键遍历，cn/tw 缺则统计。
 * official（仅 passive）存在时按同键并入官网权威字段：x/y 精确坐标覆盖预计算值、masteryEffect
 * （activeEffectImage）、hideConn/mco/blighted 布尔标志、unlock（unlockConstraint 归一）。
 * @param {object} us
 * @param {object} cn
 * @param {object} tw
 * @param {object|null} [official]  官网 {nodes:{...},classes:[...]}；null 时行为与旧版一致
 * @returns {{payload:object, iconUrls:Set<string>, stats:object}}
 */
function mergeTree(us, cn, tw, official = null) {
  const { constants } = us
  const orbitAngles = getOrbitAngles(constants.skillsPerOrbit)
  const orbitRadii = constants.orbitRadii
  const offNodes = official?.nodes ?? null

  const iconUrls = new Set()
  const nodes = {}
  let cnMiss = 0
  let twMiss = 0
  let cnNameCov = 0
  let cnStatsCov = 0
  let withStats = 0
  // 官网合并覆盖计数（写入 stats 供 build 报告）
  let xyFromOfficial = 0
  let masteryEffectCov = 0
  let mcoCov = 0
  let blightedCov = 0
  let hideConnCov = 0
  let unlockCov = 0

  for (const key of Object.keys(us.nodes)) {
    const u = us.nodes[key]
    const c = cn.nodes[key]
    const t = tw.nodes[key]
    if (!c) cnMiss++
    if (!t) twMiss++

    const group = us.groups[u.group] || { x: 0, y: 0 }
    let { x, y } = nodeXY(u, group, orbitAngles, orbitRadii)

    // 官网权威节点（按同键）：x/y 精确坐标优先覆盖预计算值（Math.round 与现有一致）。
    const o = offNodes ? offNodes[key] : null
    if (o && typeof o.x === 'number' && typeof o.y === 'number') {
      x = Math.round(o.x)
      y = Math.round(o.y)
      xyFromOfficial++
    }

    const entry = {
      skill: u.skill,
      group: u.group,
      orbit: u.orbit,
      orbitIndex: u.orbitIndex,
      x,
      y,
      kind: key === 'root' ? 'root' : nodeKind(u),
      out: normalizeOut(u)
    }
    // 官网独有字段并入（渲染端修「幽灵节点」/「升华树错位」所需）
    if (o) {
      if (o.activeEffectImage) {
        entry.masteryEffect = o.activeEffectImage
        masteryEffectCov++
      }
      if (o.hideConnection) {
        entry.hideConn = true
        hideConnCov++
      }
      if (o.isMultipleChoiceOption) {
        entry.mco = true
        mcoCov++
      }
      if (o.isBlighted) {
        entry.blighted = true
        blightedCov++
      }
      const unlock = normalizeUnlock(o.unlockConstraint)
      if (unlock) {
        entry.unlock = unlock
        unlockCov++
      }
    }
    if (u.id) entry.id = u.id
    if (u.icon) {
      entry.icon = u.icon // 入口改写为本地文件名
      iconUrls.add(u.icon)
      // 官网 skills/skills-disabled 图集键的美术路径（渲染端拼 <类别>Active/Inactive: 前缀查裁剪区）。
      // 此处 u.icon 仍为原始 CDN URL（本地化在入口 rewriteIcons 之后进行），路径信息尚全。
      const sp = spriteIconPath(u.icon)
      if (sp) entry.iconPath = sp
    }
    if (u.ascendancyName) entry.ascendancy = u.ascendancyName
    if (u.classStartIndex !== undefined) entry.classStartIndex = u.classStartIndex
    // 名称 / 数值三语合并（root 及无名节点 name.en 为空串，读侧据 kind 处理）
    entry.name = triName(u.name ?? '', c?.name, t?.name)
    entry.stats = triStats(u.stats, c?.stats, t?.stats)
    if (u.stats && u.stats.length) {
      withStats++
      if (entry.name.cn || entry.stats.cn) cnStatsCov++
    }
    if (entry.name.cn) cnNameCov++
    nodes[key] = entry
  }

  const payload = {
    classes: mergeClasses(us, cn, tw, official),
    groups: us.groups,
    nodes,
    constants,
    points: us.points,
    jewelSlots: us.jewelSlots || [],
    min_x: us.min_x,
    min_y: us.min_y,
    max_x: us.max_x,
    max_y: us.max_y,
    imageZoomLevels: us.imageZoomLevels || [],
    spriteAssets: null // 由入口填充：图集名 → {json, image} 本地文件名
  }

  // 升华官网字段覆盖统计（供 build 报告）
  let ascOffset = 0
  let ascUnused = 0
  for (const cl of payload.classes) {
    for (const a of cl.ascendancies || []) {
      if (typeof a.offsetX === 'number' && typeof a.offsetY === 'number') ascOffset++
      if (a.unused) ascUnused++
    }
  }

  const stats = {
    nodes: Object.keys(nodes).length,
    groups: Object.keys(us.groups).length,
    classes: payload.classes.length,
    cnMiss,
    twMiss,
    withStats,
    cnNameCoverage: cnNameCov,
    cnStatsCoverage: cnStatsCov,
    // 官网权威合并统计（official=null 时全为 0 / false）
    officialMerged: !!offNodes,
    xyFromOfficial,
    masteryEffectCoverage: masteryEffectCov,
    mcoCoverage: mcoCov,
    blightedCoverage: blightedCov,
    hideConnCoverage: hideConnCov,
    unlockCoverage: unlockCov,
    ascOffsetCoverage: ascOffset,
    ascUnusedCoverage: ascUnused
  }
  return { payload, iconUrls, stats }
}

/**
 * 动态抽取树版本：树页 HTML → passive-skill-tree.<hash>.js → poe2version 常量。
 * 失败返回 DEFAULT_VERSION（附来源说明）。
 */
async function resolveVersion(fetchText) {
  for (const page of TREE_PAGES) {
    try {
      const { text: html } = await fetchText(page)
      const jsUrl = html.match(/src="([^"]*passive-skill-tree\.[^"]+\.js)"/)?.[1]
      if (!jsUrl) continue
      const { text: code } = await fetchText(jsUrl)
      const v = code.match(/poe2version\s*:\s*"([\d.]+)"/)?.[1]
      if (v) return { version: v, source: `poe2db 渲染脚本 poe2version（${jsUrl}）` }
    } catch {
      // 换下一候选页
    }
  }
  return { version: DEFAULT_VERSION, source: `内置常量兜底 ${DEFAULT_VERSION}（动态抽取失败）` }
}

/**
 * 探测实际可用版本：候选表（primary 优先）逐个试 passive us 端点，能解析且 nodes 充足即采用。
 * fetchText 仅在成功时落盘缓存，失败探测不污染缓存。
 */
async function probeVersion(fetchText, primary) {
  const candidates = [primary, ...VERSION_CANDIDATES].filter((v, i, a) => a.indexOf(v) === i)
  for (const v of candidates) {
    try {
      const { text } = await fetchText(DATA_URL('passive-skill-tree', v, 'us'))
      const j = JSON.parse(text)
      if (j && j.nodes && Object.keys(j.nodes).length > 100) return v
    } catch {
      // 试下一个
    }
  }
  throw new Error('无法确定可用的树数据版本（候选 4.4–5.0 探测均失败）')
}

/** 抓取一棵树三语原始 JSON。 */
async function fetchTree(fetchText, target, version) {
  const out = {}
  for (const lang of LANGS) {
    const { text } = await fetchText(DATA_URL(target, version, lang))
    out[lang] = JSON.parse(text)
  }
  return out
}

/**
 * 构建双树三语数据。
 * @param {object} opts
 * @param {(url:string)=>Promise<{text:string,cached:boolean}>} opts.fetchText
 * @param {(items:any[], worker:(x:any)=>Promise<any>)=>Promise<any[]>} [opts.pool]  预留（本域抓取量小，未并行）
 * @param {(info:{done:number,total:number,label:string})=>void} [opts.onProgress]
 * @returns {Promise<{passive:object, atlas:object, iconUrls:Set<string>, version:string, versionSource:string, stats:object}>}
 */
export async function buildTrees({ fetchText, onProgress }) {
  // 1) 版本：动态抽取 → 探测确认
  const { version: hinted, source: hintSource } = await resolveVersion(fetchText)
  const version = await probeVersion(fetchText, hinted)
  const versionSource =
    version === hinted ? hintSource : `${hintSource}；探测校正为 ${version}`

  // 2) 抓六份三语原始 JSON（passive×3 + atlas×3），逐步汇报
  const total = 6
  let done = 0
  const tick = (label) => onProgress?.({ done: ++done, total, label })

  const passiveRaw = {}
  for (const lang of LANGS) {
    const { text } = await fetchText(DATA_URL('passive-skill-tree', version, lang))
    passiveRaw[lang] = JSON.parse(text)
    tick(`passive ${lang}`)
  }
  const atlasRaw = {}
  for (const lang of LANGS) {
    const { text } = await fetchText(DATA_URL('atlas-skill-tree', version, lang))
    atlasRaw[lang] = JSON.parse(text)
    tick(`atlas ${lang}`)
  }

  // 2.5) 官网权威 passive 树（仅 passive；抓取/解析失败一律降级为 null，不中断构建）
  let official = null
  try {
    const { text } = await fetchText(OFFICIAL_PASSIVE_URL)
    official = JSON.parse(text)?.context?.data ?? null
  } catch {
    official = null
  }

  // 3) 合并（passive 并入官网权威字段；atlas 无对应端点，不合并）
  const passive = mergeTree(passiveRaw.us, passiveRaw.cn, passiveRaw.tw, official)
  const atlas = mergeTree(atlasRaw.us, atlasRaw.cn, atlasRaw.tw)

  // 4) 图标 URL 合集（两树去重；入口下载并回写本地文件名）
  const iconUrls = new Set([...passive.iconUrls, ...atlas.iconUrls])

  return {
    passive: passive.payload,
    atlas: atlas.payload,
    iconUrls,
    version,
    versionSource,
    stats: { passive: passive.stats, atlas: atlas.stats, iconUrls: iconUrls.size }
  }
}
