// 技能 / 物品共用页：照现行结构 —— 搜索 + 大类分段 + 计数；带条数的子类 chips；
// 按子类（物品）或阶（技能）分组的五列紧凑网格，每格只有图标 + 名字（作者 wangjie）
'use client'

import { useMemo, useState } from 'react'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { HStack } from '@astryxdesign/core/HStack'
import { VStack } from '@astryxdesign/core/VStack'
import { StackItem } from '@astryxdesign/core/Stack'
import { Grid } from '@astryxdesign/core/Grid'
import { Section } from '@astryxdesign/core/Section'
import { Text } from '@astryxdesign/core/Text'
import { Icon } from '@astryxdesign/core/Icon'
import { TextInput } from '@astryxdesign/core/TextInput'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Button } from '@astryxdesign/core/Button'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { MagnifyingGlassIcon, CubeIcon } from '@heroicons/react/24/outline'
import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  icon: { width: 20, height: 20, flexShrink: 0, opacity: 0.55 }, // design-allow 图标位占位，正式接入用游戏图标资源
  cell: { minWidth: 0 }
})

export interface GridEntry {
  id: string
  name: string
  cat: string
  sub: string
}

/** 一格：图标 + 名字，单行紧凑，不放说明文字（密度对齐现行） */
function Cell({ name }: { name: string }) {
  return (
    <Section variant="section" padding={2} xstyle={styles.cell}>
      <HStack gap={2} vAlign="center">
        <Icon icon={CubeIcon} size="sm" xstyle={styles.icon} />
        <Text type="body" size="sm" maxLines={1}>{name}</Text>
      </HStack>
    </Section>
  )
}

export function GridPage({ cats, entries, searchPlaceholder }: {
  cats: string[]
  entries: GridEntry[]
  searchPlaceholder: string
}) {
  const [cat, setCat] = useState(cats[0])
  const [sub, setSub] = useState('全部')
  const [query, setQuery] = useState('')

  const inCat = useMemo(() => entries.filter(e => e.cat === cat), [entries, cat])

  /** 子类 chips 带条数，照现行「爪类 13」 */
  const subs = useMemo(() => {
    const m = new Map<string, number>()
    inCat.forEach(e => m.set(e.sub, (m.get(e.sub) ?? 0) + 1))
    return [...m.entries()]
  }, [inCat])

  const visible = inCat.filter(e => (sub === '全部' || e.sub === sub) && (!query || e.name.includes(query)))

  /** 按子类分组，组标题带条数 */
  const groups = useMemo(() => {
    const m = new Map<string, GridEntry[]>()
    visible.forEach(e => m.set(e.sub, [...(m.get(e.sub) ?? []), e]))
    return [...m.entries()]
  }, [visible])

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={4}>
          <VStack gap={3}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <VStack width={260}>
                <TextInput label="搜索" isLabelHidden value={query} onChange={setQuery} placeholder={searchPlaceholder}
                  startIcon={<Icon icon={MagnifyingGlassIcon} size="sm" />} hasClear />
              </VStack>
              <StackItem size="fill">
                <SegmentedControl label="大类" value={cat} onChange={v => { setCat(v as string); setSub('全部') }}>
                  {cats.map(c => <SegmentedControlItem key={c} value={c} label={c} />)}
                </SegmentedControl>
              </StackItem>
              <Text type="supporting" color="secondary">显示 {visible.length}/{inCat.length}</Text>
            </HStack>

            <HStack gap={1.5} wrap="wrap">
              <ToggleButton size="sm" label="全部" isPressed={sub === '全部'} onPressedChange={() => setSub('全部')} />
              {subs.map(([name, n]) => (
                <ToggleButton key={name} size="sm" label={`${name} ${n}`} isPressed={sub === name} onPressedChange={() => setSub(name)} />
              ))}
            </HStack>

            {groups.length === 0 ? (
              <EmptyState title="没有匹配项" description="当前分类与搜索条件下没有条目。"
                actions={<Button label="清空筛选" variant="secondary" onClick={() => { setSub('全部'); setQuery('') }} />} />
            ) : (
              <VStack gap={4}>
                {groups.map(([name, list]) => (
                  <VStack key={name} gap={2}>
                    <HStack gap={2} vAlign="baseline">
                      <Text type="body" size="sm" weight="semibold">{name}</Text>
                      <Text type="supporting" color="secondary">{list.length}</Text>
                    </HStack>
                    <Grid columns={5} gap={2}>
                      {list.map(e => <Cell key={e.id} name={e.name} />)}
                    </Grid>
                  </VStack>
                ))}
              </VStack>
            )}
          </VStack>
        </LayoutContent>
      }
    />
  )
}
