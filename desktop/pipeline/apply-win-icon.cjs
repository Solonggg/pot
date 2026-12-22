/**
 * electron-builder afterPack hook：给 Windows 主程序 Pot.exe 注入 app 图标。
 * 配置 signAndEditExecutable:false（规避 wine），electron-builder 自身不编辑 exe；
 * 这里用纯 JS 的 resedit 直接清理既有图标组并写入单一 lang=1033 主图标组，跨平台生效，无需 wine。
 * 在 NSIS 打包前执行，故安装包内的 Pot.exe 也带新图标。
 * author: wangjie
 */
const fs = require('node:fs')
const path = require('node:path')

exports.default = async function (context) {
  if (context.electronPlatformName !== 'win32') return
  const ResEdit = await import('resedit')
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`)
  const icoPath = path.resolve(__dirname, '../build/icon.ico')

  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath))
  const res = ResEdit.NtExecutableResource.from(exe)
  const icon = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath))

  // 先清理既有全部语言的 RT_ICON(3) / RT_GROUP_ICON(14)，防止残留双语言（0 与 1033）图标组
  res.entries = res.entries.filter((e) => e.type !== 3 && e.type !== 14)

  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    1, // icon group ID（覆盖 electron 默认组）
    1033, // en-US
    icon.icons.map((i) => i.data)
  )
  res.outputResource(exe)
  fs.writeFileSync(exePath, Buffer.from(exe.generate()))
  console.log('[win-icon] injected app icon ->', path.basename(exePath))
}
