/** 探险日志小地图。图集、图标表和客户端事件必须配套生成。 */
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import { decodeUtf16, encodeUtf16Bom } from '../fx/transforms'
import { appendRow, copyRow, parseDat, readCellString, rewriteCells } from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'
import { patchBc7AtlasCell } from '../qol/dds-bc7'
import { MINIMAP_ATLAS_CELL, MINIMAP_ATLAS_COLS } from '../qol/minimap-atlas'
import { MINIMAP_ICONS_PATH, TARGET_DISPLAY_DISTANCE } from '../qol/minimap-icons'
import {
  REMNANT_MARKERS as markers, REMNANT_RADIUS, renderRemnantMarker, type MarkerTier, type RemnantMarker
} from '@shared/expedition-marker'

export const REMNANT_OT = 'metadata/miscellaneousobjects/expedition2/expedition2encounter.ot'
export const HIGHLIGHT_OT = 'metadata/miscellaneousobjects/expedition/expeditionremnanthighlightable.ot'
export const EXPLOSIVE_OT = 'metadata/miscellaneousobjects/expedition/expeditionexplosive.ot'
const ACTIVE_ID = 'Expedition2RemnantActive'

export function localizedMinimapPath(lang: string): string {
  const name = lang.trim().toLowerCase()
  return name && name !== 'english' ? `data/balance/${name}/minimapicons.datc64` : MINIMAP_ICONS_PATH
}

function markerId({ tier, covered, selected }: RemnantMarker): string {
  return `PotRemnant${tier}${covered ? 'Bomb' : 'Diamond'}${selected ? 'Full' : 'Open'}`
}

function extendTable(buf: Buffer, count: number, schema?: DatSchemaFile | null): Buffer {
  let t = parseDat(buf)
  if (schema) assertDatTableCanary('MinimapIcons', t, schema)
  if (t.rowLen !== 42 || t.rowCount !== count) throw new Error('图标表行数或格式不匹配')
  const offset = (name: string, fallback: number) => schemaColOffset('MinimapIcons', name, fallback, schema)
  const col = { name: 'Id', offset: offset('Id', 0) }
  let source = -1
  for (let i = 0; i < count; i++) {
    const id = readCellString(t, i, col)
    if (id === ACTIVE_ID) source = i
    if (id.startsWith('PotRemnant')) throw new Error('图标表已有符文石标记，请使用原始基线')
  }
  if (source < 0) throw new Error('未找到符文石图标')
  const row = copyRow(t, source)
  row.writeInt32LE(REMNANT_RADIUS, offset('MinimapIconRadius', 8))
  row.writeInt32LE(REMNANT_RADIUS, offset('LargemapIconRadius', 12))
  row[offset('LimitVisibility', 16)] = 0
  row[offset('ShowAtEdge', 17)] = 1
  row.writeUInt32LE(TARGET_DISPLAY_DISTANCE, offset('DisplayDistance', 18))
  for (const _ of markers) t = parseDat(appendRow(t, row))
  return rewriteCells(t, markers.map((m, i) => ({ row: count + i, col, newValue: markerId(m) })))
}

function ifState(condition: string, yes: string, no: string): string {
  return `IfState( ${condition}, (){ ${yes} }, (){ ${no} } );`
}

function tierSwitch(covered: boolean, selected: boolean): string {
  const set = (tier: MarkerTier) => `SetMinimapIcon( ${markerId({ tier, covered, selected })} );`
  return ifState('sockets, >= 9', set('Red'), ifState('sockets, >= 6', set('Gold'), set('Blue')))
}

function selectionSwitch(selected: boolean): string {
  return ifState('pot_covered, 1', tierSwitch(true, selected), tierSwitch(false, selected))
}

/** 锚点不唯一时整套回退，避免给版本已变化的脚本注入半套状态。 */
function insertAfter(text: string, pattern: RegExp, addition: string): string {
  const anchors = text.match(pattern)
  if (anchors?.length !== 1) throw new Error(`符文石脚本锚点不匹配 ${pattern.source}`)
  return text.replace(pattern, match => match + addition)
}

/** 撤回顺序与放置相反，每枚只记自己首次覆盖的石碑。预览范围由游戏判断。 */
function patchExplosive(buf: Buffer): Buffer {
  const text = decodeUtf16(buf)
  const start = text.search(/^client\s*\{/m)
  const client = text.slice(start)
  if (start < 0 || !text.includes('icon = "ExpeditionDynamite"') || /\bBaseEvents\s*\{/.test(client)) {
    throw new Error('探险炸药脚本已变化')
  }
  const events = [
    '', '\tBaseEvents', '\t{', '\t\ton_construction_complete =', '\t\t{',
    '\t\t\tForEachInRangeInVariableGroup( 80, globals.pot_remnants, ( stone )',
    '\t\t\t{',
    '\t\t\t\tIf( And( stone.GetState( pot_preview ) == 1, stone.GetState( pot_covered ) == 0 ), ()',
    '\t\t\t\t{',
    '\t\t\t\t\tthis.pot_added += stone;',
    '\t\t\t\t\tstone.SetStateTo( pot_covered, 1 );',
    '\t\t\t\t} );',
    '\t\t\t} );',
    '\t\t}', '\t\ton_delete =', '\t\t{',
    '\t\t\tIfInRangeOf( GetLocalPlayer(), 120, ()',
    '\t\t\t{',
    '\t\t\t\tthis.pot_added.Do( ( stone ){ stone.SetStateTo( pot_covered, 0 ); } );',
    '\t\t\t} );',
    '\t\t}', '\t}'
  ].join('\r\n')
  return encodeUtf16Bom(text.slice(0, start) + insertAfter(client, /^client\s*\{/gm, events))
}

function patchEvents(highlight: Buffer, encounter: Buffer, areas: Buffer) {
  let parent = decodeUtf16(highlight)
  const original = decodeUtf16(encounter)
  const start = original.search(/^client\s*\{/m)
  if (start < 0 || !original.includes('ExpeditionRemnantHighlightable"') ||
      !original.includes('sockets;') || !original.includes('SetMinimapIcon( Expedition2RemnantDeactivated )') ||
      !parent.includes('define_state = "in_range"') || parent.includes('PotRemnantIcon')) {
    throw new Error('符文石状态定义已变化')
  }
  const world = parseDat(areas)
  const logbooks: string[] = []
  for (let i = 0; i < world.rowCount; i++) {
    const area = readCellString(world, i, { name: 'Id', offset: 0 })
    if (/^ExpeditionLogBook_[A-Za-z0-9_]+$/.test(area)) logbooks.push(area)
  }
  if (!logbooks.length) throw new Error('未找到探险日志区域')

  // 仅在对象初次构建时判断区域，避免把剧情石碑也换成探险图标。
  const init = logbooks.map(id => `IfInArea( ${id}, (){ SetStateTo( pot_logbook, 1 ); }, (){} );`).join('\r\n\t\t\t')
  const refresh = ' Call( PotRemnantIcon );'
  parent = insertAfter(parent, /define_state\s*=\s*"in_range"/g,
    '\r\n\t\tdefine_state = "pot_logbook"\r\n\t\tdefine_state = "pot_preview"\r\n\t\tdefine_state = "pot_covered"' +
    '\r\n\t\ton_state_pot_covered_0 = { Call( PotRemnantIcon ); }' +
    '\r\n\t\ton_state_pot_covered_1 = { Call( PotRemnantIcon ); }')
  parent = insertAfter(parent, /\bBaseEvents\s*\{/g,
    '\r\n\t\ton_delete = { globals.pot_remnants -= this; }')
  parent = insertAfter(parent, /on_construction_complete\s*=\s*\{\s*DispatchRulesetEvent\(\s*expedition_marker\s*\);/g,
    `\r\n\t\t\t${init}\r\n\t\t\tIfState( pot_logbook, 1, (){ globals.pot_remnants += this; }, (){} );\r\n\t\t\t${refresh}\r\n\t\t`)
  // 重进放置模式时会批量报告已有覆盖。只由最后一个收到通知的石碑做一次复核。
  parent = insertAfter(parent, /\bFunctions\s*\{/g, [
    '', '\t\tPotConfirmCoverage =', '\t\t{',
    '\t\t\tSetStateTo( pot_covered, 1 );',
    '\t\t\tglobals.pot_probe = this;',
    '\t\t\tDelay( 0.15, ()',
    '\t\t\t{',
    '\t\t\t\tIf( And( globals.pot_probe == this, GetState( in_range ) == 1 ), ()',
    '\t\t\t\t{',
    '\t\t\t\t\tglobals.pot_remnants.Do( ( stone ){ stone.SetStateTo( pot_covered, stone.GetState( in_range ) ); } );',
    '\t\t\t\t} );',
    '\t\t\t} );', '\t\t}',
    '\t\tPotRemnantIcon =', '\t\t{',
    '\t\t\tIfState( pot_logbook, 1, ()',
    '\t\t\t{',
    `\t\t\t\tIfState( activated, 1, (){ ${selectionSwitch(false)} }, (){} );`,
    `\t\t\t\tIfState( activated, 2, (){ ${selectionSwitch(true)} }, (){} );`,
    '\t\t\t}, (){} );', '\t\t}'
  ].join('\r\n'))
  // 点击时预览先消失、实际炸药随后创建。单纯试放或关闭不会改变图标。
  parent = insertAfter(parent, /on_state_in_placing_range_1\s*=\s*\{\s*Call\(\s*CheckHighlight\s*\);/g,
    ' SetStateTo( pot_preview, 1 );')
  parent = insertAfter(parent, /on_state_in_placing_range_0\s*=\s*\{\s*Call\(\s*CheckHighlight\s*\);/g,
    ' Delay( 0.3, (){ IfState( in_placing_range, 0, (){ SetStateTo( pot_preview, 0 ); } ); } );')
  parent = insertAfter(parent, /on_state_in_range_1\s*=\s*\{\s*Call\(\s*CheckHighlight\s*\);/g,
    ' IfState( pot_logbook, 1, (){ Call( PotConfirmCoverage ); } );')
  let client = original.slice(start)
  for (const flag of [1, 2]) {
    client = insertAfter(client, new RegExp(`on_or_create_state_activated_${flag}\\s*=\\s*\\{`, 'g'), refresh)
  }
  const sockets = Array.from({ length: 11 }, (_, n) => `\t\ton_state_sockets_${n} = {${refresh} }`)
  client = insertAfter(client, /\bStateMachine\s*\{/g, '\r\n' + sockets.join('\r\n'))
  return { highlight: encodeUtf16Bom(parent), encounter: encodeUtf16Bom(original.slice(0, start) + client) }
}

export function buildRemnantMarkers(files: {
  icons: Buffer
  localized?: Buffer
  atlas: Buffer
  encounter: Buffer
  highlight: Buffer
  explosive: Buffer
  areas: Buffer
}, schema?: DatSchemaFile | null) {
  const count = parseDat(files.icons).rowCount
  const cols = MINIMAP_ATLAS_COLS
  const height = files.atlas.readUInt32LE(12)
  if (files.atlas.readUInt32LE(16) !== cols * MINIMAP_ATLAS_CELL ||
      count + markers.length > cols * Math.floor(height / MINIMAP_ATLAS_CELL)) {
    throw new Error('小地图图集没有足够的空位')
  }
  const events = patchEvents(files.highlight, files.encounter, files.areas)
  const explosive = patchExplosive(files.explosive)
  const icons = extendTable(files.icons, count, schema)
  const localized = files.localized && extendTable(files.localized, count, schema)
  const atlas = Buffer.from(files.atlas)
  markers.forEach((m, i) => {
    const slot = count + i
    patchBc7AtlasCell(atlas, slot % cols, Math.floor(slot / cols), renderRemnantMarker(m))
  })
  return { icons, localized, atlas, explosive, ...events }
}
