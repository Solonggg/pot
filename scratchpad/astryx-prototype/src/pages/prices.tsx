// 实时物价：照 table-page 模板骨架（页头事实块 → 范围切换 + 搜索 → 表格 → 汇总），换成通货行情（作者 wangjie）
'use client'

import { useMemo, useState } from 'react'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Icon } from '@astryxdesign/core/Icon'
import { Table, pixel, proportional } from '@astryxdesign/core/Table'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { Divider } from '@astryxdesign/core/Divider'
import { MagnifyingGlassIcon, ArrowPathIcon } from '@heroicons/react/24/outline'

interface PriceRow extends Record<string, unknown> {
  id: string
  name: string
  en: string
  cat: string
  divine: string
  exalted: string
  change: string
  vol: string
}

const CATS = ['全部', '通货', '碎片', '符文', '精华', '魂核', '探险', '仪式', '宝库钥匙', '裂隙', '深渊', '未切割宝石', '谵妄', '穿越', '神像', '瓦尔']

const ROWS: PriceRow[] = [
  { id: '1', name: '神圣石', en: 'Divine Orb', cat: '通货', divine: '1.00', exalted: '198.4', change: '+2.1%', vol: '4,120' },
  { id: '2', name: '崇高石', en: 'Exalted Orb', cat: '通货', divine: '0.0051', exalted: '1.00', change: '-0.4%', vol: '38,204' },
  { id: '3', name: '混沌石', en: 'Chaos Orb', cat: '通货', divine: '0.0042', exalted: '0.82', change: '+0.9%', vol: '22,881' },
  { id: '4', name: '机会石', en: 'Orb of Chance', cat: '通货', divine: '0.0009', exalted: '0.18', change: '+5.3%', vol: '9,640' },
  { id: '5', name: '蜕变石', en: 'Orb of Transmutation', cat: '通货', divine: '0.0002', exalted: '0.04', change: '0.0%', vol: '51,003' },
  { id: '6', name: '瓦尔宝珠', en: 'Vaal Orb', cat: '瓦尔', divine: '0.0031', exalted: '0.61', change: '-1.2%', vol: '7,412' },
  { id: '7', name: '富豪石', en: 'Regal Orb', cat: '通货', divine: '0.0018', exalted: '0.35', change: '+0.3%', vol: '12,559' },
  { id: '8', name: '增强石', en: 'Orb of Augmentation', cat: '通货', divine: '0.0004', exalted: '0.08', change: '+1.7%', vol: '30,127' },
  { id: '9', name: '狂乱精华', en: 'Essence of Delirium', cat: '精华', divine: '0.0125', exalted: '2.48', change: '+8.4%', vol: '1,882' },
  { id: '10', name: '愤怒精华', en: 'Essence of Ire', cat: '精华', divine: '0.0068', exalted: '1.35', change: '-2.6%', vol: '3,044' },
  { id: '11', name: '裂隙碎片', en: 'Breach Splinter', cat: '碎片', divine: '0.0001', exalted: '0.02', change: '+0.5%', vol: '88,410' },
  { id: '12', name: '深渊之核', en: 'Abyssal Core', cat: '深渊', divine: '0.0410', exalted: '8.13', change: '+12.7%', vol: '640' },
  { id: '13', name: '狂喜符文', en: 'Rune of Ecstasy', cat: '符文', divine: '0.0022', exalted: '0.44', change: '-0.8%', vol: '5,190' },
  { id: '14', name: '魂核：忒兹', en: 'Soul Core of Tacati', cat: '魂核', divine: '0.0037', exalted: '0.73', change: '+1.1%', vol: '4,703' },
  { id: '15', name: '未切割辅助宝石', en: 'Uncut Support Gem', cat: '未切割宝石', divine: '0.0015', exalted: '0.30', change: '+0.2%', vol: '16,220' }
]

const COLUMNS = [
  { key: 'name', header: '名称', width: proportional(1) },
  { key: 'en', header: '英文名', width: proportional(1) },
  { key: 'cat', header: '分类', width: pixel(110) },
  { key: 'divine', header: '神圣石价', width: pixel(110), align: 'end' as const },
  { key: 'exalted', header: '崇高石价', width: pixel(110), align: 'end' as const },
  { key: 'change', header: '24h 变化', width: pixel(100), align: 'end' as const },
  { key: 'vol', header: '成交量', width: pixel(100), align: 'end' as const }
]

export default function PricesPage() {
  const [kind, setKind] = useState('currency')
  const [cat, setCat] = useState('全部')
  const [query, setQuery] = useState('')

  const visible = useMemo(
    () =>
      ROWS.filter(r => (cat === '全部' || r.cat === cat) && (!query || r.name.includes(query) || r.en.toLowerCase().includes(query.toLowerCase()))),
    [cat, query]
  )

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={5}>
          <HStack gap={3} vAlign="center" justify="between" wrap="wrap" paddingBlockEnd={3}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <SegmentedControl label="按种类筛选" value={kind} onChange={v => setKind(v as string)}>
                <SegmentedControlItem value="currency" label="通货" />
                <SegmentedControlItem value="unique" label="暗金物品" />
              </SegmentedControl>
              <VStack width={280}>
                <TextInput
                  label="搜索通货" isLabelHidden value={query} onChange={setQuery} placeholder="搜索名称…"
                  startIcon={<Icon icon={MagnifyingGlassIcon} size="sm" />} hasClear
                />
              </VStack>
            </HStack>
            <Button label="立即同步" variant="primary" size="sm" icon={<Icon icon={ArrowPathIcon} size="sm" />} />
          </HStack>

          <HStack gap={1.5} wrap="wrap" paddingBlockEnd={4}>
            {CATS.map(c => (
              <ToggleButton key={c} size="sm" label={c} isPressed={cat === c} onPressedChange={() => setCat(c)} />
            ))}
          </HStack>

          <VStack gap={4}>
            {visible.length === 0 ? (
              <EmptyState
                title="没有匹配的通货"
                description="当前分类与搜索条件下没有条目。"
                actions={<Button label="清空筛选" variant="secondary" onClick={() => { setCat('全部'); setQuery('') }} />}
              />
            ) : (
              <>
                <Table<PriceRow> data={visible} columns={COLUMNS} idKey="id" density="compact" dividers="rows" hasHover />
                <Divider variant="subtle" />
                <HStack hAlign="between" vAlign="center">
                  <Text type="supporting" color="secondary">
                    显示 {visible.length} / {ROWS.length} 项{cat !== '全部' || query ? '（已筛选）' : ''}
                  </Text>
                  <Text type="supporting" color="secondary">数据来源 poe2scout</Text>
                </HStack>
              </>
            )}
          </VStack>
        </LayoutContent>
      }
    />
  )
}
