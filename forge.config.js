const { FusesPlugin } = require('@electron-forge/plugin-fuses')
const { FuseV1Options, FuseVersion } = require('@electron/fuses')

/**
 * Electron Forge 统一打包配置（团队所有 Electron 应用共用同一套命令：start / package / make）
 * - 构建走 @electron-forge/plugin-vite，保留 vite/react 生态
 * - makers：win=Squirrel，mac=DMG，通用 ZIP
 * - resources/ 经 extraResource 放进 Contents/Resources（asar 外，运行时按 process.resourcesPath 读）
 * author: wangjie
 */
module.exports = {
  packagerConfig: {
    name: 'PoePocket',
    asar: true,
    appBundleId: 'com.wangjie.poepocket',
    extraResource: ['resources']
  },
  rebuildConfig: {},
  makers: [
    new (require('@electron-forge/maker-squirrel').MakerSquirrel)({ name: 'PoePocket', setupExe: 'PoePocket-Setup.exe' }),
    new (require('@electron-forge/maker-dmg').MakerDMG)({}, ['darwin']),
    new (require('@electron-forge/maker-zip').MakerZIP)({}, ['darwin', 'win32'])
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-vite',
      config: {
        build: [
          { entry: 'src/main/index.ts', config: 'vite.main.config.ts', target: 'main' },
          { entry: 'src/preload/index.ts', config: 'vite.preload.config.ts', target: 'preload' }
        ],
        renderer: [{ name: 'main_window', config: 'vite.renderer.config.ts' }]
      }
    },
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true
    })
  ]
}
