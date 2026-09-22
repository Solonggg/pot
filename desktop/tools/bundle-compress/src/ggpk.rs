//! 官方独立客户端 Content.ggpk 容器读写。
//! 逐条移植 tiny-poe2smoother 的 src/bundle/ggpk.rs（全文件）、hashing.rs::murmur2_32，
//! 以及 store.rs 的 prepare_ggpk_patch / apply_ggpk_patch / restore_ggpk_backup /
//! read_storage_file_cow / detect 逻辑；mmap 照抄 tiny（memmap2）——容器可达数十 GB，严禁全量读。
//!
//! GGPK 记录结构：u32 记录长度 + 4 字节 tag（GGPK/PDIR/FILE/FREE）。
//! 补丁机制：向 Content.ggpk 尾部追加 [FILE `_.index.bin`] + [FILE `<bundle>.bundle.bin`] +
//! [新 PDIR Bundles2]，再把父记录里指向 Bundles2 PDIR 的 u64 指针翻到新 PDIR。
//! 还原 = 指针翻回 +（文件长度等于 appended_end 时）截断到 appended_start。
//! author: wangjie
use anyhow::{anyhow, bail, Context, Result};
use byteorder::{LittleEndian, ReadBytesExt, WriteBytesExt};
use serde::{Deserialize, Serialize};
use std::convert::TryFrom;
use std::fs;
use std::io::{Cursor, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

/// GGPK 补丁的还原元数据（仅 4 个数）。JSON 字段名与 TS 层 ggpk_meta 同形（snake_case）。
/// 对照 tiny backup.rs::GgpkBackupMeta。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct GgpkBackupMeta {
    pub bundles2_offset_pos: u64,
    pub original_bundles2_offset: u64,
    pub appended_start: u64,
    pub appended_end: u64,
}

/// 打开的 GGPK 容器（内存映射）。对照 tiny ggpk.rs::GgpkArchive（memmap2::Mmap）。
/// Content.ggpk 可达数十 GB——严禁全量读入内存（曾用 fs::read 导致 out of memory），
/// mmap 由操作系统按页调入，遍历/切片只触碰实际访问的页。
pub struct GgpkArchive {
    mmap: memmap2::Mmap,
    utf32_paths: bool,
}

impl GgpkArchive {
    pub fn from_file(path: &Path) -> Result<Self> {
        let file =
            fs::File::open(path).with_context(|| format!("打开 GGPK 失败：{}", path.display()))?;
        // 安全性：映射期间文件被外部截断会 SIGBUS，但 apply/restore 前均校验游戏未运行，
        // 与 tiny 的使用前提一致。
        let mmap = unsafe { memmap2::Mmap::map(&file) }
            .with_context(|| format!("映射 GGPK 失败：{}", path.display()))?;
        if mmap.len() < 12 {
            bail!("{} 太小，不是合法 GGPK 容器", path.display());
        }
        let version = u32::from_le_bytes(mmap[8..12].try_into().expect("已校验长度"));
        // version 2/3 名字为 UTF-16；4（及更新/未知）为 UTF-32。
        Ok(Self {
            mmap,
            utf32_paths: !matches!(version, 2 | 3),
        })
    }

    fn use_utf32(&self) -> bool {
        self.utf32_paths
    }

    fn as_bytes(&self) -> &[u8] {
        &self.mmap
    }
}

/// FILE 记录的数据区间（相对容器起始的字节区间）。对照 tiny ggpk.rs::GgpkFileSpan。
#[derive(Debug, Clone, Copy)]
struct GgpkFileSpan {
    begin: usize,
    len: usize,
}

/// prepare 产出的补丁计划。对照 tiny ggpk.rs::GgpkPatchPlan。
pub struct GgpkPatchPlan {
    pub backup: GgpkBackupMeta,
    append_bytes: Vec<u8>,
    new_bundles2_offset: u64,
}

/// 解析出的 PDIR 记录（含父指针位置，供翻指针用）。对照 tiny ggpk.rs::GgpkPdirRecord。
#[derive(Debug, Clone)]
struct GgpkPdirRecord {
    name: String,
    offset: u64,
    digest: [u8; 32],
    entries: Vec<GgpkPdirEntry>,
    parent_offset_pos: Option<u64>,
}

/// PDIR 条目：name_hash + 子记录 offset。对照 tiny ggpk.rs::GgpkPdirEntry。
#[derive(Debug, Clone)]
struct GgpkPdirEntry {
    name: String,
    name_hash: u32,
    offset: u64,
}

/// GGPK 存取器：容器路径 + 已打开的归档。承载 tiny store.rs 中 ggpk 相关方法。
pub struct GgpkStore {
    pub path: PathBuf,
    archive: GgpkArchive,
}

impl GgpkStore {
    pub fn open(path: &Path) -> Result<Self> {
        Ok(Self {
            path: path.to_path_buf(),
            archive: GgpkArchive::from_file(path)?,
        })
    }

    /// 读容器内 `Bundles2/_.index.bin` 原始（压缩）字节。对照 tiny store.rs::read_index_bytes。
    pub fn read_index_bytes(&self) -> Result<Vec<u8>> {
        self.read_storage_file("Bundles2/_.index.bin")
    }

    /// 读容器内 `Bundles2/<bundleName>.bundle.bin` 原始（压缩）字节。
    /// bundle 名来自 index，需把反斜杠替换为正斜杠拼虚拟路径。
    pub fn read_bundle_bytes(&self, bundle_name: &str) -> Result<Vec<u8>> {
        let rel = format!("Bundles2/{}.bundle.bin", bundle_name.replace('\\', "/"));
        self.read_storage_file(&rel)
    }

    /// 读容器内某虚拟路径的字节（找 FILE 记录 → 复制其数据区）。对照 tiny store.rs::read_storage_file_cow。
    fn read_storage_file(&self, rel_path: &str) -> Result<Vec<u8>> {
        let span = ggpk_find_file(&self.archive, rel_path)?
            .ok_or_else(|| anyhow!("{} 在 {} 中不存在", rel_path, self.path.display()))?;
        let end = span.begin + span.len;
        self.archive
            .as_bytes()
            .get(span.begin..end)
            .map(<[u8]>::to_vec)
            .ok_or_else(|| anyhow!("{} 指向 {} 之外", rel_path, self.path.display()))
    }

    /// 构建向尾部追加的补丁（不落盘）。对照 tiny store.rs::prepare_ggpk_patch。
    /// `custom_bundle_name` 必须扁平（不含 / 或 \\）；容器内文件名为 `<name>.bundle.bin`。
    pub fn prepare_patch(
        &self,
        custom_bundle_name: &str,
        custom_bundle_bytes: &[u8],
        index_bytes: &[u8],
    ) -> Result<GgpkPatchPlan> {
        let bundles2 = ggpk_find_pdir(&self.archive, "Bundles2")?
            .ok_or_else(|| anyhow!("{} 中找不到 Bundles2 目录", self.path.display()))?;
        let bundles2_offset_pos = bundles2
            .parent_offset_pos
            .ok_or_else(|| anyhow!("{} 中 Bundles2 无父指针", self.path.display()))?;
        if custom_bundle_name.contains('/') || custom_bundle_name.contains('\\') {
            bail!("独立客户端自建 bundle 名必须扁平：{custom_bundle_name}");
        }

        let appended_start = fs::metadata(&self.path)?.len();
        let index_record = ggpk_file_record("_.index.bin", index_bytes, self.archive.use_utf32())?;
        let custom_file_name = format!("{custom_bundle_name}.bundle.bin");
        let custom_record = ggpk_file_record(
            &custom_file_name,
            custom_bundle_bytes,
            self.archive.use_utf32(),
        )?;
        let index_offset = appended_start;
        let custom_offset = index_offset + u64::try_from(index_record.len())?;
        let new_bundles2_offset = custom_offset + u64::try_from(custom_record.len())?;

        let mut entries = bundles2.entries.clone();
        let mut replaced_index = false;
        for entry in &mut entries {
            if entry.name.eq_ignore_ascii_case("_.index.bin") {
                entry.offset = index_offset;
                replaced_index = true;
            }
        }
        if !replaced_index {
            bail!("{} 中缺少 Bundles2/_.index.bin", self.path.display());
        }
        entries.push(GgpkPdirEntry {
            name: custom_file_name.clone(),
            name_hash: ggpk_name_hash(&custom_file_name),
            offset: custom_offset,
        });
        entries.sort_by_key(|entry| entry.name_hash);

        let new_bundles2 = ggpk_pdir_record(
            &bundles2.name,
            &bundles2.digest,
            &entries,
            self.archive.use_utf32(),
        )?;

        let mut append_bytes = Vec::new();
        append_bytes.extend_from_slice(&index_record);
        append_bytes.extend_from_slice(&custom_record);
        append_bytes.extend_from_slice(&new_bundles2);
        let appended_end = appended_start + u64::try_from(append_bytes.len())?;

        Ok(GgpkPatchPlan {
            backup: GgpkBackupMeta {
                bundles2_offset_pos,
                original_bundles2_offset: bundles2.offset,
                appended_start,
                appended_end,
            },
            append_bytes,
            new_bundles2_offset,
        })
    }

    /// 落盘补丁：追加字节 + 翻父指针。对照 tiny store.rs::apply_ggpk_patch。
    /// apply 前校验文件长度 == appended_start（防准备期间容器被改）。
    pub fn apply_patch(&self, plan: &GgpkPatchPlan) -> Result<()> {
        let mut file = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(&self.path)
            .with_context(|| format!("打开 {} 失败", self.path.display()))?;
        let current_len = file.metadata()?.len();
        if current_len != plan.backup.appended_start {
            bail!(
                "{} 在准备补丁期间发生变化；请校验游戏文件后重试",
                self.path.display()
            );
        }

        file.seek(SeekFrom::Start(plan.backup.appended_start))?;
        file.write_all(&plan.append_bytes)?;
        file.flush()?;
        file.sync_all()?;

        file.seek(SeekFrom::Start(plan.backup.bundles2_offset_pos))?;
        file.write_u64::<LittleEndian>(plan.new_bundles2_offset)?;
        file.flush()?;
        file.sync_all()?;
        Ok(())
    }
}

/// 还原 GGPK 补丁：翻回父指针 +（文件长度等于 appended_end 时）截断到 appended_start。
/// 对照 tiny store.rs::restore_ggpk_backup。幂等：指针已是 original 也 ok。
pub fn restore_ggpk_backup(path: &Path, meta: GgpkBackupMeta) -> Result<()> {
    let mut file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .with_context(|| format!("打开 {} 失败", path.display()))?;
    file.seek(SeekFrom::Start(meta.bundles2_offset_pos))?;
    file.write_u64::<LittleEndian>(meta.original_bundles2_offset)?;
    file.flush()?;
    file.sync_all()?;

    if file.metadata()?.len() == meta.appended_end {
        file.set_len(meta.appended_start)?;
        file.sync_all()?;
    }
    Ok(())
}

/// heal-ggpk 自愈结果：无补丁 / 未自愈（带原因）/ 已自愈。
/// 对应 CLI JSON：NoPatch→{healed:false}；NotHealed(r)→{healed:false,reason:r}；Healed→{healed:true}。
pub enum HealOutcome {
    /// 容器内无自建补丁（Bundles2 无 `<bundle>.bundle.bin` 条目），不动文件。
    NoPatch,
    /// 检测到疑似补丁但校验不通过，绝不写文件；reason 为简述。
    NotHealed(String),
    /// 校验全通过并已翻回指针 + 截断补丁尾部（回到官方原始）。
    Healed,
}

/// detect_self_patch 的内部产物：无补丁 / 未自愈（原因）/ 校验通过待还原（携还原 meta）。
enum HealPlan {
    NoPatch,
    NotHealed(String),
    Ready(GgpkBackupMeta),
}

/// 自愈「自补丁物理在容器内、但外部备份记录失联」的假基线事故。
///
/// 背景（2026-07-18 事故）：本应用曾把补丁写入 Content.ggpk（尾部追加
/// [FILE `_.index.bin`][FILE `<bundle>.bundle.bin`][PDIR Bundles2] 并翻父指针），
/// 但 userData 备份记录丢失/未盖 patched 戳，导致应用把「已污染的现行 index」当基线，
/// 下次 apply 撞名失败。此函数不依赖任何外部 meta，仅凭容器自身结构识别该补丁并还原。
///
/// 流程见函数体注释：只在结构与指纹全部吻合时才动文件；任一步不满足一律 no-op。
/// mmap 在还原（截断）前必须释放——Windows 下映射未释放截断会报错 1224，
/// 故先在独立作用域内完成全部只读检测、drop 归档，再调 restore_ggpk_backup。
pub fn heal_self_patch(path: &Path, bundle_name: &str) -> Result<HealOutcome> {
    let plan = {
        let archive = GgpkArchive::from_file(path)?;
        detect_self_patch(&archive, bundle_name)?
        // archive（mmap）在此作用域结束时释放，随后才允许截断文件。
    };
    match plan {
        HealPlan::NoPatch => Ok(HealOutcome::NoPatch),
        HealPlan::NotHealed(reason) => Ok(HealOutcome::NotHealed(reason)),
        HealPlan::Ready(meta) => {
            restore_ggpk_backup(path, meta)?;
            Ok(HealOutcome::Healed)
        }
    }
}

/// 只读检测：判定容器是否处于「自补丁在身、记录失联」态，并算出还原 meta。绝不写文件。
fn detect_self_patch(ggpk: &GgpkArchive, bundle_name: &str) -> Result<HealPlan> {
    let custom_file = format!("{bundle_name}.bundle.bin");

    // (1) 定位当前 Bundles2 PDIR（带父指针位置，供翻指针）。
    let current = match ggpk_find_pdir(ggpk, "Bundles2")? {
        Some(p) => p,
        None => return Ok(HealPlan::NotHealed("容器内找不到 Bundles2 目录".into())),
    };
    let bundles2_offset_pos = match current.parent_offset_pos {
        Some(pos) => pos,
        None => return Ok(HealPlan::NotHealed("Bundles2 无父指针".into())),
    };
    // 无自建 bundle 条目 → 无补丁，不动文件。
    if !current
        .entries
        .iter()
        .any(|e| e.name.eq_ignore_ascii_case(&custom_file))
    {
        return Ok(HealPlan::NoPatch);
    }

    // (2) 校验追加签名：_.index.bin 条目 offset = S。
    let index_entry = match current
        .entries
        .iter()
        .find(|e| e.name.eq_ignore_ascii_case("_.index.bin"))
    {
        Some(e) => e,
        None => return Ok(HealPlan::NotHealed("Bundles2 缺 _.index.bin 条目".into())),
    };
    let s = index_entry.offset;

    // S 处必须是 FILE 记录名 `_.index.bin`。
    let (index_size, tag) = read_record_size_tag(ggpk, s)?;
    if tag != "FILE" {
        return Ok(HealPlan::NotHealed(format!("S 处不是 FILE 记录（{tag}）")));
    }
    if !ggpk_record_name(ggpk, s)?.eq_ignore_ascii_case("_.index.bin") {
        return Ok(HealPlan::NotHealed("S 处 FILE 名不是 _.index.bin".into()));
    }

    // 其记录尾紧邻处必须是 FILE `<bundle>.bundle.bin`。
    let custom_off = s + index_size;
    let (custom_size, tag) = read_record_size_tag(ggpk, custom_off)?;
    if tag != "FILE" {
        return Ok(HealPlan::NotHealed(format!(
            "index 记录尾处不是 FILE 记录（{tag}）"
        )));
    }
    if !ggpk_record_name(ggpk, custom_off)?.eq_ignore_ascii_case(&custom_file) {
        return Ok(HealPlan::NotHealed(format!(
            "index 记录尾处 FILE 名不是 {custom_file}"
        )));
    }

    // 再紧邻处必须是 PDIR `Bundles2` 且 offset == 当前 Bundles2 offset。
    let pdir_off = custom_off + custom_size;
    let (pdir_size, tag) = read_record_size_tag(ggpk, pdir_off)?;
    if tag != "PDIR" {
        return Ok(HealPlan::NotHealed(format!(
            "自建 bundle 记录尾处不是 PDIR 记录（{tag}）"
        )));
    }
    if !ggpk_record_name(ggpk, pdir_off)?.eq_ignore_ascii_case("Bundles2") {
        return Ok(HealPlan::NotHealed("追加处 PDIR 名不是 Bundles2".into()));
    }
    if pdir_off != current.offset {
        return Ok(HealPlan::NotHealed(
            "追加 Bundles2 PDIR 位置与当前 Bundles2 offset 不符".into(),
        ));
    }
    // appended_end = 该 PDIR 记录尾。
    let appended_end = pdir_off + pdir_size;

    // (3) 顺序遍历容器记录，收集 offset < S 的孤儿 Bundles2 PDIR 候选。
    let candidates = scan_orphan_bundles2(ggpk, s)?;
    if candidates.len() != 1 {
        return Ok(HealPlan::NotHealed(format!(
            "孤儿 Bundles2 候选数为 {}，需恰一个",
            candidates.len()
        )));
    }
    let orphan = &candidates[0];

    // 指纹校验：候选条目 == 当前条目去掉 `<bundle>.bundle.bin` 后、
    // 除 `_.index.bin`(offset 必不同)外逐项 name_hash 与 offset 完全一致。
    if let Err(reason) = fingerprint_match(&current, orphan, &custom_file) {
        return Ok(HealPlan::NotHealed(reason));
    }

    // (5) 全部通过 → 构造还原 meta。
    Ok(HealPlan::Ready(GgpkBackupMeta {
        bundles2_offset_pos,
        original_bundles2_offset: orphan.offset,
        appended_start: s,
        appended_end,
    }))
}

/// 读某 offset 处记录的 (记录长度, tag)。记录长度含自身 4 字节（与 ggpk_find_* 一致）。
fn read_record_size_tag(ggpk: &GgpkArchive, offset: u64) -> Result<(u64, String)> {
    let bytes = ggpk.as_bytes();
    let start = usize::try_from(offset)?;
    if start + 8 > bytes.len() {
        bail!("GGPK 记录 offset {offset} 越过容器边界");
    }
    let size = u32::from_le_bytes(bytes[start..start + 4].try_into().expect("已校验长度")) as u64;
    let tag = String::from_utf8(bytes[start + 4..start + 8].to_vec())
        .context("GGPK 记录 tag 非 UTF-8")?;
    Ok((size, tag))
}

/// 顺序遍历容器（u32 长度 + 4 字节 tag 跳跃），收集名为 `Bundles2` 且 offset < s 的 PDIR。
/// 记录数约 10 万级，mmap 只触碰访问页，秒级完成。
fn scan_orphan_bundles2(ggpk: &GgpkArchive, s: u64) -> Result<Vec<GgpkPdirRecord>> {
    let len = ggpk.as_bytes().len() as u64;
    let mut offset = 0u64;
    let mut out = Vec::new();
    while offset + 8 <= len {
        let (size, tag) = read_record_size_tag(ggpk, offset)?;
        if size < 8 {
            bail!("GGPK 记录长度非法 {size} @ offset {offset}");
        }
        if tag == "PDIR" && offset < s && ggpk_record_name(ggpk, offset)? == "Bundles2" {
            out.push(parse_pdir_at(ggpk, offset)?);
        }
        offset += size;
    }
    Ok(out)
}

/// 解析某 offset 处的 PDIR 记录（含各条目 name_hash / offset / name）。parent_offset_pos 置 None。
fn parse_pdir_at(ggpk: &GgpkArchive, offset: u64) -> Result<GgpkPdirRecord> {
    let mut cursor = Cursor::new(ggpk.as_bytes());
    cursor.set_position(offset);
    let _record_size = cursor.read_u32::<LittleEndian>()?;
    let tag = read_ggpk_record_tag(&mut cursor)?;
    if tag != "PDIR" {
        bail!("offset {offset} 处不是 PDIR 记录（{tag}）");
    }
    let _name_length = cursor.read_u32::<LittleEndian>()?;
    let entries_len = cursor.read_u32::<LittleEndian>()?;
    let mut digest = [0u8; 32];
    cursor.read_exact(&mut digest)?;
    let name = read_ggpk_string(&mut cursor, ggpk.use_utf32())?;
    let entries_start = cursor.position();
    let mut entries = Vec::with_capacity(entries_len as usize);
    for i in 0..entries_len {
        let entry_pos = entries_start + u64::from(i) * 12;
        let mut entry = Cursor::new(ggpk.as_bytes());
        entry.set_position(entry_pos);
        let name_hash = entry.read_u32::<LittleEndian>()?;
        let child_offset = entry.read_u64::<LittleEndian>()?;
        let child_name = ggpk_record_name(ggpk, child_offset)?;
        entries.push(GgpkPdirEntry {
            name: child_name,
            name_hash,
            offset: child_offset,
        });
    }
    Ok(GgpkPdirRecord {
        name,
        offset,
        digest,
        entries,
        parent_offset_pos: None,
    })
}

/// 指纹校验（纯逻辑，Err(简述) 表示不匹配）。
/// 当前去掉 `<bundle>.bundle.bin` 后应与孤儿逐项对齐——`_.index.bin` name_hash 相同但 offset 必不同
/// （一个指向追加 index、一个指向原始 index），其余条目 name_hash 与 offset 均须完全一致。
/// 两侧先按 (name_hash, 小写名) 规范排序再逐项比对，不依赖存储顺序（真实容器本已按 name_hash 有序）。
fn fingerprint_match(
    current: &GgpkPdirRecord,
    orphan: &GgpkPdirRecord,
    custom_file: &str,
) -> std::result::Result<(), String> {
    let mut cur: Vec<&GgpkPdirEntry> = current
        .entries
        .iter()
        .filter(|e| !e.name.eq_ignore_ascii_case(custom_file))
        .collect();
    let mut orp: Vec<&GgpkPdirEntry> = orphan.entries.iter().collect();
    if cur.len() != orp.len() {
        return Err(format!(
            "条目数不符：当前去自建包后 {} vs 孤儿 {}",
            cur.len(),
            orp.len()
        ));
    }
    let key = |e: &GgpkPdirEntry| (e.name_hash, e.name.to_lowercase());
    cur.sort_by(|a, b| key(a).cmp(&key(b)));
    orp.sort_by(|a, b| key(a).cmp(&key(b)));
    for (c, o) in cur.iter().zip(orp.iter()) {
        if c.name_hash != o.name_hash {
            return Err("条目 name_hash 集合不一致".into());
        }
        if c.name.eq_ignore_ascii_case("_.index.bin") {
            if c.offset == o.offset {
                return Err("_.index.bin offset 未变，不像自补丁".into());
            }
        } else if c.offset != o.offset {
            return Err(format!("条目 offset 不一致：{}", c.name));
        }
    }
    Ok(())
}

// ---- 以下为 tiny ggpk.rs 的记录遍历 / 构造 / 哈希，逐条对应 ----

fn ggpk_find_file(ggpk: &GgpkArchive, wanted: &str) -> Result<Option<GgpkFileSpan>> {
    ggpk_find_record(ggpk, 0, "", wanted)
}

fn ggpk_find_pdir(ggpk: &GgpkArchive, wanted: &str) -> Result<Option<GgpkPdirRecord>> {
    ggpk_find_pdir_record(ggpk, 0, "", wanted, None)
}

/// 对照 tiny ggpk.rs::ggpk_find_pdir_record（带 parent_offset_pos，供翻指针）。
fn ggpk_find_pdir_record(
    ggpk: &GgpkArchive,
    offset: u64,
    base: &str,
    wanted: &str,
    parent_offset_pos: Option<u64>,
) -> Result<Option<GgpkPdirRecord>> {
    if offset as usize + 8 > ggpk.as_bytes().len() {
        bail!("GGPK 记录 offset {offset} 越过容器边界");
    }
    let mut cursor = Cursor::new(ggpk.as_bytes());
    cursor.set_position(offset);

    let record_size = cursor.read_u32::<LittleEndian>()? as u64;
    let record_tag = read_ggpk_record_tag(&mut cursor)?;
    match record_tag.as_str() {
        "GGPK" => {
            let _version = cursor.read_u32::<LittleEndian>()?;
            let records = record_size.saturating_sub(12) / 8;
            for _ in 0..records {
                let child_offset_pos = cursor.position();
                let child_offset = cursor.read_u64::<LittleEndian>()?;
                if let Some(record) =
                    ggpk_find_pdir_record(ggpk, child_offset, base, wanted, Some(child_offset_pos))?
                {
                    return Ok(Some(record));
                }
            }
            Ok(None)
        }
        "PDIR" => {
            let _name_length = cursor.read_u32::<LittleEndian>()?;
            let entries_len = cursor.read_u32::<LittleEndian>()?;
            let mut digest = [0u8; 32];
            cursor.read_exact(&mut digest)?;
            let name = read_ggpk_string(&mut cursor, ggpk.use_utf32())?;
            let path = join_ggpk_path(base, &name);
            if path == wanted {
                let entries_start = cursor.position();
                let mut entries = Vec::with_capacity(entries_len as usize);
                for i in 0..entries_len {
                    let entry_pos = entries_start + u64::from(i) * 12;
                    let mut entry = Cursor::new(ggpk.as_bytes());
                    entry.set_position(entry_pos);
                    let name_hash = entry.read_u32::<LittleEndian>()?;
                    let child_offset = entry.read_u64::<LittleEndian>()?;
                    let child_name = ggpk_record_name(ggpk, child_offset)?;
                    entries.push(GgpkPdirEntry {
                        name: child_name,
                        name_hash,
                        offset: child_offset,
                    });
                }
                return Ok(Some(GgpkPdirRecord {
                    name,
                    offset,
                    digest,
                    entries,
                    parent_offset_pos,
                }));
            }
            if !path_could_contain(&path, wanted) {
                return Ok(None);
            }

            let entries_start = cursor.position();
            for i in 0..entries_len {
                let mut entry = Cursor::new(ggpk.as_bytes());
                entry.set_position(entries_start + u64::from(i) * 12 + 4);
                let offset_pos = entry.position();
                let child_offset = entry.read_u64::<LittleEndian>()?;
                if let Some(record) =
                    ggpk_find_pdir_record(ggpk, child_offset, &path, wanted, Some(offset_pos))?
                {
                    return Ok(Some(record));
                }
            }
            Ok(None)
        }
        "FILE" | "FREE" => Ok(None),
        other => bail!("不支持的 GGPK 记录类型 {other}"),
    }
}

/// 对照 tiny ggpk.rs::ggpk_find_record（找 FILE 数据区间）。
fn ggpk_find_record(
    ggpk: &GgpkArchive,
    offset: u64,
    base: &str,
    wanted: &str,
) -> Result<Option<GgpkFileSpan>> {
    if offset as usize + 8 > ggpk.as_bytes().len() {
        bail!("GGPK 记录 offset {offset} 越过容器边界");
    }
    let mut cursor = Cursor::new(ggpk.as_bytes());
    cursor.set_position(offset);

    let record_size = cursor.read_u32::<LittleEndian>()? as u64;
    let record_tag = read_ggpk_record_tag(&mut cursor)?;
    match record_tag.as_str() {
        "GGPK" => {
            let _version = cursor.read_u32::<LittleEndian>()?;
            let records = record_size.saturating_sub(12) / 8;
            for _ in 0..records {
                let child_offset = cursor.read_u64::<LittleEndian>()?;
                if let Some(span) = ggpk_find_record(ggpk, child_offset, base, wanted)? {
                    return Ok(Some(span));
                }
            }
            Ok(None)
        }
        "PDIR" => {
            let _name_length = cursor.read_u32::<LittleEndian>()?;
            let entries_len = cursor.read_u32::<LittleEndian>()?;
            cursor.seek(SeekFrom::Current(32))?;
            let name = read_ggpk_string(&mut cursor, ggpk.use_utf32())?;
            let path = join_ggpk_path(base, &name);
            if !path_could_contain(&path, wanted) {
                return Ok(None);
            }

            let entries_start = cursor.position();
            for i in 0..entries_len {
                let mut entry = Cursor::new(ggpk.as_bytes());
                entry.set_position(entries_start + u64::from(i) * 12);
                entry.seek(SeekFrom::Current(4))?;
                let child_offset = entry.read_u64::<LittleEndian>()?;
                if let Some(span) = ggpk_find_record(ggpk, child_offset, &path, wanted)? {
                    return Ok(Some(span));
                }
            }
            Ok(None)
        }
        "FILE" => {
            let _name_length = cursor.read_u32::<LittleEndian>()?;
            cursor.seek(SeekFrom::Current(32))?;
            let filename = read_ggpk_string(&mut cursor, ggpk.use_utf32())?;
            let path = join_ggpk_path(base, &filename);
            if path != wanted {
                return Ok(None);
            }
            let data_start = cursor.position() as usize;
            let record_end = usize::try_from(offset + record_size)?;
            if record_end < data_start || record_end > ggpk.as_bytes().len() {
                bail!("GGPK 中 {wanted} 的 FILE 记录边界非法");
            }
            Ok(Some(GgpkFileSpan {
                begin: data_start,
                len: record_end - data_start,
            }))
        }
        "FREE" => Ok(None),
        other => bail!("不支持的 GGPK 记录类型 {other}"),
    }
}

/// 对照 tiny ggpk.rs::ggpk_record_name（读某 offset 处 PDIR/FILE 的名字）。
fn ggpk_record_name(ggpk: &GgpkArchive, offset: u64) -> Result<String> {
    if offset as usize + 16 > ggpk.as_bytes().len() {
        bail!("GGPK 记录 offset {offset} 越过容器边界");
    }
    let mut cursor = Cursor::new(ggpk.as_bytes());
    cursor.set_position(offset);
    let _record_size = cursor.read_u32::<LittleEndian>()?;
    let record_tag = read_ggpk_record_tag(&mut cursor)?;
    match record_tag.as_str() {
        "PDIR" => {
            let _name_length = cursor.read_u32::<LittleEndian>()?;
            let _entries_len = cursor.read_u32::<LittleEndian>()?;
            cursor.seek(SeekFrom::Current(32))?;
            read_ggpk_string(&mut cursor, ggpk.use_utf32())
        }
        "FILE" => {
            let _name_length = cursor.read_u32::<LittleEndian>()?;
            cursor.seek(SeekFrom::Current(32))?;
            read_ggpk_string(&mut cursor, ggpk.use_utf32())
        }
        other => bail!("期望 GGPK 命名记录，却是 {other}"),
    }
}

fn read_ggpk_record_tag(cursor: &mut Cursor<&[u8]>) -> Result<String> {
    let mut bytes = [0u8; 4];
    cursor.read_exact(&mut bytes)?;
    String::from_utf8(bytes.to_vec()).context("GGPK 记录 tag 非 UTF-8")
}

fn read_ggpk_string(cursor: &mut Cursor<&[u8]>, utf32: bool) -> Result<String> {
    if utf32 {
        let mut chars = Vec::new();
        loop {
            let value = cursor.read_u32::<LittleEndian>()?;
            if value == 0 {
                break;
            }
            chars.push(
                std::char::from_u32(value)
                    .ok_or_else(|| anyhow!("GGPK 路径含非法 UTF-32 标量 {value:#x}"))?,
            );
        }
        Ok(chars.into_iter().collect())
    } else {
        let mut units = Vec::new();
        loop {
            let value = cursor.read_u16::<LittleEndian>()?;
            if value == 0 {
                break;
            }
            units.push(value);
        }
        String::from_utf16(&units).context("GGPK 路径非合法 UTF-16")
    }
}

fn join_ggpk_path(base: &str, name: &str) -> String {
    match (base.is_empty(), name.is_empty()) {
        (true, true) => String::new(),
        (true, false) => name.to_string(),
        (false, true) => base.to_string(),
        (false, false) => format!("{base}/{name}"),
    }
}

/// 对照 tiny ggpk.rs::ggpk_file_record。
fn ggpk_file_record(name: &str, data: &[u8], utf32: bool) -> Result<Vec<u8>> {
    let name_bytes = ggpk_name_bytes(name, utf32);
    let mut out = Vec::new();
    out.write_u32::<LittleEndian>(u32::try_from(
        4 + 4 + 4 + 32 + name_bytes.len() + data.len(),
    )?)?;
    out.extend_from_slice(b"FILE");
    out.write_u32::<LittleEndian>(ggpk_name_units(name)?)?;
    out.extend_from_slice(&[0; 32]);
    out.extend_from_slice(&name_bytes);
    out.extend_from_slice(data);
    Ok(out)
}

/// 对照 tiny ggpk.rs::ggpk_pdir_record。
fn ggpk_pdir_record(
    name: &str,
    digest: &[u8; 32],
    entries: &[GgpkPdirEntry],
    utf32: bool,
) -> Result<Vec<u8>> {
    let name_bytes = ggpk_name_bytes(name, utf32);
    let mut out = Vec::new();
    out.write_u32::<LittleEndian>(u32::try_from(
        4 + 4 + 4 + 4 + 32 + name_bytes.len() + entries.len() * 12,
    )?)?;
    out.extend_from_slice(b"PDIR");
    out.write_u32::<LittleEndian>(ggpk_name_units(name)?)?;
    out.write_u32::<LittleEndian>(u32::try_from(entries.len())?)?;
    out.extend_from_slice(digest);
    out.extend_from_slice(&name_bytes);
    for entry in entries {
        out.write_u32::<LittleEndian>(entry.name_hash)?;
        out.write_u64::<LittleEndian>(entry.offset)?;
    }
    Ok(out)
}

fn ggpk_name_units(name: &str) -> Result<u32> {
    Ok(u32::try_from(name.chars().count() + 1)?)
}

fn ggpk_name_bytes(name: &str, utf32: bool) -> Vec<u8> {
    if utf32 {
        name.chars()
            .map(|ch| ch as u32)
            .chain(std::iter::once(0))
            .flat_map(u32::to_le_bytes)
            .collect()
    } else {
        name.encode_utf16()
            .chain(std::iter::once(0))
            .flat_map(u16::to_le_bytes)
            .collect()
    }
}

/// PDIR 条目 name_hash：小写后 UTF-16LE 字节的 murmur2_32。对照 tiny ggpk.rs::ggpk_name_hash。
fn ggpk_name_hash(name: &str) -> u32 {
    let lower = name.to_lowercase();
    let bytes = lower
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect::<Vec<_>>();
    murmur2_32(&bytes)
}

fn path_could_contain(path: &str, wanted: &str) -> bool {
    path.is_empty() || wanted == path || wanted.starts_with(&format!("{path}/"))
}

/// 对照 tiny hashing.rs::murmur2_32。
fn murmur2_32(data: &[u8]) -> u32 {
    let m = 0x5bd1_e995u32;
    let r = 24u32;
    let len = data.len() as u32;
    let mut h = len;
    let chunks = data.chunks_exact(4);
    let rem = chunks.remainder();

    for chunk in chunks {
        let mut k = u32::from_le_bytes(chunk.try_into().expect("chunk size"));
        k = k.wrapping_mul(m);
        k ^= k >> r;
        k = k.wrapping_mul(m);
        h = h.wrapping_mul(m);
        h ^= k;
    }

    match rem.len() {
        3 => {
            h ^= u32::from(rem[2]) << 16;
            h ^= u32::from(rem[1]) << 8;
            h ^= u32::from(rem[0]);
            h = h.wrapping_mul(m);
        }
        2 => {
            h ^= u32::from(rem[1]) << 8;
            h ^= u32::from(rem[0]);
            h = h.wrapping_mul(m);
        }
        1 => {
            h ^= u32::from(rem[0]);
            h = h.wrapping_mul(m);
        }
        _ => {}
    }

    h ^= h >> 13;
    h = h.wrapping_mul(m);
    h ^ (h >> 15)
}

/// synthetic mini-GGPK 夹具（对照 tiny store.rs 尾部测试夹具）。
/// 仅测试期编译；同时供 ggpk.rs 与 main.rs 的往返测试构造真实可解析的 mini 容器。
#[cfg(test)]
pub(crate) mod fixtures {
    use super::*;

    /// 写一个含单文件的 mini GGPK（`<dir_name>/<file_name>`）。对照 tiny store.rs::write_test_ggpk。
    pub fn write_test_ggpk(path: &Path, file_path: &str, data: &[u8]) {
        let (dir_name, file_name) = file_path.split_once('/').unwrap();
        write_test_ggpk_files(path, dir_name, &[(file_name, data)]);
    }

    /// 写一个含多文件的 mini GGPK。对照 tiny store.rs::write_test_ggpk_files。
    pub fn write_test_ggpk_files(path: &Path, dir_name: &str, files: &[(&str, &[u8])]) {
        let root_pdir_size = pdir_record_size("", 1);
        let dir_pdir_size = pdir_record_size(dir_name, files.len());
        let root_offset = 20u64;
        let dir_offset = root_offset + root_pdir_size as u64;
        let mut file_offsets = Vec::with_capacity(files.len());
        let mut file_records = Vec::with_capacity(files.len());
        let mut next_offset = dir_offset + dir_pdir_size as u64;
        for (name, data) in files {
            let record = file_record(name, data);
            file_offsets.push(next_offset);
            next_offset += record.len() as u64;
            file_records.push(record);
        }

        let mut out = Vec::new();
        out.write_u32::<LittleEndian>(20).unwrap();
        out.extend_from_slice(b"GGPK");
        out.write_u32::<LittleEndian>(3).unwrap();
        out.write_u64::<LittleEndian>(root_offset).unwrap();
        write_pdir_record(&mut out, "", &[(dir_name, dir_offset)]);
        let children = files
            .iter()
            .zip(file_offsets)
            .map(|((name, _), offset)| (*name, offset))
            .collect::<Vec<_>>();
        write_pdir_record(&mut out, dir_name, &children);
        for record in file_records {
            out.extend_from_slice(&record);
        }

        fs::write(path, out).unwrap();
    }

    fn pdir_record_size(name: &str, entries: usize) -> usize {
        4 + 4 + 4 + 4 + 32 + utf16_nul_bytes(name).len() + entries * 12
    }

    fn write_pdir_record(out: &mut Vec<u8>, name: &str, children: &[(&str, u64)]) {
        out.write_u32::<LittleEndian>(pdir_record_size(name, children.len()) as u32)
            .unwrap();
        out.extend_from_slice(b"PDIR");
        out.write_u32::<LittleEndian>((name.len() + 1) as u32)
            .unwrap();
        out.write_u32::<LittleEndian>(children.len() as u32)
            .unwrap();
        out.extend_from_slice(&[0; 32]);
        out.extend_from_slice(&utf16_nul_bytes(name));
        for (child_name, offset) in children {
            out.write_u32::<LittleEndian>(ggpk_name_hash(child_name))
                .unwrap();
            out.write_u64::<LittleEndian>(*offset).unwrap();
        }
    }

    fn file_record(name: &str, data: &[u8]) -> Vec<u8> {
        let name_bytes = utf16_nul_bytes(name);
        let mut out = Vec::new();
        out.write_u32::<LittleEndian>((4 + 4 + 4 + 32 + name_bytes.len() + data.len()) as u32)
            .unwrap();
        out.extend_from_slice(b"FILE");
        out.write_u32::<LittleEndian>((name.len() + 1) as u32)
            .unwrap();
        out.extend_from_slice(&[0; 32]);
        out.extend_from_slice(&name_bytes);
        out.extend_from_slice(data);
        out
    }

    fn utf16_nul_bytes(text: &str) -> Vec<u8> {
        text.encode_utf16()
            .chain(std::iter::once(0))
            .flat_map(u16::to_le_bytes)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::fixtures::*;
    use super::*;

    #[test]
    fn find_file_and_pdir_with_parent_offset_pos() {
        let temp = tempfile::tempdir().unwrap();
        let content = temp.path().join("Content.ggpk");
        write_test_ggpk_files(
            &content,
            "Bundles2",
            &[
                ("_.index.bin", b"idx".as_slice()),
                ("Base.bundle.bin", b"data".as_slice()),
            ],
        );
        let ggpk = GgpkArchive::from_file(&content).unwrap();

        // find file 命中数据区。
        let span = ggpk_find_file(&ggpk, "Bundles2/_.index.bin")
            .unwrap()
            .unwrap();
        assert_eq!(&ggpk.as_bytes()[span.begin..span.begin + span.len], b"idx");

        // find pdir 命中 Bundles2；parent_offset_pos 指向其父（根 PDIR 条目表）中存放本 PDIR offset 的位置。
        let pdir = ggpk_find_pdir(&ggpk, "Bundles2").unwrap().unwrap();
        assert_eq!(pdir.name, "Bundles2");
        let pos = pdir.parent_offset_pos.expect("Bundles2 应有父指针") as usize;
        // 该位置存的 u64 确实是 Bundles2 PDIR 的 offset（翻指针即改写此处）。
        let stored = u64::from_le_bytes(ggpk.as_bytes()[pos..pos + 8].try_into().unwrap());
        assert_eq!(stored, pdir.offset);
        assert_eq!(pdir.entries.len(), 2);
    }

    #[test]
    fn find_missing_file_returns_none() {
        let temp = tempfile::tempdir().unwrap();
        let content = temp.path().join("Content.ggpk");
        write_test_ggpk(&content, "Bundles2/_.index.bin", b"idx");
        let ggpk = GgpkArchive::from_file(&content).unwrap();
        assert!(ggpk_find_file(&ggpk, "Bundles2/nope.bin")
            .unwrap()
            .is_none());
    }
}
