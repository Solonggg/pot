/**
 * ITEM_CLASS_GROUPS（src/shared/items.ts，UI 渲染用 TS 复制体）与
 * CLASS_GROUPS（pipeline/lib/items.mjs，管线抓取入库源）镜像一致性校验：
 * 两处组序、组内分类序与成员必须逐项相等（items.ts 文件头注释声明的约定），
 * 此前只靠人工同步，本测试把漂移变成显式失败。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { ITEM_CLASS_GROUPS } from '@shared/items'
import { CLASS_GROUPS } from '../../pipeline/lib/items.mjs'

describe('ITEM_CLASS_GROUPS 与 pipeline CLASS_GROUPS 镜像一致', () => {
  it('组名顺序一致', () => {
    expect(Object.keys(ITEM_CLASS_GROUPS)).toEqual(Object.keys(CLASS_GROUPS as Record<string, string[]>))
  })

  it('各组分类 slug 列表逐项一致（含顺序）', () => {
    for (const [group, slugs] of Object.entries(ITEM_CLASS_GROUPS)) {
      expect((CLASS_GROUPS as Record<string, string[]>)[group], `组 ${group}`).toEqual(slugs)
    }
  })
})
