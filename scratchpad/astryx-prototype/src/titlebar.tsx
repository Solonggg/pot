// 标题栏：品牌 / 联盟 / 拖拽空白 / 语言 / 窗口按钮，顺序照 src/renderer/src/App.tsx 的 titlebar（作者 wangjie）
'use client'

import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Selector } from '@astryxdesign/core/Selector'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Icon } from '@astryxdesign/core/Icon'
import { MinusIcon, StopIcon, XMarkIcon } from '@heroicons/react/24/outline'
import * as stylex from '@stylexjs/stylex'

const LEAGUES = [
  { value: 'aldur', label: 'Runes of Aldur' },
  { value: 'aldur-hc', label: 'HC Runes of Aldur' },
  { value: 'standard', label: '永久' },
  { value: 'hardcore', label: '永久专家' }
]

const LANGS = [
  { id: 'cn', label: '简中' },
  { id: 'tw', label: '繁中' },
  { id: 'en', label: 'English' }
]

const styles = stylex.create({
  bar: { height: 40 }, // design-allow 标题栏高度由 pot 布局契约定义，非 Astryx 间距档
  drag: { WebkitAppRegion: 'drag', flexGrow: 1 }, // design-allow Electron 窗口拖拽区
  noDrag: { WebkitAppRegion: 'no-drag' } // design-allow Electron 拖拽区内的可点区域
})

export default function TitleBar({
  league, lang, onLeagueChange, onLangChange
}: {
  league: string
  lang: string
  onLeagueChange: (v: string) => void
  onLangChange: (v: string) => void
}) {
  return (
    <HStack vAlign="center" gap={3} paddingInline={3} xstyle={styles.bar}>
      <Text type="label" weight="semibold">Pot</Text>

      <HStack xstyle={styles.noDrag}>
        <Selector
          label="联盟" isLabelHidden variant="ghost" size="sm" width={200}
          options={LEAGUES} value={league} onChange={onLeagueChange}
        />
      </HStack>

      <HStack xstyle={styles.drag} />

      <HStack gap={0.5} xstyle={styles.noDrag}>
        {LANGS.map(l => (
          <ToggleButton
            key={l.id} size="sm" label={l.label}
            isPressed={lang === l.id}
            onPressedChange={() => onLangChange(l.id)}
          />
        ))}
      </HStack>

      <HStack gap={0.5} xstyle={styles.noDrag}>
        <IconButton variant="ghost" size="sm" label="最小化" icon={<Icon icon={MinusIcon} size="sm" />} onClick={() => {}} />
        <IconButton variant="ghost" size="sm" label="最大化" icon={<Icon icon={StopIcon} size="sm" />} onClick={() => {}} />
        <IconButton variant="ghost" size="sm" label="关闭" icon={<Icon icon={XMarkIcon} size="sm" />} onClick={() => {}} />
      </HStack>
    </HStack>
  )
}
