// 特效屏蔽：照现行结构 —— 主区三列紧凑勾选网格（含变体数与收藏星标）+ 全选/反选/清空 + 收藏/全部/已选过滤；
// 右侧屏蔽维度开关各带说明，下方补丁状态卡（作者 wangjie）
'use client'

import { useMemo, useState } from 'react'
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout'
import { HStack } from '@astryxdesign/core/HStack'
import { VStack } from '@astryxdesign/core/VStack'
import { StackItem } from '@astryxdesign/core/Stack'
import { Grid } from '@astryxdesign/core/Grid'
import { Section } from '@astryxdesign/core/Section'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Icon } from '@astryxdesign/core/Icon'
import { TextInput } from '@astryxdesign/core/TextInput'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { Switch } from '@astryxdesign/core/Switch'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { Divider } from '@astryxdesign/core/Divider'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { StarIcon, CubeIcon, Cog6ToothIcon } from '@heroicons/react/24/outline'
import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  icon: { width: 20, height: 20, flexShrink: 0, opacity: 0.55 }, // design-allow 技能图标位占位
  cell: { minWidth: 0 },
  name: { minWidth: 0, flexGrow: 1 }
})

const SKILLS: { id: string; name: string; variants?: number; fav?: boolean }[] = [
  { id: '1', name: '爆灵术', variants: 4 }, { id: '2', name: '爆破箭' }, { id: '3', name: '奔踏' },
  { id: '4', name: '鞭笞藤蔓' }, { id: '5', name: '冰川长枪' }, { id: '6', name: '冰川之刺', variants: 2 },
  { id: '7', name: '冰风暴', fav: true }, { id: '8', name: '冰裂掌' }, { id: '9', name: '冰墙', variants: 2 },
  { id: '10', name: '冰霜飞镖' }, { id: '11', name: '冰霜射击' }, { id: '12', name: '冰霜新星', variants: 3, fav: true },
  { id: '13', name: '冰屑' }, { id: '14', name: '赤炼收割' }, { id: '15', name: '炽焰战吼' },
  { id: '16', name: '磁性齐射' }, { id: '17', name: '弹幕', variants: 3 }, { id: '18', name: '刀刃之雨' },
  { id: '19', name: '电光散射' }, { id: '20', name: '电弧', variants: 5 }, { id: '21', name: '电殛箭' },
  { id: '22', name: '电流场' }, { id: '23', name: '电球' }, { id: '24', name: '电涌榴弹' },
  { id: '25', name: '冻结齐射' }, { id: '26', name: '毒爆箭' }, { id: '27', name: '毒性领域' },
  { id: '28', name: '锻造之锤' }, { id: '29', name: '法术节魔' }, { id: '30', name: '法术图腾' },
  { id: '31', name: '风暴漩涡', variants: 2 }, { id: '32', name: '风雷钟' }, { id: '33', name: '高爆榴弹' },
  { id: '34', name: '贯甲弹药' }, { id: '35', name: '寒冰弹', variants: 3 }, { id: '36', name: '寒冰之捷' }
]

const DIMS = [
  { key: 'particle', label: '粒子', desc: '主体视觉特效（含风力扰动与贴花）。', on: true },
  { key: 'trail', label: '轨迹', desc: '投射物拖尾与轨迹。', on: true },
  { key: 'light', label: '灯光', desc: '技能光源与打光。', on: true },
  { key: 'shake', label: '屏幕震动', desc: '施放与命中时的镜头震动。', on: true },
  { key: 'pack', label: '特效包', desc: '打击、充能等特效包。', on: true },
  { key: 'sound', label: '声音', desc: '技能音效（默认保留）。', on: false }
]

export default function FxPage() {
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('全部')
  const [query, setQuery] = useState('')

  const visible = useMemo(
    () => SKILLS.filter(s =>
      (filter === '全部' || (filter === '收藏' ? s.fav : checked.has(s.id))) &&
      (!query || s.name.includes(query))
    ),
    [filter, query, checked]
  )

  const toggle = (id: string) => {
    const next = new Set(checked)
    next.has(id) ? next.delete(id) : next.add(id)
    setChecked(next)
  }

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={4}>
          <Section variant="section" padding={3}>
            <VStack gap={3}>
              <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
                <Heading level={3}>技能屏蔽</Heading>
                <Text type="supporting" color="secondary">显示 {visible.length}/{SKILLS.length}，已选 {checked.size}</Text>
              </HStack>
              <Text type="supporting" color="secondary">
                勾选技能即屏蔽其特效；维度默认跟随右侧全局设置，可按技能自定义。
              </Text>

              <HStack gap={2} vAlign="center" wrap="wrap">
                <StackItem size="fill">
                  <TextInput label="搜索技能" isLabelHidden value={query} onChange={setQuery}
                    placeholder="搜索技能（中/繁/英）…" hasClear />
                </StackItem>
                <Button variant="secondary" size="sm" label="全选" onClick={() => setChecked(new Set(SKILLS.map(s => s.id)))} />
                <Button variant="secondary" size="sm" label="反选"
                  onClick={() => setChecked(new Set(SKILLS.filter(s => !checked.has(s.id)).map(s => s.id)))} />
                <Button variant="ghost" size="sm" label="清空" isDisabled={checked.size === 0} onClick={() => setChecked(new Set())} />
              </HStack>

              <HStack gap={1.5} wrap="wrap">
                {['收藏', '全部', '已选'].map(f => (
                  <ToggleButton key={f} size="sm" label={f} isPressed={filter === f} onPressedChange={() => setFilter(f)} />
                ))}
              </HStack>

              {visible.length === 0 ? (
                <EmptyState title="没有匹配技能" description="当前过滤与搜索条件下没有技能。"
                  actions={<Button label="清空筛选" variant="secondary" onClick={() => { setFilter('全部'); setQuery('') }} />} />
              ) : (
                <Grid columns={3} gap={2}>
                  {visible.map(s => (
                    <Section key={s.id} variant="section" padding={2} xstyle={styles.cell}>
                      <HStack gap={2} vAlign="center">
                        <CheckboxInput label={s.name} isLabelHidden value={checked.has(s.id)} onChange={() => toggle(s.id)} />
                        <Icon icon={CubeIcon} size="sm" xstyle={styles.icon} />
                        <HStack gap={2} vAlign="baseline" xstyle={styles.name}>
                          <Text type="body" size="sm" maxLines={1}>{s.name}</Text>
                          {s.variants && <Text type="supporting" color="secondary">×{s.variants}</Text>}
                        </HStack>
                        <IconButton variant="ghost" size="sm" label="按此技能自定义维度"
                          icon={<Icon icon={Cog6ToothIcon} size="sm" />} onClick={() => {}} />
                        <IconButton variant="ghost" size="sm" label={s.fav ? '取消收藏' : '收藏'}
                          icon={<Icon icon={StarIcon} size="sm" />} onClick={() => {}} />
                      </HStack>
                    </Section>
                  ))}
                </Grid>
              )}
            </VStack>
          </Section>
        </LayoutContent>
      }
      end={
        <LayoutPanel width={320} padding={4}>
          <VStack gap={5}>
            <VStack gap={3}>
              <Text type="label">屏蔽维度</Text>
              <Text type="supporting" color="secondary">作用于全部已勾选技能；点技能卡上的齿轮可单独自定义。</Text>
              <VStack gap={3}>
                {DIMS.map(d => (
                  <HStack key={d.key} gap={3} vAlign="start" justify="between">
                    <VStack gap={0.5}>
                      <Text type="body" size="sm" weight="semibold" display="block">{d.label}</Text>
                      <Text type="supporting" color="secondary" display="block">{d.desc}</Text>
                    </VStack>
                    <Switch label={d.label} isLabelHidden value={d.on} onChange={() => {}} />
                  </HStack>
                ))}
              </VStack>
              <HStack gap={2}>
                <Button variant="primary" size="sm" label="应用" />
                <Button variant="secondary" size="sm" label="还原官方文件" />
              </HStack>
              <Text type="supporting" color="secondary">
                还原仅撤销特效补丁（大类与定向技能），补丁工具页不受影响。
              </Text>
            </VStack>

            <Divider variant="subtle" />

            <VStack gap={3}>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="neutral" label="未应用" />
                <Text type="body" size="sm">未应用</Text>
              </HStack>
              <Text type="supporting" color="warning">尚未设置游戏安装目录，配置后即可应用补丁。</Text>
              <Button variant="secondary" size="sm" label="前往设置" width="100%" />
            </VStack>
          </VStack>
        </LayoutPanel>
      }
    />
  )
}
