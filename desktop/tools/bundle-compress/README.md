# pot-bundle sidecar

PoE2 `Bundles2/` 写回 sidecar：解析/读取/替换 `_.index.bin` 与 `*.bundle.bin`。
TS 主进程通过子进程（JSON in/out）调用，产物 exe 落 `resources/bin/pot-bundle.exe`。

作者：wangjie

## 为什么是 Rust + 开源 ooz，而不是 C# + LibBundle3

设计文档最初设想用 C# `LibGGPK3.LibBundle3`（据称自带 ooz 压缩原生库）。实证否定了这一前提：

- `LibBundle3` 通过 `[DllImport("oo2core")]` 调用**专有 Oodle** 原生库，并不自带开源 ooz。
- PoE2 把 Oodle **静态编进游戏 exe**，磁盘上（含游戏根目录）**没有 `oo2core*.dll`**。
- 实测：C# 用 LibBundle3 连 `_.index.bin` 都打不开（`DllNotFoundException: oo2core`），因为 index 本身是 Oodle 压缩的，解压即需该 dll。

因此写回压缩必须**自备开源 ooz**（Kraken/Mermaid 兼容实现）——这正是本机已实际运行的
tiny-poe2smoother / A大词缀补丁（LibGGPK3 目录）所用产物，游戏接受。本 sidecar：

- 结构与写回机制照抄 tiny-poe2smoother `bundle.rs`（权威参考），仅保留 Steam 松散目录分支。
- 压缩/解压用 vendored 开源 ooz（`ooz/` 目录，源自 `poe_bundle` crate 的 ooz），经 `cc` 直接编译静态链接，**不依赖 cmake、不依赖任何外部 dll**。
- 产物为 `crt-static` 独立 exe：只依赖 Windows 系统 dll，无需 VC++ 运行库。

## 命令行接口

所有子命令结果为单行 JSON 输出到 stdout（UTF-8 无 BOM）。失败时 exit code 非 0，
stdout 仍给 `{"ok":false,"error":"..."}`，stderr 打印同样的错误。

**root 多态**：所有命令第一个参数 `<root>`——以 `.ggpk` 结尾（大小写不敏感）且是文件 →
官方独立客户端 Content.ggpk 容器模式（读容器内虚拟路径 `Bundles2/...`）；否则按 Steam
Bundles2 松散目录（loose）。两模式 list/extract/index 输出同形。

- `list <root> [--filter <prefix>]`
  列出 index 内全部文件路径（`--filter` 按小写路径前缀过滤）。
  输出：`{ok, count, files:[{path,size,bundle}]}`
- `extract <root> <outDir> [--index <file>] [--paths-file <f>] <path...>`
  提取指定文件到 outDir（文件名取 basename，冲突自动加序号前缀）。
  `--index` 从指定磁盘 index 文件解析记录（数据 bundle 仍从 root 读）。
  输出：`{ok, extracted:[...], failures:[{path,error}]}`
- `apply <root> <planJson>`
  按计划替换文件集。planJson：`{"replacements":[{"path","src_file"}], "bundle_name":"Pot"}`
  - loose：新内容写入单一自建 bundle（默认 `Pot/0.bundle.bin`），原子改写 index。
  - ggpk：内存构建 patched index + 扁平自建 bundle（`Pot.bundle.bin`），向 Content.ggpk
    尾部追加补丁并翻父指针；输出多带 `ggpk_meta`（还原元数据）。
  **不负责备份**（备份由 TS 层做）。
  输出：`{ok, replaced, bundle_file, failures:[...], ggpk_meta?}`
- `index <root> [--out <file>]`
  读当前生效原始 index 字节，输出 `{ok, sha256, size}`；`--out` 时原子写字节到该文件。
- `restore-ggpk <root> <metaJson>`
  ggpk 还原：翻回 Bundles2 指针 + 条件截断补丁尾部（幂等）。metaJson 即 apply 的 `ggpk_meta`。
  输出：`{ok}`

## 构建

```bash
# Windows：Rust (x86_64-pc-windows-msvc)、VS BuildTools（cl.exe，供 cc 编译 ooz）
cargo build --release
# 产物：target/release/pot-bundle.exe，拷到 ../../resources/bin/pot-bundle.exe

# macOS (Apple Silicon)：brew install sse2neon + Rust (aarch64-apple-darwin)
cargo build --release
# 产物：target/release/pot-bundle，拷到 ../../resources/bin/pot-bundle（并可复制到 ~/.local/bin/pot-bundle）
```

`.cargo/config.toml` 已开启 `crt-static`，产出无需 VC++ 运行库的独立 exe。

## ooz 来源

`ooz/` 为开源 Oodle 兼容 (de)compressor（Kraken/Mermaid/Leviathan/LZNA/Bitknit），
取自 `poe_bundle` crate 内 vendored 副本。`ooz_shim.cpp` 提供 `extern "C"` 桥接，
`kraken.cpp` 自带的 CLI `main()` 在构建时被 `-Dmain=...` 屏蔽。
