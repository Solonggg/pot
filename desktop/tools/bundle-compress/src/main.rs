//! PoE2 Bundles2 写回 sidecar CLI。
//! 子命令：list / extract / apply / index / restore-ggpk。
//! 结果统一 JSON 输出到 stdout（UTF-8 无 BOM）。
//! 退出码：0 成功，非 0 失败（失败时 stderr 打印错误，stdout 也给结构化 JSON）。
//!
//! root 多态：所有命令第一个参数 <root>——以 `.ggpk` 结尾（大小写不敏感）且是文件 →
//! 官方独立客户端 Content.ggpk 容器模式；否则按现行 Steam Bundles2 松散目录（loose）。
//! author: wangjie
mod bundle;
mod ggpk;
mod ooz;

use anyhow::{bail, Context, Result};
use bundle::{decompress_bundle, BundleFile, BundleIndex, BundleStore, IndexedPath};
use ggpk::{heal_self_patch, restore_ggpk_backup, GgpkBackupMeta, GgpkStore, HealOutcome};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fmt::Write as _;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// root 多态判定：以 `.ggpk` 结尾（大小写不敏感）且是文件 → ggpk 容器模式。
fn is_ggpk_root(root: &str) -> bool {
    root.to_ascii_lowercase().ends_with(".ggpk") && Path::new(root).is_file()
}

/// 数据源：松散目录或 GGPK 容器。统一分发 index / bundle 读取。
enum Source {
    Loose(BundleStore),
    Ggpk(GgpkStore),
}

impl Source {
    fn open(root: &str) -> Result<Self> {
        if is_ggpk_root(root) {
            Ok(Source::Ggpk(GgpkStore::open(Path::new(root))?))
        } else {
            Ok(Source::Loose(BundleStore::new(root)))
        }
    }

    /// 从数据源解析当前生效的 index。
    fn open_index(&self) -> Result<BundleIndex> {
        match self {
            Source::Loose(s) => s.open_index(),
            Source::Ggpk(g) => BundleIndex::parse(decompress_bundle(&g.read_index_bytes()?)?),
        }
    }

    /// 读取并解压一个 bundle（按名字）。
    fn read_bundle(&self, bundle_name: &str) -> Result<Vec<u8>> {
        match self {
            Source::Loose(s) => s.read_bundle(bundle_name),
            Source::Ggpk(g) => decompress_bundle(&g.read_bundle_bytes(bundle_name)?),
        }
    }

    /// 读取当前生效的原始（压缩）index 字节。供 index 命令算 sha256 / --out。
    fn read_index_raw(&self) -> Result<Vec<u8>> {
        match self {
            Source::Loose(s) => fs::read(&s.index_path)
                .with_context(|| format!("读取 index 失败：{}", s.index_path.display())),
            Source::Ggpk(g) => g.read_index_bytes(),
        }
    }
}

/// sha256 十六进制小写。
fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        let _ = write!(out, "{b:02x}");
    }
    out
}

/// apply 计划输入。
#[derive(Debug, Deserialize)]
struct PatchPlan {
    replacements: Vec<Replacement>,
    /// index 中原本不存在、随自建 bundle 新增的逻辑文件。
    #[serde(default)]
    additions: Vec<Replacement>,
    /// 自建 bundle 名（不含 .bundle.bin）；默认 "Pot"。
    #[serde(default = "default_bundle_name")]
    bundle_name: String,
}

#[derive(Debug, Deserialize)]
struct Replacement {
    /// index 内的文件路径。
    path: String,
    /// 磁盘上的替换源文件。
    src_file: String,
}

fn default_bundle_name() -> String {
    "Pot".to_string()
}

/// list 输出条目。
#[derive(Debug, Serialize)]
struct ListEntry {
    path: String,
    size: u32,
    bundle: String,
}

#[derive(Debug, Serialize)]
struct ListResult {
    ok: bool,
    count: usize,
    files: Vec<ListEntry>,
}

#[derive(Debug, Serialize)]
struct ExtractResult {
    ok: bool,
    extracted: Vec<String>,
    failures: Vec<Failure>,
}

#[derive(Debug, Serialize)]
struct ApplyResult {
    ok: bool,
    /// 成功替换的文件数。
    replaced: usize,
    /// 写入的自建 bundle 文件路径（loose 为磁盘绝对路径；ggpk 为容器内虚拟路径）。
    bundle_file: String,
    failures: Vec<Failure>,
    /// ggpk 模式还原元数据（loose 模式为 None，不序列化）。
    #[serde(skip_serializing_if = "Option::is_none")]
    ggpk_meta: Option<GgpkBackupMeta>,
}

/// index 命令输出。
#[derive(Debug, Serialize)]
struct IndexResult {
    ok: bool,
    /// 当前生效 index 的 sha256（十六进制小写）。
    sha256: String,
    /// index 字节数。
    size: usize,
}

/// restore-ggpk 命令输出。
#[derive(Debug, Serialize)]
struct OkResult {
    ok: bool,
}

/// heal-ggpk 命令输出：healed 为是否执行了自愈；reason 仅未自愈且有原因时给出。
#[derive(Debug, Serialize)]
struct HealResult {
    ok: bool,
    healed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
}

#[derive(Debug, Serialize)]
struct Failure {
    path: String,
    error: String,
}

#[derive(Debug, Serialize)]
struct ErrorResult {
    ok: bool,
    error: String,
}

fn main() {
    let code = match run() {
        Ok(()) => 0,
        Err(e) => {
            let msg = format!("{e:#}");
            // 结构化错误也写 stdout，便于 TS 层统一解析。
            print_json(&ErrorResult {
                ok: false,
                error: msg.clone(),
            });
            eprintln!("{msg}");
            1
        }
    };
    std::process::exit(code);
}

fn run() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(String::as_str).unwrap_or("");
    match cmd {
        "list" => cmd_list(&args[1..]),
        "extract" => cmd_extract(&args[1..]),
        "apply" => cmd_apply(&args[1..]),
        "index" => cmd_index(&args[1..]),
        "restore-ggpk" => cmd_restore_ggpk(&args[1..]),
        "heal-ggpk" => cmd_heal_ggpk(&args[1..]),
        "" => bail!("缺少子命令：list | extract | apply | index | restore-ggpk | heal-ggpk"),
        other => bail!("未知子命令：{other}"),
    }
}

/// list <bundles2Dir> [--filter <prefix>]...
/// --filter 可重复出现，命中任一前缀即入选；不带 filter 为全量。
fn cmd_list(args: &[String]) -> Result<()> {
    let mut dir: Option<String> = None;
    let mut filters: Vec<String> = Vec::new();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--filter" => {
                filters.push(args.get(i + 1).cloned().context("--filter 缺少参数")?);
                i += 2;
            }
            v if dir.is_none() => {
                dir = Some(v.to_string());
                i += 1;
            }
            v => bail!("多余参数：{v}"),
        }
    }
    let dir = dir.context("缺少 root")?;
    let src = Source::open(&dir)?;
    let mut index = src.open_index()?;

    // 前缀统一规范化为小写正斜杠；空列表表示全量。过滤下推到路径枚举层（零分配前缀匹配）。
    let filters_lc: Vec<String> = filters
        .iter()
        .map(|f| f.replace('\\', "/").to_ascii_lowercase())
        .collect();
    let entries = bundle::indexed_paths_filtered(&mut index, &filters_lc)?;
    let mut files: Vec<ListEntry> = entries
        .into_iter()
        .map(|e: IndexedPath| ListEntry {
            path: e.path,
            size: e.file.size,
            bundle: e.file.bundle_name.to_string(),
        })
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));

    print_json(&ListResult {
        ok: true,
        count: files.len(),
        files,
    });
    Ok(())
}

/// extract <bundles2Dir> <outDir> [--index <indexFile>] [--paths-file <file>]... [<path>...]
/// 提取路径合并顺序：所有 --paths-file 行序在前、位置参数在后；
/// extracted[] 严格按输入顺序输出（TS 侧按下标映射）。
/// 内部按 bundle 分组，每个 bundle 只读盘+解压一次。
fn cmd_extract(args: &[String]) -> Result<()> {
    let mut dir: Option<String> = None;
    let mut out_dir: Option<String> = None;
    let mut index_override: Option<String> = None;
    let mut file_paths: Vec<String> = Vec::new();
    let mut pos_paths: Vec<String> = Vec::new();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--index" => {
                index_override = Some(args.get(i + 1).cloned().context("--index 缺少参数")?);
                i += 2;
            }
            "--paths-file" => {
                let f = args.get(i + 1).context("--paths-file 缺少参数")?;
                let content =
                    fs::read_to_string(f).with_context(|| format!("读取 paths-file 失败：{f}"))?;
                file_paths.extend(parse_paths_file_content(&content));
                i += 2;
            }
            v if dir.is_none() => {
                dir = Some(v.to_string());
                i += 1;
            }
            v if out_dir.is_none() => {
                out_dir = Some(v.to_string());
                i += 1;
            }
            v => {
                pos_paths.push(v.to_string());
                i += 1;
            }
        }
    }
    let dir = dir.context("缺少 root")?;
    let out_dir = out_dir.context("缺少 outDir")?;

    // 合并顺序：paths-file 行序在前、位置参数在后。
    let mut paths = file_paths;
    paths.extend(pos_paths);
    if paths.is_empty() {
        bail!("至少指定一个要提取的路径");
    }

    // 数据 bundle 始终从 root 读；--index 仅改变 index 解析来源（基线 index 从磁盘文件解析）。
    let src = Source::open(&dir)?;
    let index = if let Some(idx) = &index_override {
        let bytes = fs::read(idx).with_context(|| format!("读取 index 失败：{idx}"))?;
        BundleIndex::parse(decompress_bundle(&bytes).context("index 解压失败")?)?
    } else {
        src.open_index()?
    };
    fs::create_dir_all(&out_dir).with_context(|| format!("创建输出目录失败：{out_dir}"))?;

    let n = paths.len();
    // 逐输入下标解析 index 记录（找不到者 None）。
    let resolved: Vec<Option<BundleFile>> = paths
        .iter()
        .map(|p| index.file_by_path(p).cloned())
        .collect();

    // 结果按输入下标收集，最终按下标还原顺序。
    let mut out_names: Vec<Option<String>> = vec![None; n];
    let mut errs: Vec<Option<String>> = vec![None; n];
    for (idx, file) in resolved.iter().enumerate() {
        if file.is_none() {
            // 保持既有错误文案格式。
            errs[idx] = Some(format!("index 中找不到路径：{}", paths[idx]));
        }
    }

    // 预分配输出文件名（输入顺序稳定：basename + 冲突 N_ 前缀；内存去重 + 探盘避让既有文件）。
    let mut assigned: Vec<Option<PathBuf>> = vec![None; n];
    {
        let mut used: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();
        for idx in 0..n {
            if resolved[idx].is_none() {
                continue;
            }
            let path = &paths[idx];
            let base = path.rsplit(['/', '\\']).next().unwrap_or(path);
            let mut out_path = PathBuf::from(&out_dir).join(base);
            let mut k = 1;
            while used.contains(&out_path) || out_path.exists() {
                out_path = PathBuf::from(&out_dir).join(format!("{k}_{base}"));
                k += 1;
            }
            used.insert(out_path.clone());
            assigned[idx] = Some(out_path);
        }
    }

    // 按 bundle 名分组（保留组内输入下标），每组只读盘+解压一次；组间并行
    // （读盘/解压/切片/写出互不依赖；逐文件创建受实时防护扫描拖累，并行显著摊薄）。
    let group_items: Vec<(usize, std::sync::Arc<str>)> = resolved
        .iter()
        .enumerate()
        .filter_map(|(idx, f)| f.as_ref().map(|file| (idx, file.bundle_name.clone())))
        .collect();
    let groups = group_indices_by_key(group_items);
    let group_results: Vec<Vec<(usize, Result<String, String>)>> = {
        use rayon::prelude::*;
        groups
            .par_iter()
            .map(|(bundle_name, idxs)| {
                let mut out: Vec<(usize, Result<String, String>)> = Vec::with_capacity(idxs.len());
                match src.read_bundle(bundle_name) {
                    Ok(data) => {
                        for &idx in idxs {
                            let file = resolved[idx].as_ref().expect("已过滤为 Some");
                            let result = match bundle::slice_file(&data, file) {
                                Ok(bytes) => {
                                    let out_path = assigned[idx].as_ref().expect("已预分配");
                                    match fs::write(out_path, &bytes) {
                                        Ok(()) => Ok(out_path.to_string_lossy().into_owned()),
                                        Err(e) => Err(format!("写出失败：{e}")),
                                    }
                                }
                                Err(e) => Err(format!("{e:#}")),
                            };
                            out.push((idx, result));
                        }
                        // data 在此作用域结束时释放，保证组内只驻留当前 bundle 解压数据。
                    }
                    Err(e) => {
                        let msg = format!("{e:#}");
                        for &idx in idxs {
                            out.push((idx, Err(msg.clone())));
                        }
                    }
                }
                out
            })
            .collect()
    };
    for group in group_results {
        for (idx, result) in group {
            match result {
                Ok(name) => out_names[idx] = Some(name),
                Err(e) => errs[idx] = Some(e),
            }
        }
    }

    // 按输入下标还原顺序：成功入 extracted，失败入 failures。
    let mut extracted = Vec::new();
    let mut failures = Vec::new();
    for idx in 0..n {
        if let Some(name) = &out_names[idx] {
            extracted.push(name.clone());
        } else if let Some(e) = &errs[idx] {
            failures.push(Failure {
                path: paths[idx].clone(),
                error: e.clone(),
            });
        }
    }

    print_json(&ExtractResult {
        ok: failures.is_empty(),
        extracted,
        failures,
    });
    Ok(())
}

/// 解析 paths-file 文本：容忍 BOM、CRLF、空行；每行 trim 掉首尾空白（含 \r）后保留非空行。
fn parse_paths_file_content(content: &str) -> Vec<String> {
    let content = content.strip_prefix('\u{feff}').unwrap_or(content);
    content
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(str::to_string)
        .collect()
}

/// 按 key 把带输入下标的条目分组，返回 (key, 组内下标列表)；组顺序为 key 首次出现顺序。
fn group_indices_by_key<K: Eq + std::hash::Hash + Clone>(
    items: Vec<(usize, K)>,
) -> Vec<(K, Vec<usize>)> {
    let mut order: Vec<K> = Vec::new();
    let mut map: std::collections::HashMap<K, Vec<usize>> = std::collections::HashMap::new();
    for (idx, key) in items {
        if !map.contains_key(&key) {
            order.push(key.clone());
        }
        map.entry(key).or_default().push(idx);
    }
    order
        .into_iter()
        .map(|k| {
            let v = map.remove(&k).unwrap_or_default();
            (k, v)
        })
        .collect()
}

/// 收集替换项：定位 index 中的 file record + 读磁盘源文件。loose 与 ggpk 共用。
/// 源文件并行读取：数百个临时文件逐个打开受实时防护逐一扫描拖累（实测 3.4s → 并行后亚秒）。
fn collect_edits(
    index: &BundleIndex,
    replacements: &[Replacement],
) -> (Vec<(BundleFile, Vec<u8>)>, Vec<Failure>) {
    use rayon::prelude::*;
    let mut edits = Vec::new();
    let mut failures = Vec::new();
    let results: Vec<Result<(BundleFile, Vec<u8>), Failure>> = replacements
        .par_iter()
        .map(|r| {
            let file = index
                .file_by_path(&r.path)
                .cloned()
                .ok_or_else(|| Failure {
                    path: r.path.clone(),
                    error: "index 中找不到该路径".into(),
                })?;
            match fs::read(&r.src_file) {
                Ok(data) => Ok((file, data)),
                Err(e) => Err(Failure {
                    path: r.path.clone(),
                    error: format!("读取源文件 {} 失败：{e}", r.src_file),
                }),
            }
        })
        .collect();
    for result in results {
        match result {
            Ok(edit) => edits.push(edit),
            Err(failure) => failures.push(failure),
        }
    }
    (edits, failures)
}

/// 收集新增项：路径必须尚不存在，避免把调用方分类错误静默当成覆盖。
fn collect_additions(
    index: &BundleIndex,
    additions: &[Replacement],
) -> (Vec<(String, Vec<u8>)>, Vec<Failure>) {
    use rayon::prelude::*;
    let mut out = Vec::new();
    let mut failures = Vec::new();
    let results: Vec<Result<(String, Vec<u8>), Failure>> = additions
        .par_iter()
        .map(|r| {
            if index.file_by_path(&r.path).is_some() {
                return Err(Failure {
                    path: r.path.clone(),
                    error: "新增路径已存在于 index".into(),
                });
            }
            match fs::read(&r.src_file) {
                Ok(data) => Ok((r.path.clone(), data)),
                Err(e) => Err(Failure {
                    path: r.path.clone(),
                    error: format!("读取新增源文件 {} 失败：{e}", r.src_file),
                }),
            }
        })
        .collect();
    for result in results {
        match result {
            Ok(item) => out.push(item),
            Err(failure) => failures.push(failure),
        }
    }
    (out, failures)
}

/// apply <root> <planJson> [--index <path>]：loose 支持改写主 index 或副 index（如 _.index.high.bin）；
/// ggpk 内存构建补丁后向容器尾部追加。
fn cmd_apply(args: &[String]) -> Result<()> {
    let mut dir: Option<&str> = None;
    let mut plan_file: Option<&str> = None;
    let mut index_file: Option<&str> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--index" => {
                i += 1;
                let v = args.get(i).context("--index 缺少文件路径")?;
                index_file = Some(v.as_str());
            }
            v if dir.is_none() => dir = Some(v),
            v if plan_file.is_none() => plan_file = Some(v),
            v => bail!("多余参数：{v}"),
        }
        i += 1;
    }
    let dir = dir.context("缺少 root")?;
    let plan_file = plan_file.context("缺少 planJson 路径")?;
    let plan_text = fs::read_to_string(plan_file)
        .with_context(|| format!("读取 plan JSON 失败：{plan_file}"))?;
    let plan: PatchPlan = serde_json::from_str(&plan_text).context("plan JSON 解析失败")?;

    if is_ggpk_root(dir) {
        cmd_apply_ggpk(dir, &plan)
    } else {
        cmd_apply_loose(dir, &plan, index_file)
    }
}

/// loose 写回：新内容进单一自建 bundle（`{bundle_name}/0` 子目录形），原子替换目标 index。
fn cmd_apply_loose(dir: &str, plan: &PatchPlan, index_file: Option<&str>) -> Result<()> {
    let timing = std::env::var("POT_TIMING").is_ok();
    let t0 = std::time::Instant::now();
    let store = match index_file {
        Some(idx) => BundleStore::with_index(dir, idx),
        None => BundleStore::new(dir),
    };
    let mut index = store.open_index()?;
    if timing {
        crate::timing_log!("[timing] open_index {:?}", t0.elapsed());
    }
    let t1 = std::time::Instant::now();
    let (edits, mut failures) = collect_edits(&index, &plan.replacements);
    let (additions, addition_failures) = collect_additions(&index, &plan.additions);
    failures.extend(addition_failures);
    if timing {
        crate::timing_log!("[timing] collect {:?}", t1.elapsed());
    }

    if edits.is_empty() && additions.is_empty() {
        print_json(&ApplyResult {
            ok: false,
            replaced: 0,
            bundle_file: String::new(),
            failures,
            ggpk_meta: None,
        });
        return Ok(());
    }

    // 自建 bundle 前缀：`{bundle_name}/`（走独立子目录，避免与外来 LibGGPK3/Tiny 混淆）。
    let prefix = format!("{}/", plan.bundle_name);
    let t2 = std::time::Instant::now();
    let bundle_file = bundle::apply_replacements(&store, &mut index, &prefix, &edits, &additions)?;
    if timing {
        crate::timing_log!("[timing] apply_replacements {:?}", t2.elapsed());
    }

    print_json(&ApplyResult {
        ok: failures.is_empty(),
        replaced: edits.len() + additions.len(),
        bundle_file: bundle_file.to_string_lossy().into_owned(),
        failures,
        ggpk_meta: None,
    });
    Ok(())
}

/// ggpk 写回并打印结果。
fn cmd_apply_ggpk(dir: &str, plan: &PatchPlan) -> Result<()> {
    let result = apply_ggpk(dir, plan)?;
    print_json(&result);
    Ok(())
}

/// ggpk 写回核心：内存构建 patched index + 扁平自建 bundle（名 `Pot`、容器文件 `Pot.bundle.bin`），
/// 然后向 Content.ggpk 尾部追加补丁并翻父指针。返回 ApplyResult（含 ggpk_meta 供 TS 层归档 / 还原）。
fn apply_ggpk(dir: &str, plan: &PatchPlan) -> Result<ApplyResult> {
    let store = GgpkStore::open(Path::new(dir))?;
    let mut index = BundleIndex::parse(decompress_bundle(&store.read_index_bytes()?)?)?;
    let (edits, mut failures) = collect_edits(&index, &plan.replacements);
    let (additions, addition_failures) = collect_additions(&index, &plan.additions);
    failures.extend(addition_failures);

    if edits.is_empty() && additions.is_empty() {
        return Ok(ApplyResult {
            ok: false,
            replaced: 0,
            bundle_file: String::new(),
            failures,
            ggpk_meta: None,
        });
    }

    // ggpk 自建包必须扁平：index 中 bundle 记录名为 `Pot`、容器内文件 `Pot.bundle.bin`。
    let custom_index = index.insert_bundle_record(plan.bundle_name.clone())?;
    let custom_name = index.bundle_name(custom_index)?.to_string();
    let (custom_bundle, patched_index) =
        index.build_patch_bytes(custom_index, &edits, &additions)?;

    let patch = store.prepare_patch(&custom_name, &custom_bundle, &patched_index)?;
    let meta = patch.backup;
    store.apply_patch(&patch)?;

    Ok(ApplyResult {
        ok: failures.is_empty(),
        replaced: edits.len() + additions.len(),
        bundle_file: format!("{dir}::Bundles2/{custom_name}.bundle.bin"),
        failures,
        ggpk_meta: Some(meta),
    })
}

/// index <root> [--out <file>]：读当前生效原始 index 字节，输出 {ok, sha256, size}；
/// --out 时原子写字节到该文件。两种模式通用。
fn cmd_index(args: &[String]) -> Result<()> {
    let mut root: Option<String> = None;
    let mut out: Option<String> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--out" => {
                out = Some(args.get(i + 1).cloned().context("--out 缺少参数")?);
                i += 2;
            }
            v if root.is_none() => {
                root = Some(v.to_string());
                i += 1;
            }
            v => bail!("多余参数：{v}"),
        }
    }
    let root = root.context("缺少 root")?;
    let src = Source::open(&root)?;
    let bytes = src.read_index_raw()?;
    if let Some(out_file) = &out {
        bundle::atomic_write(Path::new(out_file), &bytes)
            .with_context(|| format!("写出 index 失败：{out_file}"))?;
    }
    print_json(&IndexResult {
        ok: true,
        sha256: sha256_hex(&bytes),
        size: bytes.len(),
    });
    Ok(())
}

/// restore-ggpk <root> <metaJson>：翻回父指针 + 条件截断。幂等。
fn cmd_restore_ggpk(args: &[String]) -> Result<()> {
    let root = args.first().context("缺少 root")?;
    let meta_file = args.get(1).context("缺少 metaJson 路径")?;
    let meta_text = fs::read_to_string(meta_file)
        .with_context(|| format!("读取 meta JSON 失败：{meta_file}"))?;
    let meta: GgpkBackupMeta = serde_json::from_str(&meta_text).context("meta JSON 解析失败")?;
    restore_ggpk_backup(Path::new(root), meta)?;
    print_json(&OkResult { ok: true });
    Ok(())
}

/// heal-ggpk <root> [--bundle <name>]：检测「自补丁物理在容器内、但外部备份记录失联」
/// 的假基线态并自愈（翻回指针 + 截断补丁尾部，回到官方原始）。bundle 默认 Pot。
/// 仅 Content.ggpk 容器有意义；任一校验不通过一律不写文件。
/// 输出：{ok, healed, reason?}。
fn cmd_heal_ggpk(args: &[String]) -> Result<()> {
    let mut root: Option<String> = None;
    let mut bundle = default_bundle_name();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--bundle" => {
                bundle = args.get(i + 1).cloned().context("--bundle 缺少参数")?;
                i += 2;
            }
            v if root.is_none() => {
                root = Some(v.to_string());
                i += 1;
            }
            v => bail!("多余参数：{v}"),
        }
    }
    let root = root.context("缺少 root")?;
    if !is_ggpk_root(&root) {
        bail!("heal-ggpk 仅支持 Content.ggpk 容器：{root}");
    }
    let result = match heal_self_patch(Path::new(&root), &bundle)? {
        HealOutcome::NoPatch => HealResult {
            ok: true,
            healed: false,
            reason: None,
        },
        HealOutcome::NotHealed(reason) => HealResult {
            ok: true,
            healed: false,
            reason: Some(reason),
        },
        HealOutcome::Healed => HealResult {
            ok: true,
            healed: true,
            reason: None,
        },
    };
    print_json(&result);
    Ok(())
}

/// 把结构体序列化为 JSON 并写 stdout（UTF-8 无 BOM，末尾换行）。
fn print_json<T: Serialize>(value: &T) {
    let json = serde_json::to_string(value)
        .unwrap_or_else(|e| format!("{{\"ok\":false,\"error\":\"JSON 序列化失败：{e}\"}}"));
    let stdout = std::io::stdout();
    let mut lock = stdout.lock();
    let _ = lock.write_all(json.as_bytes());
    let _ = lock.write_all(b"\n");
    let _ = lock.flush();
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::{group_indices_by_key, parse_paths_file_content};
    use crate::ggpk::fixtures::write_test_ggpk_files;
    use byteorder::{LittleEndian, WriteBytesExt};

    /// 复算 Fnv1A bundle 路径哈希（对照 bundle.rs::hash_fnv1a + `{path}++` 规则），
    /// 供测试构造 index 时算文件 name-hash（不依赖 bundle 私有函数）。
    fn fnv1a_bundle_hash(path: &str) -> u64 {
        let s = format!("{}++", path.trim_end_matches('/').to_ascii_lowercase());
        let mut hash = 0xcbf29ce484222325u64;
        for byte in s.as_bytes() {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x100000001b3);
        }
        hash
    }

    /// 构造一份最小但真实可解析的 index 未压缩字节：1 个原始 bundle "Base" + 1 个文件。
    /// 首个目录记录用 Fnv1A 标志值 → hash_mode=Fnv1A；目录路径表留空（本测试不构建 paths）。
    fn build_index_uncompressed(file_path: &str, file_size: u32, base_size: u32) -> Vec<u8> {
        let mut out = Vec::new();
        out.write_u32::<LittleEndian>(1).unwrap(); // bundle_count
        out.write_u32::<LittleEndian>(4).unwrap(); // "Base" 名长
        out.extend_from_slice(b"Base");
        out.write_u32::<LittleEndian>(base_size).unwrap(); // Base 未压缩大小
        out.write_u32::<LittleEndian>(1).unwrap(); // file_count
        out.write_u64::<LittleEndian>(fnv1a_bundle_hash(file_path))
            .unwrap();
        out.write_u32::<LittleEndian>(0).unwrap(); // bundle_index
        out.write_u32::<LittleEndian>(0).unwrap(); // offset
        out.write_u32::<LittleEndian>(file_size).unwrap(); // size
        out.write_u32::<LittleEndian>(1).unwrap(); // directory_count
        out.write_u64::<LittleEndian>(0x07E4_7507_B4A9_2E53)
            .unwrap(); // Fnv1A 标志
        out.write_u32::<LittleEndian>(0).unwrap(); // offset
        out.write_u32::<LittleEndian>(0).unwrap(); // size
        out.write_u32::<LittleEndian>(0).unwrap(); // recursive_size
        out
    }

    #[test]
    fn loose_apply_replaces_and_adds_hash_addressable_files() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let file_path = "data/foo.txt";
        let addition_path = "metadata/items/pot/tier_test.it";
        let orig = b"ORIGINAL-FILE-CONTENT";
        let replacement = b"REPLACED".to_vec();
        let addition = b"TIER-ROUTE".to_vec();
        std::fs::write(
            root.join("Base.bundle.bin"),
            bundle::pack_uncompressed_bundle(orig).unwrap(),
        )
        .unwrap();
        std::fs::write(
            root.join("_.index.bin"),
            bundle::pack_uncompressed_bundle(&build_index_uncompressed(
                file_path,
                orig.len() as u32,
                orig.len() as u32,
            ))
            .unwrap(),
        )
        .unwrap();

        let store = BundleStore::new(root);
        let mut index = store.open_index().unwrap();
        let original_file = index.file_by_path(file_path).cloned().unwrap();
        let custom = bundle::apply_replacements(
            &store,
            &mut index,
            "Pot/",
            &[(original_file, replacement.clone())],
            &[(addition_path.to_string(), addition.clone())],
        )
        .unwrap();
        assert!(custom.ends_with("Pot/0.bundle.bin"));

        let patched = store.open_index().unwrap();
        assert_eq!(store.read_file(&patched, file_path).unwrap(), replacement);
        assert_eq!(store.read_file(&patched, addition_path).unwrap(), addition);
    }

    #[test]
    fn ggpk_apply_replaces_file_and_restore_is_byte_identical() {
        let temp = tempfile::tempdir().unwrap();
        let content = temp.path().join("Content.ggpk");
        let file_path = "data/foo.txt";
        let orig = b"ORIGINAL-FILE-CONTENT".as_slice();

        // 用现有打包逻辑构造真实可解析的 index 与数据 bundle。
        let base_bundle = bundle::pack_uncompressed_bundle(orig).unwrap();
        let index_uncompressed =
            build_index_uncompressed(file_path, orig.len() as u32, orig.len() as u32);
        let index_bundle = bundle::pack_uncompressed_bundle(&index_uncompressed).unwrap();

        write_test_ggpk_files(
            &content,
            "Bundles2",
            &[
                ("_.index.bin", index_bundle.as_slice()),
                ("Base.bundle.bin", base_bundle.as_slice()),
            ],
        );
        let original_bytes = std::fs::read(&content).unwrap();
        let root = content.to_string_lossy().to_string();
        assert!(is_ggpk_root(&root));

        // 替换源文件。
        let src_file = temp.path().join("new.txt");
        let new_content = b"NEW-REPLACED-CONTENT-1234";
        std::fs::write(&src_file, new_content).unwrap();
        let addition_path = "metadata/items/pot/tier_test.it";
        let addition_file = temp.path().join("tier_test.it");
        let addition_content = b"VERSION-3-TIER-ROUTE";
        std::fs::write(&addition_file, addition_content).unwrap();

        // apply（ggpk 模式）。
        let plan = PatchPlan {
            replacements: vec![Replacement {
                path: file_path.to_string(),
                src_file: src_file.to_string_lossy().to_string(),
            }],
            additions: vec![Replacement {
                path: addition_path.to_string(),
                src_file: addition_file.to_string_lossy().to_string(),
            }],
            bundle_name: "Pot".to_string(),
        };
        let result = apply_ggpk(&root, &plan).unwrap();
        assert!(result.ok);
        assert_eq!(result.replaced, 2);
        let meta = result.ggpk_meta.expect("ggpk 模式应带 ggpk_meta");

        // 验证替换生效：重开容器 → foo.txt 指向 Pot → 读回 = 新内容。
        let src = Source::open(&root).unwrap();
        let index = src.open_index().unwrap();
        let file = index
            .file_by_path(file_path)
            .cloned()
            .expect("foo.txt 应存在");
        let added = index
            .file_by_path(addition_path)
            .cloned()
            .expect("新增的分类模板应能按路径哈希读取");
        assert_eq!(&*file.bundle_name, "Pot");
        assert_eq!(&*added.bundle_name, "Pot");
        let pot_bundle = src.read_bundle("Pot").unwrap();
        assert_eq!(bundle::slice_file(&pot_bundle, &file).unwrap(), new_content);
        assert_eq!(
            bundle::slice_file(&pot_bundle, &added).unwrap(),
            addition_content
        );
        // 容器已变长（追加了补丁）。
        assert!(std::fs::metadata(&content).unwrap().len() > original_bytes.len() as u64);
        // Windows 下 mmap 映射未释放时禁止截断文件（error 1224）；生产环境各命令独立进程天然隔离，
        // 测试同进程须先释放持有 mmap 的 Source 再还原。
        drop(src);

        // restore-ggpk → 与原始容器字节级一致。
        restore_ggpk_backup(Path::new(&root), meta).unwrap();
        assert_eq!(std::fs::read(&content).unwrap(), original_bytes);

        // 幂等：再次还原（指针已是 original、长度已复原）仍 ok。
        restore_ggpk_backup(Path::new(&root), meta).unwrap();
        assert_eq!(std::fs::read(&content).unwrap(), original_bytes);
    }

    #[test]
    fn heal_ggpk_restores_self_patch_byte_identical() {
        // 造小容器 → apply_ggpk 打补丁 → 不给 meta 直接 heal → 容器与打补丁前字节级一致。
        let temp = tempfile::tempdir().unwrap();
        let content = temp.path().join("Content.ggpk");
        let file_path = "data/foo.txt";
        let orig = b"ORIGINAL-FILE-CONTENT".as_slice();

        let base_bundle = bundle::pack_uncompressed_bundle(orig).unwrap();
        let index_uncompressed =
            build_index_uncompressed(file_path, orig.len() as u32, orig.len() as u32);
        let index_bundle = bundle::pack_uncompressed_bundle(&index_uncompressed).unwrap();
        write_test_ggpk_files(
            &content,
            "Bundles2",
            &[
                ("_.index.bin", index_bundle.as_slice()),
                ("Base.bundle.bin", base_bundle.as_slice()),
            ],
        );
        let original_bytes = std::fs::read(&content).unwrap();
        let root = content.to_string_lossy().to_string();

        let src_file = temp.path().join("new.txt");
        std::fs::write(&src_file, b"NEW-REPLACED-CONTENT-1234").unwrap();
        let plan = PatchPlan {
            replacements: vec![Replacement {
                path: file_path.to_string(),
                src_file: src_file.to_string_lossy().to_string(),
            }],
            additions: vec![],
            bundle_name: "Pot".to_string(),
        };
        let result = apply_ggpk(&root, &plan).unwrap();
        assert!(result.ok);
        // 关键：丢弃 apply 返回的 ggpk_meta，仅凭容器自身结构自愈（模拟备份记录失联）。
        drop(result);

        let outcome = crate::ggpk::heal_self_patch(std::path::Path::new(&root), "Pot").unwrap();
        if let crate::ggpk::HealOutcome::NotHealed(ref r) = outcome {
            panic!("期望 Healed，实得 NotHealed：{r}");
        }
        assert!(matches!(outcome, crate::ggpk::HealOutcome::Healed));
        // 自愈后与打补丁前字节级一致。
        assert_eq!(std::fs::read(&content).unwrap(), original_bytes);

        // 再次 heal：补丁已消失 → NoPatch，文件不变。
        let again = crate::ggpk::heal_self_patch(std::path::Path::new(&root), "Pot").unwrap();
        assert!(matches!(again, crate::ggpk::HealOutcome::NoPatch));
        assert_eq!(std::fs::read(&content).unwrap(), original_bytes);
    }

    #[test]
    fn heal_ggpk_no_patch_leaves_file_unchanged() {
        // 未打补丁的容器 → heal → NoPatch 且文件字节不变。
        let temp = tempfile::tempdir().unwrap();
        let content = temp.path().join("Content.ggpk");
        let index_bundle = bundle::pack_uncompressed_bundle(b"whatever-index").unwrap();
        let base_bundle = bundle::pack_uncompressed_bundle(b"base-data").unwrap();
        write_test_ggpk_files(
            &content,
            "Bundles2",
            &[
                ("_.index.bin", index_bundle.as_slice()),
                ("Base.bundle.bin", base_bundle.as_slice()),
            ],
        );
        let original_bytes = std::fs::read(&content).unwrap();
        let root = content.to_string_lossy().to_string();

        let outcome = crate::ggpk::heal_self_patch(std::path::Path::new(&root), "Pot").unwrap();
        assert!(matches!(outcome, crate::ggpk::HealOutcome::NoPatch));
        assert_eq!(std::fs::read(&content).unwrap(), original_bytes);
    }

    #[test]
    fn index_command_sha_matches_manual() {
        let temp = tempfile::tempdir().unwrap();
        let content = temp.path().join("Content.ggpk");
        let index_bundle = bundle::pack_uncompressed_bundle(b"whatever-index").unwrap();
        write_test_ggpk_files(
            &content,
            "Bundles2",
            &[("_.index.bin", index_bundle.as_slice())],
        );
        let root = content.to_string_lossy().to_string();

        let src = Source::open(&root).unwrap();
        let raw = src.read_index_raw().unwrap();
        // ggpk 的原始 index 字节即 FILE 数据区，等于我们写入的 index_bundle。
        assert_eq!(raw, index_bundle);
        // sha256 与手算一致。
        let expected = {
            let mut h = Sha256::new();
            h.update(&index_bundle);
            let d = h.finalize();
            let mut s = String::new();
            for b in d {
                let _ = std::fmt::Write::write_fmt(&mut s, format_args!("{b:02x}"));
            }
            s
        };
        assert_eq!(sha256_hex(&raw), expected);
        assert_eq!(sha256_hex(&raw).len(), 64);
    }

    #[test]
    fn paths_file_容忍_bom_crlf_空行() {
        let content = "\u{feff}a/b.pet\r\n\r\n  c/d.trl  \nlast\n";
        let got = parse_paths_file_content(content);
        assert_eq!(got, vec!["a/b.pet", "c/d.trl", "last"]);
    }

    #[test]
    fn paths_file_全空返回空() {
        assert!(parse_paths_file_content("\r\n   \n\n").is_empty());
    }

    #[test]
    fn 分组按首次出现顺序且保留组内下标() {
        // 输入下标 0..5，bundle 名交错，验证组顺序与组内下标。
        let items = vec![
            (0, "A".to_string()),
            (1, "B".to_string()),
            (2, "A".to_string()),
            (3, "C".to_string()),
            (4, "B".to_string()),
        ];
        let groups = group_indices_by_key(items);
        assert_eq!(
            groups,
            vec![
                ("A".to_string(), vec![0, 2]),
                ("B".to_string(), vec![1, 4]),
                ("C".to_string(), vec![3]),
            ]
        );
    }

    #[test]
    fn 分组空输入() {
        let groups = group_indices_by_key::<String>(vec![]);
        assert!(groups.is_empty());
    }
}
