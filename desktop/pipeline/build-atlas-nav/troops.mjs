/** PoE2DB Conquerors of Wraeclast #Troops → 离线兵种资料。 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'cheerio'
import { fetchBinary, fetchText, pool } from '../build-fx-skills/http.mjs'

const PORTRAIT = /^https:\/\/cdn\.poe2db\.tw\/image\/Art\/2DArt\/UIImages\/InGame\/Conquerors\/Portraits\/([\w-]+)\/([\w-]+)\.webp$/

export function parseTroops(html) {
  const $ = load(html)
  return $('#Troops .col').toArray().map((el, row) => {
    const card = $(el)
    const url = card.find('img[src*="/Portraits/"]').attr('src') ?? ''
    const path = PORTRAIT.exec(url)
    const name = card.find('span[href]').first().text().trim()
    if (!path || !name) throw new Error(`PoE2DB 兵种 #${row} 名称或头像无效`)
    const props = card.find('.property')
    const tags = props.first().text().trim().replace(/\s+/g, ' ')
    const faction = props.eq(1).find('span').text().trim()
    const resistances = props.first().find('[data-bs-title]').toArray().map((img) => $(img).attr('data-bs-title').trim())
    card.find('br').replaceWith('\n')
    const traits = card.find('.explicitMod').toArray()
      .map((item) => $(item).text().trim().replace(/\s*\n\s*/g, '\n')).filter(Boolean)
    const labels = props.slice(2, 5).toArray().map((p) => $(p).text().split(':')[0]).join('/')
    const stats = props.slice(2, 5).toArray().map((p) => Number($(p).find('span').text()))
    if (!tags || !faction || !['Power/Life/Damage', '战力/生命/伤害', '戰力/生命/傷害'].includes(labels) ||
        !stats.every((v) => Number.isInteger(v) && v > 0)) {
      throw new Error(`PoE2DB 兵种 #${row} 属性无效`)
    }
    const cost = (label) => {
      const line = props.filter((_, p) => $(p).text().startsWith(label + ' Cost:'))
      if (!line.length) return null
      const match = /^(\d+) Gold$/.exec(line.find('span').text())
      if (!match) throw new Error(`PoE2DB 兵种 #${row} 费用无效`)
      return Number(match[1])
    }
    const [power, life, damage] = stats
    return {
      url,
      portrait: `hover-art/troop-${path[1]}-${path[2]}.webp`.toLowerCase(),
      stats: { power, life, damage, atlasCost: cost('Atlas'), bastionCost: cost('Bastion') },
      text: { name, faction, tags, resistances, traits }
    }
  })
}

export async function loadTroopDetails(troops, recruits, assets) {
  const [cn, tw, en] = await pool(['cn', 'tw', 'us'], async (lang) => {
    const { text } = await fetchText(`https://poe2db.tw/${lang}/Conquerors_of_Wraeclast`)
    const cards = parseTroops(text)
    if (!cards.length || cards.length !== troops.length) throw new Error(`PoE2DB ${lang} 兵种行数与客户端不一致`)
    return cards
  })
  const costs = new Map(recruits.map((r) => [r.troop_row, r.cost]))
  const portraits = new Map()
  const details = new Map()
  for (const t of troops) {
    const i = t.row_idx
    const card = en[i]
    // 同名不同品级不可按名称 JOIN。交叉验证行序、名称、战力、招募费及三语卡片。
    if (!card || card.text.name !== t.name_en || tw[i].text.name !== t.name_tw ||
        card.stats.power !== t.power || card.stats.atlasCost !== (costs.get(i) ?? null) ||
        [tw[i], cn[i]].some((c) => c.url !== card.url || JSON.stringify(c.stats) !== JSON.stringify(card.stats))) {
      throw new Error(`PoE2DB 与客户端兵种不一致 #${i} ${t.id}`)
    }
    const { portrait, url, stats: { life, damage, bastionCost } } = card
    if (portraits.has(portrait) && portraits.get(portrait) !== url) throw new Error(`头像重名 ${portrait}`)
    portraits.set(portrait, url)
    details.set(i, { portrait, life, damage, bastionCost, text: { cn: cn[i].text, tw: tw[i].text, en: card.text } })
  }
  mkdirSync(join(assets, 'hover-art'), { recursive: true })
  await pool([...portraits], async ([path, url]) => {
    const { buffer } = await fetchBinary(url)
    if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP' ||
        buffer.readUInt32LE(4) + 8 !== buffer.length) throw new Error(`兵种头像格式错误 ${url}`)
    writeFileSync(join(assets, path), buffer)
  })
  console.log(`PoE2DB 兵种资料 ${details.size} 条，头像 ${portraits.size} 张`)
  return details
}
