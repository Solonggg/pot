// 构建脚本：用 cc crate 直接编译开源 ooz（Oodle 兼容）C++ 源码为静态库并静态链接。
// 不依赖 cmake、不依赖游戏自带 oo2core.dll——PoE2 把 Oodle 静态编进 exe，磁盘上无该 dll，
// 故写回压缩必须自备开源 ooz（tiny-poe2smoother / LibGGPK3 补丁均用其产物，游戏接受）。
// author: wangjie
fn main() {
    // 对应 ooz/CMakeLists.txt 中 OOZ_SOURCES 里的 .cpp 集合（libooz 目标）。
    let srcs = [
        "bitknit.cpp",
        "compr_entropy.cpp",
        "compr_kraken.cpp",
        "compr_leviathan.cpp",
        "compr_match_finder.cpp",
        "compr_mermaid.cpp",
        "compr_multiarray.cpp",
        "compr_tans.cpp",
        "compress.cpp",
        "kraken.cpp",
        "lzna.cpp",
    ];
    let mut b = cc::Build::new();
    b.cpp(true).std("c++17").include("ooz");
    // 源码含中文注释，强制 UTF-8 解析，避免 MSVC 按本地代码页(936)误判导致语法错误。
    if b.get_compiler().is_like_msvc() {
        b.flag("/utf-8");
    } else {
        // ooz 大量将 byte* 强转为 uint32*/uint64* 做类型双关（依赖 MSVC 语义），
        // Clang/GCC -O3 默认开启 strict-aliasing 会误优化解压路径，必须关闭。
        b.flag("-fno-strict-aliasing");
        b.flag("-fwrapv");
    }
    if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("aarch64") {
        // Apple Silicon / ARM64 借 sse2neon.h 将 ooz 内 SSE2 内联指令映射到 NEON。
        for dir in ["/opt/homebrew/include", "/usr/local/include"] {
            if std::path::Path::new(dir).join("sse2neon.h").exists() {
                b.include(dir);
                break;
            }
        }
    }
    for s in srcs {
        b.file(format!("ooz/{s}"));
        println!("cargo:rerun-if-changed=ooz/{s}");
    }
    b.file("ooz_shim.cpp");
    println!("cargo:rerun-if-changed=ooz_shim.cpp");
    // kraken.cpp 自带一个命令行 main()，静态链接会与 Rust 的 main 冲突，重命名屏蔽掉。
    b.define("main", "ooz_cli_main_disabled");
    b.warnings(false).compile("ooz");
}
