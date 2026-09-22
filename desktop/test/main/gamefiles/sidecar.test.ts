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
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
  rmSync: vi.fn()
}))

import { join } from 'path'
import { list, extract, extractMapped, apply, SidecarError } from '@main/gamefiles/sidecar'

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

  it('list 多前缀数组：重复 --filter 逐个透传', async () => {
    nextExec('{"ok":true,"count":0,"files":[]}')
    await list('F:/g/Bundles2', ['metadata/particles/', 'metadata/effects/spells/'])
    const args = execFileMock.mock.calls[0][1] as string[]
    expect(args).toEqual([
      'list',
      'F:/g/Bundles2',
      '--filter',
      'metadata/particles/',
      '--filter',
      'metadata/effects/spells/'
    ])
  })

  it('extract 支持 --index 与 --paths-file 选项透传（顺序：--index 在前）', async () => {
    nextExec('{"ok":true,"extracted":["C:/out/a"],"failures":[]}')
    await extract('F:/g/Bundles2', 'C:/out', ['a'], {
      indexFile: 'C:/bak/_.index.bin',
      pathsFile: 'C:/tmp/paths.txt'
    })
    const args = execFileMock.mock.calls[0][1] as string[]
    expect(args).toEqual([
      'extract',
      'F:/g/Bundles2',
      'C:/out',
      '--index',
      'C:/bak/_.index.bin',
      '--paths-file',
      'C:/tmp/paths.txt',
      'a'
    ])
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
      replacements: [{ path: 'data/x.datc64', src_file: 'C:/src/x' }],
      additions: []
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

describe('extractMapped paths-file 单次提取 + 下标映射', () => {
  /** 生成 n 个形如 data/p<i>.dat 的路径。 */
  function genPaths(n: number): string[] {
    return Array.from({ length: n }, (_, i) => `data/p${i}.dat`)
  }

  /** 让下一次 execFile 返回一批 extracted（磁盘路径 = out 目录 + basename，用 join 与实现一致）。 */
  function nextExtract(outDir: string, paths: string[]): void {
    const extracted = paths.map((p) => join(outDir, p.split('/').pop() as string))
    nextExec(JSON.stringify({ ok: true, extracted, failures: [] }))
  }

  /** 读 writeFileSync mock 最后一次写入（paths 文件内容）。 */
  async function lastWritten(): Promise<{ file: string; content: string }> {
    const fs = await import('fs')
    const calls = (fs.writeFileSync as unknown as { mock: { calls: unknown[][] } }).mock.calls
    const last = calls[calls.length - 1]
    return { file: last[0] as string, content: last[1] as string }
  }

  it('单次调用：全部路径写 paths 文件（LF 分隔），一次 execFile 带 --paths-file，按下标映射', async () => {
    const paths = genPaths(3)
    nextExtract('C:/work', paths)
    const map = await extractMapped('F:/g/Bundles2', 'C:/work', paths)
    expect(execFileMock).toHaveBeenCalledTimes(1)
    const args = execFileMock.mock.calls[0][1] as string[]
    expect(args[0]).toBe('extract')
    expect(args[2]).toBe('C:/work')
    const pf = args.indexOf('--paths-file')
    expect(pf).toBeGreaterThan(0)
    // 无位置参数路径（全部走 paths 文件），且不带 --index。
    expect(args).toHaveLength(5)
    expect(args).not.toContain('--index')
    // paths 文件内容：LF 分隔（无 CRLF），行序与输入一致。
    const w = await lastWritten()
    expect(w.file).toBe(args[pf + 1])
    expect(w.content).toBe('data/p0.dat\ndata/p1.dat\ndata/p2.dat')
    expect(w.content).not.toContain('\r')
    expect(map).toEqual({
      'data/p0.dat': join('C:/work', 'p0.dat'),
      'data/p1.dat': join('C:/work', 'p1.dat'),
      'data/p2.dat': join('C:/work', 'p2.dat')
    })
    // 用后删除临时 paths 文件。
    const fs = await import('fs')
    const rmCalls = (fs.rmSync as unknown as { mock: { calls: unknown[][] } }).mock.calls
    expect(rmCalls.some((c) => c[0] === w.file)).toBe(true)
  })

  it('大批路径（250）仍是一次 execFile（不再 100/块分块）', async () => {
    const paths = genPaths(250)
    nextExtract('C:/work', paths)
    const map = await extractMapped('F:/g/Bundles2', 'C:/work', paths)
    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect(Object.keys(map)).toHaveLength(250)
    expect(map['data/p249.dat']).toBe(join('C:/work', 'p249.dat'))
  })

  it('同 basename 不覆盖：extracted 按 sidecar 返回（N_ 前缀）严格下标映射', async () => {
    // en 与 tw 的 mods.datc64 同 basename：sidecar 对冲突文件加 N_ 前缀但顺序不变。
    const paths = ['data/balance/mods.datc64', 'data/balance/traditional chinese/mods.datc64']
    nextExec(
      JSON.stringify({
        ok: true,
        extracted: [join('C:/work', 'mods.datc64'), join('C:/work', '1_mods.datc64')],
        failures: []
      })
    )
    const map = await extractMapped('F:/g/Bundles2', 'C:/work', paths)
    expect(map['data/balance/mods.datc64']).toBe(join('C:/work', 'mods.datc64'))
    expect(map['data/balance/traditional chinese/mods.datc64']).toBe(
      join('C:/work', '1_mods.datc64')
    )
  })

  it('indexFile 透传 --index（从备份基线 index 提原始内容）', async () => {
    const paths = genPaths(2)
    nextExtract('C:/work', paths)
    await extractMapped('F:/g/Bundles2', 'C:/work', paths, 'C:/bak/_.index.bin')
    const args = execFileMock.mock.calls[0][1] as string[]
    const ix = args.indexOf('--index')
    expect(ix).toBeGreaterThan(0)
    expect(args[ix + 1]).toBe('C:/bak/_.index.bin')
  })

  it('extracted 数量与输入路径数不符 → 抛结构化 SidecarError', async () => {
    const paths = genPaths(3)
    // 只返回 2 个，触发断言失败。
    nextExec(JSON.stringify({ ok: true, extracted: ['C:/o/a', 'C:/o/b'], failures: [] }))
    await expect(extractMapped('F:/g/Bundles2', 'C:/work', paths)).rejects.toMatchObject({
      name: 'SidecarError'
    })
  })

  it('空路径：不调用 sidecar，返回空映射', async () => {
    const map = await extractMapped('F:/g/Bundles2', 'C:/work', [])
    expect(map).toEqual({})
    expect(execFileMock).not.toHaveBeenCalled()
  })
})
