// 语言工坊：照现行结构 —— 顶部四格状态条（扫描 / 上次扫描 / 未翻译 / 已校准）；
// 主区首次进入是空状态，扫描后出条目表；底部说明 + 去补丁工具页应用（作者 wangjie）
'use client'

import { useState } from 'react'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { StackItem } from '@astryxdesign/core/Stack'
import { Section } from '@astryxdesign/core/Section'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Icon } from '@astryxdesign/core/Icon'
import { Divider } from '@astryxdesign/core/Divider'
import { Table, pixel, proportional } from '@astryxdesign/core/Table'
import { TabList, Tab } from '@astryxdesign/core/TabList'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Selector } from '@astryxdesign/core/Selector'
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'

interface L10nRow extends Record<string, unknown> {
  id: string
  en: string
  tw: string
  cn: string
  source: string
  state: string
}

const ROWS: L10nRow[] = [
  { id: '1', en: 'Increases and Reductions to Light Radius also apply to Area of Effect', tw: '照明範圍的增減同樣影響範圍效果', cn: '', source: '词缀', state: '未翻译' },
  { id: '2', en: 'Recover #% of maximum Life on Kill', tw: '擊殺時恢復 #% 最大生命', cn: '击杀时恢复 #% 最大生命', source: '词缀', state: '已校准' },
  { id: '3', en: 'Chance to Poison on Hit', tw: '命中時中毒機率', cn: '', source: '词缀', state: '未翻译' },
  { id: '4', en: 'Waystone Drop Chance', tw: '異界石掉落機率', cn: '异界石掉落几率', source: '地图', state: '已校准' },
  { id: '5', en: 'Soul Core of Zalatl', tw: '札拉特魂核', cn: '', source: '物品', state: '未翻译' },
  { id: '6', en: 'Uncut Skill Gem', tw: '未切割技能寶石', cn: '', source: '物品', state: '未翻译' },
  { id: '7', en: 'Grants Skill: Rain of Arrows', tw: '賦予技能：萬箭齊發', cn: '赋予技能：万箭齐发', source: '技能', state: '已校准' }
]

const COLUMNS = [
  { key: 'en', header: '英文原文', width: proportional(2) },
  { key: 'tw', header: '繁中（官方）', width: proportional(1) },
  { key: 'cn', header: '简中（校准）', width: proportional(1) },
  { key: 'source', header: '来源', width: pixel(80) }
]

/** 顶部状态条的一格：标签 + 值 */
function Stat({ label, value, tone }: { label: string; value: string; tone?: 'warning' | 'success' }) {
  return (
    <VStack gap={0.5} padding={3}>
      <Text type="supporting" color="secondary">{label}</Text>
      <Text type="body" weight="semibold" color={tone === 'warning' ? 'accent' : undefined}>{value}</Text>
    </VStack>
  )
}

export default function LangWorkshopPage() {
  const [scanned, setScanned] = useState(false)
  const [tab, setTab] = useState('未翻译')
  const [query, setQuery] = useState('')
  const [source, setSource] = useState('all')

  const visible = ROWS.filter(r => r.state === tab && (!query || r.en.toLowerCase().includes(query.toLowerCase()) || r.tw.includes(query)))
  const untranslated = ROWS.filter(r => r.state === '未翻译').length
  const calibrated = ROWS.filter(r => r.state === '已校准').length

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={4}>
          <VStack gap={4}>
            <Section variant="section" padding={0}>
              <HStack vAlign="stretch" dividers>
                <VStack padding={3} vAlign="center">
                  <Button variant="primary" size="sm" label="扫描" onClick={() => setScanned(true)} />
                </VStack>
                <Divider orientation="vertical" variant="subtle" />
                <StackItem size="fill">
                  <Stat label="上次扫描" value={scanned ? '刚刚' : '从未扫描'} />
                </StackItem>
                <Divider orientation="vertical" variant="subtle" />
                <StackItem size="fill">
                  <Stat label="未翻译" value={String(scanned ? untranslated : 0)} tone="warning" />
                </StackItem>
                <Divider orientation="vertical" variant="subtle" />
                <StackItem size="fill">
                  <Stat label="已校准" value={String(scanned ? calibrated : 0)} tone="success" />
                </StackItem>
              </HStack>
            </Section>

            <Section variant="section" padding={0}>
              {!scanned ? (
                <VStack padding={6}>
                  <EmptyState
                    title="尚未扫描"
                    description="点击扫描，找出游戏内回退英文的名词与词缀描述。"
                    actions={<Button variant="primary" label="扫描" onClick={() => setScanned(true)} />}
                  />
                </VStack>
              ) : (
                <VStack gap={0}>
                  <VStack gap={3} padding={3}>
                    <TabList label="翻译状态" value={tab} onChange={v => setTab(v ?? '未翻译')}>
                      <Tab value="未翻译" label={`未翻译 ${untranslated}`} />
                      <Tab value="已校准" label={`已校准 ${calibrated}`} />
                    </TabList>
                    <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
                      <Selector label="来源" isLabelHidden width={140}
                        options={[
                          { value: 'all', label: '全部来源' }, { value: 'mod', label: '词缀' },
                          { value: 'item', label: '物品' }, { value: 'skill', label: '技能' }, { value: 'map', label: '地图' }
                        ]}
                        value={source} onChange={setSource} />
                      <VStack width={260}>
                        <TextInput label="搜索" isLabelHidden value={query} onChange={setQuery} placeholder="搜索原文或译文…"
                          startIcon={<Icon icon={MagnifyingGlassIcon} size="sm" />} hasClear />
                      </VStack>
                    </HStack>
                  </VStack>
                  <Divider variant="subtle" />
                  {visible.length === 0 ? (
                    <VStack padding={6}>
                      <EmptyState title="没有匹配条目" description="当前分页与搜索条件下没有文本。" />
                    </VStack>
                  ) : (
                    <Table<L10nRow> data={visible} columns={COLUMNS} idKey="id" density="compact"
                      dividers="rows" hasHover textOverflow="truncate" />
                  )}
                </VStack>
              )}
            </Section>

            <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
              <Text type="supporting" color="secondary">
                校准仅存本地，需在补丁工具页开启「用户校准」并应用后进游戏生效。
              </Text>
              <Button variant="secondary" size="sm" label="去补丁工具页应用" />
            </HStack>
          </VStack>
        </LayoutContent>
      }
    />
  )
}
