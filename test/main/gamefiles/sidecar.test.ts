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

describe('extractMapped 分块提取 + 下标映射', () => {
  /** 生成 n 个形如 data/p<i>.dat 的路径。 */
  function genPaths(n: number): string[] {
    return Array.from({ length: n }, (_, i) => `data/p${i}.dat`)
  }

  /** 让下一次 execFile 返回一批 extracted（磁盘路径 = out 目录 + basename，用 join 与实现一致）。 */
  function nextExtract(outDir: string, paths: string[]): void {
    const extracted = paths.map((p) => join(outDir, p.split('/').pop() as string))
    nextExec(JSON.stringify({ ok: true, extracted, failures: [] }))
  }

  it('≤100 路径单块：一次 execFile，按下标映射', async () => {
    const paths = genPaths(3)
    nextExtract(join('C:/work', 'chunk_0'), paths)
    const map = await extractMapped('F:/g/Bundles2', 'C:/work', paths)
    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect(map).toEqual({
      'data/p0.dat': join('C:/work', 'chunk_0', 'p0.dat'),
      'data/p1.dat': join('C:/work', 'chunk_0', 'p1.dat'),
      'data/p2.dat': join('C:/work', 'chunk_0', 'p2.dat')
    })
  })

  it('>100 路径分块：每块 ≤100、块数正确、各块独立子目录', async () => {
    const paths = genPaths(250) // 100 + 100 + 50 → 3 块
    // 依次为 chunk_0 / chunk_1 / chunk_2 预置返回。
    for (let c = 0, start = 0; start < paths.length; c++, start += 100) {
      nextExtract(join('C:/work', `chunk_${c}`), paths.slice(start, start + 100))
    }
    const map = await extractMapped('F:/g/Bundles2', 'C:/work', paths)
    expect(execFileMock).toHaveBeenCalledTimes(3)
    // 每块 outDir 是独立子目录 chunk_N。
    const call0Args = execFileMock.mock.calls[0][1] as string[]
    const call1Args = execFileMock.mock.calls[1][1] as string[]
    expect(call0Args[0]).toBe('extract')
    expect(call0Args[2]).toBe(join('C:/work', 'chunk_0'))
    expect(call1Args[2]).toBe(join('C:/work', 'chunk_1'))
    // 每块路径数 ≤ 100（前两块 100，末块 50）。
    expect((execFileMock.mock.calls[0][1] as string[]).slice(3)).toHaveLength(100)
    expect((execFileMock.mock.calls[2][1] as string[]).slice(3)).toHaveLength(50)
    // 全量映射齐全，下标对应正确。
    expect(Object.keys(map)).toHaveLength(250)
    expect(map['data/p0.dat']).toBe(join('C:/work', 'chunk_0', 'p0.dat'))
    expect(map['data/p149.dat']).toBe(join('C:/work', 'chunk_1', 'p149.dat'))
    expect(map['data/p249.dat']).toBe(join('C:/work', 'chunk_2', 'p249.dat'))
  })

  it('跨块同 basename 不覆盖：两块各含 mods.datc64 映射到不同磁盘文件', async () => {
    // 构造 150 个路径，其中第 0 与第 100 basename 同为 mods.datc64（分属 en/tw 目录）。
    const paths = genPaths(150)
    paths[0] = 'data/balance/mods.datc64'
    paths[100] = 'data/balance/traditional chinese/mods.datc64'
    nextExtract(join('C:/work', 'chunk_0'), paths.slice(0, 100))
    nextExtract(join('C:/work', 'chunk_1'), paths.slice(100, 150))
    const map = await extractMapped('F:/g/Bundles2', 'C:/work', paths)
    // en 在 chunk_0、tw 在 chunk_1，磁盘文件互不覆盖。
    expect(map['data/balance/mods.datc64']).toBe(join('C:/work', 'chunk_0', 'mods.datc64'))
    expect(map['data/balance/traditional chinese/mods.datc64']).toBe(
      join('C:/work', 'chunk_1', 'mods.datc64')
    )
  })

  it('extracted 数量与块内路径数不符 → 抛结构化 SidecarError', async () => {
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
