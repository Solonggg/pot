/**
 * PoB2 / pobb.in 分享码解码与 XML 解析器（零第三方依赖，纯函数可同时运行于 main/renderer/vitest）
 * 规范：PoB2 分享码 = URL-safe Base64（'-'→'+'，'_'→'/'）→ Zlib deflate 压缩的 <PathOfBuilding> XML。
 * author: wangjie
 */
import type { PersonalBuildEntry } from './types'

/** 将 URL-safe Base64 文本归一化为标准 Base64 并转为 Uint8Array */
export function decodePobBase64Payload(rawCode: string): Uint8Array {
  const cleaned = rawCode.trim().replace(/\s+/g, '')
  if (!cleaned) throw new Error('空的 PoB2 分享码')
  const std = cleaned.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (std.length % 4)) % 4
  const padded = std + '='.repeat(padLen)
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(padded, 'base64'))
  }
  const bin = atob(padded)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 识别是否为 pobb.in 链接，若是则返回其 raw code 下载地址 */
export function resolvePobbinRawUrl(input: string): string | null {
  const trimmed = input.trim()
  const m = trimmed.match(/^https?:\/\/(?:www\.)?pobb\.in\/([A-Za-z0-9_-]{4,32})(?:\/.*)?$/i)
  if (!m) return null
  return `https://pobb.in/${m[1]}/raw`
}

function unescapeXml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

function parseAttrs(attrText: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(attrText)) !== null) {
    out[m[1]] = unescapeXml(m[2])
  }
  return out
}

export interface ParsedPobXml {
  className: string
  ascendancy: string
  level: number
  notes: string
  skillGroups: Array<{
    label: string
    enabled: boolean
    gems: Array<{ name: string; enabled: boolean; isSupport: boolean }>
  }>
  uniques: Array<{ slot: string; name: string; baseType?: string }>
  passiveNodeIds: string[]
}

/** 解析 <PathOfBuilding> XML 提取职业/升华/等级/技能组/暗金/天赋节点 */
export function parsePobXml(xml: string): ParsedPobXml {
  if (!xml || !/<PathOfBuilding\b/i.test(xml)) {
    throw new Error('不是有效的 Path of Building 2 XML 结构')
  }

  // 1. <Build className="..." ascendClassName="..." level="..."/>
  const buildTag = xml.match(/<Build\b([^>]*)\/?>/i)
  const buildAttrs = buildTag ? parseAttrs(buildTag[1]) : {}
  const className = buildAttrs.className || 'Unknown'
  const ascendancy = buildAttrs.ascendClassName && buildAttrs.ascendClassName !== 'None' ? buildAttrs.ascendClassName : className
  const level = Math.max(1, Number(buildAttrs.level) || 90)

  // 2. <Notes>...</Notes>
  const notesMatch = xml.match(/<Notes>([\s\S]*?)<\/Notes>/i)
  const notes = notesMatch ? unescapeXml(notesMatch[1]).trim() : ''

  // 3. <Skills> → <Skill ...><Gem nameSpec="..." .../></Skill>
  const skillGroups: ParsedPobXml['skillGroups'] = []
  const skillBlockRe = /<Skill\b([^>]*)>([\s\S]*?)<\/Skill>/gi
  let sm: RegExpExecArray | null
  while ((sm = skillBlockRe.exec(xml)) !== null) {
    const sAttrs = parseAttrs(sm[1])
    const enabled = sAttrs.enabled !== 'false'
    const label = sAttrs.label || sAttrs.slot || ''
    const gems: ParsedPobXml['skillGroups'][number]['gems'] = []
    const gemRe = /<Gem\b([^>]*)\/?>/gi
    let gm: RegExpExecArray | null
    while ((gm = gemRe.exec(sm[2])) !== null) {
      const gAttrs = parseAttrs(gm[1])
      const name = (gAttrs.nameSpec || gAttrs.skillId || '').trim()
      if (!name) continue
      const gemEnabled = gAttrs.enabled !== 'false'
      const skillId = (gAttrs.skillId || '').toLowerCase()
      const isSupport = skillId.includes('support') || /\bsupport\b/i.test(name)
      gems.push({ name: name.replace(/\s+Support$/i, '').trim(), enabled: gemEnabled, isSupport })
    }
    if (gems.length > 0) {
      skillGroups.push({ label: label || gems[0].name, enabled, gems })
    }
  }

  // 4. <Items> → <Item id="...">Rarity: UNIQUE\nName\nBaseType\n...</Item> + <Slot name="..." itemId="..."/>
  const itemById = new Map<string, { name: string; baseType?: string }>()
  const itemRe = /<Item\b([^>]*)>([\s\S]*?)<\/Item>/gi
  let im: RegExpExecArray | null
  while ((im = itemRe.exec(xml)) !== null) {
    const iAttrs = parseAttrs(im[1])
    const id = iAttrs.id
    if (!id) continue
    const lines = unescapeXml(im[2])
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    const rarityLine = lines.find((l) => /^Rarity:/i.test(l))
    if (!rarityLine || !/UNIQUE/i.test(rarityLine)) continue
    const rIdx = lines.indexOf(rarityLine)
    const name = lines[rIdx + 1]
    const baseType = lines[rIdx + 2]
    if (name && !name.includes(':')) {
      itemById.set(id, { name, baseType: baseType && !baseType.includes(':') ? baseType : undefined })
    }
  }

  const slotByItemId = new Map<string, string>()
  const slotRe = /<Slot\b([^>]*)\/?>/gi
  let slm: RegExpExecArray | null
  while ((slm = slotRe.exec(xml)) !== null) {
    const a = parseAttrs(slm[1])
    if (a.itemId && a.name && a.itemId !== '0') slotByItemId.set(a.itemId, a.name)
  }

  const uniques: ParsedPobXml['uniques'] = []
  const seenUnique = new Set<string>()
  for (const [id, info] of itemById) {
    const slot = slotByItemId.get(id) || 'Gear'
    const key = `${slot}:${info.name.toLowerCase()}`
    if (seenUnique.has(key)) continue
    seenUnique.add(key)
    uniques.push({ slot, name: info.name, baseType: info.baseType })
  }

  // 5. <Tree><Spec nodes="123,456,..."/>
  const passiveNodeIds: string[] = []
  const specMatch = xml.match(/<Spec\b([^>]*)\/?>/i)
  if (specMatch) {
    const spAttrs = parseAttrs(specMatch[1])
    if (spAttrs.nodes) {
      for (const n of spAttrs.nodes.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean)) {
        if (/^\d+$/.test(n)) passiveNodeIds.push(n)
      }
    }
  }

  return { className, ascendancy, level, notes, skillGroups, uniques, passiveNodeIds }
}

export interface PobNameMatcher {
  gemIdByNameLower(nameLower: string): { id: number; gemKind: string } | null
  uniqueIdByNameLower(nameLower: string): number | null
}

/** 将解析后的 PoB2 XML 转为个人库条目，并用 game.db 名称索引绑定 gem/unique itemId */
export function pobXmlToPersonalBuild(
  parsed: ParsedPobXml,
  matcher: PobNameMatcher,
  opts: { id?: string; name?: string; source: 'pob2' | 'pobbin'; sourceRef?: string; rawPobCode?: string }
): { entry: PersonalBuildEntry; warnings: string[] } {
  const warnings: string[] = []

  const skillGroups = parsed.skillGroups.map((sg) => {
    const resolved = sg.gems.map((g) => {
      const m = matcher.gemIdByNameLower(g.name.toLowerCase())
      const isSup = m ? m.gemKind === 'support' || m.gemKind === 'lineage' : g.isSupport
      return { name: g.name, itemId: m?.id ?? null, isSupport: isSup }
    })
    const active = resolved.find((g) => !g.isSupport) ?? resolved[0]
    const supports = resolved.filter((g) => g !== active).map((g) => ({ name: g.name, itemId: g.itemId }))
    return {
      label: sg.label,
      enabled: sg.enabled,
      activeName: active?.name ?? sg.label,
      activeItemId: active?.itemId ?? null,
      supports
    }
  })

  const uniqueNames = parsed.uniques.map((u) => {
    const itemId = matcher.uniqueIdByNameLower(u.name.toLowerCase())
    if (itemId == null) warnings.push(`未在本地词库匹配到暗金：${u.name}`)
    return { slot: u.slot, name: u.name, baseType: u.baseType, itemId }
  })

  const mainSkillName = skillGroups.find((g) => g.enabled)?.activeName || skillGroups[0]?.activeName || ''
  const defaultTitle = [parsed.ascendancy, mainSkillName].filter(Boolean).join(' · ') || 'Imported PoB2 Build'

  const entry: PersonalBuildEntry = {
    id: opts.id || `personal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: opts.source,
    sourceRef: opts.sourceRef,
    name: opts.name?.trim() || defaultTitle,
    className: parsed.className,
    ascendancy: parsed.ascendancy,
    level: parsed.level,
    notes: parsed.notes,
    skillGroups,
    uniqueNames,
    passiveNodeIds: parsed.passiveNodeIds,
    rawPobCode: opts.rawPobCode,
    importedAt: new Date().toISOString()
  }

  return { entry, warnings }
}
