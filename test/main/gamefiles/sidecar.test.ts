import { describe, it, expect, vi, beforeEach } from 'vitest'

// 模拟 electron：sidecar.ts 依赖 app.isPackaged / getAppPath 解析 exe 路径。
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => 'C:/app' }
}))

// execFile 由测试逐用例注入行为。
const execFileMock = vi.fn()
vi.mock('child_process', () => ({
  execFile: (...args: unknown[]) => execFileMock(...args)
}))

// exe 存在性 / 临时 plan 文件写入：mock fs 相关调用。
vi.mock('fs', () => ({
  existsSync: () => true,
  mkdtempSync: () => 'C:/tmp/pot-plan-x',
  writeFileSync: vi.fn(),
  rmSync: vi.fn()
}))

import { list, extract, apply, SidecarError } from '@main/gamefiles/sidecar'

/** 让下一次 execFile 回调返回给定 stdout / err。 */
function nextExec(stdout: string, err: Error | null = null, stderr = ''): void {
  execFileMock.mockImplementationOnce((_exe, _args, _opts, cb) => cb(err, stdout, stderr))
}

beforeEach(() => {
  execFileMock.mockReset()
})

describe('sidecar JSON 协议解析', () => {
  it('list 解析末行 JSON', async () => {
    nextExec('{"ok":true,"count":2,"files":[{"path":"a","size":10,"bundle":"B"}]}\n')
    const r = await list('F:/g/Bundles2')
    expect(r.ok).toBe(true)
    expect(r.count).toBe(2)
    expect(r.files[0]).toEqual({ path: 'a', size: 10, bundle: 'B' })
  })

  it('list --filter 透传参数', async () => {
    nextExec('{"ok":true,"count":0,"files":[]}')
    await list('F:/g/Bundles2', 'metadata/')
    const args = execFileMock.mock.calls[0][1] as string[]
    expect(args).toEqual(['list', 'F:/g/Bundles2', '--filter', 'metadata/'])
  })

  it('多行输出只取最后一行 JSON（容忍前置日志）', async () => {
    nextExec('some warning line\n{"ok":true,"count":1,"files":[]}\n')
    const r = await list('F:/g/Bundles2')
    expect(r.count).toBe(1)
  })

  it('extract 空路径直接返回，不调用 sidecar', async () => {
    const r = await extract('F:/g/Bundles2', 'C:/out', [])
    expect(r).toEqual({ ok: true, extracted: [], failures: [] })
    expect(execFileMock).not.toHaveBeenCalled()
  })

  it('extract 解析成功 / 失败明细', async () => {
    nextExec('{"ok":false,"extracted":["C:/out/a"],"failures":[{"path":"b","error":"缺失"}]}')
    const r = await extract('F:/g/Bundles2', 'C:/out', ['a', 'b'])
    expect(r.ok).toBe(false)
    expect(r.extracted).toEqual(['C:/out/a'])
    expect(r.failures[0]).toEqual({ path: 'b', error: '缺失' })
  })

  it('apply 把 plan 转 snake_case 传给 sidecar 并解析结果', async () => {
    nextExec('{"ok":true,"replaced":1,"bundleFile":"F:/g/Bundles2/Pot/0.bundle.bin","failures":[]}')
    const r = await apply('F:/g/Bundles2', {
      bundleName: 'Pot',
      replacements: [{ path: 'data/x.datc64', srcFile: 'C:/src/x' }]
    })
    expect(r.ok).toBe(true)
    expect(r.replaced).toBe(1)
    // 校验写入 plan 的内容为 snake_case
    const fs = await import('fs')
    const written = (fs.writeFileSync as unknown as { mock: { calls: unknown[][] } }).mock.calls
    const planJson = JSON.parse(written[written.length - 1][1] as string)
    expect(planJson).toEqual({
      bundle_name: 'Pot',
      replacements: [{ path: 'data/x.datc64', src_file: 'C:/src/x' }]
    })
  })

  it('sidecar 非 0 退出抛 SidecarError，带退出码与 stderr', async () => {
    const err = Object.assign(new Error('Command failed'), { code: 1 })
    nextExec('', err, '致命错误')
    await expect(list('F:/g/Bundles2')).rejects.toMatchObject({
      name: 'SidecarError',
      code: 1,
      stderr: '致命错误'
    })
  })

  it('输出非法 JSON 抛 SidecarError', async () => {
    nextExec('not json at all')
    await expect(list('F:/g/Bundles2')).rejects.toBeInstanceOf(SidecarError)
  })
})
