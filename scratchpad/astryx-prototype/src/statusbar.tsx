// 状态条：数据与物价同步状态，高 24，照 pot 布局契约（作者 wangjie）
'use client'

import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Divider } from '@astryxdesign/core/Divider'
import * as stylex from '@stylexjs/stylex'

const styles = stylex.create({
  bar: { height: 24 } // design-allow 状态条高度由 pot 布局契约定义，非 Astryx 间距档
})

export default function StatusBar() {
  return (
    <>
      <Divider variant="subtle" />
      <HStack vAlign="center" gap={3} paddingInline={3} xstyle={styles.bar}>
        <HStack vAlign="center" gap={1.5}>
          <StatusDot variant="success" label="游戏数据已同步" />
          <Text type="body" size="sm" color="secondary">游戏数据 已同步</Text>
        </HStack>
        <HStack vAlign="center" gap={1.5}>
          <StatusDot variant="success" label="物价 3 分钟前更新" />
          <Text type="body" size="sm" color="secondary">物价 3 分钟前更新</Text>
        </HStack>
      </HStack>
    </>
  )
}
