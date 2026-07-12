/**
 * decodeEntities 单测（数据修复批次 1 回归锁）：poe2db 详情页词缀空行处产出无分号的 `<div>&nbsp</div>`，
 * 旧实现 `/&nbsp;/g` 因要求分号而漏解，导致 currency/item 详情三语残留字面「&nbsp」。
 * 本测覆盖无分号 nbsp、带分号 nbsp、大小写变体、以及不误吞紧随字母的边界情形。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { decodeEntities } from '../../pipeline/build-fx-skills/html.mjs'

describe('decodeEntities · nbsp 缺分号容错', () => {
  it('无分号 &nbsp（poe2db 真实形态 <div>&nbsp</div>）解为空格', () => {
    expect(decodeEntities('<div>&nbsp</div>'.replace(/<[^>]+>/g, ''))).toBe(' ')
    expect(decodeEntities('前&nbsp后')).toBe('前 后')
  })

  it('带分号 &nbsp; 仍解为空格', () => {
    expect(decodeEntities('前&nbsp;后')).toBe('前 后')
  })

  it('大小写变体（&NBSP / &NbSp）均解', () => {
    expect(decodeEntities('前&NBSP后')).toBe('前 后')
    expect(decodeEntities('前&NbSp;后')).toBe('前 后')
  })

  it('词边界防吞：&nbsp 紧随字母不误解', () => {
    expect(decodeEntities('&nbspx')).toBe('&nbspx')
  })

  it('其余实体（amp/lt/gt/quot/apos）不受影响', () => {
    expect(decodeEntities('a&amp;b')).toBe('a&b')
    expect(decodeEntities('&lt;tag&gt;')).toBe('<tag>')
    expect(decodeEntities('&quot;q&quot;')).toBe('"q"')
    expect(decodeEntities('it&apos;s')).toBe("it's")
  })

  it('数字实体仍解', () => {
    expect(decodeEntities('&#65;&#x42;')).toBe('AB')
  })
})
