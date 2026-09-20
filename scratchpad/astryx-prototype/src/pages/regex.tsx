// 正则工具：照现行结构 —— 场景分段（通用词缀/商店筛选/换界石/石板/遗物/收藏）；
// 主区词缀条件组（含组逻辑说明 + 包含组/排除组两个按钮）与测试预览；右侧游戏搜索串（0/250 + 复制 + 公式名 + 收藏）（作者 wangjie）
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
import { IconButton } from '@astryxdesign/core/IconButton'
import { Icon } from '@astryxdesign/core/Icon'
import { Badge } from '@astryxdesign/core/Badge'
import { TextInput } from '@astryxdesign/core/TextInput'
import { TextArea } from '@astryxdesign/core/TextArea'
import { CodeBlock } from '@astryxdesign/core/CodeBlock'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { PlusIcon, StarIcon } from '@heroicons/react/24/outline'

const SCENES = ['通用词缀', '商店筛选', '换界石', '石板', '遗物', '收藏']

interface Group {
  id: string
  kind: '包含' | '排除'
  terms: string[]
}

export default function RegexPage() {
  const [scene, setScene] = useState('通用词缀')
  const [groups, setGroups] = useState<Group[]>([])
  const [name, setName] = useState('')

  const output = groups.length === 0 ? '' :
    groups.map(g => (g.kind === '排除' ? '!' : '') + '"' + g.terms.join('|') + '"').join(' ')

  const addGroup = (kind: '包含' | '排除') =>
    setGroups([...groups, { id: String(Date.now()), kind, terms: kind === '包含' ? ['裂隙中怪物數量'] : ['怪物傷害'] }])

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={4}>
          <VStack gap={4}>
            <SegmentedControl label="场景" value={scene} onChange={v => setScene(v as string)}>
              {SCENES.map(s => <SegmentedControlItem key={s} value={s} label={s} />)}
            </SegmentedControl>

            <Section variant="section" padding={3}>
              <VStack gap={3}>
                <Heading level={3}>词缀条件组</Heading>
                <Text type="supporting" color="secondary">
                  组与组之间是「且」（都要满足）；一组内多个词缀是「或」（任一命中）；排除组命中即淘汰。带 # 的词缀可填数值下限。
                </Text>

                {groups.length === 0 ? (
                  <VStack gap={3}>
                    <Text type="supporting" color="secondary">还没有条件组，点下方按钮添加</Text>
                    <HStack gap={2}>
                      <Button variant="secondary" size="sm" label="包含组（且）"
                        icon={<Icon icon={PlusIcon} size="sm" />} onClick={() => addGroup('包含')} />
                      <Button variant="secondary" size="sm" label="排除组（非）"
                        icon={<Icon icon={PlusIcon} size="sm" />} onClick={() => addGroup('排除')} />
                    </HStack>
                  </VStack>
                ) : (
                  <VStack gap={3}>
                    {groups.map(g => (
                      <Section key={g.id} variant="muted" padding={3}>
                        <VStack gap={2}>
                          <HStack justify="between" vAlign="center">
                            <Badge variant={g.kind === '排除' ? 'red' : 'neutral'} label={g.kind === '排除' ? '排除组（非）' : '包含组（且）'} />
                            <Button variant="ghost" size="sm" label="删除组"
                              onClick={() => setGroups(groups.filter(x => x.id !== g.id))} />
                          </HStack>
                          <HStack gap={1.5} wrap="wrap">
                            {g.terms.map(t => <Badge key={t} variant="neutral" label={t} />)}
                          </HStack>
                          <TextInput label="添加词缀" isLabelHidden placeholder="搜索词缀，回车加入本组" value="" onChange={() => {}} />
                        </VStack>
                      </Section>
                    ))}
                    <HStack gap={2}>
                      <Button variant="secondary" size="sm" label="包含组（且）"
                        icon={<Icon icon={PlusIcon} size="sm" />} onClick={() => addGroup('包含')} />
                      <Button variant="secondary" size="sm" label="排除组（非）"
                        icon={<Icon icon={PlusIcon} size="sm" />} onClick={() => addGroup('排除')} />
                    </HStack>
                  </VStack>
                )}
              </VStack>
            </Section>

            <Section variant="section" padding={3}>
              <VStack gap={3}>
                <Heading level={3}>测试预览</Heading>
                <Text type="supporting" color="secondary">粘贴物品文本（游戏内 Ctrl+C），命中行按游戏内高亮效果显示</Text>
                <TextArea label="测试文本" isLabelHidden rows={5} value="" placeholder="粘贴物品词缀文本测试匹配效果" onChange={() => {}} />
              </VStack>
            </Section>
          </VStack>
        </LayoutContent>
      }
      end={
        <LayoutPanel width={340} padding={4}>
          <VStack gap={4}>
            <Heading level={3}>游戏搜索串</Heading>
            <Text type="supporting" color="secondary">语料语言：繁中客户端（在设置页「客户端语言」修改）</Text>

            {output ? (
              <CodeBlock code={output} language="text" container="section" size="sm" hasLanguageLabel={false} />
            ) : (
              <Section variant="muted" padding={3}>
                <Text type="supporting" color="secondary">添加条件后生成</Text>
              </Section>
            )}

            <HStack justify="between" vAlign="center">
              <Text type="supporting" color={output.length > 250 ? 'error' : 'secondary'}>{output.length} / 250</Text>
              <Button variant="secondary" size="sm" label="复制" isDisabled={!output} />
            </HStack>

            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <TextInput label="公式名称" isLabelHidden value={name} onChange={setName} placeholder="公式名称" />
              </StackItem>
              <Button variant="secondary" size="sm" label="收藏" icon={<Icon icon={StarIcon} size="sm" />} isDisabled={!output} />
            </HStack>
          </VStack>
        </LayoutPanel>
      }
    />
  )
}
