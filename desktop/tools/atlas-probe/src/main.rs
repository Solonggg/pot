//! pot-atlas-probe：PoE2 1.0 异界只读内存探针 & 跨区块闭环跳转 Sidecar（NDJSON over stdio）。
//! author: wangjie

mod json;
#[cfg(windows)]
mod bookmark;
#[cfg(windows)]
mod jumper;
#[cfg(windows)]
mod scanner;
#[cfg(windows)]
mod win32;

use std::io::{self, BufRead, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::Duration;

use json::{
    json_opt_f32, json_opt_i32, json_opt_str, json_str, parse_bookmark_targets, parse_bool_field,
    parse_f64_field, parse_i32_str_pairs, parse_str_field, parse_str_str_pairs,
};

enum ProbeCmd {
    Ping,
    Config { poll_ms: u64, allow_write: bool },
    SearchTags {
        recruits: Vec<(i32, String)>,
        troops: Vec<(String, String)>,
        rewards: Vec<(String, String)>,
    },
    Jump { mode: String, world_x: f32, world_y: f32, grid_x: Option<i32>, grid_y: Option<i32> },
    Bookmark { mode: String, targets: Vec<(f32, f32, i32, i32, String)> },
    AbortJump,
    Quit,
}

fn emit_line(line: &str) {
    let mut out = io::stdout().lock();
    let _ = writeln!(out, "{}", line);
    let _ = out.flush();
}

fn main() {
    let (tx, rx) = mpsc::channel::<ProbeCmd>();
    let abort_jump = Arc::new(AtomicBool::new(false));
    let abort_for_reader = Arc::clone(&abort_jump);

    // 独立 stdin 读取线程，保证跳转或轮询期间可即时响应 abort_jump / quit
    thread::spawn(move || {
        let stdin = io::stdin();
        for line in stdin.lock().lines().map_while(Result::ok) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            match parse_str_field(trimmed, "cmd").as_deref() {
                Some("ping") => {
                    let _ = tx.send(ProbeCmd::Ping);
                }
                Some("config") => {
                    let poll_ms = parse_f64_field(trimmed, "pollMs").unwrap_or(280.0).clamp(120.0, 2000.0) as u64;
                    let allow_write = parse_bool_field(trimmed, "allowWrite").unwrap_or(false);
                    let _ = tx.send(ProbeCmd::Config { poll_ms, allow_write });
                }
                Some("search_tags") => {
                    let recruits = parse_i32_str_pairs(trimmed, "recruits");
                    let troops = parse_str_str_pairs(trimmed, "troops");
                    let rewards = parse_str_str_pairs(trimmed, "rewards");
                    let _ = tx.send(ProbeCmd::SearchTags { recruits, troops, rewards });
                }
                Some("jump") => {
                    abort_for_reader.store(false, Ordering::Relaxed);
                    let mode = parse_str_field(trimmed, "mode").unwrap_or_else(|| "safe-drag".to_string());
                    let world_x = parse_f64_field(trimmed, "worldX").unwrap_or(0.0) as f32;
                    let world_y = parse_f64_field(trimmed, "worldY").unwrap_or(0.0) as f32;
                    let grid_x = parse_f64_field(trimmed, "gridX").map(|v| v.round() as i32);
                    let grid_y = parse_f64_field(trimmed, "gridY").map(|v| v.round() as i32);
                    let _ = tx.send(ProbeCmd::Jump { mode, world_x, world_y, grid_x, grid_y });
                }
                Some("bookmark") => {
                    abort_for_reader.store(false, Ordering::Relaxed);
                    let mode = parse_str_field(trimmed, "mode").unwrap_or_else(|| "safe-drag".to_string());
                    let targets = parse_bookmark_targets(trimmed, "targets");
                    let _ = tx.send(ProbeCmd::Bookmark { mode, targets });
                }
                Some("abort_jump") | Some("abort_bookmark") => {
                    abort_for_reader.store(true, Ordering::Relaxed);
                    let _ = tx.send(ProbeCmd::AbortJump);
                }
                Some("quit") => {
                    abort_for_reader.store(true, Ordering::Relaxed);
                    let _ = tx.send(ProbeCmd::Quit);
                    break;
                }
                _ => {}
            }
        }
        abort_for_reader.store(true, Ordering::Relaxed);
        let _ = tx.send(ProbeCmd::Quit);
    });

    #[cfg(not(windows))]
    {
        emit_line(r#"{"type":"status","attached":false,"atlasOpen":false,"message":"仅支持 Windows 平台读取 PoE2 客户端"}"#);
        while let Ok(cmd) = rx.recv() {
            match cmd {
                ProbeCmd::Ping => emit_line(r#"{"type":"pong","version":"1.0.0"}"#),
                ProbeCmd::Quit => break,
                _ => {}
            }
        }
    }

    #[cfg(windows)]
    run_windows_loop(rx, abort_jump);
}

#[cfg(windows)]
fn build_search_tag_table(
    recruits: Vec<(i32, String)>,
    troops: Vec<(String, String)>,
    rewards: Vec<(String, String)>,
) -> scanner::SearchTagTable {
    scanner::SearchTagTable {
        recruit_by_row: recruits.into_iter().collect(),
        recruit_by_troop_id: troops.into_iter().collect(),
        reward_by_id: rewards.into_iter().collect(),
    }
}

#[cfg(windows)]
fn to_bookmark_targets(raw: Vec<(f32, f32, i32, i32, String)>) -> Vec<bookmark::BookmarkTarget> {
    raw.into_iter()
        .map(|(world_x, world_y, grid_x, grid_y, label)| bookmark::BookmarkTarget {
            world_x,
            world_y,
            grid_x,
            grid_y,
            label,
        })
        .collect()
}

#[cfg(windows)]
fn run_windows_loop(rx: mpsc::Receiver<ProbeCmd>, abort_jump: Arc<AtomicBool>) {
    use bookmark::execute_auto_bookmarks;
    use jumper::{execute_jump, JumpRequest};
    use scanner::AtlasScanner;
    use win32::{enable_dpi_awareness, find_game_window, find_poe2_pid, is_window_foreground, ProcessMem};

    enable_dpi_awareness();

    let mut poll_ms = 280u64;
    let mut allow_write = false;
    let mut proc_mem: Option<ProcessMem> = None;
    let mut scanner = AtlasScanner::new();
    let mut last_status_sig = String::new();

    emit_line(r#"{"type":"ready","version":"1.0.0"}"#);

    loop {
        let mut pending_jump: Option<JumpRequest> = None;
        let mut pending_bookmark: Option<(String, Vec<bookmark::BookmarkTarget>)> = None;
        while let Ok(cmd) = rx.try_recv() {
            match cmd {
                ProbeCmd::Ping => emit_line(r#"{"type":"pong","version":"1.0.0"}"#),
                ProbeCmd::Config { poll_ms: p, allow_write: aw } => {
                    poll_ms = p;
                    if aw != allow_write {
                        allow_write = aw;
                        proc_mem = None; // 权限变化时重新打开句柄
                    }
                }
                ProbeCmd::SearchTags { recruits, troops, rewards } => {
                    scanner.set_search_tags(build_search_tag_table(recruits, troops, rewards));
                }
                ProbeCmd::Jump { mode, world_x, world_y, grid_x, grid_y } => {
                    pending_jump = Some(JumpRequest {
                        mode,
                        target_wx: world_x,
                        target_wy: world_y,
                        target_grid: grid_x.zip(grid_y),
                    });
                }
                ProbeCmd::Bookmark { mode, targets } => {
                    pending_bookmark = Some((mode, to_bookmark_targets(targets)));
                }
                ProbeCmd::AbortJump => {
                    abort_jump.store(true, Ordering::Relaxed);
                }
                ProbeCmd::Quit => return,
            }
        }

        // 确保附着到 PoE2 进程
        let live_pid = find_poe2_pid();
        match (live_pid, &proc_mem) {
            (Some(pid), Some(m)) if m.pid == pid => {}
            (Some(pid), _) => {
                scanner.reset();
                proc_mem = ProcessMem::open(pid, allow_write);
                if proc_mem.is_none() {
                    emit_status(&mut last_status_sig, false, pid, false, false, None, "无法打开游戏进程（若游戏以管理员运行，请同样以管理员启动 Pot）");
                    thread::sleep(Duration::from_millis(1200));
                    continue;
                }
            }
            (None, _) => {
                if proc_mem.is_some() {
                    proc_mem = None;
                    scanner.reset();
                }
                emit_status(&mut last_status_sig, false, 0, false, false, None, "等待 Path of Exile 2 客户端启动");
                thread::sleep(Duration::from_millis(1200));
                continue;
            }
        }

        let mem = proc_mem.as_ref().unwrap();
        let (hwnd, rect) = match find_game_window(mem.pid) {
            Some(v) => v,
            None => {
                emit_status(&mut last_status_sig, true, mem.pid, false, false, None, "未找到可见的游戏窗口");
                thread::sleep(Duration::from_millis(800));
                continue;
            }
        };

        // 优先处理跳转与自动加书签指令
        if let Some(req) = pending_jump {
            abort_jump.store(false, Ordering::Relaxed);
            execute_jump(&req, mem, hwnd, rect, &mut scanner, &abort_jump, |st, msg| {
                emit_line(&format!(
                    r#"{{"type":"jump","state":{},"message":{}}}"#,
                    json_str(st),
                    json_str(msg)
                ));
            });
        }
        if let Some((bm_mode, bm_targets)) = pending_bookmark {
            abort_jump.store(false, Ordering::Relaxed);
            execute_auto_bookmarks(&bm_mode, &bm_targets, mem, hwnd, rect, &mut scanner, &abort_jump, |st, msg| {
                emit_line(&format!(
                    r#"{{"type":"bookmark","state":{},"message":{}}}"#,
                    json_str(st),
                    json_str(msg)
                ));
            });
        }

        let frame = scanner.scan(mem, rect);
        let game_focused = is_window_foreground(hwnd);
        emit_status(
            &mut last_status_sig,
            true,
            mem.pid,
            frame.atlas_open,
            game_focused,
            Some([rect.x, rect.y, rect.w, rect.h]),
            &scanner.last_status,
        );

        if frame.atlas_open {
            emit_frame(&frame, [rect.x, rect.y, rect.w, rect.h]);
            if let Ok(cmd) = rx.recv_timeout(Duration::from_millis(poll_ms)) {
                match cmd {
                    ProbeCmd::Ping => emit_line(r#"{"type":"pong","version":"1.0.0"}"#),
                    ProbeCmd::Config { poll_ms: p, allow_write: aw } => {
                        poll_ms = p;
                        if aw != allow_write {
                            allow_write = aw;
                            proc_mem = None;
                        }
                    }
                    ProbeCmd::SearchTags { recruits, troops, rewards } => {
                        scanner.set_search_tags(build_search_tag_table(recruits, troops, rewards));
                    }
                    ProbeCmd::Jump { mode, world_x, world_y, grid_x, grid_y } => {
                        let req = JumpRequest {
                            mode,
                            target_wx: world_x,
                            target_wy: world_y,
                            target_grid: grid_x.zip(grid_y),
                        };
                        abort_jump.store(false, Ordering::Relaxed);
                        execute_jump(&req, mem, hwnd, rect, &mut scanner, &abort_jump, |st, msg| {
                            emit_line(&format!(
                                r#"{{"type":"jump","state":{},"message":{}}}"#,
                                json_str(st),
                                json_str(msg)
                            ));
                        });
                    }
                    ProbeCmd::Bookmark { mode, targets } => {
                        let list = to_bookmark_targets(targets);
                        abort_jump.store(false, Ordering::Relaxed);
                        execute_auto_bookmarks(&mode, &list, mem, hwnd, rect, &mut scanner, &abort_jump, |st, msg| {
                            emit_line(&format!(
                                r#"{{"type":"bookmark","state":{},"message":{}}}"#,
                                json_str(st),
                                json_str(msg)
                            ));
                        });
                    }
                    ProbeCmd::AbortJump => abort_jump.store(true, Ordering::Relaxed),
                    ProbeCmd::Quit => return,
                }
            }
        } else {
            let _ = rx.recv_timeout(Duration::from_millis(poll_ms.max(450))).map(|cmd| {
                match cmd {
                    ProbeCmd::Ping => emit_line(r#"{"type":"pong","version":"1.0.0"}"#),
                    ProbeCmd::Config { poll_ms: p, allow_write: aw } => {
                        poll_ms = p;
                        if aw != allow_write {
                            allow_write = aw;
                            proc_mem = None;
                        }
                    }
                    ProbeCmd::SearchTags { recruits, troops, rewards } => {
                        scanner.set_search_tags(build_search_tag_table(recruits, troops, rewards));
                    }
                    ProbeCmd::AbortJump => abort_jump.store(true, Ordering::Relaxed),
                    ProbeCmd::Quit => std::process::exit(0),
                    ProbeCmd::Jump { .. } => {
                        emit_line(r#"{"type":"jump","state":"error","message":"请先打开游戏内的异界图谱再点击跳转"}"#);
                    }
                    ProbeCmd::Bookmark { .. } => {
                        emit_line(r#"{"type":"bookmark","state":"error","message":"请先打开游戏内的异界图谱再添加书签"}"#);
                    }
                }
            });
        }
    }
}

#[cfg(windows)]
fn emit_status(
    last_sig: &mut String,
    attached: bool,
    pid: u32,
    atlas_open: bool,
    game_focused: bool,
    rect: Option<[i32; 4]>,
    msg: &str,
) {
    let rect_json = match rect {
        Some([x, y, w, h]) => format!("[{},{},{},{}]", x, y, w, h),
        None => "null".to_string(),
    };
    let line = format!(
        r#"{{"type":"status","attached":{},"pid":{},"atlasOpen":{},"gameFocused":{},"gameRect":{},"message":{}}}"#,
        attached,
        pid,
        atlas_open,
        game_focused,
        rect_json,
        json_str(msg)
    );
    if line != *last_sig {
        *last_sig = line.clone();
        emit_line(&line);
    }
}

#[cfg(windows)]
fn emit_frame(frame: &scanner::AtlasFrame, rect: [i32; 4]) {
    let vp_json = match &frame.viewport {
        Some(v) => format!(
            r#"{{"centerX":{:.1},"centerY":{:.1},"worldWidth":{:.1},"worldHeight":{:.1},"screenW":{},"screenH":{},"gameRect":[{},{},{},{}]}}"#,
            v.center_x, v.center_y, v.world_w, v.world_h, v.screen_w, v.screen_h, rect[0], rect[1], rect[2], rect[3]
        ),
        None => "null".to_string(),
    };

    let mut nodes_json = String::with_capacity(frame.nodes.len() * 140 + 4);
    nodes_json.push('[');
    for (i, n) in frame.nodes.iter().enumerate() {
        if i > 0 {
            nodes_json.push(',');
        }
        nodes_json.push_str(&format!(
            r#"{{"gx":{},"gy":{},"wx":{:.1},"wy":{:.1},"sx":{},"sy":{},"id":{},"name":{},"b":{},"acc":{},"done":{},"fail":{},"rr":{},"rtId":{},"ru":{},"hrId":{},"hrName":{},"hrSc":{}}}"#,
            n.grid_x,
            n.grid_y,
            n.world_x,
            n.world_y,
            json_opt_f32(n.screen_x),
            json_opt_f32(n.screen_y),
            json_str(&n.area_id),
            json_str(&n.name),
            n.biome,
            n.accessible,
            n.completed,
            n.failed,
            json_opt_i32(n.recruit_row),
            json_opt_str(n.recruit_troop_id.as_deref()),
            json_opt_i32(n.recruit_units),
            json_opt_str(n.hideout_reward_id.as_deref()),
            json_opt_str(n.hideout_reward_name.as_deref()),
            n.hideout_scarce,
        ));
    }
    nodes_json.push(']');

    let mut edges_json = String::with_capacity(frame.edges.len() * 24 + 4);
    edges_json.push('[');
    for (i, e) in frame.edges.iter().enumerate() {
        if i > 0 {
            edges_json.push(',');
        }
        edges_json.push_str(&format!("[{},{},{},{}]", e.x1, e.y1, e.x2, e.y2));
    }
    edges_json.push(']');

    let mut bm_json = String::with_capacity(frame.bookmarks.len() * 40 + 4);
    bm_json.push('[');
    for (i, b) in frame.bookmarks.iter().enumerate() {
        if i > 0 {
            bm_json.push(',');
        }
        bm_json.push_str(&format!(
            "[{},{},{},{}]",
            b.gx,
            b.gy,
            json_str(&b.label),
            b.icon
        ));
    }
    bm_json.push(']');

    emit_line(&format!(
        r#"{{"type":"frame","atlasOpen":true,"viewport":{},"nodes":{},"edges":{},"bookmarks":{}}}"#,
        vp_json, nodes_json, edges_json, bm_json
    ));
}
