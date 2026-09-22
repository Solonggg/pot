# 设计：目录拆分

## 方案

### 1. 文件移动（`git mv`，保留历史）

| 现在 | 搬到 |
|---|---|
| `src/`、`test/`、`pipeline/`、`tools/`、`build/` | `desktop/` 下同名 |
| `package.json`、`package-lock.json`、`tsconfig.json`、`tsconfig.node.json`、`tsconfig.web.json`、`electron.vite.config.ts`、`vitest.config.ts`、`electron-builder.yml` | `desktop/` 下同名 |
| `resources/game.db`、`resources/patches.json` | `shared/data/` |
| `resources/fx-assets/*`（6 个子目录） | `shared/assets/` |
| `resources/brand/pot-app-icon.png` | `shared/assets/brand/` |
| `resources/bin/`、`sql-wasm.wasm`、`dat-schema-slim.json`、`terms.json`、`brand/pot-titlebar-mark.ico` | `desktop/resources/` |

不入库的 `node_modules/`、`out/`、`dist/` 直接 `mv` 进 `desktop/`，不重新安装。

桌面工程内部的相对位置不变（`src/`、`pipeline/`、`resources/` 仍是兄弟目录），所以
`electron.vite.config.ts`、`vitest.config.ts`、`tsconfig*.json`、`tools/run.cjs` 里的别名，以及
`src/main/datasync/*` 对 `../../../pipeline/lib/*` 的引用都不用改。

### 2. 运行时读 `shared/` 的位置

新增 `desktop/src/main/lib/paths.ts`，只导出一个函数：

```ts
/** shared/ 下的文件路径：打包后在安装包 Resources/shared，开发时在桌面工程上一级的 shared/。 */
export function sharedPath(...segments: string[]): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'shared', ...segments)
    : join(app.getAppPath(), '..', 'shared', ...segments)
}
```

改用它的 5 处（原来各自写了开发/打包两套路径）：

| 文件 | 原来 | 改为 |
|---|---|---|
| `gamedata/sqlite.ts` `bundledDbPath` | `app.asar.unpacked/resources/game.db` | `sharedPath('data', 'game.db')` |
| `icons/index.ts` | `.../resources/fx-assets` | `sharedPath('assets')` |
| `datasync/items-domain.ts` | 同上 | `sharedPath('assets')` |
| `datasync/gamedetails-domain.ts` | 同上 | `sharedPath('assets')` |
| `patches/service.ts` `bundledFile` | `resources/patches.json` | `sharedPath('data', 'patches.json')` |

只属于桌面的资源（`bin/`、`sql-wasm.wasm`、`dat-schema-slim.json`、`terms.json`、标题栏图标）读取代码不动。

### 3. 打包配置 `electron-builder.yml`

- 保留 `files: resources/**`、`asarUnpack: resources/**`（桌面专用资源，打包布局不变）。
- 新增 `extraResources: [{ from: ../shared, to: shared, filter: ['data/**', 'assets/**'] }]`，
  打包后落在 `Pot.app/Contents/Resources/shared/`（Windows 为安装目录 `resources/shared/`）。这里是真实文件，
  不在 asar 里，`bundledDbPath` 注释里提到的「asar 虚拟路径 mtime 不准」问题也就不存在了。
- `mac.signIgnore` 增加 `Resources/shared/`，理由与现有的 `app.asar.unpacked/resources/` 一条相同：数据文件不需要逐个签名。

### 4. 数据管线与测试

- 管线 12 个脚本里的 `resolve(ROOT, 'resources/game.db')`、`'resources/fx-assets'`、`'resources/patches.json'`
  改为 `'../shared/data/game.db'`、`'../shared/assets'`、`'../shared/data/patches.json'`；`terms.json`、`bin/` 不变。
- 测试里读共用数据的路径同样改；模拟 `app.getAppPath()` 的测试（`detail-new-schema`、`db-writer`、`translate-sanitize`）
  把假库、假公告放到模拟桌面目录的上一级 `shared/data/`。

### 5. 其他引用

- `.gitignore`：`pipeline/**/cache/`、`tools/*`、`!tools/bundle-compress/`、`tools/bundle-compress/target/` 前加 `desktop/`。
- `scratchpad/ui-redesign-prototype/proto.css` 的字体路径 `../../src/...` 改为 `../../desktop/src/...`。
- 界面文案 `renderer/src/main.tsx` 里「请检查 resources/game.db 是否完整」改为 `shared/data/game.db`；
  代码注释里写着旧位置的同步改掉。
- 命令：`AGENTS.md`、`CLAUDE.md`、`README.md`、`.vibeflow/config.json` 改为在 `desktop/` 下执行。
- 现行文档（`doc/README.md`、`doc/standards/`、`doc/architecture/`、`doc/product/README.md`、
  `doc/requirements/20260716-regex-v3.md`）里的路径加 `desktop/` 前缀，共用数据改为 `shared/...`；
  `doc/README.md` 加一句：历史文档中的路径是拆分前的位置。

## 取舍

| 备选 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| `extraResources` 把 `shared/` 放到安装包 `Resources/shared/` | electron-builder 官方支持工程外目录；真实文件，mtime 准确；读取代码只改一个函数 | 打包后路径变了，老用户升级后第一次启动会按「打包库换了」清一次工作副本（任何换库的版本都会这样） | 采用 |
| 用 `files` 的 `from: ../shared` 塞回 `app.asar.unpacked/resources/` | 打包后路径不变 | `files` 从工程目录外取文件的支持不明确，打包出错风险高 | 放弃 |
| 符号链接 `desktop/resources/fx-assets -> ../../shared/assets` | 代码一行不改 | Windows 上 git 符号链接要额外配置，`dist:win` 在 Windows 机器上跑 | 放弃 |

## 影响面

- 代码：新增 `desktop/src/main/lib/paths.ts`；改 5 个主进程文件、`electron-builder.yml`、12 个管线脚本、若干测试和注释。
- 数据：`game.db` 字节不变，只换位置。
- 兼容：用户 `userData` 不变；打包版升级后第一次启动会重建一次工作副本（原因见取舍）。
- 风险：
  1. 打包后找不到 `shared/`——`dist:mac` 实际打包启动验证；Windows 用同一配置，留真机回归。
  2. 漏改的旧路径——按验收标准 6 全仓搜索。
  3. `node_modules` 挪位后原生依赖或 `.bin` 失效——搬完先跑 typecheck 和一次 `npx electron --version`，不行再 `npm ci`。

## 测试策略（验收标准 → 测试层）

| 验收标准 | 测试层 | 怎么验 | 证据形式 |
|---|---|---|---|
| 1 顶层目录 | 命令检查 | `git ls-files \| cut -d/ -f1 \| sort -u` | `evidence/layout.log` |
| 2 各目录内容 | 命令检查 | `ls shared/data shared/assets desktop/resources` | `evidence/layout.log` |
| 3 四条命令全过、用例数不变 | 单元测试 + 构建 | `desktop/` 下跑四条命令，与 `evidence/baseline-before.log` 对比文件数和用例数 | `evidence/verify-after.log` |
| 4 开发模式截图 | 实机冒烟 | `POT_SHOT` 截 prices、items、mods 三页 | `evidence/shot-*.png` |
| 5 打包版 | 实机冒烟 | `npm run dist:mac` 后检查 `Contents/Resources/shared/`，启动打包版截图物品页 | `evidence/dist-mac.log` + `evidence/shot-dist-items.png` |
| 6 无旧路径残留 | 命令检查 | `grep` 旧路径，限定在代码和现行文档 | `evidence/grep-old-paths.log` |
| 7 新命令能跑 | 命令检查 | 按 `.vibeflow/config.json` 的新 unit 命令跑一遍 | `evidence/verify-after.log` |
