// ooz 的 C 语言桥接层：把 C++ 名字修饰隐藏掉，导出稳定的 extern "C" 符号，
// 供 Rust FFI 在任意工具链（MSVC / GCC）下按同一组名字链接。
// author: wangjie
#include "stdafx.h"
#include "compress.h"

// GetCompressedBufferSizeNeeded 定义在 compress.cpp 里，但没有对外头声明，此处补声明。
int GetCompressedBufferSizeNeeded(int size);

// 压缩单个 block。codec_id=9 为 Mermaid（游戏写回实测采用）。
// 返回压缩后字节数（<0 表示失败）。src_window_base 传 src 自身即可（无字典）。
extern "C" int ooz_compress_block(int codec_id, unsigned char* src, unsigned char* dst,
                                  int src_size, int level) {
    return CompressBlock(codec_id, (uint8*)src, (uint8*)dst, src_size, level, 0, (uint8*)src, 0);
}

// 查询压缩 size 字节所需的输出缓冲上限（含 overrun padding）。
extern "C" int ooz_compressed_bufsize(int size) {
    return GetCompressedBufferSizeNeeded(size);
}
