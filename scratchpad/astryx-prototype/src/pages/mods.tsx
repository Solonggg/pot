// 词缀：保留现行结构 —— 顶部 chip 矩阵选基底（一击直达 + 折叠），
// 下方前后缀并排双列，每条可就地展开看层级表；列头带数值区间筛选与「全部展开」（作者 wangjie）
'use client'

import { useState } from 'react'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { StackItem } from '@astryxdesign/core/Stack'
import { Section } from '@astryxdesign/core/Section'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Icon } from '@astryxdesign/core/Icon'
import { Divider } from '@astryxdesign/core/Divider'
import { Table, pixel, proportional } from '@astryxdesign/core/Table'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { BasePicker, pickLabel, type BasePick } from '../components/BasePicker'
import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  col: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
  range: { width: 72, flexShrink: 0 } // design-allow 区间输入宽度，对齐现行最低/最高输入
})

interface ModTier {
  tier: string
  ilvl: number
  range: string
  weight: number
}

interface ModEntry {
  id: string
  name: string
  tierCount: number
  ilvlRange: string
  tiers: ModTier[]
}

const PREFIXES: ModEntry[] = [
  { id: 'p1', name: '增加#%火焰伤害', tierCount: 8, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '99 – 110', weight: 200 },
    { tier: 'T2', ilvl: 73, range: '87 – 98', weight: 400 },
    { tier: 'T3', ilvl: 64, range: '75 – 86', weight: 600 }
  ] },
  { id: 'p2', name: '增加#%冰冷伤害', tierCount: 8, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '99 – 110', weight: 200 },
    { tier: 'T2', ilvl: 73, range: '87 – 98', weight: 400 }
  ] },
  { id: 'p3', name: '增加#%闪电伤害', tierCount: 8, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '99 – 110', weight: 200 }
  ] },
  { id: 'p4', name: '增加#%混沌伤害', tierCount: 8, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '99 – 110', weight: 150 }
  ] },
  { id: 'p5', name: '增加#%法术物理伤害', tierCount: 8, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '85 – 94', weight: 180 }
  ] },
  { id: 'p6', name: '获得等同于伤害#%的额外冰冷伤害', tierCount: 6, ilvlRange: 'i80~i5', tiers: [
    { tier: 'T1', ilvl: 80, range: '25 – 30', weight: 120 }
  ] },
  { id: 'p7', name: '获得等同于伤害#%的额外火焰伤害', tierCount: 6, ilvlRange: 'i80~i5', tiers: [
    { tier: 'T1', ilvl: 80, range: '25 – 30', weight: 120 }
  ] }
]

const SUFFIXES: ModEntry[] = [
  { id: 's1', name: '全部火焰法术技能等级#', tierCount: 5, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '+3', weight: 100 },
    { tier: 'T2', ilvl: 66, range: '+2', weight: 300 }
  ] },
  { id: 's2', name: '全部冰冷法术技能等级#', tierCount: 5, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '+3', weight: 100 }
  ] },
  { id: 's3', name: '全部闪电法术技能等级#', tierCount: 5, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '+3', weight: 100 }
  ] },
  { id: 's4', name: '全部混沌法术技能等级#', tierCount: 5, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '+3', weight: 100 }
  ] },
  { id: 's5', name: '全部物理法术技能等级#', tierCount: 5, ilvlRange: 'i81~i2', tiers: [
    { tier: 'T1', ilvl: 81, range: '+3', weight: 100 }
  ] },
  { id: 's6', name: '增加#%施放速度', tierCount: 7, ilvlRange: 'i80~i1', tiers: [
    { tier: 'T1', ilvl: 80, range: '24 – 27', weight: 250 }
  ] },
  { id: 's7', name: '增加#%魔力回复率', tierCount: 6, ilvlRange: 'i79~i1', tiers: [
    { tier: 'T1', ilvl: 79, range: '60 – 68', weight: 300 }
  ] }
]

const TIER_COLUMNS = [
  { key: 'tier', header: '层级', width: pixel(60) },
  { key: 'ilvl', header: 'ilvl', width: pixel(60), align: 'end' as const },
  { key: 'range', header: '数值范围', width: proportional(1) },
  { key: 'weight', header: '权重', width: pixel(70), align: 'end' as const }
]

/** 词缀列：列头（条数 + 区间筛选 + 全部展开）+ 逐条可展开的行 */
function ModColumn({ title, count, mods, expandAll, onExpandAll }: {
  title: string
  count: number
  mods: ModEntry[]
  expandAll: boolean
  onExpandAll: () => void
}) {
  return (
    <VStack gap={2} xstyle={styles.col}>
      <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
        <HStack gap={2} vAlign="baseline">
          <Text type="body" size="sm" weight="semibold">{title}</Text>
          <Text type="supporting" color="secondary">{count}</Text>
        </HStack>
        <HStack gap={1.5} vAlign="center">
          <TextInput label="最低" isLabelHidden size="sm" placeholder="最低" value="" onChange={() => {}} xstyle={styles.range} />
          <Text type="supporting" color="secondary">~</Text>
          <TextInput label="最高" isLabelHidden size="sm" placeholder="最高" value="" onChange={() => {}} xstyle={styles.range} />
          <Button variant="secondary" size="sm" label={expandAll ? '全部收起' : '全部展开'} onClick={onExpandAll} />
        </HStack>
      </HStack>

      <VStack gap={1}>
        {mods.map(m => (
          <Collapsible
            key={m.id}
            defaultIsOpen={expandAll}
            trigger={
              <HStack gap={2} vAlign="center" justify="between" width="100%">
                <Text type="body" size="sm">{m.name}</Text>
                <HStack gap={2} vAlign="baseline">
                  <Text type="supporting" color="secondary">{m.tierCount} 阶</Text>
                  <Text type="supporting" color="secondary">{m.ilvlRange}</Text>
                </HStack>
              </HStack>
            }
          >
            <Table data={m.tiers} columns={TIER_COLUMNS} idKey="tier" density="compact" dividers="rows" />
          </Collapsible>
        ))}
      </VStack>
    </VStack>
  )
}

export default function ModsPage() {
  const [pick, setPick] = useState<BasePick | null>({ group: '单手武器', base: '法杖' })
  const [collapsed, setCollapsed] = useState(false)
  const [query, setQuery] = useState('')
  const [expandAll, setExpandAll] = useState(false)

  const selected = pickLabel(pick)
  const hit = (m: ModEntry) => !query || m.name.includes(query)
  const prefixes = PREFIXES.filter(hit)
  const suffixes = SUFFIXES.filter(hit)

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={4}>
          <VStack gap={4}>
            <BasePicker pick={pick} onPick={setPick} collapsed={collapsed} onToggleCollapsed={() => setCollapsed(!collapsed)} />

            <Section variant="section" padding={3}>
              <VStack gap={3}>
                <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
                  <HStack gap={2} vAlign="baseline">
                    <Heading level={3}>{selected ?? '未选基底'}</Heading>
                    <Text type="supporting" color="secondary">185 条词缀</Text>
                  </HStack>
                  <VStack width={260}>
                    <TextInput label="搜索词缀" isLabelHidden value={query} onChange={setQuery}
                      placeholder="搜索词缀（中/繁/英）…" startIcon={<Icon icon={MagnifyingGlassIcon} size="sm" />} hasClear />
                  </VStack>
                </HStack>

                <Divider variant="subtle" />

                {!pick ? (
                  <EmptyState title="先在上方选择基底类别" description="选定基底后这里并排列出它的前缀与后缀。" />
                ) : prefixes.length === 0 && suffixes.length === 0 ? (
                  <EmptyState title="没有匹配的词缀" description={`「${query}」在该基底下没有命中。`}
                    actions={<Button label="清空搜索" variant="secondary" onClick={() => setQuery('')} />} />
                ) : (
                  <HStack gap={5} align="start">
                    <ModColumn title="前缀" count={prefixes.length === PREFIXES.length ? 84 : prefixes.length}
                      mods={prefixes} expandAll={expandAll} onExpandAll={() => setExpandAll(!expandAll)} />
                    <Divider orientation="vertical" variant="subtle" />
                    <ModColumn title="后缀" count={suffixes.length === SUFFIXES.length ? 101 : suffixes.length}
                      mods={suffixes} expandAll={expandAll} onExpandAll={() => setExpandAll(!expandAll)} />
                  </HStack>
                )}
              </VStack>
            </Section>
          </VStack>
        </LayoutContent>
      }
    />
  )
}
