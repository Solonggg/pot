/**
 * poe2db 技能宝石列表页解析。
 *
 * 目标页：https://poe2db.tw/{us|tw|cn}/Skill_Gems
 * 每个宝石一行：<tr data-filters="...">，行内含：
 *   - 两个同色锚点 <a class="gem_red|gem_green|gem_blue" href="/us/<slug>">
 *     第一个包 <img>（图标），第二个是显示名文本；
 *   - <div class="gem_tags small"> 标签列表。
 *
 * 从 us 页取：slug（href 末段，保留原始编码用于取详情）、id（解码后，作 gemId）、
 * 英文名、颜色、小图标 URL；再用 tw/cn 页按 slug 补繁中 / 简中显示名。
 *
 * author: wangjie
 */
import { stripText } from './html.mjs'

const COLOR_MAP = { gem_red: 'red', gem_green: 'green', gem_blue: 'blue' }

/**
 * 解析一张列表页，返回 raw-href → {name, color, icon} 映射。
 * color / icon 仅 us 页可靠，tw/cn 页取 name 即可。
 */
function parseOne(html) {
  const blocks = html.split(/<tr data-filters="/).slice(1)
  const map = new Map()
  for (const b of blocks) {
    // 三语页面 href 段分别为 /us/ /tw/ /cn/；slug 末段一致，用它作跨语言键。
    const href = b.match(/href="\/(?:us|tw|cn)\/([^"]+)"/)
    if (!href) continue
    const raw = href[1]
    // 显示名：带文本（非 <img>）的锚点。
    // 彩色宝石用 gem_red/green/blue，特殊宝石（随从 / meta / buff 等）用 gemitem，两者都收。
    const nameM = b.match(
      /<a class="(?:gem_red|gem_green|gem_blue|gemitem)[^"]*"[^>]*href="\/(?:us|tw|cn)\/[^"]+">([^<][^<]*?)<\/a>/
    )
    const name = nameM ? stripText(nameM[1]) : ''
    const colorM = b.match(/class="(gem_red|gem_green|gem_blue)"/)
    const color = colorM ? COLOR_MAP[colorM[1]] : undefined
    const iconM = b.match(/<img[^>]+src="([^"]+)"/)
    const icon = iconM ? iconM[1] : undefined
    if (!map.has(raw)) map.set(raw, { name, color, icon })
  }
  return map
}

/**
 * 合并三语列表页。
 * @param {{us:string, tw:string, cn:string}} pages 三语列表页 HTML
 * @returns {Array<{raw:string, id:string, nameEn:string, nameTw?:string, nameCn?:string, color?:string, icon?:string}>}
 */
export function parseGemList({ us, tw, cn }) {
  const usMap = parseOne(us)
  const twMap = parseOne(tw)
  const cnMap = parseOne(cn)

  const gems = []
  for (const [raw, u] of usMap) {
    const id = decodeURIComponent(raw)
    gems.push({
      raw,
      id,
      nameEn: u.name,
      nameTw: twMap.get(raw)?.name || undefined,
      nameCn: cnMap.get(raw)?.name || undefined,
      color: u.color,
      icon: u.icon
    })
  }
  gems.sort((a, b) => a.id.localeCompare(b.id))
  return gems
}
