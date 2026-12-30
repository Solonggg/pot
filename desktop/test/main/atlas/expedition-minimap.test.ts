import { describe, expect, it } from 'vitest'
import { atlasSnapshot, countPendingChanges, normalizeAtlasMarks } from '@shared/atlas-marks'
import {
  buildRemnantMarkers, EXPLOSIVE_OT, HIGHLIGHT_OT, localizedMinimapPath, REMNANT_OT
} from '../../../src/main/atlas/expedition-minimap'
import { buildAtlasPlan } from '../../../src/main/atlas/plan'
import { buildQolPlan } from '../../../src/main/qol/plan'
import { MINIMAP_ATLAS_PATH } from '../../../src/main/qol/minimap-atlas'
import { MINIMAP_ICONS_PATH } from '../../../src/main/qol/minimap-icons'
import { decodeBc7Surface } from '../../../src/main/qol/dds-bc7'
import { decodeUtf16, encodeUtf16Bom } from '../../../src/main/fx/transforms'
import { parseDat, readCellString } from '../../../src/main/l10n/datc64'

const local = localizedMinimapPath('traditional chinese')
const data = { affixes: [], rumours: [], maps: [] }
function config() {
  const cfg = normalizeAtlasMarks(null)
  cfg.expedition!.minimap.boostIcons = true
  return cfg
}
function table(...ids: string[]) {
  const rows = Buffer.alloc(4 + 42 * ids.length)
  rows.writeUInt32LE(ids.length)
  const strings = [Buffer.alloc(8, 0xbb)]
  ids.forEach((id, i) => {
    rows.writeUInt32LE(Buffer.concat(strings).length, 4 + 42 * i)
    strings.push(Buffer.from(id + '\0', 'utf16le'))
  })
  return Buffer.concat([rows, ...strings])
}

function sample() {
  const atlas = Buffer.alloc(148 + 896 * 64 * 1.25)
  atlas.write('DDS ')
  atlas.write('DX10', 84)
  atlas.writeUInt32LE(98, 128)
  atlas.writeUInt32LE(64, 12)
  atlas.writeUInt32LE(896, 16)
  atlas.writeUInt32LE(2, 28)
  const icons = table('Waypoint', 'Expedition2RemnantActive')
  const areas = table('G1_2', 'ExpeditionLogBook_Basin', 'ExpeditionLogBook_Heath')
  const highlight = encodeUtf16Bom([
    'client {', 'BaseEvents { on_construction_complete = { DispatchRulesetEvent( expedition_marker ); } }',
    'Functions { CheckHighlight = {} }', 'StateMachine { define_state = "in_range"',
    'on_state_in_range_0 = { Call( CheckHighlight ); }', 'on_state_in_range_1 = { Call( CheckHighlight ); }',
    'on_state_in_placing_range_0 = { Call( CheckHighlight ); }',
    'on_state_in_placing_range_1 = { Call( CheckHighlight ); }', '} }'
  ].join('\r\n'))
  const encounter = encodeUtf16Bom([
    'extends "Metadata/MiscellaneousObjects/Expedition/ExpeditionRemnantHighlightable"',
    'StateMachine { define_shared_state = "activated; sockets;" on_or_create_state_activated_1 = { PlayAnimation( idle ); } }',
    'client', '{', 'StateMachine {', 'on_or_create_state_activated_1 = { Call( enable_highlight ); }',
    'on_or_create_state_activated_2 = { Call( enable_highlight ); }',
    'on_state_activated_7 = { SetMinimapIcon( Expedition2RemnantDeactivated ); }', '}', '}'
  ].join('\r\n'))
  const explosive = encodeUtf16Bom('BaseEvents { server_only = true }\r\nMinimapIcon { icon = "ExpeditionDynamite" }\r\nclient\r\n{ Render {} }')
  return { icons, localized: Buffer.from(icons), atlas, highlight, encounter, areas, explosive }
}

function assertBalanced(script: string) {
  const stack: string[] = []
  for (const ch of script) {
    if (ch === '(' || ch === '{') stack.push(ch)
    if (ch === ')' || ch === '}') expect(stack.pop()).toBe(ch === ')' ? '(' : '{')
  }
  expect(stack).toEqual([])
}

describe('探险日志符文石', () => {
  it('追加十二种配套标记，原始行与图集不变，32 像素 mip 的轮廓和填充可区分', () => {
    const src = sample()
    const out = buildRemnantMarkers(src, null)
    const script = decodeUtf16(out.highlight)
    assertBalanced(script)
    assertBalanced(decodeUtf16(out.encounter))
    assertBalanced(decodeUtf16(out.explosive))
    expect(out.localized).toEqual(out.icons)
    const icons = parseDat(out.icons)
    expect(icons.rowCount).toBe(14)
    expect(out.icons.subarray(4, 88)).toEqual(src.icons.subarray(4, 88))
    expect(out.atlas.subarray(148, 148 + 128 * 4)).toEqual(src.atlas.subarray(148, 148 + 128 * 4))
    const mip = decodeBc7Surface(out.atlas, 448, 32, 148 + 896 * 64)
    const ids: string[] = []
    for (let i = 0; i < 12; i++) {
      const row = i + 2
      const id = readCellString(icons, row, { name: 'Id', offset: 0 })
      ids.push(id)
      const tier = ['Blue', 'Gold', 'Red'][Math.floor(i / 4)]
      expect(id).toBe('PotRemnant' + tier + (i & 2 ? 'Bomb' : 'Diamond') + (i & 1 ? 'Full' : 'Open'))
      expect(out.icons.readInt32LE(4 + row * 42 + 8)).toBe(3)
      expect(out.icons.readInt32LE(4 + row * 42 + 12)).toBe(3)
      const pos = 4 * ((i & 2 ? 19 : 16) * mip.width + row * 32 + (i & 2 ? 13 : 16))
      expect(mip.data[pos] > 120).toBe(!!(i & 1))
      const visible = Array.from({ length: 32 }, (_, x) => x).filter(x =>
        mip.data[4 * (16 * mip.width + row * 32 + x) + 3] > 127)
      if (!(i & 2)) expect(visible.length).toBe(24)
    }
    expect([...script.matchAll(/SetMinimapIcon\( (\w+) \)/g)].map(m => m[1]).sort()).toEqual(ids.sort())
    expect(script).toContain('IfState( sockets, >= 9, (){ SetMinimapIcon( PotRemnantRedBombFull )')
    expect(script).toContain('IfState( sockets, >= 6, (){ SetMinimapIcon( PotRemnantGoldDiamondOpen )')
    expect(script).toContain('on_state_in_range_0 = { Call( CheckHighlight ); }')
    expect(script).toContain('on_state_in_range_1 = { Call( CheckHighlight ); IfState( pot_logbook, 1, (){ Call( PotConfirmCoverage ); } ); }')
    expect(script).toContain('on_state_in_placing_range_1 = { Call( CheckHighlight ); SetStateTo( pot_preview, 1 ); }')
    expect(script).toContain('IfInArea( ExpeditionLogBook_Basin')
    expect(script).not.toContain('G1_2')
    const ot = decodeUtf16(out.encounter)
    expect(ot.split('client')[0]).toBe(decodeUtf16(src.encounter).split('client')[0])
    expect(ot).toContain('on_state_activated_7 = { SetMinimapIcon( Expedition2RemnantDeactivated ); }')
    expect(ot).toContain('on_state_sockets_10 = { Call( PotRemnantIcon ); }')
  })

  it('试放只记录候选，落地才新增覆盖，撤回只恢复本枚新增的图标', () => {
    const src = sample()
    const out = buildRemnantMarkers(src)
    const script = decodeUtf16(out.highlight)
    const bomb = decodeUtf16(out.explosive)
    expect(bomb.split('client')[0]).toBe(decodeUtf16(src.explosive).split('client')[0])
    expect(bomb).toContain('on_construction_complete')
    expect(bomb).toContain('stone.GetState( pot_preview ) == 1, stone.GetState( pot_covered ) == 0')
    expect(bomb).toContain('this.pot_added += stone;')
    expect(bomb).toContain('stone.SetStateTo( pot_covered, 1 );')
    const undo = bomb.split('on_delete')[1]
    expect(undo).toContain('IfInRangeOf( GetLocalPlayer()')
    expect(undo).toContain('this.pot_added.Do( ( stone ){ stone.SetStateTo( pot_covered, 0 ); } );')
    expect(undo).not.toContain('globals.pot_remnants')
    expect(script).toContain('globals.pot_remnants += this')
    expect(script).toContain('globals.pot_remnants -= this')
    expect(script).toContain('IfState( in_placing_range, 0, (){ SetStateTo( pot_preview, 0 );')
    expect(script).toContain('And( globals.pot_probe == this, GetState( in_range ) == 1 )')
    expect(script).toContain('stone.SetStateTo( pot_covered, stone.GetState( in_range ) );')
    expect(script).toContain('IfState( pot_covered, 1, (){ IfState( sockets, >= 9')
    expect(script).toContain('on_state_pot_covered_0 = { Call( PotRemnantIcon ); }')
    expect(script).toContain('on_state_pot_covered_1 = { Call( PotRemnantIcon ); }')
    expect(() => buildRemnantMarkers({ ...src, explosive: encodeUtf16Bom('client {}') })).toThrow('炸药脚本')
  })

  it('不覆盖已有格子，不接受缺失事件、重复追加或语言表行数错位', () => {
    const src = sample()
    expect(() => buildRemnantMarkers({ ...src, icons: table('A', 'B', 'C') })).toThrow('空位')
    expect(() => buildRemnantMarkers({ ...src, localized: table('A') })).toThrow('行数')
    expect(() => buildRemnantMarkers({ ...src, highlight: encodeUtf16Bom('client {}') })).toThrow('状态定义')
    expect(() => buildRemnantMarkers({ ...src, icons: table('PotRemnantBlueBombOpen', 'Expedition2RemnantActive') })).toThrow('基线')
    expect(localizedMinimapPath('English')).toBe(MINIMAP_ICONS_PATH)
  })

  it('仅在现有探险功能开启时提示旧补丁升级，回退不能记为成功', () => {
    const cfg = config()
    const old = atlasSnapshot(data, cfg, false)
    expect(countPendingChanges(data, cfg, cfg, old)).toBe(1)
    expect(countPendingChanges(data, cfg, cfg, atlasSnapshot(data, cfg))).toBe(0)
    cfg.expedition!.minimap.boostIcons = false
    expect(countPendingChanges(data, cfg, cfg, old)).toBe(0)
  })

  it('通用图标增强保留新图标和数据，脚本失配则只用原有图标', async () => {
    const src = sample()
    const files = new Map([
      [MINIMAP_ICONS_PATH, src.icons], [local, src.localized], [MINIMAP_ATLAS_PATH, src.atlas],
      [REMNANT_OT, src.encounter], [EXPLOSIVE_OT, src.explosive], ['data/balance/worldareas.datc64', src.areas], ['fx.ot', src.highlight]
    ])
    const io = {
      async list() { return [] },
      async extract(paths: string[]) { return Object.fromEntries(paths.filter(p => files.has(p)).map(p => [p, p])) },
      readFile: (name: string) => files.get(name)!,
      writeTemp(name: string, buf: Buffer) { files.set(name, buf); return name },
      overlay: { replacements: [{ path: HIGHLIGHT_OT, srcFile: 'fx.ot' }] }
    }
    const res = await buildAtlasPlan(config(), data, 'traditional chinese', io)
    expect(res.warnings).toEqual([])
    expect(res.remnantIconsBuilt).toBe(true)
    const qol = await buildQolPlan({
      viewDistance: 1, minimapReveal: false, atlasReveal: false, minimapIconsBoost: true, overlay: res.plan
    }, io)
    const get = (p: string) => io.readFile(qol.replacements.find(r => r.path === p)!.srcFile)
    expect(parseDat(get(MINIMAP_ICONS_PATH)).rowCount).toBe(14)
    const atlas = get(MINIMAP_ATLAS_PATH)
    expect(atlas.subarray(148 + 512, 148 + 896 * 4).some(Boolean)).toBe(true)
    files.set('fx.ot', encodeUtf16Bom('client {}'))
    const fallback = await buildAtlasPlan(config(), data, 'traditional chinese', io)
    expect(fallback.warnings[0]).toContain('普通标记')
    expect(fallback.plan.replacements.map(r => r.path)).toEqual([MINIMAP_ICONS_PATH, MINIMAP_ATLAS_PATH])
    expect(fallback.remnantIconsBuilt).toBe(false)
  })
})
