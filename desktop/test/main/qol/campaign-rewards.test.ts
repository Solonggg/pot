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
  worldMapBadgeIconName,
  worldMapBadgePaths
} from '../../../src/main/qol/campaign-rewards'
import { parseDat, readCellString } from '../../../src/main/l10n/datc64'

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
})
