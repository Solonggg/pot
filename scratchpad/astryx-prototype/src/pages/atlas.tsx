// 异界策略：照现行结构 —— 八玩法分段；主区概述（带版本徽标与版本变动提示）+ 推荐组合（档位·名称，
// 词缀带「未联动」标记）+ 天赋关键节点折叠区；右侧四块卡：我的策略 / 想要的词缀 / 排除词缀 / 仓库过滤串（作者 wangjie）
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
import { Badge } from '@astryxdesign/core/Badge'
import { Divider } from '@astryxdesign/core/Divider'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Selector } from '@astryxdesign/core/Selector'
import { CodeBlock } from '@astryxdesign/core/CodeBlock'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { TabList, Tab } from '@astryxdesign/core/TabList'

const MECHANICS = ['裂隙', '深渊', '祭坛（仪式）', '迷雾', '混沌试炼', '探险', '神庙（瓦尔）', '丝克玛试炼']

const PRESETS = [
  {
    id: '1', name: '毕业·裂隙密度',
    affixes: [
      { text: 'Unstable Breaches in Map spawn (1-3) additional Rare Monsters when Stabilised', linked: false },
      { text: '增加#%地圖內稀有裂痕怪物的效用', linked: true },
      { text: '裂痕增加#%怪物密度', linked: true },
      { text: '增加#%地圖內找到的物品稀有度', linked: true }
    ],
    desc: '稳定裂隙额外稀有怪 + 裂隙怪效用 + 裂隙群量，叠通用稀有度前缀，密度流拉满合石。'
  },
  {
    id: '2', name: '性价比·裂隙起步',
    affixes: [
      { text: 'Unstable Breaches in Map spawn (1-3) additional Rare Monsters when Stabilised', linked: false },
      { text: '增加#%地圖內找到的物品稀有度', linked: true }
    ],
    desc: '只保裂隙额外稀有怪 + 通用稀有度，便宜好合，前期起步够用。'
  }
]

export default function AtlasPage() {
  const [mech, setMech] = useState('裂隙')
  const [name, setName] = useState('')

  return (
    <Layout
      height="fill"
      defaultHasDividers
      header={
        <VStack padding={3} paddingBlockEnd={0}>
          <TabList label="玩法" value={mech} onChange={v => setMech(v ?? '裂隙')}>
            {MECHANICS.map(m => <Tab key={m} value={m} label={m} />)}
          </TabList>
        </VStack>
      }
      content={
        <LayoutContent padding={4}>
          <VStack gap={4}>
            <Section variant="section" padding={3}>
              <VStack gap={3}>
                <HStack justify="between" vAlign="start" gap={3}>
                  <Heading level={3}>{mech}</Heading>
                  <Badge variant="neutral" label="0.5.x Return of the Ancients" />
                </HStack>
                <Text type="body" color="secondary">
                  堆裂隙密度与碎片产出，刷 Breach Splinter 合 Breachstone 打 Xesht，副产戒指项链。
                  核心循环：石板保额外裂隙 + 密度 + 碎片量。
                </Text>
                <Section variant="muted" padding={3}>
                  <Text type="supporting" color="secondary">
                    0.5 版本 Clasped Hand 掉落价值大跌，相关词缀（contain additional Clasped Hand）与节点收益走低。
                  </Text>
                </Section>
              </VStack>
            </Section>

            <Section variant="section" padding={3}>
              <VStack gap={3}>
                <Heading level={3}>推荐组合</Heading>
                {PRESETS.map(p => (
                  <Section key={p.id} variant="muted" padding={3}>
                    <VStack gap={3}>
                      <Text type="body" weight="semibold">{p.name}</Text>
                      <HStack gap={1.5} wrap="wrap">
                        {p.affixes.map(a => (
                          <HStack key={a.text} gap={1} vAlign="center">
                            <Badge variant="neutral" label={a.text} />
                            {!a.linked && <Badge variant="orange" label="未联动" />}
                          </HStack>
                        ))}
                      </HStack>
                      <Text type="supporting" color="secondary">{p.desc}</Text>
                      <HStack gap={2}>
                        <Button variant="secondary" size="sm" label="套用到自定义" />
                        <Button variant="ghost" size="sm" label="生成过滤正则" />
                      </HStack>
                    </VStack>
                  </Section>
                ))}
              </VStack>
            </Section>

            <Section variant="section" padding={3}>
              <Collapsible
                trigger={
                  <HStack gap={2} vAlign="center">
                    <Heading level={3}>天赋关键节点</Heading>
                    <Badge variant="neutral" label="社区整理" />
                  </HStack>
                }
              >
                <VStack gap={1} paddingBlockStart={2}>
                  <Text type="supporting" color="secondary">· 裂隙群量 +#%（大节点，优先点满）</Text>
                  <Text type="supporting" color="secondary">· 裂隙内稀有怪掉落 +#%</Text>
                  <Text type="supporting" color="secondary">· 裂隙开启速度 +#%（配合密度流）</Text>
                </VStack>
              </Collapsible>
            </Section>
          </VStack>
        </LayoutContent>
      }
      end={
        <LayoutPanel width={380} padding={4}>
          <VStack gap={5}>
            <VStack gap={3}>
              <HStack justify="between" vAlign="center">
                <Text type="label">我的策略</Text>
                <Button variant="secondary" size="sm" label="新建" />
              </HStack>
              <Text type="supporting" color="secondary">尚无策略，搭好一套点保存即可留存</Text>
              <TextInput label="策略名称" isLabelHidden value={name} onChange={setName}
                placeholder="策略名称，如：崇高刷量 / 通货碑牌" />
            </VStack>

            <Divider variant="subtle" />

            <VStack gap={3}>
              <Text type="label">想要的词缀</Text>
              <Text type="supporting" color="secondary">
                含任一词缀的地图 / 碑牌会被仓库搜索框高亮；词缀池限定地图相关词缀
              </Text>
              <TextInput label="搜索词缀" isLabelHidden value="" onChange={() => {}} placeholder="搜索地图 / 碑牌词缀" />
              <HStack gap={2} vAlign="center">
                <StackItem size="fill">
                  <TextInput label="自定义词缀" isLabelHidden value="" onChange={() => {}} placeholder="自定义词缀文本（词缀未收录时手动加）" />
                </StackItem>
                <Button variant="secondary" size="sm" label="添加" />
              </HStack>
              <Text type="supporting" color="secondary">尚未添加</Text>
            </VStack>

            <Divider variant="subtle" />

            <VStack gap={3}>
              <Text type="label">排除词缀</Text>
              <Text type="supporting" color="secondary">含排除词缀的地图 / 碑牌不会被高亮（生成 !token）</Text>
              <TextInput label="搜索排除词缀" isLabelHidden value="" onChange={() => {}} placeholder="搜索要排除的词缀" />
              <Text type="supporting" color="secondary">尚未添加</Text>
            </VStack>

            <Divider variant="subtle" />

            <VStack gap={3}>
              <Text type="label">仓库过滤串</Text>
              <Text type="supporting" color="secondary">复制到游戏内仓库 / 市场搜索框即按策略高亮</Text>
              <HStack gap={2} vAlign="center">
                <Text type="supporting" color="secondary">regex.clientLang</Text>
                <StackItem size="fill">
                  <Selector label="客户端语言" isLabelHidden
                    options={[{ value: 'en', label: 'English 客户端' }, { value: 'tw', label: '繁體中文 客户端' }]}
                    value="en" onChange={() => {}} />
                </StackItem>
              </HStack>
              <Section variant="muted" padding={3}>
                <Text type="supporting" color="secondary">添加词缀后生成</Text>
              </Section>
              <HStack justify="between" vAlign="center">
                <Text type="supporting" color="secondary">0 / 250</Text>
                <HStack gap={2}>
                  <Button variant="secondary" size="sm" label="保存策略" />
                  <Button variant="primary" size="sm" label="复制" />
                </HStack>
              </HStack>
            </VStack>
          </VStack>
        </LayoutPanel>
      }
    />
  )
}
