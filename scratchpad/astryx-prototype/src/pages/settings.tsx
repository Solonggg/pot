// 设置：照现行结构 —— 单页滚动，游戏卡与数据同步卡一屏并列可见（不做分区导航，避免多一次点击）；
// 右侧系统说明卡（版本 / 数据来源 / 免责声明）（作者 wangjie）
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
import { TextInput } from '@astryxdesign/core/TextInput'
import { Selector } from '@astryxdesign/core/Selector'
import { Divider } from '@astryxdesign/core/Divider'
import { StatusDot } from '@astryxdesign/core/StatusDot'

const LEAGUES = [
  { value: 'aldur', label: 'Runes of Aldur' },
  { value: 'aldur-hc', label: 'HC Runes of Aldur' },
  { value: 'standard', label: '永久' },
  { value: 'hardcore', label: '永久专家' }
]

const CLIENT_LANGS = [
  { value: 'tw', label: '繁體中文' },
  { value: 'en', label: 'English' }
]

const SYNC_DOMAINS = [
  { key: 'leagues', label: '联盟赛季', source: '官方 trade2 + poe2scout' },
  { key: 'modifier', label: '词缀', source: '官方 trade2' },
  { key: 'craft', label: '做装数据', source: 'poe2db' },
  { key: 'gamedetails', label: '技能/通货/暗金详情', source: 'poe2db' },
  { key: 'items', label: '物品图鉴', source: 'poe2db' },
  { key: 'fx', label: '特效分类', source: 'poe2db' },
  { key: 'prices', label: '实时物价', source: 'poe2scout 全量' }
]

/** 设置行：左标签 + 右控件，行间分隔线 */
function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <>
      <HStack justify="between" vAlign="center" gap={4} paddingBlock={3}>
        <VStack gap={0.5}>
          <Text type="body" weight="semibold" display="block">{label}</Text>
          {hint && <Text type="supporting" color="secondary" display="block">{hint}</Text>}
        </VStack>
        {children}
      </HStack>
      <Divider variant="subtle" />
    </>
  )
}

export default function SettingsPage() {
  const [gamePath, setGamePath] = useState('')
  const [league, setLeague] = useState('aldur')
  const [clientLang, setClientLang] = useState('tw')
  const [hotkey, setHotkey] = useState('CommandOrControl+Shift+F')

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={4}>
          <VStack gap={4}>
            <Section variant="section" padding={4}>
              <VStack gap={3}>
                <VStack gap={0.5}>
                  <Heading level={3}>游戏</Heading>
                  <Text type="supporting" color="secondary">设置游戏安装目录、默认联盟与客户端语言，供汉化补丁 / 特效屏蔽使用。</Text>
                </VStack>

                <HStack gap={2} vAlign="center">
                  <StackItem size="fill">
                    <TextInput label="游戏安装目录" isLabelHidden value={gamePath} onChange={setGamePath}
                      placeholder="游戏安装目录，如：D:\SteamLibrary\steamapps\common\Path of Exile 2" />
                  </StackItem>
                  <Button variant="secondary" size="sm" label="浏览…" />
                  <Button variant="primary" size="sm" label="自动识别" />
                </HStack>

                <VStack gap={0}>
                  <Row label="默认联盟">
                    <Selector label="默认联盟" isLabelHidden width={240} options={LEAGUES} value={league} onChange={setLeague} />
                  </Row>
                  <Row label="客户端语言">
                    <Selector label="客户端语言" isLabelHidden width={240} options={CLIENT_LANGS} value={clientLang} onChange={setClientLang} />
                  </Row>
                  <HStack justify="between" vAlign="center" gap={4} paddingBlock={3}>
                    <Text type="body" weight="semibold">正则速取热键</Text>
                    <TextInput label="热键" isLabelHidden width={280} value={hotkey} onChange={setHotkey} />
                  </HStack>
                </VStack>

                <Text type="supporting" color="secondary">
                  全局热键呼出正则收藏速取浮层，点击即复制；清空 = 禁用（Electron 加速键格式，如 CommandOrControl+Shift+F）
                </Text>
              </VStack>
            </Section>

            <Section variant="section" padding={4}>
              <VStack gap={3}>
                <HStack justify="between" vAlign="start" gap={4}>
                  <VStack gap={0.5}>
                    <Heading level={3}>数据同步</Heading>
                    <Text type="supporting" color="secondary">手动触发各数据域同步；也可点右上「全部同步」逐域串行批量执行。</Text>
                  </VStack>
                  <Button variant="primary" size="sm" label="全部同步" />
                </HStack>

                <VStack gap={2}>
                  {SYNC_DOMAINS.map(d => (
                    <Section key={d.key} variant="muted" padding={3}>
                      <HStack justify="between" vAlign="center" gap={3}>
                        <Text type="body" size="sm">{d.label}（{d.source}）</Text>
                        <HStack gap={3} vAlign="center">
                          <HStack gap={1.5} vAlign="center">
                            <StatusDot variant="neutral" label="尚未同步" />
                            <Text type="supporting" color="secondary">尚未同步</Text>
                          </HStack>
                          <Button variant="secondary" size="sm" label="同步" />
                        </HStack>
                      </HStack>
                    </Section>
                  ))}
                </VStack>
              </VStack>
            </Section>
          </VStack>
        </LayoutContent>
      }
      end={
        <LayoutPanel width={340} padding={4}>
          <VStack gap={5}>
            <Heading level={3}>系统说明</Heading>

            <VStack gap={1}>
              <Text type="label">应用版本</Text>
              <Text type="body" size="sm" color="secondary">开发版 · v0.1.0</Text>
            </VStack>

            <VStack gap={1}>
              <Text type="label">数据来源</Text>
              <Text type="body" size="sm" color="secondary">
                词缀 / 技能 / 通货等游戏数据来自 poe2db；实时物价来自 poe2scout；补丁公告与市场接口来自 pathofexile2.com 官方。
              </Text>
            </VStack>

            <VStack gap={1}>
              <Text type="label">免责声明</Text>
              <Text type="body" size="sm" color="secondary">本工具与 Grinding Gear Games 无关，为非官方工具。</Text>
            </VStack>
          </VStack>
        </LayoutPanel>
      }
    />
  )
}
