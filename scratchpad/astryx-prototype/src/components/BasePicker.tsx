// 基底选择条：按类别分行的 chip 矩阵，一屏全览、一击直达；右上角折叠成一行摘要。
// 做装页与词缀页共用（现行两页同款交互）；做装页额外带物品等级行（作者 wangjie）
'use client'

import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { StackItem } from '@astryxdesign/core/Stack'
import { Section } from '@astryxdesign/core/Section'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { Badge } from '@astryxdesign/core/Badge'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { TextInput } from '@astryxdesign/core/TextInput'
import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  label: { width: 72, flexShrink: 0, textAlign: 'end' }, // design-allow 类别标签列宽，对齐现行 cs2-group-label
  chips: { flexGrow: 1, minWidth: 0 }
})

export interface BasePick {
  group: string
  base: string
}

/** 基底类别组：每行一个类别 + 该类别下全部基底，顺序照现行 CRAFT_GROUPS */
export const BASE_GROUPS: { label: string; bases: string[] }[] = [
  { label: '单手武器', bases: ['法杖', '单手锤', '权杖', '战矛'] },
  { label: '双手武器', bases: ['弓类', '长杖', '双手锤', '节杖', '战弩', '魔符'] },
  { label: '饰品', bases: ['项链', '戒指'] },
  { label: '腰带', bases: ['腰带'] },
  { label: '手套', bases: ['力', '敏', '智', '力敏', '力智', '敏智'] },
  { label: '鞋子', bases: ['力', '敏', '智', '力敏', '力智', '敏智'] },
  { label: '护甲', bases: ['力', '敏', '智', '力敏', '力智', '敏智', '力敏智'] },
  { label: '头盔', bases: ['力', '敏', '智', '力敏', '力智', '敏智'] },
  { label: '副手', bases: ['箭袋', '盾牌·力', '盾牌·力敏', '盾牌·力智', '轻盾', '法器'] },
  { label: '珠宝', bases: ['红玉', '翡翠', '蓝玉', '宝钻', '失落的红玉', '失落的翡翠', '失落的蓝玉', '失落的宝钻'] },
  { label: '药剂', bases: ['生命药剂', '魔力药剂', '咒符'] },
  { label: '遗物', bases: ['壶瓮遗物', '土罐遗物', '花瓶遗物', '封印遗物', '匣柜遗物', '挂毯遗物', '熏香遗物'] },
  { label: '石板', bases: ['裂隙石板', '先祖秘藏石板', '惊悸迷雾石板', '驱灵仪式石板', '能量辐照石板', '霸主石板', '深渊石板', '神庙石板'] },
  { label: '引路石', bases: ['引路石·低阶', '引路石·中阶', '引路石·高阶'] }
]

export const ILVL_PRESETS = [70, 75, 80, 81, 82]

/** 多基底组保留基底名；单基底组（手套/护甲…）的变体短名补上组名前缀 */
export function pickLabel(pick: BasePick | null): string | null {
  if (!pick) return null
  const group = BASE_GROUPS.find(g => g.label === pick.group)
  const multiBase = group ? group.bases.some(b => b.length > 3) : false
  return multiBase ? pick.base : `${pick.group}·${pick.base}`
}

export function BasePicker({
  pick, onPick, collapsed, onToggleCollapsed, ilvl, onIlvl
}: {
  pick: BasePick | null
  onPick: (p: BasePick) => void
  collapsed: boolean
  onToggleCollapsed: () => void
  /** 传入即渲染物品等级行（做装页用，词缀页不传） */
  ilvl?: number
  onIlvl?: (v: number) => void
}) {
  const selected = pickLabel(pick)

  return (
    <Section variant="section" padding={3}>
      <HStack gap={3} vAlign="start">
        <StackItem size="fill">
          {collapsed ? (
            <HStack gap={3} vAlign="center" paddingBlock={1}>
              <Text type="body" weight="semibold">{selected ?? '先选择基底类别'}</Text>
              {selected && ilvl != null && <Badge variant="neutral" label={`物品等级 ${ilvl}`} />}
            </HStack>
          ) : (
            <VStack gap={2}>
              {BASE_GROUPS.map(g => (
                <HStack key={g.label} gap={3} vAlign="start">
                  <Text type="supporting" color="secondary" xstyle={styles.label}>{g.label}</Text>
                  <HStack gap={1.5} wrap="wrap" xstyle={styles.chips}>
                    {g.bases.map(b => (
                      <ToggleButton
                        key={`${g.label}|${b}`}
                        size="sm"
                        label={b}
                        isPressed={pick?.group === g.label && pick?.base === b}
                        onPressedChange={() => onPick({ group: g.label, base: b })}
                      />
                    ))}
                  </HStack>
                </HStack>
              ))}
              {ilvl != null && onIlvl && (
                <HStack gap={3} vAlign="center">
                  <Text type="supporting" color="secondary" xstyle={styles.label}>物品等级</Text>
                  <HStack gap={1.5} wrap="wrap" vAlign="center" xstyle={styles.chips}>
                    {ILVL_PRESETS.map(L => (
                      <ToggleButton key={L} size="sm" label={String(L)} isPressed={ilvl === L} onPressedChange={() => onIlvl(L)} />
                    ))}
                    <TextInput label="物品等级" isLabelHidden size="sm" width={72} value={String(ilvl)}
                      onChange={v => onIlvl(Math.max(1, Math.min(100, Number(v) || 1)))} />
                  </HStack>
                </HStack>
              )}
            </VStack>
          )}
        </StackItem>
        <Button variant="ghost" size="sm" label={collapsed ? '展开' : '折叠'} onClick={onToggleCollapsed} />
      </HStack>
    </Section>
  )
}
