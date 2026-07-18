/**
 * 补丁操作日志单测：条目组装（前置拒绝不记 / 错误截断）、追加截断上限、损坏文件容错。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { appendOpLog, buildOpEntry, readOpLog } from '@main/gamefiles/oplog'

const TS = '2026-07-18T12:00:00.000Z'

describe('gamefiles 操作日志条目组装（buildOpEntry）', () => {
  it('apply 成功 → 记域与写回数', () => {
    expect(buildOpEntry('apply', { ok: true, replaced: 42 }, TS, 'l10n')).toEqual({
      ts: TS,
      op: 'apply',
      ok: true,
      domain: 'l10n',
      replaced: 42
    })
  })

  it('全关等价还原（apply + restored）→ 带 restored 标记', () => {
    expect(buildOpEntry('apply', { ok: true, restored: true }, TS, 'fx')).toEqual({
      ts: TS,
      op: 'apply',
      ok: true,
      domain: 'fx',
      restored: true
    })
  })

  it('restore 成功 → 无域', () => {
    expect(buildOpEntry('restore', { ok: true, restored: true }, TS)).toEqual({
      ts: TS,
      op: 'restore',
      ok: true,
      restored: true
    })
  })

  it('真实失败 → 记错误码 + 截断信息（120 字符）', () => {
    const long = 'x'.repeat(300)
    const e = buildOpEntry('apply', { ok: false, errorCode: 'failed', errorMessage: long }, TS, 'fxSkills')
    expect(e?.ok).toBe(false)
    expect(e?.error).toBe(`failed：${'x'.repeat(120)}`)
  })

  it('前置拒绝（游戏文件未动）→ null 不记', () => {
    for (const code of ['game-running', 'no-game-path', 'nothing-to-apply', 'op-in-flight'] as const) {
      expect(buildOpEntry('apply', { ok: false, errorCode: code }, TS, 'l10n')).toBeNull()
    }
  })
})

describe('gamefiles 操作日志读写（appendOpLog / readOpLog）', () => {
  it('追加新在前，超出 20 条截断', () => {
    const ud = mkdtempSync(join(tmpdir(), 'pot-oplog-test-'))
    for (let i = 0; i < 25; i++) {
      appendOpLog(ud, { ts: `2026-07-18T12:00:${String(i).padStart(2, '0')}.000Z`, op: 'apply', ok: true })
    }
    const log = readOpLog(ud)
    expect(log).toHaveLength(20)
    expect(log[0].ts).toBe('2026-07-18T12:00:24.000Z')
  })

  it('entry 为 null（前置拒绝）→ no-op 不落盘', () => {
    const ud = mkdtempSync(join(tmpdir(), 'pot-oplog-test-'))
    appendOpLog(ud, null)
    expect(readOpLog(ud)).toEqual([])
  })

  it('日志文件损坏（非数组 JSON）→ 读返回空表，追加自愈', () => {
    const ud = mkdtempSync(join(tmpdir(), 'pot-oplog-test-'))
    writeFileSync(join(ud, 'gamefiles-oplog.json'), '{"broken":true}')
    expect(readOpLog(ud)).toEqual([])
    appendOpLog(ud, { ts: TS, op: 'restore', ok: true })
    expect(readOpLog(ud)).toHaveLength(1)
  })
})
