/**
 * 图内开荒导航（Client.txt 三语解析、增量尾部监听、1–6 章区域与永久奖励联动）单元测试。
 * author: wangjie
 */
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, appendFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { matchCampaignZone, CAMPAIGN_ZONE_GUIDES } from '@shared/campaign-nav'
import { ClientLogWatcher, parseClientLogZone } from '../../../src/main/nav/client-log'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('campaign-nav · 1–6 章导航库与永久奖励联动', () => {
  it('支持英/繁/简三语区域名匹配，并自动带出对应永久奖励', () => {
    const en = matchCampaignZone('Freythorn')
    const tw = matchCampaignZone('弗雷索恩')
    const cn = matchCampaignZone('凋落陵墓')
    expect(en?.guide.areaId).toBe('G1_12')
    expect(tw?.guide.areaId).toBe('G1_12')
    expect(tw?.rewards.some((r) => r.tag.tw === '+30精魂')).toBe(true)
    expect(cn?.guide.areaId).toBe('G5_8_2')
    expect(cn?.rewards.some((r) => r.tag.cn === '+40精魂')).toBe(true)
    // 容忍去掉 "The " 前缀
    expect(matchCampaignZone('Spires of Deshar')?.guide.areaId).toBe('G2_9_2')
  })

  it('覆盖 1–6 章全部核心永久奖励区域且每条均有走图规律', () => {
    for (const act of [1, 2, 3, 4, 5, 6] as const) {
      expect(CAMPAIGN_ZONE_GUIDES.some((g) => g.act === act)).toBe(true)
    }
    expect(CAMPAIGN_ZONE_GUIDES.every((g) => g.layoutRules.length > 0)).toBe(true)
  })
})

describe('nav/client-log · Client.txt 解析与增量尾听', () => {
  it('解析英/繁/简进图日志行，忽略普通聊天或系统行', () => {
    expect(parseClientLogZone('2026/12/17 01:02:03 12345 [INFO Client 99] : You have entered Clearfell.')).toBe('Clearfell')
    expect(parseClientLogZone('2026/12/17 01:02:03 12345 [INFO Client 99] : 你已進入皆伐。')).toBe('皆伐')
    expect(parseClientLogZone('2026/12/17 01:02:03 12345 [INFO Client 99] : 你已进入阿扎克泥沼。')).toBe('阿扎克泥沼')
    expect(parseClientLogZone('2026/12/17 01:02:03 12345 [INFO Client 99] : Random chat message')).toBeNull()
  })

  it('挂载回扫末尾 + 增量追加日志实时触发 onZone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pot-nav-log-'))
    tempDirs.push(dir)
    const logFile = join(dir, 'Client.txt')
    writeFileSync(logFile, '2026/12/17 01:00:00 [INFO Client 1] : 你已進入皆伐。\n', 'utf8')

    const seen: string[] = []
    const watcher = new ClientLogWatcher({ onZone: (z) => seen.push(z) }, 5000)
    watcher.start(logFile)
    expect(seen).toEqual(['皆伐'])

    appendFileSync(logFile, '2026/12/17 01:05:00 [INFO Client 1] : 你已進入弗雷索恩。\n', 'utf8')
    watcher.poll()
    expect(seen).toEqual(['皆伐', '弗雷索恩'])

    watcher.stop()
  })
})
