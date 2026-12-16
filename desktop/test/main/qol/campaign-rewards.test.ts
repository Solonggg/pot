/**
 * 战役世界地图「永久奖励标记」补丁测试：覆盖仅标记永久奖励区域、不误伤非永久支线、
 * 幂等防重复、未完成子图钉金标与说明注入、以及已完成子图钉繁中缺译补全。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { CAMPAIGN_PERMANENT_REWARDS } from '@shared/campaign-rewards'
import {
  CAMPAIGN_REWARD_RGB,
  injectCampaignMapPins,
  injectCampaignWorldAreas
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
  it('覆盖 1–6 章全部 25 项永久角色奖励，无重复 areaId 或 pinId', () => {
    const areaIds = CAMPAIGN_PERMANENT_REWARDS.flatMap((s) => s.areaIds)
    expect(new Set(areaIds).size).toBe(areaIds.length)
    const pinIds = CAMPAIGN_PERMANENT_REWARDS.flatMap((s) => [...s.uncompletedPinIds, ...s.completedPinIds])
    expect(new Set(pinIds).size).toBe(pinIds.length)
    // 1–6 章均有条目
    for (const act of [1, 2, 3, 4, 5, 6] as const) {
      expect(CAMPAIGN_PERMANENT_REWARDS.some((s) => s.act === act)).toBe(true)
    }
  })
})

describe('qol/campaign-rewards · worldareas 区域节点金标', () => {
  it('仅给含永久奖励的区域追加金标，普通区域原样保留且二次执行幂等', () => {
    const en = buildSyntheticDat(16, [
      { 0: 'G1_1', 8: 'The Riverbank' },
      { 0: 'G1_12', 8: 'Freythorn' },
      { 0: 'G5_8_2', 8: 'Blighted Crypt' }
    ])
    const tw = buildSyntheticDat(16, [
      { 0: 'G1_1', 8: '河岸' },
      { 0: 'G1_12', 8: '弗雷索恩' },
      { 0: 'G5_8_2', 8: '凋落陵墓' }
    ])

    const patched = injectCampaignWorldAreas(en, tw, 'traditional chinese')
    expect(patched).not.toBeNull()
    const out = parseDat(patched!)
    const col = { name: 'Name', offset: 8 }
    expect(readCellString(out, 0, col)).toBe('河岸') // 普通区域不动
    expect(readCellString(out, 1, col)).toBe(`弗雷索恩 <rgb(${CAMPAIGN_REWARD_RGB})>{★+30精魂}`)
    expect(readCellString(out, 2, col)).toBe(`凋落陵墓 <rgb(${CAMPAIGN_REWARD_RGB})>{★+40精魂}`)

    // 幂等：再次注入返回 null
    expect(injectCampaignWorldAreas(en, patched!, 'traditional chinese')).toBeNull()
  })
})

describe('qol/campaign-rewards · mappins 子图钉标与缺译补全', () => {
  it('未完成子图钉加金标与永久奖励行，已完成子图钉仅在缺 <white>{} 时补全', () => {
    const en = buildSyntheticDat(56, [
      { 0: 'G1_12_KingInTheMists', 40: 'The King in the Mists', 48: '...voices...' },
      { 0: 'G2_4_1_KabalaSlain', 40: 'Kabala', 48: '...done... <white>{Grants Two Weapon Set Passive Skill Points}' },
      { 0: 'G1_2_CarrionCroneSlain', 40: 'Beira', 48: 'done <white>{+10% to Cold Resistance}' },
      { 0: 'G1_1_MillerBoss', 40: 'The Bloated Miller', 48: 'not permanent' }
    ])
    const tw = buildSyntheticDat(56, [
      { 0: 'G1_12_KingInTheMists', 40: '迷霧之王', 48: '……低語……' },
      { 0: 'G2_4_1_KabalaSlain', 40: '蟒蛇女王．卡巴拉', 48: '……她早已知道後果……' }, // 繁中缺 <white>{...}
      { 0: 'G1_2_CarrionCroneSlain', 40: '貝伊拉', 48: '已擊敗。 <white>{+10% 冰冷抗性}' }, // 已有，不动
      { 0: 'G1_1_MillerBoss', 40: '腫脹的米勒', 48: '普通支線' } // 非永久奖励，不动
    ])

    const patched = injectCampaignMapPins(en, tw, 'traditional chinese')
    expect(patched).not.toBeNull()
    const out = parseDat(patched!)
    const colName = { name: 'Name', offset: 40 }
    const colDesc = { name: 'FlavourText', offset: 48 }

    // 1. 未完成永久奖励：名称加金标，说明加金字永久奖励行
    expect(readCellString(out, 0, colName)).toBe(`迷霧之王 <rgb(${CAMPAIGN_REWARD_RGB})>{★+30精魂}`)
    expect(readCellString(out, 0, colDesc)).toContain('★ 永久獎勵：+30 精魂（迷霧之王）')

    // 2. 已完成但繁中缺译：补全 <white>{...}
    expect(readCellString(out, 1, colDesc)).toContain('<white>{+2 武器套裝天賦點數（卡巴拉）}')

    // 3. 已完成且已有官方 <white>{...}：保持原样
    expect(readCellString(out, 2, colDesc)).toBe('已擊敗。 <white>{+10% 冰冷抗性}')

    // 4. 非永久奖励普通头目：原样不动
    expect(readCellString(out, 3, colName)).toBe('腫脹的米勒')
    expect(readCellString(out, 3, colDesc)).toBe('普通支線')
  })
})
