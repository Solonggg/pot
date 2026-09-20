// 模拟做装：保留现行「基底 chip 矩阵 + 可折叠成一行摘要」的选基底方式（一屏全览、一击直达），
// 下方词缀区，右侧方案面板。不用树：选基底是一次性选一个、需要横向比较的场景（作者 wangjie）
'use client'

import { useState } from 'react'
import { Layout, LayoutContent, LayoutHeader, LayoutPanel } from '@astryxdesign/core/Layout'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { StackItem } from '@astryxdesign/core/Stack'
import { Section } from '@astryxdesign/core/Section'
import { BasePicker, pickLabel, type BasePick } from '../components/BasePicker'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { Icon } from '@astryxdesign/core/Icon'
import { Badge } from '@astryxdesign/core/Badge'
import { Divider } from '@astryxdesign/core/Divider'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'
import { List, ListItem } from '@astryxdesign/core/List'
import { TabList, Tab } from '@astryxdesign/core/TabList'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { BoltIcon } from '@heroicons/react/24/outline'
import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  label: { width: 72, flexShrink: 0, textAlign: 'end' }, // design-allow 类别标签列宽，对齐现行 cs2-group-label
  chips: { flexGrow: 1, minWidth: 0 },
  scroll: { overflowY: 'auto' } // design-allow 区域自身滚动
})

const PREFIXES = [
  { id: 'life', label: '+# 最大生命', tier: 'T1', on: true },
  { id: 'mana', label: '+# 最大魔力', tier: 'T2', on: false },
  { id: 'es', label: '+# 最大能量护盾', tier: 'T1', on: false },
  { id: 'phys', label: '增加 #% 物理伤害', tier: 'T1', on: true },
  { id: 'manaregen', label: '+#% 魔力回复速度', tier: 'T2', on: false },
  { id: 'rarity', label: '+#% 物品稀有度', tier: 'T2', on: false }
]

const SUFFIXES = [
  { id: 'fireres', label: '+#% 火焰抗性', tier: 'T1', on: true },
  { id: 'coldres', label: '+#% 冰霜抗性', tier: 'T1', on: true },
  { id: 'lightres', label: '+#% 闪电抗性', tier: 'T2', on: false },
  { id: 'int', label: '+# 智慧', tier: 'T1', on: false },
  { id: 'crit', label: '+#% 暴击几率', tier: 'T1', on: false },
  { id: 'castspeed', label: '+#% 施法速度', tier: 'T2', on: false }
]

const STEPS = [
  { id: '1', label: '蜕变石：普通 → 魔法', cost: '0.04 崇高石', note: '期望 1.0 次' },
  { id: '2', label: '增强石：补第二条词缀', cost: '0.08 崇高石', note: '期望 1.4 次' },
  { id: '3', label: '富豪石：魔法 → 稀有', cost: '0.35 崇高石', note: '期望 1.0 次' },
  { id: '4', label: '崇高石：追加词缀', cost: '3.00 崇高石', note: '期望 3.2 次' },
  { id: '5', label: '神圣石：重掷数值', cost: '198.4 崇高石', note: '期望 0.6 次' }
]

const BLOCKED = ['混沌石', '瓦尔宝珠', '机会石']

export default function CraftSimPage() {
  const [pick, setPick] = useState<BasePick | null>({ group: '饰品', base: '戒指' })
  const [ilvl, setIlvl] = useState(82)
  const [collapsed, setCollapsed] = useState(false)
  const [tab, setTab] = useState('plan')

  const selected = pickLabel(pick)

  return (
    <Layout
      height="fill"
      defaultHasDividers
      header={
        <LayoutHeader>
          <HStack vAlign="center" justify="between" gap={4}>
            <HStack vAlign="baseline" gap={3}>
              <Heading level={2}>模拟做装</Heading>
              <Text type="body" size="sm" color="secondary">
                {selected ? `${selected} · 物品等级 ${ilvl}` : '未选基底'}
              </Text>
            </HStack>
            <Button variant="primary" size="sm" label="计算方案" icon={<Icon icon={BoltIcon} size="sm" />} isDisabled={!pick} />
          </HStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={4}>
          <VStack gap={4}>
            <BasePicker pick={pick} onPick={setPick} collapsed={collapsed} onToggleCollapsed={() => setCollapsed(!collapsed)} ilvl={ilvl} onIlvl={setIlvl} />

            {/* 可选词缀：未选基底时给明确空状态，和现行一致 */}
            <Section variant="section" padding={3}>
              <VStack gap={3}>
                <Text type="label">可选词缀</Text>
                {!pick ? (
                  <EmptyState title="先在上方选择基底类别" description="选定基底后这里列出该基底可出的前缀与后缀。" />
                ) : (
                  <HStack gap={4} align="start">
                    <VStack gap={2} width="50%">
                      <HStack justify="between" vAlign="center">
                        <Text type="body" size="sm" weight="semibold">前缀</Text>
                        <Badge variant="pink" label="已选 2 / 3" />
                      </HStack>
                      <VStack gap={1.5}>
                        {PREFIXES.map(m => (
                          <HStack key={m.id} justify="between" vAlign="center" gap={2}>
                            <CheckboxInput label={m.label} value={m.on} onChange={() => {}} />
                            <Badge variant="neutral" label={m.tier} />
                          </HStack>
                        ))}
                      </VStack>
                    </VStack>

                    <Divider orientation="vertical" variant="subtle" />

                    <VStack gap={2} width="50%">
                      <HStack justify="between" vAlign="center">
                        <Text type="body" size="sm" weight="semibold">后缀</Text>
                        <Badge variant="blue" label="已选 2 / 3" />
                      </HStack>
                      <VStack gap={1.5}>
                        {SUFFIXES.map(m => (
                          <HStack key={m.id} justify="between" vAlign="center" gap={2}>
                            <CheckboxInput label={m.label} value={m.on} onChange={() => {}} />
                            <Badge variant="neutral" label={m.tier} />
                          </HStack>
                        ))}
                      </VStack>
                    </VStack>
                  </HStack>
                )}
              </VStack>
            </Section>
          </VStack>
        </LayoutContent>
      }
      end={
        <LayoutPanel width={380} padding={4}>
          <VStack gap={0} xstyle={styles.scroll}>
            <TabList label="方案视图" value={tab} onChange={v => setTab(v ?? 'plan')} size="sm">
              <Tab value="plan" label="自动做装方案" />
              <Tab value="blocked" label="禁用通货/预兆" />
            </TabList>

            {tab === 'plan' ? (
              <VStack gap={4} paddingBlockStart={3}>
                <Text type="supporting" color="secondary">
                  概率与花费为估算：PoE2 官方未公开词缀权重，数值仅供相对参考。
                </Text>
                <MetadataList orientation="vertical" label={{ position: 'top' }}>
                  <MetadataListItem label="期望总成本">214.6 崇高石</MetadataListItem>
                  <MetadataListItem label="成功率">38.2%</MetadataListItem>
                  <MetadataListItem label="期望步数">7.2 步</MetadataListItem>
                  <MetadataListItem label="求解耗时">1.4s · 32,704 状态</MetadataListItem>
                </MetadataList>
                <Divider variant="subtle" />
                <VStack gap={2}>
                  <Text type="label">步骤</Text>
                  <List density="compact">
                    {STEPS.map(s => <ListItem key={s.id} label={s.label} description={`${s.cost} · ${s.note}`} />)}
                  </List>
                </VStack>
              </VStack>
            ) : (
              <VStack gap={3} paddingBlockStart={3}>
                <Text type="supporting" color="secondary">求解时不使用以下通货：</Text>
                <VStack gap={1.5}>
                  {BLOCKED.map(c => <CheckboxInput key={c} label={c} value onChange={() => {}} />)}
                </VStack>
              </VStack>
            )}
          </VStack>
        </LayoutPanel>
      }
    />
  )
}
