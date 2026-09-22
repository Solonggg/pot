/**
 * 游戏路径探测纯函数验证：vdf/acf 解析、注册表输出解析、启发式分类
 * 不测注册表 / 文件系统 I/O（依赖运行环境）
 */
import { describe, it, expect } from 'vitest'
import {
  parseLibraryFoldersVdf,
  parseAcfInstallDir,
  classifyPathByHeuristic,
  parseRegValue
} from '@main/game/detect'

describe('parseLibraryFoldersVdf（Steam 库根解析）', () => {
  it('多库 + 转义反斜杠还原为单反斜杠', () => {
    const vdf = `
"libraryfolders"
{
  "0"
  {
    "path"    "C:\\\\Program Files (x86)\\\\Steam"
    "label"   ""
  }
  "1"
  {
    "path"    "D:\\\\SteamLibrary"
  }
}
`
    expect(parseLibraryFoldersVdf(vdf)).toEqual([
      'C:\\Program Files (x86)\\Steam',
      'D:\\SteamLibrary'
    ])
  })

  it('无库时返回空数组', () => {
    expect(parseLibraryFoldersVdf('"libraryfolders" { }')).toEqual([])
  })

  it('不匹配 apps 段内的其它 path 键（仅取带引号的库 path）', () => {
    const vdf = '"path"  "E:\\\\Games"'
    expect(parseLibraryFoldersVdf(vdf)).toEqual(['E:\\Games'])
  })
})

describe('parseAcfInstallDir（appmanifest installdir 解析）', () => {
  it('取出 installdir', () => {
    const acf = `
"AppState"
{
  "appid"       "2694490"
  "installdir"  "Path of Exile 2"
}
`
    expect(parseAcfInstallDir(acf)).toBe('Path of Exile 2')
  })

  it('缺失 installdir 返回 null', () => {
    expect(parseAcfInstallDir('"AppState" { "appid" "2694490" }')).toBeNull()
  })
})

describe('classifyPathByHeuristic（按路径推断客户端）', () => {
  it('含 steamapps 反斜杠段判为 steam', () => {
    expect(
      classifyPathByHeuristic('D:\\SteamLibrary\\steamapps\\common\\Path of Exile 2')
    ).toBe('steam')
  })

  it('含 steamapps 正斜杠段判为 steam', () => {
    expect(classifyPathByHeuristic('/mnt/d/SteamLibrary/steamapps/common/Path of Exile 2')).toBe(
      'steam'
    )
  })

  it('steamapps 大小写不敏感', () => {
    expect(classifyPathByHeuristic('D:\\Games\\SteamApps\\common\\PoE2')).toBe('steam')
  })

  it('无 steamapps 段判为 standalone', () => {
    expect(
      classifyPathByHeuristic('C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2')
    ).toBe('standalone')
  })

  it('路径中出现 steamapps 但非独立目录段（如目录名恰含该词）仍需前后为分隔符', () => {
    // 'steamappsxyz' 不是独立段，判为 standalone
    expect(classifyPathByHeuristic('C:\\steamappsxyz\\PoE2')).toBe('standalone')
  })
})

describe('parseRegValue（reg query 输出解析）', () => {
  it('取 REG_SZ 值（含空格路径）', () => {
    const out = `
HKEY_CURRENT_USER\\Software\\Valve\\Steam
    SteamPath    REG_SZ    C:\\Program Files (x86)\\Steam
`
    expect(parseRegValue(out, 'SteamPath')).toBe('C:\\Program Files (x86)\\Steam')
  })

  it('取 REG_EXPAND_SZ 值', () => {
    const out = '    InstallLocation    REG_EXPAND_SZ    D:\\Games\\Path of Exile 2'
    expect(parseRegValue(out, 'InstallLocation')).toBe('D:\\Games\\Path of Exile 2')
  })

  it('值不存在返回 null', () => {
    expect(parseRegValue('ERROR: 系统找不到指定的注册表项或值。', 'SteamPath')).toBeNull()
  })
})
