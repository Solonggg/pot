/**
 * 官网 UI 控件套件素材清单（纯数据 + 纯函数）。
 *
 * 素材来源：pathofexile2.com skilltree 面板公开 CSS chunk 中出现的带签名
 * protected/image URL（见 doc/research/evidence/poe2-skilltree-ui/protected-urls.txt）。
 * 主机统一 https://web.poecdn.com（匿名可下载；`key=` 签名换版会失效，届时按
 * README「重扫方法」重新扫 CSS 取新 key）。
 *
 * 每条 = { name, url }：
 *   name 逻辑名（渲染层 CSS / manifest 引用键，不可擅改）；
 *   url  相对路径（含 ?v=&key= 查询串），下载时前缀 HOST。
 *
 * author: wangjie
 */

/** 素材 CDN 主机（签名 URL 匿名可取）。 */
export const HOST = 'https://web.poecdn.com'

/** UI 套件固定素材清单。 */
export const UI_ASSETS = [
  // —— 通用按钮三态（poe2/common/buttons）——
  {
    name: 'general-button',
    url: '/protected/image/poe2/common/buttons/general-button.webp?v=1728427760173&key=uOntD5oyv5_p_vXe98N-bg'
  },
  {
    name: 'general-button-hover',
    url: '/protected/image/poe2/common/buttons/general-button-hover.webp?v=1728427760173&key=AGyUQpD93AQmDYpWcpza_A'
  },
  {
    name: 'general-button-active',
    url: '/protected/image/poe2/common/buttons/general-button-active.webp?v=1728427760173&key=iZagMxBtZ4nvtmtPFJ-3WA'
  },
  // —— 下拉 / 搜索皮肤（skilltree dropdown）——
  {
    name: 'select-bg',
    url: '/protected/image/armoury/skilltree/dropdown/select-bg.webp?v=1778038783327&key=hXzjYfNqgJiWQWfYx-bTZQ'
  },
  // —— 选项高亮花饰（poe2/common）——
  {
    name: 'select-box-selected',
    url: '/protected/image/poe2/common/select-box-selected.webp?v=1778040002563&key=QuK4FatNf4Vz_rXMZOg32A'
  },
  {
    name: 'select-box-trim',
    url: '/protected/image/poe2/common/select-box-trim.webp?v=1752716264301&key=hXEcO_uzAHWnJhbV2exrkw'
  },
  // —— 输入框皮肤（poe2/common）——
  {
    name: 'input-bg',
    url: '/protected/image/poe2/common/input-bg.webp?v=1752465845364&key=Uyz7xRJcTWJy4EJfOPEJsA'
  },
  {
    name: 'input-bg-focus',
    url: '/protected/image/poe2/common/input-bg-focus.webp?v=1752465845364&key=qIEXTH6IRwtX_YkYGH4lgQ'
  },
  // —— 面板装饰（armoury/skilltree）——
  {
    name: 'panel-top',
    url: '/protected/image/armoury/skilltree/panel-top.webp?v=1778038783327&key=YRt7gXJisIgJVtd0kzaPTA'
  },
  {
    name: 'panel-bottom',
    url: '/protected/image/armoury/skilltree/panel-bottom.webp?v=1778038783327&key=o3RC15i1pCJYglPynlgPIA'
  },
  {
    name: 'ascendancy-panel',
    url: '/protected/image/armoury/skilltree/ascendancy-panel.webp?v=1778038783327&key=q1oVNHBDDtf3Fww2ToNzwg'
  },
  {
    name: 'controls-background-bottom-2x',
    url: '/protected/image/armoury/skilltree/controls-background-bottom-2x.webp?v=1728017880099&key=Eg0QfIJzuoSMASCftlRvRA'
  },
  {
    name: 'controls-decoration-top-2x',
    url: '/protected/image/armoury/skilltree/controls-decoration-top-2x.webp?v=1728017880099&key=HCOuERt9qH_OF1Y4h26mGw'
  },
  {
    name: 'controls-decoration-bottom-2x',
    url: '/protected/image/armoury/skilltree/controls-decoration-bottom-2x.webp?v=1727151245702&key=wICoPs54JJCXNz6F0WwUhw'
  },
  {
    name: 'title-bar',
    url: '/protected/image/armoury/skilltree/title-bar.webp?v=1727151245702&key=Pr3KHdRMCINL0EFFkBtBsQ'
  },
  // —— 节点 tooltip 三段头牌（skill/popup，六类型 × left/middle/right）——
  { name: 'tip-keystone-left', url: '/protected/image/skill/popup/poe2-header-double-keystone-left.png?v=1776741204881&key=TvHUPUgIIqg2pewOCA0oNA' },
  { name: 'tip-keystone-middle', url: '/protected/image/skill/popup/poe2-header-double-keystone-middle.png?v=1776741204881&key=dDpq39JD3Bd6QTizGZpBfA' },
  { name: 'tip-keystone-right', url: '/protected/image/skill/popup/poe2-header-double-keystone-right.png?v=1776741204881&key=DyjgJ6CTILDCu2mOs9jMfA' },
  { name: 'tip-notable-left', url: '/protected/image/skill/popup/poe2-header-double-notable-left.png?v=1779400427029&key=EeSZOG33YmRk_GnaMPK58g' },
  { name: 'tip-notable-middle', url: '/protected/image/skill/popup/poe2-header-double-notable-middle.png?v=1779400427029&key=tUk_6ko9QxVcd84kiASBRQ' },
  { name: 'tip-notable-right', url: '/protected/image/skill/popup/poe2-header-double-notable-right.png?v=1779400427029&key=Nm2xlY5fHRR7WxjOWgmDYQ' },
  { name: 'tip-normal-left', url: '/protected/image/skill/popup/poe2-header-normal-left.png?v=1776818492493&key=_9Oq7nczxfCebP2y8gkaFQ' },
  { name: 'tip-normal-middle', url: '/protected/image/skill/popup/poe2-header-normal-middle.png?v=1776818492493&key=ublp880riWzlsbn2kj5vEw' },
  { name: 'tip-normal-right', url: '/protected/image/skill/popup/poe2-header-normal-right.png?v=1776818492493&key=U8QtJNTTrB0TSruMBzYCmA' },
  { name: 'tip-jewel-left', url: '/protected/image/skill/popup/header-double-jewel-left.png?v=1709582916256&key=OoRHGFZ7_00ROnWCeQmcBQ' },
  { name: 'tip-jewel-middle', url: '/protected/image/skill/popup/header-double-jewel-middle.png?v=1709582916256&key=kFRrt6K1Cexz3q1r_XXXGQ' },
  { name: 'tip-jewel-right', url: '/protected/image/skill/popup/header-double-jewel-right.png?v=1709582916256&key=LsfCnJlxXwSMeC-idUWXQg' },
  { name: 'tip-ascendancy-left', url: '/protected/image/skill/popup/header-double-ascendancy-left.png?v=1709582916256&key=L4eLw_IZNqTiGOXxpjpGkQ' },
  { name: 'tip-ascendancy-middle', url: '/protected/image/skill/popup/header-double-ascendancy-middle.png?v=1709582916256&key=-_h-9bbRmyEzxT8mcgBf6w' },
  { name: 'tip-ascendancy-right', url: '/protected/image/skill/popup/header-double-ascendancy-right.png?v=1709582916256&key=TRMGuaepl_BS8VrZ8ROEGA' },
  { name: 'tip-oracle-left', url: '/protected/image/skill/popup/poe2-header-double-oracle-left.png?v=1776741204881&key=eNWM-jO0kG4_FL-g1DrFog' },
  { name: 'tip-oracle-middle', url: '/protected/image/skill/popup/poe2-header-double-oracle-middle.png?v=1776741204881&key=T4ql7C6qR96tp7E5FfYj8Q' },
  { name: 'tip-oracle-right', url: '/protected/image/skill/popup/poe2-header-double-oracle-right.png?v=1776741204881&key=8RCegYHr7MGCCqZSJz-sxw' }
]

/**
 * 相对 URL → 落盘裸文件名（basename，去查询串）。
 * 例：'/protected/image/poe2/common/buttons/general-button.webp?v=1&key=x'
 *   → 'general-button.webp'
 * @param {string} url
 * @returns {string}
 */
export function landingName(url) {
  const noQuery = url.split('?')[0]
  const segs = noQuery.split('/')
  return segs[segs.length - 1]
}
