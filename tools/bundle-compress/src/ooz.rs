//! 开源 ooz（Oodle 兼容）FFI 封装：仅暴露解压与 Mermaid 压缩两项能力。
//! author: wangjie
use anyhow::{bail, Result};
use std::os::raw::c_int;

extern "C" {
    /// 解压一个 Oodle block；返回写入 dst 的字节数，<0 为失败。
    fn Ooz_Decompress(src_buf: *const u8, src_len: u32, dst: *mut u8, dst_size: usize) -> i32;
    /// 桥接层导出：压缩单 block（codec 9 = Mermaid），返回压缩后字节数，<=0 失败。
    fn ooz_compress_block(
        codec_id: c_int,
        src: *mut u8,
        dst: *mut u8,
        src_size: c_int,
        level: c_int,
    ) -> c_int;
    /// 桥接层导出：压缩 size 字节所需的输出缓冲上限。
    fn ooz_compressed_bufsize(size: c_int) -> c_int;
}

/// Mermaid 压缩器编号（游戏写回实测采用）。
pub const CODEC_MERMAID: c_int = 9;
/// 压缩级别：1（SuperFast），与 tiny-poe2smoother 一致，速度优先且游戏接受。
pub const COMPRESS_LEVEL: c_int = 1;

/// 解压一个 block 到 dst_size 字节。
pub fn decompress(src: &[u8], dst_size: usize) -> Result<Vec<u8>> {
    // 预留 64 字节 overrun 余量，ooz 解码可能越界写少量字节。
    let mut out = vec![0u8; dst_size + 64];
    let wrote = unsafe {
        Ooz_Decompress(
            src.as_ptr(),
            src.len() as u32,
            out.as_mut_ptr(),
            dst_size,
        )
    };
    if wrote < 0 {
        bail!("ooz 解压失败，返回码 {wrote}");
    }
    out.truncate(dst_size);
    Ok(out)
}

/// Mermaid 压缩一个 block，返回压缩字节。
pub fn compress_block(chunk: &[u8]) -> Result<Vec<u8>> {
    let cap = unsafe { ooz_compressed_bufsize(chunk.len() as c_int) };
    if cap <= 0 {
        bail!("ooz 压缩缓冲容量无效：{cap}");
    }
    // CompressBlock 会读写 src（就地），传入可变副本。
    let mut src = chunk.to_vec();
    let mut out = vec![0u8; cap as usize];
    let n = unsafe {
        ooz_compress_block(
            CODEC_MERMAID,
            src.as_mut_ptr(),
            out.as_mut_ptr(),
            src.len() as c_int,
            COMPRESS_LEVEL,
        )
    };
    if n <= 0 {
        bail!("ooz 压缩失败，返回码 {n}");
    }
    out.truncate(n as usize);
    Ok(out)
}
