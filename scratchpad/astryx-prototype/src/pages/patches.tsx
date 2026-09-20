// 补丁：照现行结构 —— 主区无页头，眉题 + 补丁标题 + 时间作者；译文/原文/AI 翻译为下划线 tab；
// 正文下方放「查看官方原文 / 检查新补丁」；右侧补丁列表为 版本号 + 日期 + 标题 三段式（作者 wangjie）
'use client'

import { useState } from 'react'
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { StackItem } from '@astryxdesign/core/Stack'
import { Section } from '@astryxdesign/core/Section'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { Divider } from '@astryxdesign/core/Divider'
import { TabList, Tab } from '@astryxdesign/core/TabList'
import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  list: { overflowY: 'auto' }, // design-allow 补丁列表自身滚动
  row: { cursor: 'pointer' }
})

const PATCHES = [
  { id: '1', ver: '0.5.2', date: 'Jun 12', title: '0.5.2 Hotfix 2', at: 'Jun 12, 2026, 10:21:05 AM', author: 'Kieren_GGG' },
  { id: '2', ver: '0.5.2', date: 'Jun 12', title: '0.5.2 Hotfix 1', at: 'Jun 12, 2026, 04:02:11 AM', author: 'Kieren_GGG' },
  { id: '3', ver: '0.5.2', date: 'Jun 12', title: '0.5.2 Patch Notes', at: 'Jun 12, 2026, 01:30:00 AM', author: 'Community_Team' },
  { id: '4', ver: '0.5.1', date: 'Jun 10', title: '0.5.1 Hotfix 9', at: 'Jun 10, 2026, 09:14:22 AM', author: 'Kieren_GGG' },
  { id: '5', ver: '0.5.1', date: 'Jun 9', title: '0.5.1 Hotfix 8', at: 'Jun 9, 2026, 11:47:03 PM', author: 'Kieren_GGG' },
  { id: '6', ver: '0.5.1', date: 'Jun 9', title: '0.5.1 Hotfix 7', at: 'Jun 9, 2026, 03:21:40 AM', author: 'Kieren_GGG' },
  { id: '7', ver: '0.5.1', date: 'Jun 8', title: '0.5.1 Hotfix 6', at: 'Jun 8, 2026, 08:55:19 PM', author: 'Kieren_GGG' },
  { id: '8', ver: '0.5.1', date: 'Jun 8', title: '0.5.1 Hotfix 5', at: 'Jun 8, 2026, 02:10:07 AM', author: 'Kieren_GGG' }
]

const BODY: Record<string, string[]> = {
  原文: ['Fixed an instance crash when entering the Loathsome Mire.'],
  译文: ['修复了进入「可憎沼泽」时的实例崩溃。'],
  'AI 翻译': ['修复进入 Loathsome Mire 时发生的副本崩溃问题。']
}

export default function PatchesPage() {
  const [active, setActive] = useState('1')
  const [lang, setLang] = useState('原文')
  const patch = PATCHES.find(p => p.id === active) ?? PATCHES[0]

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={4}>
          <Section variant="section" padding={5}>
            <VStack gap={4}>
              <VStack gap={1}>
                <Text type="supporting" color="secondary">PATH OF EXILE 2 · {patch.ver}</Text>
                <Heading level={1}>{patch.title}</Heading>
                <Text type="supporting" color="secondary">{patch.at} · {patch.author}</Text>
              </VStack>

              <TabList label="正文语言" value={lang} onChange={v => setLang(v ?? '原文')}>
                <Tab value="译文" label="译文" />
                <Tab value="原文" label="原文" />
                <Tab value="AI 翻译" label="AI 翻译" />
              </TabList>

              <VStack gap={2}>
                {BODY[lang].map(line => (
                  <HStack key={line} gap={2} vAlign="start">
                    <Text type="body" color="secondary">◆</Text>
                    <Text type="body">{line}</Text>
                  </HStack>
                ))}
              </VStack>

              <HStack gap={2}>
                <Button variant="secondary" size="sm" label="查看官方原文" />
                <Button variant="secondary" size="sm" label="检查新补丁" />
              </HStack>
            </VStack>
          </Section>
        </LayoutContent>
      }
      end={
        <LayoutPanel width={420} padding={2} hasDivider>
          <VStack gap={0} xstyle={styles.list}>
            {PATCHES.map((p, i) => (
              <VStack key={p.id}>
                <Section
                  variant={active === p.id ? 'muted' : 'transparent'}
                  padding={3}
                  xstyle={styles.row}
                  onClick={() => setActive(p.id)}
                >
                  <VStack gap={1}>
                    <HStack justify="between" vAlign="baseline" gap={2}>
                      <Text type="supporting" color="secondary">{p.ver}</Text>
                      <Text type="supporting" color="secondary">{p.date}</Text>
                    </HStack>
                    <Text type="body" weight="semibold">{p.title}</Text>
                  </VStack>
                </Section>
                {i < PATCHES.length - 1 && <Divider variant="subtle" />}
              </VStack>
            ))}
          </VStack>
        </LayoutPanel>
      }
    />
  )
}
