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

- `list <bundles2Dir> [--filter <prefix>]`
  列出 index 内全部文件路径（`--filter` 按小写路径前缀过滤）。
  输出：`{ok, count, files:[{path,size,bundle}]}`
- `extract <bundles2Dir> <outDir> <path...>`
  提取指定文件到 outDir（文件名取 basename，冲突自动加序号前缀）。
  输出：`{ok, extracted:[...], failures:[{path,error}]}`
- `apply <bundles2Dir> <planJson>`
  按计划替换文件集：新内容写入单一自建 bundle（默认 `Pot/0.bundle.bin`），改写 index 指向。
  planJson：`{"replacements":[{"path","src_file"}], "bundle_name":"Pot"}`
  原子写（临时文件 + rename）。**不负责备份**（备份由 TS 层做）。
  输出：`{ok, replaced, bundle_file, failures:[{path,error}]}`

## 构建

```bash
# 需要：Rust (x86_64-pc-windows-msvc)、VS BuildTools（cl.exe，供 cc 编译 ooz）
cargo build --release
# 产物：target/release/pot-bundle.exe，拷到 ../../resources/bin/pot-bundle.exe
```

`.cargo/config.toml` 已开启 `crt-static`，产出无需 VC++ 运行库的独立 exe。

## ooz 来源

`ooz/` 为开源 Oodle 兼容 (de)compressor（Kraken/Mermaid/Leviathan/LZNA/Bitknit），
取自 `poe_bundle` crate 内 vendored 副本。`ooz_shim.cpp` 提供 `extern "C"` 桥接，
`kraken.cpp` 自带的 CLI `main()` 在构建时被 `-Dmain=...` 屏蔽。
