//! PoE2 Bundles2 写回 sidecar CLI。
//! 子命令：list / extract / apply。结果统一 JSON 输出到 stdout（UTF-8 无 BOM）。
//! 退出码：0 成功，非 0 失败（失败时 stderr 打印错误，stdout 也给结构化 JSON）。
//! author: wangjie
mod bundle;
mod ooz;

use anyhow::{bail, Context, Result};
use bundle::{BundleFile, BundleStore, IndexedPath};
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
    let dir = dir.context("缺少 bundles2Dir")?;
    let store = BundleStore::new(&dir);
    let mut index = store.open_index()?;
    let entries = bundle::indexed_paths(&mut index)?;

    // 前缀统一规范化为小写正斜杠；空列表表示全量。
    let filters_lc: Vec<String> = filters
        .iter()
        .map(|f| f.replace('\\', "/").to_ascii_lowercase())
        .collect();
    let mut files: Vec<ListEntry> = entries
        .into_iter()
        .filter(|e: &IndexedPath| {
            if filters_lc.is_empty() {
                return true;
            }
            let p = e.path.replace('\\', "/").to_ascii_lowercase();
            filters_lc.iter().any(|pref| p.starts_with(pref))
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
                let content = fs::read_to_string(f)
                    .with_context(|| format!("读取 paths-file 失败：{f}"))?;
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
    let dir = dir.context("缺少 bundles2Dir")?;
    let out_dir = out_dir.context("缺少 outDir")?;

    // 合并顺序：paths-file 行序在前、位置参数在后。
    let mut paths = file_paths;
    paths.extend(pos_paths);
    if paths.is_empty() {
        bail!("至少指定一个要提取的路径");
    }

    let mut store = BundleStore::new(&dir);
    if let Some(idx) = &index_override {
        store.set_index_path(idx);
    }
    let index = store.open_index()?;
    fs::create_dir_all(&out_dir).with_context(|| format!("创建输出目录失败：{out_dir}"))?;

    let n = paths.len();
    // 逐输入下标解析 index 记录（找不到者 None）。
    let resolved: Vec<Option<BundleFile>> =
        paths.iter().map(|p| index.file_by_path(p).cloned()).collect();

    // 结果按输入下标收集，最终按下标还原顺序。
    let mut out_names: Vec<Option<String>> = vec![None; n];
    let mut errs: Vec<Option<String>> = vec![None; n];
    for (idx, file) in resolved.iter().enumerate() {
        if file.is_none() {
            // 保持既有错误文案格式。
            errs[idx] = Some(format!("index 中找不到路径：{}", paths[idx]));
        }
    }

    // 按 bundle 名分组（保留组内输入下标），每组只读盘+解压一次。
    let group_items: Vec<(usize, String)> = resolved
        .iter()
        .enumerate()
        .filter_map(|(idx, f)| f.as_ref().map(|file| (idx, file.bundle_name.clone())))
        .collect();
    for (bundle_name, idxs) in group_indices_by_key(group_items) {
        match store.read_bundle(&bundle_name) {
            Ok(data) => {
                for idx in idxs {
                    let file = resolved[idx].as_ref().expect("已过滤为 Some");
                    match bundle::slice_file(&data, file) {
                        Ok(bytes) => {
                            // 输出文件名用 basename，避免建深层目录；同名冲突时带 N_ 前缀探盘。
                            let path = &paths[idx];
                            let base = path.rsplit(['/', '\\']).next().unwrap_or(path);
                            let mut out_path = PathBuf::from(&out_dir).join(base);
                            let mut k = 1;
                            while out_path.exists() {
                                out_path = PathBuf::from(&out_dir).join(format!("{k}_{base}"));
                                k += 1;
                            }
                            match fs::write(&out_path, &bytes) {
                                Ok(()) => {
                                    out_names[idx] = Some(out_path.to_string_lossy().into_owned())
                                }
                                Err(e) => errs[idx] = Some(format!("写出失败：{e}")),
                            }
                        }
                        Err(e) => errs[idx] = Some(format!("{e:#}")),
                    }
                }
                // data 在此作用域结束时释放，保证一次只驻留当前 bundle 解压数据。
            }
            Err(e) => {
                let msg = format!("{e:#}");
                for idx in idxs {
                    errs[idx] = Some(msg.clone());
                }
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

#[cfg(test)]
mod tests {
    use super::{group_indices_by_key, parse_paths_file_content};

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
