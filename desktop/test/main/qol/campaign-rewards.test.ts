/**
 * 战役世界地图「永久奖励标记」补丁测试：
 *   - 覆盖 1–6 章全部 25 项永久角色奖励与 14 类 badgeKey 完整映射；
 *   - mappins 语言表 + 基准表 WorldMapIcon@124 锻金/暗灰角标改写，Name 保持纯原名零 <rgb> 泄漏，FlavourText 用原生 <white> 补全；
 *   - 108×108 BC7 贴图 (.dds 16,084 B + .dds.header 3,932 B) 批量生成校验。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { CAMPAIGN_PERMANENT_REWARDS, CAMPAIGN_REWARD_BADGE_KEYS } from '@shared/campaign-rewards'
import {
  buildCampaignRewardBadgeAdditions,
  injectCampaignMapPins,
  injectCampaignMapPinsBase,
  isCampaignRewardWorldMapArm,
  patchUiImagesForCampaignRewards,
  patchWorldMapArmForUndergroundRewards,
  revealPermanentRewardMapPins,
  worldMapBadgeIconName,
  worldMapBadgePaths
} from '../../../src/main/qol/campaign-rewards'
import { parseDat, readCellString, readForeignRowArray } from '../../../src/main/l10n/datc64'

const BOUNDARY = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])

/** 构造最小合法 datc64 缓冲区（支持指定 rowLen 与任意字符串列偏移）。 */
function buildSyntheticDat(rowLen: number, rows: Array<Record<number, string>>): Buffer {
  const fixed = Buffer.alloc(4 + rows.length * rowLen)
  fixed.writeUInt32LE(rows.length, 0)
  const varChunks: Buffer[] = [BOUNDARY]
  let varOffset = 8

  for (let r = 0; r < rows.length; r++) {
    for (const [offStr, text] of Object.entries(rows[r])) {
      const off = Number(offStr)
      fixed.writeBigUInt64LE(BigInt(varOffset), 4 + r * rowLen + off)
      const strBuf = Buffer.from(`${text}\0`, 'utf16le')
      varChunks.push(strBuf)
      varOffset += strBuf.length
    }
  }
  return Buffer.concat([fixed, ...varChunks])
}

describe('qol/campaign-rewards · 永久奖励真相表', () => {
  it('覆盖 1–6 章全部 25 项永久角色奖励，无重复 areaId 或 pinId，且 14 类 badgeKey 全覆盖', () => {
    const areaIds = CAMPAIGN_PERMANENT_REWARDS.flatMap((s) => s.areaIds)
    expect(new Set(areaIds).size).toBe(areaIds.length)
    const pinIds = CAMPAIGN_PERMANENT_REWARDS.flatMap((s) => [...s.uncompletedPinIds, ...s.completedPinIds])
    expect(new Set(pinIds).size).toBe(pinIds.length)
    for (const act of [1, 2, 3, 4, 5, 6] as const) {
      expect(CAMPAIGN_PERMANENT_REWARDS.some((s) => s.act === act)).toBe(true)
    }
    const usedKeys = new Set(CAMPAIGN_PERMANENT_REWARDS.map((s) => s.badgeKey))
    expect(usedKeys.size).toBe(CAMPAIGN_REWARD_BADGE_KEYS.length)
    for (const k of CAMPAIGN_REWARD_BADGE_KEYS) expect(usedKeys.has(k)).toBe(true)
  })
})

describe('qol/campaign-rewards · mappins 直显角标(@124)与说明补全', () => {
  it('未完成切亮锻金角标、已完成切暗灰角标、Name 零 <rgb> 泄漏、非永久支线原样不动，且基准表同步双写', () => {
    const en = buildSyntheticDat(136, [
      { 0: 'G1_12_KingInTheMists', 40: 'The King in the Mists', 48: '...voices...', 124: 'WorldMapContentBossUpgrade' },
      {
        0: 'G2_4_1_KabalaSlain',
        40: 'Kabala',
        48: '...done... <white>{Grants Two Weapon Set Passive Skill Points}',
        124: 'WorldMapContentBossUpgradeDone'
      },
      { 0: 'G1_2_CarrionCroneSlain', 40: 'Beira', 48: 'done <white>{+10% to Cold Resistance}', 124: 'WorldMapContentBossUpgradeDone' },
      { 0: 'G1_1_MillerBoss', 40: 'The Bloated Miller', 48: 'not permanent', 124: 'WorldMapContentBoss' }
    ])
    const tw = buildSyntheticDat(136, [
      { 0: 'G1_12_KingInTheMists', 40: '迷霧之王', 48: '……低語……', 124: 'WorldMapContentBossUpgrade' },
      { 0: 'G2_4_1_KabalaSlain', 40: '蟒蛇女王．卡巴拉', 48: '……她早已知道後果……', 124: 'WorldMapContentBossUpgradeDone' },
      { 0: 'G1_2_CarrionCroneSlain', 40: '貝伊拉', 48: '已擊敗。 <white>{+10% 冰冷抗性}', 124: 'WorldMapContentBossUpgradeDone' },
      { 0: 'G1_1_MillerBoss', 40: '腫脹的米勒', 48: '普通支線', 124: 'WorldMapContentBoss' }
    ])

    const patchedLoc = injectCampaignMapPins(en, tw, 'traditional chinese')
    expect(patchedLoc).not.toBeNull()
    const out = parseDat(patchedLoc!)
    const colName = { name: 'Name', offset: 40 }
    const colDesc = { name: 'FlavourText', offset: 48 }
    const colIcon = { name: 'WorldMapIcon', offset: 124 }

    // 1. 未完成永久奖励：亮金直显角标 + 名称纯原名（无 <rgb> 代码泄漏）+ 原生 <white> 永久奖励说明行
    expect(readCellString(out, 0, colIcon)).toBe(worldMapBadgeIconName('spirit30', false))
    expect(readCellString(out, 0, colName)).toBe('迷霧之王')
    expect(readCellString(out, 0, colDesc)).toContain('<white>{★ 永久獎勵：+30 精魂（迷霧之王）}')
    expect(readCellString(out, 0, colDesc)).not.toContain('<rgb(')

    // 2. 已完成但繁中缺译：暗灰直显角标 + 补全 <white>{...}
    expect(readCellString(out, 1, colIcon)).toBe(worldMapBadgeIconName('passive2', true))
    expect(readCellString(out, 1, colDesc)).toContain('<white>{+2 武器套裝天賦點數（卡巴拉）}')

    // 3. 已完成且已有官方 <white>{...}：暗灰直显角标 + 说明保持原样
    expect(readCellString(out, 2, colIcon)).toBe(worldMapBadgeIconName('cold10', true))
    expect(readCellString(out, 2, colDesc)).toBe('已擊敗。 <white>{+10% 冰冷抗性}')

    // 4. 非永久支线头目：图标与文案完全不动
    expect(readCellString(out, 3, colIcon)).toBe('WorldMapContentBoss')
    expect(readCellString(out, 3, colName)).toBe('腫脹的米勒')
    expect(readCellString(out, 3, colDesc)).toBe('普通支線')

    // 5. 二次调用幂等
    expect(injectCampaignMapPins(en, patchedLoc!, 'traditional chinese')).toBeNull()

    // 6. 英文基准表仅改 @124，不改英文文案
    const patchedEn = injectCampaignMapPinsBase(en)
    expect(patchedEn).not.toBeNull()
    const outEn = parseDat(patchedEn!)
    expect(readCellString(outEn, 0, colIcon)).toBe('PotReward_spirit30')
    expect(readCellString(outEn, 1, colIcon)).toBe('PotReward_passive2_done')
    expect(readCellString(outEn, 3, colIcon)).toBe('WorldMapContentBoss')
    expect(readCellString(outEn, 0, colName)).toBe('The King in the Mists')
    expect(injectCampaignMapPinsBase(patchedEn!)).toBeNull()
  })
})

describe('qol/campaign-rewards · 108×108 BC7 贴图与 header 资产', () => {
  it('为 14 类奖励生成 56 个字节精确对齐 PoE2 原生规范的 .dds(16084B) + .dds.header(3932B)', () => {
    const adds = buildCampaignRewardBadgeAdditions('traditional chinese')
    expect(adds.length).toBe(CAMPAIGN_REWARD_BADGE_KEYS.length * 2 * 2) // 56 files
    const byPath = new Map(adds.map((a) => [a.path, a.data]))
    const sample = worldMapBadgePaths('passive2', false)
    const dds = byPath.get(sample.ddsPath)!
    const hdr = byPath.get(sample.headerPath)!
    expect(dds.length).toBe(16084)
    expect(dds.toString('ascii', 0, 4)).toBe('DDS ')
    expect(dds.readUInt32LE(128)).toBe(98) // DXGI_FORMAT_BC7_UNORM
    expect(hdr.length).toBe(3932)
    expect(hdr.readUInt32LE(0)).toBe(3) // PoE2 header version 3
    expect(hdr.readUInt32LE(24)).toBe(16084) // fullDdsSize
  })

  it('patchUiImagesForCampaignRewards 向 UTF-16LE 无 BOM uiimages1.txt 注册全部 28 项 PotReward 精灵且幂等', () => {
    const baseTxt =
      '"Art/2DArt/UIImages/InGame/WorldMap/WorldMapContentBossUpgrade" "Art/Textures/Interface/2D/2DArt/UIImages/InGame/WorldMap/WorldMapContentBossUpgrade.dds" 0 0 99 99\n'
    const baseBuf = Buffer.from(baseTxt, 'utf16le')
    const patched = patchUiImagesForCampaignRewards(baseBuf)
    expect(patched).not.toBeNull()
    const outTxt = patched!.toString('utf16le')
    expect(outTxt).toContain(
      '"Art/2DArt/UIImages/InGame/WorldMap/PotReward_passive2" "Art/Textures/Interface/2D/2DArt/UIImages/InGame/WorldMap/PotReward_passive2.dds" 0 0 107 107'
    )
    expect(outTxt).toContain(
      '"Art/2DArt/UIImages/InGame/WorldMap/PotReward_passive2_done" "Art/Textures/Interface/2D/2DArt/UIImages/InGame/WorldMap/PotReward_passive2_done.dds" 0 0 107 107'
    )
    // 1 原行 + 28 新增行 + 末尾换行
    expect(outTxt.trimEnd().split('\n')).toHaveLength(29)
    // 幂等
    expect(patchUiImagesForCampaignRewards(patched!)).toBeNull()
  })

  it('revealPermanentRewardMapPins 为未完成永久奖励图钉及其父区域追加对应章节主城解锁标记，隔离第 3 章过去线且幂等', () => {
    const qf = buildSyntheticDat(12, [
      { 0: 'Visited-G2_town' },
      { 0: 'Visited-G2_4_1' },
      { 0: 'Visited-G3_town' },
      { 0: 'Visited-G3_14' },
      { 0: 'Visited-G3_16' }
    ])
    const mp = buildSyntheticDat(136, [
      { 0: 'G2_4_1', 40: 'Keth', 48: '', 124: '' },
      { 0: 'G2_4_1_Kabala', 40: 'Kabala', 48: '', 124: 'WorldMapContentBossUpgrade' },
      { 0: 'G2_4_1_KabalaSlain', 40: 'Kabala', 48: '', 124: 'WorldMapContentBossUpgradeDone' },
      { 0: 'G3_16_BloodSacrifice', 40: 'Blood', 48: '', 124: 'WorldMapContentQuestionMarkUpgrade' }
    ])
    const patched = revealPermanentRewardMapPins(mp, mp, qf)
    expect(patched).not.toBeNull()
    const out = parseDat(patched!)
    expect(readForeignRowArray(out, 0, 56)).toEqual([0]) // G2_4_1 -> Visited-G2_town
    expect(readForeignRowArray(out, 1, 56)).toEqual([0]) // G2_4_1_Kabala -> Visited-G2_town
    expect(readForeignRowArray(out, 2, 56)).toEqual([]) // 已完成图钉不提前揭示
    expect(readForeignRowArray(out, 3, 56)).toEqual([3]) // G3_16 过去线用 Visited-G3_14 而非 Visited-G3_town
    expect(revealPermanentRewardMapPins(mp, patched!, qf)).toBeNull()
  })

  it('patchWorldMapArmForUndergroundRewards 注入地下永久奖励地表锚点与 next 边（含 hasWorld=1 与 snake_pit 瓦片反算）且幂等', () => {
    const bom = Buffer.from([0xff, 0xfe])
    const arm5Src = [
      'version 36',
      '187 532 1 2038.61 5793.33 -0.27 0 0 0 1 0 0 1 -120 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Location_01.ao" "Metadata/Terrain/WorldMaps/Act5/Objects/MapPinDenOfPleasure" 0',
      '424 226 1 4610.92 2460.93 -2.35 0 0 0 1 0 1 1 -240 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Location_01.ao" "Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCistern" 0',
      '-1',
      '0 1 "next"',
      '-1'
    ].join('\r\n')
    const arm5Buf = Buffer.concat([bom, Buffer.from(arm5Src, 'utf16le')])
    const arm5Out = patchWorldMapArmForUndergroundRewards(
      'metadata/terrain/worldmaps/act5/rooms/oriath_island_01.arm',
      arm5Buf
    )
    expect(arm5Out).not.toBeNull()
    expect(arm5Out![0]).toBe(0xff)
    expect(arm5Out![1]).toBe(0xfe)
    const arm5Txt = arm5Out!.subarray(2).toString('utf16le')
    expect(arm5Txt).toContain('"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCisternWaterwheel"')
    expect(arm5Txt).toContain('"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinDenOfPleasureBoss"')
    expect(arm5Txt).toContain('438 232 1 4763.10 2526.15')
    expect(arm5Txt).toContain('1 2 "next"')
    expect(arm5Txt).toContain('0 3 "next"')
    expect(
      patchWorldMapArmForUndergroundRewards('metadata/terrain/worldmaps/act5/rooms/oriath_island_01.arm', arm5Out!)
    ).toBeNull()

    const kPlain = 'k 1 1 0 0 0 0 3 3 3 3 3 3 3 3 1 1 1 1 0 0 0 0 0 0'
    const kSnake = 'k 1 1 2 0 0 2 0 3 3 3 3 3 2 3 1 1 1 1 0 0 0 0 3 0'
    const arm3Src = [
      'version 36',
      '3',
      '"Ground_Jungle.gt"',
      '"wildcard.et"',
      '"snake_pit"',
      'k 2 2 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0',
      `${kPlain} ${kPlain}`,
      `${kPlain} ${kSnake}`,
      '49 45 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Location_01.ao" "Metadata/Terrain/WorldMaps/Act3/Objects/MapPinJungleDepths" 0',
      '-1',
      '-1'
    ].join('\r\n')
    const arm3Buf = Buffer.concat([bom, Buffer.from(arm3Src, 'utf16le')])
    const arm3Out = patchWorldMapArmForUndergroundRewards(
      'metadata/terrain/worldmaps/act3/rooms/jungle_01.arm',
      arm3Buf
    )
    expect(arm3Out).not.toBeNull()
    const arm3Txt = arm3Out!.subarray(2).toString('utf16le')
    expect(arm3Txt).toContain('40 29 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Alert_01.ao" "Metadata/Terrain/WorldMaps/Act3/Objects/MapPinDenOfSnakes" 0')
    expect(
      patchWorldMapArmForUndergroundRewards('metadata/terrain/worldmaps/act3/rooms/jungle_01.arm', arm3Out!)
    ).toBeNull()

    // wetlands_01 机械迷城：沿 machinarium 2×2 中心 (138,69)→入口 (115,64) 外法线偏移 14 格至 (101,61) 贴附入口外缘
    const kMach = 'k 2 2 0 0 0 0 6 6 6 6 6 6 6 6 1 1 1 1 0 0 0 0 2 0'
    const wetSrc = [
      'version 36',
      '2',
      '"Ground_Jungle.gt"',
      '"machinarium"',
      'k 7 4 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0',
      `${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kPlain}`,
      `${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kPlain}`,
      `${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kMach} n`,
      `${kPlain} ${kPlain} ${kPlain} ${kPlain} ${kPlain} n n`,
      '115 64 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Location_01.ao" "Metadata/Terrain/WorldMaps/Act3/Objects/MapPinMachinarium" 0',
      '-1',
      '-1'
    ].join('\r\n')
    const wetOut = patchWorldMapArmForUndergroundRewards(
      'metadata/terrain/worldmaps/act3/rooms/wetlands_01.arm',
      Buffer.concat([bom, Buffer.from(wetSrc, 'utf16le')])
    )
    expect(wetOut).not.toBeNull()
    const wetTxt = wetOut!.subarray(2).toString('utf16le')
    expect(wetTxt).toContain('101 61 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act3/Objects/MapPinBlackjaw" 0')
    expect(wetTxt).toContain('0 1 "next"')
    expect(patchWorldMapArmForUndergroundRewards('metadata/terrain/worldmaps/act3/rooms/wetlands_01.arm', wetOut!)).toBeNull()

    // 4. 全部地表永久奖励紧贴所属传送点图标（Act 6 长距收拢、2×2 tileTag 收拢与 Act 4 4_sinkhole 真父节点重贴）且幂等
    expect(isCampaignRewardWorldMapArm('metadata/terrain/worldmaps/act6/rooms/unique/act6_01.arm')).toBe(true)
    expect(isCampaignRewardWorldMapArm('metadata/terrain/worldmaps/act4/rooms/4_sinkhole.arm')).toBe(true)
    expect(isCampaignRewardWorldMapArm('metadata/terrain/worldmaps/act4/rooms/1_4_sinkhole.arm')).toBe(true)
    expect(isCampaignRewardWorldMapArm('metadata/terrain/worldmaps/act1/rooms/fills/forest_fill_01.arm')).toBe(false)
    const arm6Src = [
      'version 36',
      '257 301 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Location_01.ao" "Metadata/Terrain/WorldMaps/Act6/Objects/MapPinCountessDream" 0',
      '255 242 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act6/Objects/MapPinCountessDreamBoss" 0',
      '-1',
      '-1'
    ].join('\r\n')
    const arm6Buf = Buffer.concat([bom, Buffer.from(arm6Src, 'utf16le')])
    const arm6Out = patchWorldMapArmForUndergroundRewards('metadata/terrain/worldmaps/act6/rooms/unique/act6_01.arm', arm6Buf)
    expect(arm6Out).not.toBeNull()
    const arm6Txt = arm6Out!.subarray(2).toString('utf16le')
    expect(arm6Txt).toContain('257 289 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act6/Objects/MapPinCountessDreamBoss" 0')
    expect(patchWorldMapArmForUndergroundRewards('metadata/terrain/worldmaps/act6/rooms/unique/act6_01.arm', arm6Out!)).toBeNull()

    // Act 4 4_sinkhole.arm：Navali 贴辛妮蔻拉之眼右侧，Yama 与 Tattoos 贴亡者大厅左上/左下
    const sinkSrc = [
      'version 36',
      '18 18 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Location_01.ao" "Metadata/Terrain/WorldMaps/Act4/Objects/MapPinHinekorasPassage" 0',
      '19 49 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Location_01.ao" "Metadata/Terrain/WorldMaps/Act4/Objects/MapPinHallsOfTheDead" 0',
      '36 61 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act4/Objects/MapPinYama" 0',
      '9 31 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Goal_01.ao" "Metadata/Terrain/WorldMaps/Act4/Objects/MapPinNavaliReward" 0',
      '59 39 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Alert_01.ao" "Metadata/Terrain/WorldMaps/Act4/Objects/MapPinTattoos" 0',
      '-1',
      '1 2 "next"',
      '1 3 "next"',
      '1 4 "next"',
      '-1'
    ].join('\r\n')
    const sinkOut = patchWorldMapArmForUndergroundRewards(
      'metadata/terrain/worldmaps/act4/rooms/4_sinkhole.arm',
      Buffer.concat([bom, Buffer.from(sinkSrc, 'utf16le')])
    )
    expect(sinkOut).not.toBeNull()
    const sinkTxt = sinkOut!.subarray(2).toString('utf16le')
    expect(sinkTxt).toContain('25 11 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Goal_01.ao" "Metadata/Terrain/WorldMaps/Act4/Objects/MapPinNavaliReward" 0')
    expect(sinkTxt).toContain('22 61 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act4/Objects/MapPinYama" 0')
    expect(sinkTxt).toContain('7 49 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Alert_01.ao" "Metadata/Terrain/WorldMaps/Act4/Objects/MapPinTattoos" 0')
    expect(patchWorldMapArmForUndergroundRewards('metadata/terrain/worldmaps/act4/rooms/4_sinkhole.arm', sinkOut!)).toBeNull()

    // 2×2 tileTag（carver_bog 中心 (46,46)）收拢
    const kBog = 'k 2 2 0 0 0 0 6 6 6 6 6 6 6 6 1 1 1 1 0 0 0 0 2 0'
    const bogSrc = [
      'version 36',
      '2',
      '"Ground_Jungle.gt"',
      '"carver_bog"',
      'k 3 3 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0',
      `${kPlain} ${kPlain} ${kPlain}`,
      `${kPlain} ${kBog} n`,
      `${kPlain} n n`,
      '70 50 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act3/Objects/MapPinIgnagduk" 0',
      '-1',
      '-1'
    ].join('\r\n')
    const bogBuf = Buffer.concat([bom, Buffer.from(bogSrc, 'utf16le')])
    const bogOut = patchWorldMapArmForUndergroundRewards('metadata/terrain/worldmaps/act3/rooms/carverbog_01.arm', bogBuf)
    expect(bogOut).not.toBeNull()
    const bogTxt = bogOut!.subarray(2).toString('utf16le')
    expect(bogTxt).toContain('58 48 0 -0 0 0 0 1 0 0 0 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act3/Objects/MapPinIgnagduk" 0')
    expect(patchWorldMapArmForUndergroundRewards('metadata/terrain/worldmaps/act3/rooms/carverbog_01.arm', bogOut!)).toBeNull()

    // 3. 地下世界地图 .arm 去重（保行号与边索引不变，幂等）
    const ug5Src = [
      'version 36',
      '163 442 1 1774.78 4804.75 0.62 0 0 0 1 0 1 1 -120 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act5/Objects/MapPinDenOfPleasureBoss" 0',
      '262 318 1 2851.8 3457.21 -3.08 0 0 0 1 0 1 1 -120 1 "Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao" "Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCryptBoss" 0',
      '-1'
    ].join('\r\n')
    const ug5Buf = Buffer.concat([bom, Buffer.from(ug5Src, 'utf16le')])
    const ug5Out = patchWorldMapArmForUndergroundRewards(
      'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_01.arm',
      ug5Buf
    )
    expect(ug5Out).not.toBeNull()
    const ug5Txt = ug5Out!.subarray(2).toString('utf16le')
    expect(ug5Txt).not.toContain('MapPinDenOfPleasureBoss')
    expect(ug5Txt).not.toContain('MapPinCryptBoss')
    expect(ug5Txt).toContain('"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinBorderUnderground"')
    expect(
      patchWorldMapArmForUndergroundRewards(
        'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_01.arm',
        ug5Out!
      )
    ).toBeNull()
  })
})
