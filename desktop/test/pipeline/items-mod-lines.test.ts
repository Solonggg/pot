/**
 * 物品卡词缀行解析单测（片段取自 2026-09-22 poe2db 真实页面）：
 * 一个词缀块内多条词缀以 <br> 分隔，须拆成多行；<span class="secondary"> 内部属性名须丢弃，
 * 整行只有内部属性名的物品走详情补抓，补抓结果同样不含内部属性名。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { pool } from '../../pipeline/lib/pool.mjs'
import { buildItemDetails, parseItemPage } from '../../pipeline/lib/items.mjs'

type Seg = { t: string; hl?: 1; u?: 1 }
type Line = { k: string; s?: Seg[] }

const page = (card: string): string => `<h5 class="card-header">物品 /1</h5>${card}<div class="tab-pane fade"></div>`
const card = (slug: string, name: string, body: string): string =>
  `<div class="d-flex border-top rounded"><div class="flex-shrink-0"><a class="whiteitem X" href="${slug}"><img src="https://cdn/${slug}.webp" /></a></div>` +
  `<div class="flex-grow-1 ms-2"><a class="whiteitem X" href="${slug}">${name}</a><div>${body}</div></div></div>`
const lines = (html: string, slug: string): Line[] =>
  (parseItemPage(html) as Map<string, { lines: Line[] }>).get(slug)!.lines
const text = (l: Line): string => (l.s ?? []).map((x) => x.t).join('')

const PENUMBRA_CN = card(
  'Penumbra_Amulet',
  '半影项链',
  `<div class="implicitMod">允许的前缀 <span class='mod-value'>+2</span><br>允许的后缀 <span class='mod-value'>-2</span></div>`
)
const CINDERBARK_US = card(
  'Cinderbark_Talisman',
  'Cinderbark Talisman',
  `<div class="implicitMod"><span class='mod-value'>(50<span class="ndash">—</span>80)</span>% increased ` +
    `<a data-keyword="Flammability" href="Flammability" class="KeywordPopups">Flammability</a> Magnitude<br>` +
    `<span class="secondary">local weapon implicit hidden % base damage is fire [30]</span></div>`
)
const DIAMOND_CARD = (name: string): string =>
  card('Time-Lost_Diamond', name, `<div class="implicitMod"><span class="secondary">local jewel effect base radius [1000]</span></div>`)
const DIAMOND_DETAIL_CN = `<div class="newItemPopup NormalPopup item-popup--poe2 ">
  <div class="itemHeader singleLine"><div class="itemName typeLine"><span class="lc">失落的宝钻</span></div></div>
  <div class="content"><div class="Stats">
    <div class="property">珠宝</div><div class="separator"></div><div class="implicitMod"><span class="secondary">local jewel effect base radius [1000]</span></div>
  </div>
  <div class="separator"></div>
  <div class="default fst-italic">
    放置到一个天赋树的珠宝插槽中以产生效果。右键点击以移出插槽。
  </div></div></div>
<div class="itemboximage"></div>`

describe('物品卡词缀行', () => {
  it('同一块内 <br> 分隔的两条固有词缀拆成两行', () => {
    expect(lines(page(PENUMBRA_CN), 'Penumbra_Amulet')).toEqual([
      { k: 'implicit', s: [{ t: '允许的前缀 ' }, { t: '+2', hl: 1 }] },
      { k: 'implicit', s: [{ t: '允许的后缀 ' }, { t: '-2', hl: 1 }] }
    ])
  })

  it('丢弃 <br> 后的内部属性名，保留正常词缀', () => {
    const ls = lines(page(CINDERBARK_US), 'Cinderbark_Talisman')
    expect(ls.map(text)).toEqual(['(50–80)% increased Flammability Magnitude'])
  })

  it('整块只有内部属性名时不产出词缀行', () => {
    expect(lines(page(DIAMOND_CARD('失落的宝钻')), 'Time-Lost_Diamond')).toEqual([])
  })

  it('详情补抓结果不含内部属性名', async () => {
    const fetchText = async (url: string): Promise<{ text: string; cached: boolean }> => {
      if (url.endsWith('/Jewels')) return { text: page(DIAMOND_CARD(url.includes('/us/') ? 'Time-Lost Diamond' : '失落的宝钻')), cached: false }
      if (url.endsWith('/Time-Lost_Diamond')) return { text: DIAMOND_DETAIL_CN, cached: false }
      return { text: '', cached: false }
    }
    const res = await buildItemDetails({ fetchText, pool })
    const it = res.items['Time-Lost_Diamond'] as { en: { lines: Line[] }; cn: { lines: Line[] } }
    expect(it.cn.lines).toEqual([{ k: 'hint', s: [{ t: '放置到一个天赋树的珠宝插槽中以产生效果。右键点击以移出插槽。' }] }])
    expect(JSON.stringify(it)).not.toContain('radius')
  })
})
