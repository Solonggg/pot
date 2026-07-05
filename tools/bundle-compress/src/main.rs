//! PoE2 Bundles2 写回 sidecar CLI。
//! 子命令：list / extract / apply。结果统一 JSON 输出到 stdout（UTF-8 无 BOM）。
//! 退出码：0 成功，非 0 失败（失败时 stderr 打印错误，stdout 也给结构化 JSON）。
//! author: wangjie
mod bundle;
mod ooz;

use anyhow::{bail, Context, Result};
use bundle::{BundleStore, IndexedPath};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::PathBuf;

/// apply 计划输入。
#[derive(Debug, Deserialize)]
struct PatchPlan {
    replacements: Vec<Replacement>,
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
    /// 写入的自建 bundle 文件绝对路径。
    bundle_file: String,
    failures: Vec<Failure>,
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
        "" => bail!("缺少子命令：list | extract | apply"),
        other => bail!("未知子命令：{other}"),
    }
}

/// list <bundles2Dir> [--filter <prefix>]
fn cmd_list(args: &[String]) -> Result<()> {
    let mut dir: Option<String> = None;
    let mut filter: Option<String> = None;
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--filter" => {
                filter = Some(args.get(i + 1).cloned().context("--filter 缺少参数")?);
                i += 2;
            }
            v if dir.is_none() => {
                dir = Some(v.to_string());
                i += 1;
            }
            v => bail!("多余参数：{v}"),
        }
    }
    let dir = dir.context("缺少 bundles2Dir")?;
    let store = BundleStore::new(&dir);
    let mut index = store.open_index()?;
    let entries = bundle::indexed_paths(&mut index)?;

    let filter_lc = filter.map(|f| f.replace('\\', "/").to_ascii_lowercase());
    let mut files: Vec<ListEntry> = entries
        .into_iter()
        .filter(|e: &IndexedPath| match &filter_lc {
            Some(pref) => e.path.replace('\\', "/").to_ascii_lowercase().starts_with(pref),
            None => true,
        })
        .map(|e| ListEntry {
            path: e.path,
            size: e.file.size,
            bundle: e.file.bundle_name,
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

/// extract <bundles2Dir> <outDir> <path...>
fn cmd_extract(args: &[String]) -> Result<()> {
    let dir = args.first().context("缺少 bundles2Dir")?;
    let out_dir = args.get(1).context("缺少 outDir")?;
    let paths = &args[2.min(args.len())..];
    if paths.is_empty() {
        bail!("至少指定一个要提取的路径");
    }
    let store = BundleStore::new(dir);
    let index = store.open_index()?;
    fs::create_dir_all(out_dir).with_context(|| format!("创建输出目录失败：{out_dir}"))?;

    let mut extracted = Vec::new();
    let mut failures = Vec::new();
    for path in paths {
        match store.read_file(&index, path) {
            Ok(data) => {
                // 输出文件名用路径的 basename，避免建深层目录；同名冲突时带序号。
                let base = path.rsplit(['/', '\\']).next().unwrap_or(path);
                let mut out_path = PathBuf::from(out_dir).join(base);
                let mut n = 1;
                while out_path.exists() {
                    out_path = PathBuf::from(out_dir).join(format!("{n}_{base}"));
                    n += 1;
                }
                match fs::write(&out_path, &data) {
                    Ok(()) => extracted.push(out_path.to_string_lossy().into_owned()),
                    Err(e) => failures.push(Failure {
                        path: path.clone(),
                        error: format!("写出失败：{e}"),
                    }),
                }
            }
            Err(e) => failures.push(Failure {
                path: path.clone(),
                error: format!("{e:#}"),
            }),
        }
    }

    print_json(&ExtractResult {
        ok: failures.is_empty(),
        extracted,
        failures,
    });
    Ok(())
}

/// apply <bundles2Dir> <planJson>
fn cmd_apply(args: &[String]) -> Result<()> {
    let dir = args.first().context("缺少 bundles2Dir")?;
    let plan_file = args.get(1).context("缺少 planJson 路径")?;
    let plan_text = fs::read_to_string(plan_file)
        .with_context(|| format!("读取 plan JSON 失败：{plan_file}"))?;
    let plan: PatchPlan = serde_json::from_str(&plan_text).context("plan JSON 解析失败")?;

    let store = BundleStore::new(dir);
    let mut index = store.open_index()?;

    // 收集替换项：定位 index 中的 file record + 读磁盘源文件。
    let mut edits = Vec::new();
    let mut failures = Vec::new();
    for r in &plan.replacements {
        let file = match index.file_by_path(&r.path) {
            Some(f) => f.clone(),
            None => {
                failures.push(Failure {
                    path: r.path.clone(),
                    error: "index 中找不到该路径".into(),
                });
                continue;
            }
        };
        match fs::read(&r.src_file) {
            Ok(data) => edits.push((file, data)),
            Err(e) => failures.push(Failure {
                path: r.path.clone(),
                error: format!("读取源文件 {} 失败：{e}", r.src_file),
            }),
        }
    }

    if edits.is_empty() {
        // 无可写内容：直接返回失败明细，不动 index。
        print_json(&ApplyResult {
            ok: false,
            replaced: 0,
            bundle_file: String::new(),
            failures,
        });
        return Ok(());
    }

    // 自建 bundle 前缀：`{bundle_name}/`（走独立子目录，避免与外来 LibGGPK3/Tiny 混淆）。
    let prefix = format!("{}/", plan.bundle_name);
    let bundle_file = bundle::apply_replacements(&store, &mut index, &prefix, &edits)?;

    print_json(&ApplyResult {
        ok: failures.is_empty(),
        replaced: edits.len(),
        bundle_file: bundle_file.to_string_lossy().into_owned(),
        failures,
    });
    Ok(())
}

/// 把结构体序列化为 JSON 并写 stdout（UTF-8 无 BOM，末尾换行）。
fn print_json<T: Serialize>(value: &T) {
    let json = serde_json::to_string(value).unwrap_or_else(|e| {
        format!("{{\"ok\":false,\"error\":\"JSON 序列化失败：{e}\"}}")
    });
    let stdout = std::io::stdout();
    let mut lock = stdout.lock();
    let _ = lock.write_all(json.as_bytes());
    let _ = lock.write_all(b"\n");
    let _ = lock.flush();
}
