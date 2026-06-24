/**
 * electron-builder afterAllArtifactBuild hook：给 .dmg 文件本身打上 app 图标（Finder custom icon）。
 * electron-builder 默认只设 dmg 卷图标，.dmg 文件在 Finder 仍是通用磁盘映像图标，此 hook 补齐。
 * 仅 macOS 生效；只改 resource fork / FinderInfo，不动 dmg 数据 fork（不影响 blockmap 与 latest-mac.yml 的 sha512）。
 * author: wangjie
 */
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

exports.default = async function (context) {
  if (process.platform !== 'darwin') return
  const dmgs = (context.artifactPaths || []).filter((p) => p.endsWith('.dmg'))
  if (!dmgs.length) return

  const png = path.resolve(__dirname, '../build/icon.png')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dmg-icon-'))
  const icns = path.join(tmp, 'icon.icns')
  const rsrc = path.join(tmp, 'icon.rsrc')
  execFileSync('sips', ['-s', 'format', 'icns', png, '--out', icns])
  execFileSync('sips', ['-i', icns]) // 把图标写入 icns 文件自身的 resource fork
  fs.writeFileSync(rsrc, execFileSync('DeRez', ['-only', 'icns', icns]))

  for (const dmg of dmgs) {
    execFileSync('Rez', ['-append', rsrc, '-o', dmg])
    execFileSync('SetFile', ['-a', 'C', dmg])
    console.log('[dmg-icon] applied app icon ->', path.basename(dmg))
  }
}
