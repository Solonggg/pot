// 补丁工具：照现行结构 —— 单一补丁选项列表（含「视距」档位 chip 与「暂时停用」标记），
// 应用 / 还原官方文件；状态卡（未应用 + 未设目录提示 + 前往设置）移到右侧，填上现行空着的右半屏（作者 wangjie）
'use client'

import { useState } from 'react'
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Section } from '@astryxdesign/core/Section'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { Switch } from '@astryxdesign/core/Switch'
import { Badge } from '@astryxdesign/core/Badge'
import { Divider } from '@astryxdesign/core/Divider'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'

const OPTIONS = [
  { key: 'cn', label: '简中化', note: '暂时停用', on: false, disabled: true },
  { key: 'calib', label: '用户校准', note: '暂时停用', on: false, disabled: true },
  { key: 't1', label: 'T 标记 T1 词缀', on: false },
  { key: 't2', label: 'T² 标记 T2 词缀', on: false },
  { key: 'price', label: '显示物品物价', on: false },
  { key: 'minimap', label: '小地图去迷雾', on: false },
  { key: 'atlas', label: '异界地图去迷雾', on: false }
]

const VIEW_DISTANCE = ['1×（默认）', '1.1×', '1.25×', '1.5×']

export default function L10nPage() {
  const [vd, setVd] = useState('1×（默认）')

  return (
    <Layout
      height="fill"
      contentWidth={640}
      content={
        <LayoutContent padding={4}>
          <Section variant="section" padding={3}>
            <VStack gap={3}>
              <VStack gap={0.5}>
                <Heading level={3}>补丁选项</Heading>
                <Text type="supporting" color="secondary">各项独立生效，直接修改游戏文件；关闭后下次应用自动移除。</Text>
              </VStack>

              <VStack gap={0}>
                {OPTIONS.map(o => (
                  <HStack key={o.key} justify="between" vAlign="center" gap={4} paddingBlock={3}>
                    <VStack gap={0.5}>
                      <Text type="body" weight="semibold" display="block">{o.label}</Text>
                      {o.note && <Text type="supporting" color="secondary" display="block">{o.note}</Text>}
                    </VStack>
                    <Switch label={o.label} isLabelHidden value={o.on} isDisabled={o.disabled}
                      disabledMessage="该项暂时停用" onChange={() => {}} />
                  </HStack>
                ))}

                <HStack justify="between" vAlign="center" gap={4} paddingBlock={3}>
                  <Text type="body" weight="semibold">视距</Text>
                  <HStack gap={1.5} wrap="wrap">
                    {VIEW_DISTANCE.map(v => (
                      <ToggleButton key={v} size="sm" label={v} isPressed={vd === v} onPressedChange={() => setVd(v)} />
                    ))}
                  </HStack>
                </HStack>
              </VStack>

              <Divider variant="subtle" />

              <HStack gap={2}>
                <Button variant="primary" size="sm" label="应用" />
                <Button variant="secondary" size="sm" label="还原官方文件" />
              </HStack>
            </VStack>
          </Section>
        </LayoutContent>
      }
      end={
        <LayoutPanel width={320} padding={4}>
          <VStack gap={5}>
            <VStack gap={3}>
              <Text type="label">补丁状态</Text>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="neutral" label="未应用" />
                <Text type="body" size="sm">未应用</Text>
              </HStack>
              <Text type="supporting" color="warning">尚未设置游戏安装目录，配置后即可应用补丁。</Text>
              <Button variant="secondary" size="sm" label="前往设置" width="100%" />
            </VStack>

            <Divider variant="subtle" />

            <VStack gap={3}>
              <Text type="label">当前客户端</Text>
              <MetadataList orientation="vertical" label={{ position: 'top' }}>
                <MetadataListItem label="客户端语言">繁體中文</MetadataListItem>
                <MetadataListItem label="安装目录">未设置</MetadataListItem>
                <MetadataListItem label="回写文件">_.pot.bundle</MetadataListItem>
              </MetadataList>
              <HStack gap={1.5} vAlign="center">
                <Badge variant="neutral" label="特效屏蔽独立应用" />
              </HStack>
              <Text type="supporting" color="secondary">
                特效屏蔽在其页面单独应用，与本页选项合并为一次写回，互不覆盖。
              </Text>
            </VStack>
          </VStack>
        </LayoutPanel>
      }
    />
  )
}
