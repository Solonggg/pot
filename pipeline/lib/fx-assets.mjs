/**
 * 素材 URL → "<分类>/<文件名>" 映射（纯逻辑，无 fs / 网络）——供构建管线与运行时 gamedetails 域共用。
 * 文件名 = CDN URL path 的 basename 全小写；同分类内不同 URL 撞同名 → <url sha1 前 8 位>_<basename>。
 * 契约与应用侧素材文件名一致（pot-icon://r/<分类>/<文件名>）。
 * author: wangjie
 */
import { createHash } from 'node:crypto'

export const CAT_ICON = 'skill-icons'
export const CAT_HOVER = 'hover-art'

/**
 * 计算 icon / hover 两类 URL 集合到相对路径的映射。
 * @param {Iterable<string>} iconUrls
 * @param {Iterable<string>} hoverUrls
 * @returns {Map<string,string>} url → "<分类>/<文件名>"
 */
export function mapAssetUrls(iconUrls, hoverUrls) {
  const urlToRel = new Map()
  const mapCategory = (urls, cat) => {
    const byBasename = new Map()
    for (const u of urls) {
      const bn = u.split('/').pop().toLowerCase()
      if (!byBasename.has(bn)) byBasename.set(bn, [])
      byBasename.get(bn).push(u)
    }
    for (const [bn, us] of byBasename) {
      if (us.length === 1) {
        urlToRel.set(us[0], `${cat}/${bn}`)
      } else {
        for (const u of us) {
          const h = createHash('sha1').update(u).digest('hex').slice(0, 8)
          urlToRel.set(u, `${cat}/${h}_${bn}`)
        }
      }
    }
  }
  mapCategory(iconUrls, CAT_ICON)
  mapCategory(hoverUrls, CAT_HOVER)
  return urlToRel
}
