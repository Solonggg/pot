/**
 * translateHtml 子进程编排分支测试（mock child_process.spawn）：
 * 「CLI 未安装」与「翻译失败」的错误分类是用户能否得到准确指引的关键，此前零覆盖。
 * 覆盖：成功、ENOENT（error 事件）、非 0 退出码 + 已知“命令未找到”串、非 0 退出码 + 其他 stderr。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'events'

const spawnMock = vi.hoisted(() => vi.fn())
vi.mock('child_process', () => ({ spawn: spawnMock }))

import { translateHtml } from '@main/patches/translator'

/** 可脚本化的假子进程：写入 stdout/stderr 后按指定方式收场 */
function fakeChild(script: (child: FakeChild) => void): FakeChild {
  const child = new EventEmitter() as FakeChild
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.stdin = Object.assign(new EventEmitter(), { write: vi.fn(), end: vi.fn() })
  // stdin.end 后异步走剧本，模拟真实子进程时序
  child.stdin.end = vi.fn(() => setImmediate(() => script(child)))
  return child
}
interface FakeChild extends EventEmitter {
  stdout: EventEmitter
  stderr: EventEmitter
  stdin: EventEmitter & { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> }
}

beforeEach(() => spawnMock.mockReset())

describe('translateHtml 子进程分支', () => {
  it('成功：stdout 即译文，且剥离 ``` 围栏', async () => {
    spawnMock.mockImplementation(() =>
      fakeChild((c) => {
        c.stdout.emit('data', '```html\n<p>你好</p>\n```')
        c.emit('close', 0)
      })
    )
    await expect(translateHtml('<p>hi</p>', 'claude')).resolves.toBe('<p>你好</p>')
  })

  it('ENOENT：报「未找到 <cmd> 命令」而非原始错误', async () => {
    spawnMock.mockImplementation(() =>
      fakeChild((c) => {
        const err = new Error('spawn claude ENOENT') as NodeJS.ErrnoException
        err.code = 'ENOENT'
        c.emit('error', err)
      })
    )
    await expect(translateHtml('<p>hi</p>', 'claude')).rejects.toThrow('未找到 claude 命令')
  })

  it('非 0 退出码 + cmd.exe「不是内部或外部命令」stderr：归类为未找到命令', async () => {
    spawnMock.mockImplementation(() =>
      fakeChild((c) => {
        c.stderr.emit('data', "'codex' is not recognized as an internal or external command")
        c.emit('close', 1)
      })
    )
    await expect(translateHtml('<p>hi</p>', 'codex')).rejects.toThrow('未找到 codex 命令')
  })

  it('非 0 退出码 + 其他 stderr：报退出码与截断的 stderr', async () => {
    spawnMock.mockImplementation(() =>
      fakeChild((c) => {
        c.stderr.emit('data', 'rate limited')
        c.emit('close', 2)
      })
    )
    await expect(translateHtml('<p>hi</p>', 'claude')).rejects.toThrow('claude 退出码 2：rate limited')
  })
})
