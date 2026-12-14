/**
 * 词库数据源抓取（官方 trade2 五端点，EN + zh-TW）——纯网络层，无 node:sqlite / fs 依赖，
 * 供构建管线（node）与运行时应用内同步（Electron 主进程，datasync modifier 域）共用同一实现。
 *
 * 端点：EN https://www.pathofexile.com/api/trade2/data/{ep}
 *       TW https://pathofexile.tw/api/trade2/data/{ep}
 *       ep ∈ stats/items/filters/static/leagues（leagues 仅取 EN 侧）。
 * 返回 raw：{ en_stats, tw_stats, en_items, tw_items, en_filters, tw_filters, en_static, tw_static, en_leagues }
 * 任一端点多次重试后仍失败 → 抛错（调用方整域中止，不落盘）。
 * author: wangjie
 */

export const UA = 'pot/0.1'
export const EN_BASE = 'https://www.pathofexile.com/api/trade2/data'
export const TW_BASE = 'https://pathofexile.tw/api/trade2/data'
export const ENDPOINTS = ['stats', 'items', 'filters', 'static', 'leagues']

/** 单端点抓取（含指数退避重试）；失败抛错。fetchImpl 可注入（测试免真网络）。 */
async function fetchJson(url, { fetchImpl = fetch, ua = UA, retries = 3 } = {}) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': ua } })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
      return await res.json()
    } catch (err) {
      if (attempt === retries) throw err
      await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
}

/**
 * 抓取五端点 EN + TW 原始 JSON。
 * @param {{ fetchImpl?: typeof fetch, ua?: string, onEndpoint?: (info:{ ep:string, lang:'en'|'tw', done:number, total:number }) => void }} [opts]
 * @returns {Promise<Record<string, any>>} raw 数据（键 en_<ep> / tw_<ep>）
 */
export async function fetchModifierEndpoints(opts = {}) {
  const { fetchImpl = fetch, ua = UA, onEndpoint } = opts
  const raw = {}
  // 进度粒度：每个 (ep, lang) 端点一格；leagues 仅 EN，故 total = 5*2 - 1 = 9
  const total = ENDPOINTS.length * 2 - 1
  let done = 0
  for (const ep of ENDPOINTS) {
    raw[`en_${ep}`] = await fetchJson(`${EN_BASE}/${ep}`, { fetchImpl, ua })
    done++
    onEndpoint?.({ ep, lang: 'en', done, total })
    if (ep !== 'leagues') {
      raw[`tw_${ep}`] = await fetchJson(`${TW_BASE}/${ep}`, { fetchImpl, ua })
      done++
      onEndpoint?.({ ep, lang: 'tw', done, total })
    }
  }
  return raw
}

/**
 * 官方 trade2 联盟列表排序：当前挑战赛季（SC → HC）→ Standard → Hardcore（同档保持原序）。
 * 防止上游返回顺序变动时把永久联盟排到最新赛季前面。
 * @template {{ id: string }} T
 * @param {T[]} leagues
 * @returns {T[]}
 */
export function sortOfficialLeagues(leagues) {
  const rank = (id) => {
    if (id === 'Standard') return 2
    if (id === 'Hardcore') return 3
    return id.startsWith('HC ') ? 1 : 0
  }
  return leagues
    .map((league, idx) => ({ league, idx }))
    .sort((a, b) => rank(a.league.id) - rank(b.league.id) || a.idx - b.idx)
    .map((x) => x.league)
}

/**
 * 仅抓联盟端点（EN 侧，datasync leagues 域用）——词库整域重建太重，联盟表随赛季轮换需单独刷新。
 * @param {{ fetchImpl?: typeof fetch, ua?: string }} [opts]
 * @returns {Promise<{ id: string, realm: string, text: string }[]>} 按「当前赛季 SC → HC → Standard → Hardcore」排序
 */
export async function fetchLeagues(opts = {}) {
  const { fetchImpl = fetch, ua = UA } = opts
  const raw = await fetchJson(`${EN_BASE}/leagues`, { fetchImpl, ua })
  return sortOfficialLeagues((raw?.result ?? []).map((l) => ({ id: l.id, realm: l.realm, text: l.text })))
}
