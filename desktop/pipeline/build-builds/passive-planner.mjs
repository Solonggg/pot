/**
 * PoE2 1.0 官方天赋树连通路径求解器（供 build-builds 管线使用）：
 *   - 从 game.db 读取 passive_node / passive_edge 构建完整 5,400+ 节点无向图；
 *   - 按职业官方起点（class_start）与阶段目标大点/基石清单，增量运行多源最短路径 BFS，
 *     生成严格单连通、逐阶段单调扩展（starter ⊂ endgame_budget ⊂ endgame_bis）的真实官方 skill ID 集合；
 *   - 按升华官方起点（含 Abyssal Lich / Witch3b 覆写兼容）生成 1→4 阶升华连通路径；
 *   - 校验推荐涂油大点（必含 recipe_json）与武器套装 I/II 分支节点，并做连通性硬断言。
 * author: wangjie
 */

/** PoE2 1.0 十大职业对应的官方主树起始节点 skill ID */
export const CLASS_START_SKILL = {
  Warrior: 47175,
  Marauder: 47175,
  Witch: 54447,
  Sorceress: 54447,
  Ranger: 50459,
  Huntress: 50459,
  Duelist: 50986,
  Mercenary: 50986,
  Shadow: 44683,
  Monk: 44683,
  Druid: 61525,
  Templar: 61525
}

/** 27 升华名 → (ascendancy_id, asc_start skill, 额外允许共享的子树 ascendancy_id) */
export const ASCENDANCY_META = {
  'Master at Arms': { id: 'Duelist1', start: 62386 },
  Knight: { id: 'Duelist2', start: 39383 },
  Assassin: { id: 'Shadow1', start: 5162 },
  Infiltrator: { id: 'Shadow2', start: 45406 },
  'Martial Artist': { id: 'Monk1', start: 11495 },
  Invoker: { id: 'Monk2', start: 9994 },
  'Acolyte of Chayula': { id: 'Monk3', start: 74 },
  Deadeye: { id: 'Ranger1', start: 46990 },
  Pathfinder: { id: 'Ranger3', start: 1583 },
  Infernalist: { id: 'Witch1', start: 32699 },
  'Blood Mage': { id: 'Witch2', start: 59822 },
  Lich: { id: 'Witch3', start: 23710 },
  'Abyssal Lich': { id: 'Witch3b', start: 23710, fallbackId: 'Witch3' },
  Tactician: { id: 'Mercenary1', start: 36252 },
  Witchhunter: { id: 'Mercenary2', start: 7120 },
  'Gemling Legionnaire': { id: 'Mercenary3', start: 55536 },
  Titan: { id: 'Warrior1', start: 32534 },
  Warbringer: { id: 'Warrior2', start: 33812 },
  'Smith of Kitava': { id: 'Warrior3', start: 5852 },
  Amazon: { id: 'Huntress1', start: 41736 },
  'Spirit Walker': { id: 'Huntress2', start: 63493 },
  Ritualist: { id: 'Huntress3', start: 36365 },
  Stormweaver: { id: 'Sorceress1', start: 40721 },
  Chronomancer: { id: 'Sorceress2', start: 22147 },
  'Disciple of Varashta': { id: 'Sorceress3', start: 8305 },
  Oracle: { id: 'Druid1', start: 42761 },
  Shaman: { id: 'Druid2', start: 35535 }
}

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

export function loadPassiveGraph(db) {
  const nodes = new Map()
  const mainByName = new Map()
  const ascByName = new Map()
  const adj = new Map()

  for (const r of db
    .prepare(
      'SELECT skill, kind, ascendancy_id, ascendancy_name, x, y, is_blighted, name_en, name_cn, name_tw, recipe_json FROM passive_node'
    )
    .all()) {
    const node = {
      skill: Number(r.skill),
      kind: r.kind,
      ascendancyId: r.ascendancy_id,
      ascendancyName: r.ascendancy_name,
      x: Number(r.x),
      y: Number(r.y),
      isBlighted: Boolean(r.is_blighted),
      nameEn: r.name_en,
      nameCn: r.name_cn,
      nameTw: r.name_tw,
      hasRecipe: Boolean(r.recipe_json)
    }
    nodes.set(node.skill, node)
    adj.set(node.skill, [])

    const nk = norm(node.nameEn)
    if (!node.ascendancyId) {
      if (node.kind === 'keystone' || node.kind === 'notable') {
        const list = mainByName.get(nk) || []
        list.push(node)
        mainByName.set(nk, list)
      }
    } else if (node.kind === 'asc_notable') {
      const key = `${node.ascendancyId}:${nk}`
      if (!ascByName.has(key)) ascByName.set(key, node)
    }
  }

  for (const e of db.prepare('SELECT a, b FROM passive_edge').all()) {
    const a = Number(e.a)
    const b = Number(e.b)
    adj.get(a)?.push(b)
    adj.get(b)?.push(a)
  }

  return { nodes, mainByName, ascByName, adj }
}

/**
 * 多源最短路径 BFS：在 allowed(skill) 子图中，从 sources 集合找一条到 target 的最短路径。
 * 优先走非大点/非基石路径（避免顺路误点无关基石），除非该节点本身就是 target。
 */
function shortestPath(graph, sources, target, allowed, avoidKeystones = true) {
  if (sources.has(target)) return [target]
  const prev = new Map()
  const queue = []
  for (const s of sources) {
    if (!allowed(s)) continue
    prev.set(s, -1)
    queue.push(s)
  }
  let head = 0
  while (head < queue.length) {
    const u = queue[head++]
    const neighbors = graph.adj.get(u) || []
    for (const v of neighbors) {
      if (prev.has(v) || !allowed(v)) continue
      const vn = graph.nodes.get(v)
      if (avoidKeystones && vn?.kind === 'keystone' && v !== target) continue
      prev.set(v, u)
      if (v === target) {
        const path = []
        let cur = v
        while (cur !== -1) {
          path.push(cur)
          cur = prev.get(cur)
        }
        return path.reverse()
      }
      queue.push(v)
    }
  }
  return null
}

/** 验证节点集合在允许子图中从 startSkill 单连通 */
function assertConnected(graph, startSkill, nodeSet, allowed, ctx) {
  if (!nodeSet.has(startSkill)) {
    throw new Error(`[passive-planner] ${ctx} 缺少起始节点 ${startSkill}`)
  }
  const visited = new Set([startSkill])
  const q = [startSkill]
  let head = 0
  while (head < q.length) {
    const u = q[head++]
    for (const v of graph.adj.get(u) || []) {
      if (!nodeSet.has(v) || visited.has(v) || !allowed(v)) continue
      visited.add(v)
      q.push(v)
    }
  }
  if (visited.size !== nodeSet.size) {
    const orphans = [...nodeSet].filter((id) => !visited.has(id))
    throw new Error(`[passive-planner] ${ctx} 存在 ${orphans.length} 个未连通孤立节点: ${orphans.slice(0, 5).join(',')}`)
  }
}

/** 根据名称解析主树目标节点（如有同名取距起点最近者） */
function resolveMainNode(graph, nameOrId, refX, refY, ctx) {
  if (typeof nameOrId === 'number') {
    const n = graph.nodes.get(nameOrId)
    if (!n || n.ascendancyId) throw new Error(`[passive-planner] 无效主树节点 ID ${nameOrId}（${ctx}）`)
    return n
  }
  const list = graph.mainByName.get(norm(nameOrId))
  if (!list || !list.length) {
    throw new Error(`[passive-planner] 找不到主树天赋 "${nameOrId}"（${ctx}）`)
  }
  if (list.length === 1) return list[0]
  return [...list].sort((a, b) => Math.hypot(a.x - refX, a.y - refY) - Math.hypot(b.x - refX, b.y - refY))[0]
}

/** 解析升华大点（Abyssal Lich 优先查 Witch3b，回退共享的 Witch3 节点如 Eternal Life） */
function resolveAscNode(graph, ascendancyEn, nameOrId, ctx) {
  const meta = ASCENDANCY_META[ascendancyEn]
  if (!meta) throw new Error(`[passive-planner] 未知升华 "${ascendancyEn}"（${ctx}）`)
  if (typeof nameOrId === 'number') {
    const n = graph.nodes.get(nameOrId)
    if (!n) throw new Error(`[passive-planner] 无效升华节点 ID ${nameOrId}（${ctx}）`)
    return n
  }
  const nk = norm(nameOrId)
  const hit =
    graph.ascByName.get(`${meta.id}:${nk}`) ||
    (meta.fallbackId ? graph.ascByName.get(`${meta.fallbackId}:${nk}`) : null)
  if (!hit) {
    throw new Error(`[passive-planner] 升华 ${ascendancyEn} 下找不到大点 "${nameOrId}"（${ctx}）`)
  }
  return hit
}

/** 按距当前已点集合最近优先，把目标节点逐个并入主树 */
function growTree(graph, allocated, targets, allowed, ctx) {
  const remaining = [...targets]
  while (remaining.length > 0) {
    let bestIdx = -1
    let bestPath = null
    for (let i = 0; i < remaining.length; i++) {
      const p =
        shortestPath(graph, allocated, remaining[i], allowed, true) ||
        shortestPath(graph, allocated, remaining[i], allowed, false)
      if (!p) continue
      if (!bestPath || p.length < bestPath.length) {
        bestPath = p
        bestIdx = i
      }
    }
    if (bestIdx < 0 || !bestPath) {
      throw new Error(`[passive-planner] 无法连通主树目标节点 ${remaining.join(',')}（${ctx}）`)
    }
    for (const id of bestPath) allocated.add(id)
    remaining.splice(bestIdx, 1)
  }
}

/** 顺路挂接距主树 1–2 跳以内的珠宝插槽（最多 maxCount 个） */
function attachNearbyJewels(graph, allocated, allowed, maxCount) {
  if (maxCount <= 0) return
  const jewels = [...graph.nodes.values()].filter((n) => n.kind === 'jewel' && !n.ascendancyId)
  let added = 0
  const candidates = []
  for (const j of jewels) {
    if (allocated.has(j.skill)) {
      added++
      continue
    }
    const p = shortestPath(graph, allocated, j.skill, allowed, true)
    if (p && p.length <= 4) candidates.push({ j, p })
  }
  candidates.sort((a, b) => a.p.length - b.p.length)
  for (const { p } of candidates) {
    if (added >= maxCount) break
    for (const id of p) allocated.add(id)
    added++
  }
}

/**
 * 为一条 Build Entry 的全部阶段求解真实连通天赋路径（保证 starter ⊂ endgame_budget ⊂ endgame_bis）。
 * @returns {Map<string, { passiveNodes: number[], ascendancyNodes: number[], ascendancyOrder: string[], keystones: string[], passiveMeta: object }>}
 */
export function compileEntryPassives(graph, archetype, stages, plan, ctx) {
  const classStart = CLASS_START_SKILL[archetype.classCode]
  if (!classStart || !graph.nodes.has(classStart)) {
    throw new Error(`[passive-planner] 未知职业起点 classCode=${archetype.classCode}（${ctx}）`)
  }
  const startNode = graph.nodes.get(classStart)
  const ascMeta = ASCENDANCY_META[archetype.ascendancyEn]
  if (!ascMeta || !graph.nodes.has(ascMeta.start)) {
    throw new Error(`[passive-planner] 未知升华起点 ascendancy=${archetype.ascendancyEn}（${ctx}）`)
  }

  const isMainAllowed = (skill) => {
    const n = graph.nodes.get(skill)
    if (!n) return false
    // 禁止主树路径穿过升华子图、Mastery 装饰簇心、纯涂油孤点或其他职业起点枢纽
    if (n.ascendancyId) return false
    if (n.kind === 'mastery' || n.isBlighted) return false
    if (n.kind === 'class_start' && skill !== classStart) return false
    return true
  }

  const isAscAllowed = (skill) => {
    const n = graph.nodes.get(skill)
    if (!n) return false
    if (skill === ascMeta.start) return true
    return n.ascendancyId === ascMeta.id || (ascMeta.fallbackId && n.ascendancyId === ascMeta.fallbackId)
  }

  // 解析升华 4 步核心大点
  const ascNotableNodes = (plan.ascendancy || []).map((name) =>
    resolveAscNode(graph, archetype.ascendancyEn, name, `${ctx}.ascendancy`)
  )
  if (ascNotableNodes.length < 2) {
    throw new Error(`[passive-planner] ${ctx} 升华大点不足 2 个`)
  }

  // 解析推荐项链涂油大点
  let anointNode = null
  if (plan.anoint) {
    anointNode = resolveMainNode(graph, plan.anoint, startNode.x, startNode.y, `${ctx}.anoint`)
    if (!anointNode.hasRecipe) {
      throw new Error(`[passive-planner] 涂油目标 "${plan.anoint}" 无官方 recipe_json（${ctx}）`)
    }
  }

  const result = new Map()
  const runningMain = new Set([classStart])

  for (let idx = 0; idx < stages.length; idx++) {
    const st = stages[idx]
    const stCtx = `${ctx}.${st.stageKey}`
    const stagePlan = plan.stages?.[st.stageKey] || {}
    const targetNames = stagePlan.targets || []
    const targetNodes = targetNames.map((t) => resolveMainNode(graph, t, startNode.x, startNode.y, stCtx))

    growTree(graph, runningMain, targetNodes.map((n) => n.skill), isMainAllowed, stCtx)

    // 珠宝孔数量：开荒 0-1、后期低配 2、巅峰毕业 3
    const jewelCap = stagePlan.jewels ?? (st.stageKey === 'starter' ? 1 : st.stageKey === 'endgame_budget' ? 2 : 3)
    attachNearbyJewels(graph, runningMain, isMainAllowed, jewelCap)

    assertConnected(graph, classStart, runningMain, isMainAllowed, stCtx)

    // 升华进度：开荒 2 个大点（4 升华点），后期低配 3 个大点（6 点），毕业 4 个大点（8 点）
    const ascTake =
      stagePlan.ascCount ??
      (st.stageKey === 'starter' || st.stageKey === 'leveling'
        ? Math.min(2, ascNotableNodes.length)
        : st.stageKey === 'endgame_budget'
          ? Math.min(3, ascNotableNodes.length)
          : ascNotableNodes.length)

    const ascSet = new Set([ascMeta.start])
    const pickedAsc = ascNotableNodes.slice(0, ascTake)
    growTree(graph, ascSet, pickedAsc.map((n) => n.skill), isAscAllowed, `${stCtx}.asc`)
    assertConnected(graph, ascMeta.start, ascSet, isAscAllowed, `${stCtx}.asc`)

    // 武器套装 I / II 专精分支（从当前主树分叉出 1-2 个大点，体现 PoE2 双武器天赋特色）
    const buildWeaponSet = (names) => {
      if (!names || !names.length) return []
      const branch = new Set(runningMain)
      const wsTargets = names.map((t) => resolveMainNode(graph, t, startNode.x, startNode.y, `${stCtx}.ws`).skill)
      growTree(graph, branch, wsTargets, isMainAllowed, `${stCtx}.ws`)
      return [...branch].filter((id) => !runningMain.has(id))
    }

    const ws1 = buildWeaponSet(stagePlan.weaponSet1 || (st.stageKey !== 'starter' ? plan.weaponSet1 : []))
    const ws2 = buildWeaponSet(stagePlan.weaponSet2 || (st.stageKey !== 'starter' ? plan.weaponSet2 : []))

    const passiveNodes = [...runningMain]
    const ascendancyNodes = [...ascSet]
    const keystones = passiveNodes
      .map((id) => graph.nodes.get(id))
      .filter((n) => n?.kind === 'keystone')
      .map((n) => n.nameEn)

    const coreNotables = targetNodes.filter((n) => n.kind === 'notable').map((n) => n.skill)

    result.set(st.stageKey, {
      passiveNodes,
      ascendancyNodes,
      ascendancyOrder: pickedAsc.map((n) => n.nameEn),
      keystones,
      passiveMeta: {
        classStart,
        ascStart: ascMeta.start,
        ascendancyId: ascMeta.id,
        anointSkill: anointNode?.skill ?? null,
        coreNotables,
        weaponSet1: ws1,
        weaponSet2: ws2,
        jewelNotes: plan.jewelNotes || []
      }
    })
  }

  return result
}
