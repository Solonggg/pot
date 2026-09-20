# gothic-dense —— 唯一允许的扩展层

`gothicDenseTheme.ts` 用 `defineTheme({extends: gothicTheme})` 扩展官方 gothic，只覆盖密度、字体、主色、焦点这几类取值，
`../gothic/` 下的文件一字不动。目录必须挨着 `gothic/` 放：源文件用相对路径 `../gothic/gothicTheme` 引基座。

`gothic-dense.{css,js,d.ts}` 由 `npm run design:theme` 生成，不手改。扩展主题的产物是平铺自包含的，
用它时只引 `gothic-dense.css`，不用再引 `gothic.css`。

## 产物 js 里没有图标注册表

CLI 靠扫源文件里的 `icons: 变量名` 决定要不要在生成的 js 里补一行图标导入。gothic-dense 的图标是从 `extends` 继承来的，
源文件里没有这个字段，所以扫不到，`gothic-dense.js` 既没有图标导入也没有 `icons`，构建命令上的
`--icons-specifier ../gothic/icons` 当前是空转（Astryx 锁 0.5.2，实测）。

这不影响用法：按 `../README.md` 的约定，app 直接引 TS 源文件 `gothicDenseTheme.ts`，`defineTheme` 在运行时会把 gothic 的
图标注册表合并进来。只有绕开约定去引 `gothic-dense.js` 才会丢图标。
