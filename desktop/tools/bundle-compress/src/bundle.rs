//! Bundles2 读写引擎（Steam 松散目录版）。
//! 结构与写回机制照抄 tiny-poe2smoother bundle.rs（权威参考），仅保留 loose-bundle 分支，
//! 去掉 Content.ggpk / 磁盘缓存等无关本机场景的代码；压缩改走本仓 vendored 开源 ooz。
//! author: wangjie
use crate::ooz;
use anyhow::{anyhow, bail, Context, Result};
use byteorder::{LittleEndian, ReadBytesExt, WriteBytesExt};
use rayon::prelude::*;
use std::collections::HashMap;
use std::convert::TryFrom;
use std::fs;
use std::io::{Cursor, Read, Write};
use std::sync::Arc;
use std::path::{Path, PathBuf};

/// bundle 未压缩 chunk 大小（256KB，与游戏一致）。
const BUNDLE_CHUNK_SIZE: usize = 0x40000;
/// pack 头部固定字节数（prefix 后到 chunk 表前）。
const BUNDLE_FIXED_HEAD_SIZE_AFTER_PREFIX: usize = 48;
/// Mermaid 压缩器编号。
const OODLE_MERMAID_COMPRESSOR: u32 = 9;

/// index 中的单个文件记录。
#[derive(Debug, Clone)]
pub struct BundleFile {
    pub hash: u64,
    pub bundle_index: u32,
    /// 所在 bundle 名（Arc 共享：index 有 420 万条记录，逐条 String 分配实测拖慢 parse）。
    pub bundle_name: Arc<str>,
    pub offset: u32,
    pub size: u32,
    record_pos: usize,
}

/// 解析后的 index（保留原始未压缩字节以支持就地改写 + 重新打包）。
#[derive(Debug, Clone)]
pub struct BundleIndex {
    raw_decompressed: Vec<u8>,
    bundles: Vec<BundleInfo>,
    hash_mode: HashMode,
    files: HashMap<u64, BundleFile>,
    file_order: Vec<u64>,
    file_count_pos: usize,
    directory_bytes_compressed: Vec<u8>,
    directories: Vec<DirectoryRecord>,
    paths: Option<Vec<String>>,
}

#[derive(Debug, Clone)]
struct BundleInfo {
    name: String,
    uncompressed_size: u32,
    size_pos: usize,
}

#[derive(Debug, Clone, Copy)]
enum HashMode {
    Murmur64A,
    Fnv1A,
}

#[derive(Debug, Clone, Copy)]
struct DirectoryRecord {
    path_hash: u64,
    offset: u32,
    size: u32,
    _recursive_size: u32,
}

/// 带路径的文件条目（list / 定位用）。
#[derive(Debug, Clone)]
pub struct IndexedPath {
    pub path: String,
    pub file: BundleFile,
}

/// Bundles2 目录存取器（loose bundle）。
pub struct BundleStore {
    pub bundles_dir: PathBuf,
    pub index_path: PathBuf,
}

impl BundleStore {
    pub fn new(bundles2_dir: impl Into<PathBuf>) -> Self {
        let bundles_dir = bundles2_dir.into();
        let index_path = bundles_dir.join("_.index.bin");
        Self {
            bundles_dir,
            index_path,
        }
    }

    /// 以指定 index 文件（如 `_.index.high.bin` / `_.index.low.bin`）构造存取器。
    pub fn with_index(bundles2_dir: impl Into<PathBuf>, index_path: impl Into<PathBuf>) -> Self {
        Self {
            bundles_dir: bundles2_dir.into(),
            index_path: index_path.into(),
        }
    }

    /// 解析 index：读盘 → 解压 → parse。
    pub fn open_index(&self) -> Result<BundleIndex> {
        let bytes = fs::read(&self.index_path)
            .with_context(|| format!("读取 index 失败：{}", self.index_path.display()))?;
        let decompressed = decompress_bundle(&bytes).context("index 解压失败")?;
        BundleIndex::parse(decompressed)
    }

    pub fn bundle_path(&self, bundle_name: &str) -> PathBuf {
        self.bundles_dir.join(format!("{bundle_name}.bundle.bin"))
    }

    /// 读取并解压一个 bundle。
    pub fn read_bundle(&self, bundle_name: &str) -> Result<Vec<u8>> {
        let p = self.bundle_path(bundle_name);
        let bytes = fs::read(&p).with_context(|| format!("读取 bundle 失败：{}", p.display()))?;
        decompress_bundle(&bytes).with_context(|| format!("解压 bundle 失败：{}", p.display()))
    }

    /// 读取单个文件内容（保留为通用 API；extract 已改走按 bundle 分组的批量路径）。
    #[allow(dead_code)]
    pub fn read_file(&self, index: &BundleIndex, path: &str) -> Result<Vec<u8>> {
        let file = index
            .file_by_path(path)
            .ok_or_else(|| anyhow!("index 中找不到路径：{path}"))?;
        let bundle = self.read_bundle(&file.bundle_name)?;
        slice_file(&bundle, &file)
    }
}

impl BundleIndex {
    pub fn parse(raw_decompressed: Vec<u8>) -> Result<Self> {
        let mut cursor = Cursor::new(raw_decompressed.as_slice());
        let bundle_count = cursor.read_u32::<LittleEndian>()? as usize;
        let mut bundles = Vec::with_capacity(bundle_count);

        for _ in 0..bundle_count {
            let len = cursor.read_u32::<LittleEndian>()? as usize;
            let mut name = vec![0; len];
            cursor.read_exact(&mut name)?;
            let size_pos = usize::try_from(cursor.position())?;
            let uncompressed_size = cursor.read_u32::<LittleEndian>()?;
            bundles.push(BundleInfo {
                name: String::from_utf8(name).context("bundle 名非 UTF-8")?,
                uncompressed_size,
                size_pos,
            });
        }

        let file_count_pos = usize::try_from(cursor.position())?;
        let file_count = cursor.read_u32::<LittleEndian>()? as usize;
        let shared_names: Vec<Arc<str>> = bundles.iter().map(|b| Arc::from(b.name.as_str())).collect();
        let mut files = HashMap::with_capacity(file_count);
        let mut file_order = Vec::with_capacity(file_count);
        for _ in 0..file_count {
            let record_pos = usize::try_from(cursor.position())?;
            let hash = cursor.read_u64::<LittleEndian>()?;
            let bundle_index = cursor.read_u32::<LittleEndian>()?;
            let offset = cursor.read_u32::<LittleEndian>()?;
            let size = cursor.read_u32::<LittleEndian>()?;
            let bundle_name = shared_names
                .get(bundle_index as usize)
                .ok_or_else(|| anyhow!("文件引用了无效 bundle index {bundle_index}"))?
                .clone();
            file_order.push(hash);
            files.insert(
                hash,
                BundleFile {
                    hash,
                    bundle_index,
                    bundle_name,
                    offset,
                    size,
                    record_pos,
                },
            );
        }

        let (directories, directory_bytes_compressed, hash_mode) =
            if (cursor.position() as usize) >= raw_decompressed.len() {
                // `_.index.high.bin` / `_.index.low.bin` 不含目录段，固定走 Murmur64A 路径哈希。
                (Vec::new(), Vec::new(), HashMode::Murmur64A)
            } else {
                let directory_count = cursor.read_u32::<LittleEndian>()? as usize;
                let mut directories = Vec::with_capacity(directory_count);
                for _ in 0..directory_count {
                    directories.push(DirectoryRecord {
                        path_hash: cursor.read_u64::<LittleEndian>()?,
                        offset: cursor.read_u32::<LittleEndian>()?,
                        size: cursor.read_u32::<LittleEndian>()?,
                        _recursive_size: cursor.read_u32::<LittleEndian>()?,
                    });
                }
                let directory_bytes_compressed =
                    raw_decompressed[cursor.position() as usize..].to_vec();
                let hash_mode = match directories.first().map(|dir| dir.path_hash) {
                    Some(0xF42A94E69CFF42FE) => HashMode::Murmur64A,
                    Some(0x07E47507B4A92E53) => HashMode::Fnv1A,
                    Some(value) => bail!("不支持的 index name-hash 标志 {value:#x}"),
                    None => bail!("index 无目录记录"),
                };
                (directories, directory_bytes_compressed, hash_mode)
            };

        Ok(Self {
            raw_decompressed,
            bundles,
            hash_mode,
            files,
            file_order,
            file_count_pos,
            directory_bytes_compressed,
            directories,
            paths: None,
        })
    }

    pub fn file_by_path(&self, path: &str) -> Option<&BundleFile> {
        self.files.get(&self.name_hash(path))
    }

    fn name_hash(&self, path: &str) -> u64 {
        hash_path(self.hash_mode, path)
    }

    /// 按需构建全部文件路径（解压目录数据）。
    pub fn ensure_paths_built(&mut self) -> Result<&[String]> {
        if self.paths.is_some() {
            return Ok(self.paths.as_ref().unwrap());
        }
        let directory_bytes = decompress_bundle(&self.directory_bytes_compressed)
            .context("index 目录数据解压失败")?;
        let paths = build_paths_from_directories(&directory_bytes, &self.directories)?;
        self.paths = Some(paths);
        Ok(self.paths.as_ref().unwrap())
    }

    /// index 内文件顺序映射（写回时保持记录顺序稳定）。
    fn file_order_map(&self) -> HashMap<u64, usize> {
        self.file_order
            .iter()
            .enumerate()
            .map(|(index, hash)| (*hash, index))
            .collect()
    }

    /// 就地改写某文件记录的 bundle 指向 / 偏移 / 大小。
    pub fn update_file_record(
        &mut self,
        hash: u64,
        bundle_index: u32,
        offset: u32,
        size: u32,
    ) -> Result<()> {
        let file = self
            .files
            .get_mut(&hash)
            .ok_or_else(|| anyhow!("index 中找不到文件 hash：{hash:#x}"))?;
        file.bundle_index = bundle_index;
        file.offset = offset;
        file.size = size;
        file.bundle_name = Arc::from(
            self.bundles
                .get(bundle_index as usize)
                .ok_or_else(|| anyhow!("无效 bundle index {bundle_index}"))?
                .name
                .as_str(),
        );

        let pos = file.record_pos + 8; // 跳过 8 字节 hash
        let mut writer = Cursor::new(&mut self.raw_decompressed[pos..pos + 12]);
        writer.write_u32::<LittleEndian>(bundle_index)?;
        writer.write_u32::<LittleEndian>(offset)?;
        writer.write_u32::<LittleEndian>(size)?;
        Ok(())
    }

    /// 就地改写某 bundle 的未压缩大小字段。
    pub fn update_bundle_size(&mut self, bundle_index: u32, uncompressed_size: u32) -> Result<()> {
        let bundle = self
            .bundles
            .get_mut(bundle_index as usize)
            .ok_or_else(|| anyhow!("无效 bundle index {bundle_index}"))?;
        bundle.uncompressed_size = uncompressed_size;
        let mut writer =
            Cursor::new(&mut self.raw_decompressed[bundle.size_pos..bundle.size_pos + 4]);
        writer.write_u32::<LittleEndian>(uncompressed_size)?;
        Ok(())
    }

    /// 向文件表批量新增逻辑路径记录（一次 splice：文件表尾部之后是目录区等 ~40MB 字节，
    /// 逐条插入会把尾部搬移 N 次，数百条即数十 GB memmove，实测拖慢写回数秒）。
    /// 目录压缩块保持原样：运行时按路径 hash 查文件，list 仍只枚举官方目录块；
    /// 新增文件由补丁计划持有路径，不依赖 list 反查。
    fn insert_file_records(&mut self, records: &[(String, u32, u32, u32)]) -> Result<()> {
        if records.is_empty() {
            return Ok(());
        }
        let insert_pos = self.file_count_pos + 4 + self.file_order.len() * 20;
        let mut blob: Vec<u8> = Vec::with_capacity(records.len() * 20);
        for (path, bundle_index, offset, size) in records {
            let hash = self.name_hash(path);
            if self.files.contains_key(&hash) {
                bail!("index 中已存在新增路径：{path}");
            }
            let bundle_name: Arc<str> = Arc::from(self.bundle_name(*bundle_index)?);
            let record_pos = insert_pos + blob.len();
            blob.write_u64::<LittleEndian>(hash)?;
            blob.write_u32::<LittleEndian>(*bundle_index)?;
            blob.write_u32::<LittleEndian>(*offset)?;
            blob.write_u32::<LittleEndian>(*size)?;
            self.file_order.push(hash);
            self.files.insert(
                hash,
                BundleFile {
                    hash,
                    bundle_index: *bundle_index,
                    bundle_name,
                    offset: *offset,
                    size: *size,
                    record_pos,
                },
            );
        }
        self.raw_decompressed
            .splice(insert_pos..insert_pos, blob.into_iter());
        let mut writer =
            Cursor::new(&mut self.raw_decompressed[self.file_count_pos..self.file_count_pos + 4]);
        writer.write_u32::<LittleEndian>(u32::try_from(self.file_order.len())?)?;
        Ok(())
    }

    /// 新建一个自建 bundle 记录（名字 `{prefix}{ordinal}`，插入到文件表前），返回其 index。
    /// loose 模式用（自建包走 `{prefix}/{ordinal}` 子目录形，如 `Pot/0`）。
    pub fn create_custom_bundle(&mut self, name_prefix: &str) -> Result<u32> {
        let mut ordinal = 0usize;
        loop {
            let name = format!("{name_prefix}{ordinal}");
            if !self.bundles.iter().any(|b| b.name == name) {
                return self.insert_bundle_record(name);
            }
            ordinal += 1;
        }
    }

    /// 以精确扁平名新建一个自建 bundle 记录（插入到文件表前），返回其 index。
    /// ggpk 模式用（容器内自建包必须扁平：index 记录名 `Pot`、容器文件 `Pot.bundle.bin`）。
    /// 名字已存在则报错（应在干净基线上应用，正常不会撞名）。
    pub fn insert_bundle_record(&mut self, name: String) -> Result<u32> {
        if self.bundles.iter().any(|b| b.name == name) {
            bail!("自建 bundle 名已存在：{name}");
        }
        let bundle_index = u32::try_from(self.bundles.len())?;
        let mut record = Vec::new();
        record.write_u32::<LittleEndian>(u32::try_from(name.len())?)?;
        record.extend_from_slice(name.as_bytes());
        let size_pos = self.file_count_pos + record.len();
        record.write_u32::<LittleEndian>(0)?;

        self.raw_decompressed.splice(
            self.file_count_pos..self.file_count_pos,
            record.iter().copied(),
        );
        let delta = record.len();
        self.file_count_pos += delta;
        for file in self.files.values_mut() {
            file.record_pos += delta;
        }
        self.bundles.push(BundleInfo {
            name,
            uncompressed_size: 0,
            size_pos,
        });
        let mut writer = Cursor::new(&mut self.raw_decompressed[0..4]);
        writer.write_u32::<LittleEndian>(u32::try_from(self.bundles.len())?)?;
        Ok(bundle_index)
    }

    /// 纯内存：把一组替换打进 `custom_bundle_index` 指向的自建 bundle，改写 index 记录，
    /// 返回（自建 bundle 打包字节, 重新打包后的 index 字节）。loose 与 ggpk 共用；不做任何磁盘 IO。
    /// 纯内存构建替换 + 新增文件。新增路径按 hash 排序，保证产物稳定。
    pub fn build_patch_bytes(
        &mut self,
        custom_bundle_index: u32,
        replacements: &[(BundleFile, Vec<u8>)],
        additions: &[(String, Vec<u8>)],
    ) -> Result<(Vec<u8>, Vec<u8>)> {
        // 按 index 内文件顺序排序写入，保证确定性输出。
        let mut edits = replacements.to_vec();
        let order = self.file_order_map();
        edits.sort_by_key(|(f, _)| order.get(&f.hash).copied().unwrap_or(usize::MAX));

        let mut new_files = additions.to_vec();
        new_files.sort_by_key(|(path, _)| self.name_hash(path));

        let mut custom_data = Vec::new();
        for (file, replacement) in &edits {
            let new_offset = custom_data.len();
            custom_data.extend_from_slice(replacement);
            self.update_file_record(
                file.hash,
                custom_bundle_index,
                u32::try_from(new_offset)?,
                u32::try_from(replacement.len())?,
            )?;
        }
        let mut new_records: Vec<(String, u32, u32, u32)> = Vec::with_capacity(new_files.len());
        for (path, data) in &new_files {
            let new_offset = custom_data.len();
            custom_data.extend_from_slice(data);
            new_records.push((
                path.clone(),
                custom_bundle_index,
                u32::try_from(new_offset)?,
                u32::try_from(data.len())?,
            ));
        }
        self.insert_file_records(&new_records)?;
        self.update_bundle_size(custom_bundle_index, u32::try_from(custom_data.len())?)?;

        let custom_bundle = pack_uncompressed_bundle(&custom_data)?;
        let index_bytes = self.packed_bytes()?;
        Ok((custom_bundle, index_bytes))
    }

    /// 重新打包整份 index（未压缩内容 → Mermaid pack）。
    pub fn packed_bytes(&self) -> Result<Vec<u8>> {
        pack_uncompressed_bundle(&self.raw_decompressed)
    }
}

/// 把一组文件替换写回：新内容全部进单一自建 bundle，改写 index 指向。
/// 返回写入的自建 bundle 路径（供上层记录 / 清理）。
pub fn apply_replacements(
    store: &BundleStore,
    index: &mut BundleIndex,
    bundle_name_prefix: &str,
    replacements: &[(BundleFile, Vec<u8>)],
    additions: &[(String, Vec<u8>)],
) -> Result<PathBuf> {
    let timing = std::env::var("POT_TIMING").is_ok();
    let custom_bundle_index = index.create_custom_bundle(bundle_name_prefix)?;
    let custom_bundle_name = index.bundle_name(custom_bundle_index)?.to_string();

    let t0 = std::time::Instant::now();
    let (out, index_bytes) =
        index.build_patch_bytes(custom_bundle_index, replacements, additions)?;
    if timing {
        crate::timing_log!("[timing] build_patch_bytes {:?}", t0.elapsed());
    }

    let custom_path = store.bundle_path(&custom_bundle_name);
    if let Some(parent) = custom_path.parent() {
        fs::create_dir_all(parent)?;
    }
    // 先写自建 bundle，再原子替换 index；index 写失败则回滚删除自建 bundle。
    let t1 = std::time::Instant::now();
    atomic_write(&custom_path, &out)
        .with_context(|| format!("写入自建 bundle 失败：{}", custom_path.display()))?;
    if let Err(e) = atomic_write(&store.index_path, &index_bytes) {
        let _ = fs::remove_file(&custom_path);
        return Err(e.context("替换 index 失败；已清理自建 bundle"));
    }
    if timing {
        crate::timing_log!("[timing] write {:?}", t1.elapsed());
    }
    Ok(custom_path)
}

impl BundleIndex {
    /// 取某 bundle 的名字。
    pub fn bundle_name(&self, bundle_index: u32) -> Result<&str> {
        self.bundles
            .get(bundle_index as usize)
            .map(|b| b.name.as_str())
            .ok_or_else(|| anyhow!("无效 bundle index {bundle_index}"))
    }
}

/// 解压一个 bundle（含头解析 + 逐 chunk ooz 解压）。
pub fn decompress_bundle(src: &[u8]) -> Result<Vec<u8>> {
    let mut cursor = Cursor::new(src);
    let _total_uncompressed_32 = cursor.read_u32::<LittleEndian>()?;
    let _total_compressed_32 = cursor.read_u32::<LittleEndian>()?;
    let head_size = cursor.read_u32::<LittleEndian>()? as usize;
    let _encoding = cursor.read_u32::<LittleEndian>()?;
    let _unknown = cursor.read_u32::<LittleEndian>()?;
    let uncompressed_size = cursor.read_u64::<LittleEndian>()? as usize;
    let _compressed_size = cursor.read_u64::<LittleEndian>()?;
    let chunk_count = cursor.read_u32::<LittleEndian>()? as usize;
    let chunk_unpacked_size = cursor.read_u32::<LittleEndian>()? as usize;
    for _ in 0..4 {
        let _ = cursor.read_u32::<LittleEndian>()?;
    }
    let mut chunk_sizes = Vec::with_capacity(chunk_count);
    for _ in 0..chunk_count {
        chunk_sizes.push(cursor.read_u32::<LittleEndian>()? as usize);
    }

    let mut offset = 12 + head_size;
    if offset < cursor.position() as usize {
        bail!("bundle head_size 小于 chunk 表");
    }
    let mut out = Vec::with_capacity(uncompressed_size);
    let mut remaining = uncompressed_size;
    for size in chunk_sizes {
        if offset + size > src.len() {
            bail!("bundle chunk 越过源长度");
        }
        let dst_size = remaining.min(chunk_unpacked_size);
        let chunk = &src[offset..offset + size];
        let decoded = ooz::decompress(chunk, dst_size)?;
        out.extend_from_slice(&decoded);
        remaining = remaining.saturating_sub(dst_size);
        offset += size;
    }
    if out.len() != uncompressed_size {
        bail!(
            "bundle 解压得到 {} 字节，期望 {}",
            out.len(),
            uncompressed_size
        );
    }
    Ok(out)
}

/// 把未压缩数据打包为 Mermaid bundle（头 + 逐 chunk 压缩）。
pub fn pack_uncompressed_bundle(data: &[u8]) -> Result<Vec<u8>> {
    let chunks = data
        .par_chunks(BUNDLE_CHUNK_SIZE)
        .map(ooz::compress_block)
        .collect::<Result<Vec<_>>>()?;

    let compressed_len: usize = chunks.iter().map(Vec::len).sum();
    let head_size = BUNDLE_FIXED_HEAD_SIZE_AFTER_PREFIX + 4 * chunks.len();
    let total_file_size = 12 + head_size + compressed_len;
    let mut out = Vec::with_capacity(total_file_size);
    out.write_u32::<LittleEndian>(u32::try_from(data.len())?)?;
    out.write_u32::<LittleEndian>(u32::try_from(compressed_len)?)?;
    out.write_u32::<LittleEndian>(u32::try_from(head_size)?)?;
    out.write_u32::<LittleEndian>(OODLE_MERMAID_COMPRESSOR)?;
    out.write_u32::<LittleEndian>(1)?;
    out.write_u64::<LittleEndian>(data.len() as u64)?;
    out.write_u64::<LittleEndian>(compressed_len as u64)?;
    out.write_u32::<LittleEndian>(u32::try_from(chunks.len())?)?;
    out.write_u32::<LittleEndian>(BUNDLE_CHUNK_SIZE as u32)?;
    for _ in 0..4 {
        out.write_u32::<LittleEndian>(0)?;
    }
    for chunk in &chunks {
        out.write_u32::<LittleEndian>(u32::try_from(chunk.len())?)?;
    }
    for chunk in &chunks {
        out.extend_from_slice(chunk);
    }
    Ok(out)
}

/// 从 bundle 未压缩数据中按 offset/size 切出文件。
pub fn slice_file(bundle: &[u8], file: &BundleFile) -> Result<Vec<u8>> {
    let start = file.offset as usize;
    let end = start + file.size as usize;
    if end > bundle.len() {
        bail!("文件切片越过 bundle 长度：{}", file.bundle_name);
    }
    Ok(bundle[start..end].to_vec())
}

fn build_paths_from_directories(
    bytes: &[u8],
    directories: &[DirectoryRecord],
) -> Result<Vec<String>> {
    let mut paths = Vec::new();
    for directory in directories {
        let start = directory.offset as usize;
        let end = start + directory.size as usize;
        if end > bytes.len() {
            bail!("目录路径数据越过解压后的目录 bundle");
        }
        build_paths(&bytes[start..end], &mut paths)?;
    }
    Ok(paths)
}

fn build_paths(bytes: &[u8], files: &mut Vec<String>) -> Result<()> {
    let mut cursor = Cursor::new(bytes);
    let mut generation_phase = false;
    let mut table: Vec<String> = Vec::new();

    while cursor.position() + 4 <= bytes.len() as u64 {
        let index = cursor.read_u32::<LittleEndian>()? as usize;
        if index == 0 {
            generation_phase = !generation_phase;
            if generation_phase {
                table.clear();
            }
            continue;
        }

        let suffix = read_nul_utf8(&mut cursor)?;
        let text = if index <= table.len() {
            format!("{}{}", table[index - 1], suffix)
        } else {
            suffix
        };
        if generation_phase {
            table.push(text);
        } else {
            files.push(text);
        }
    }
    Ok(())
}

fn read_nul_utf8(cursor: &mut Cursor<&[u8]>) -> Result<String> {
    let mut bytes = Vec::new();
    loop {
        let byte = cursor.read_u8()?;
        if byte == 0 {
            break;
        }
        bytes.push(byte);
    }
    String::from_utf8(bytes).context("路径数据非 UTF-8")
}

fn hash_path(hash_mode: HashMode, path: &str) -> u64 {
    match hash_mode {
        HashMode::Murmur64A => {
            murmur_hash64a(path.trim_end_matches('/').to_ascii_lowercase().as_bytes())
        }
        HashMode::Fnv1A => {
            hash_fnv1a(format!("{}++", path.trim_end_matches('/').to_ascii_lowercase()).as_bytes())
        }
    }
}

fn hash_fnv1a(data: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in data {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn murmur_hash64a(data: &[u8]) -> u64 {
    if data.is_empty() {
        return 0xF42A94E69CFF42FE;
    }
    const M: u64 = 0xC6A4A7935BD1E995;
    const R: u32 = 47;
    let mut hash = 0x1337B33Fu64 ^ ((data.len() as u64).wrapping_mul(M));
    let mut chunks = data.chunks_exact(8);
    for chunk in &mut chunks {
        let mut k = u64::from_le_bytes(chunk.try_into().expect("chunk size"));
        k = k.wrapping_mul(M);
        k ^= k >> R;
        k = k.wrapping_mul(M);
        hash ^= k;
        hash = hash.wrapping_mul(M);
    }
    let rem = chunks.remainder();
    if !rem.is_empty() {
        let mut tail = 0u64;
        for (i, byte) in rem.iter().enumerate() {
            tail |= u64::from(*byte) << (i * 8);
        }
        hash ^= tail;
        hash = hash.wrapping_mul(M);
    }
    hash ^= hash >> R;
    hash = hash.wrapping_mul(M);
    hash ^ (hash >> R)
}

/// 原子写：临时文件 + rename。
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| anyhow!("路径无父目录：{}", path.display()))?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    temp.write_all(bytes)?;
    temp.flush()?;
    temp.as_file().sync_all()?;
    temp.persist(path)
        .map_err(|err| anyhow!("替换 {} 失败：{}", path.display(), err.error))?;
    Ok(())
}

/// 大小写不敏感 + 斜杠归一的前缀匹配（不做任何分配：420 万条路径逐条 to_lowercase 实测数秒）。
fn matches_prefix_normalized(path: &str, prefix_lc: &str) -> bool {
    let p = path.as_bytes();
    let f = prefix_lc.as_bytes();
    if p.len() < f.len() {
        return false;
    }
    for i in 0..f.len() {
        let mut c = p[i];
        if c == b'\\' {
            c = b'/';
        }
        if c.to_ascii_lowercase() != f[i] {
            return false;
        }
    }
    true
}

/// 供 list 输出用：构建 (path, file) 条目。
/// filters_lc 非空时只保留命中任一前缀的路径——先做零分配前缀匹配再查 hash 表，
/// 避免为全量 420 万条路径做哈希与克隆（窄前缀 list 实测 5.4s → 秒级）。
pub fn indexed_paths_filtered(
    index: &mut BundleIndex,
    filters_lc: &[String],
) -> Result<Vec<IndexedPath>> {
    index.ensure_paths_built()?;
    let hash_mode = index.hash_mode;
    let files = &index.files;
    let mut result = Vec::new();
    for path in index.paths.as_ref().expect("paths built") {
        if !filters_lc.is_empty()
            && !filters_lc.iter().any(|pref| matches_prefix_normalized(path, pref))
        {
            continue;
        }
        if let Some(file) = files.get(&hash_path(hash_mode, path)).cloned() {
            result.push(IndexedPath {
                path: path.clone(),
                file,
            });
        }
    }
    Ok(result)
}



/// POT_TIMING 诊断输出：stderr 一份；若 POT_TIMING 值是可写路径则同时追加到该文件
/// （sidecar 由主进程捕获 stderr，落盘便于外部读取）。
#[macro_export]
macro_rules! timing_log {
    ($($arg:tt)*) => {{
        let line = format!($($arg)*);
        eprintln!("{line}");
        if let Ok(path) = std::env::var("POT_TIMING") {
            if path.len() > 1 {
                use std::io::Write as _;
                if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
                    let _ = writeln!(f, "{line}");
                }
            }
        }
    }};
}
