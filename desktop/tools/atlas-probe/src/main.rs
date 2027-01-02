//! pot-atlas-probe：PoE2 1.0 异界只读内存探针 & 跨区块闭环跳转 Sidecar（NDJSON over stdio）。
//! author: wangjie

mod json;
#[cfg(windows)]
mod hud_mouse;
#[cfg(windows)]
mod jumper;
#[cfg(windows)]
mod scanner;
#[cfg(windows)]
mod win32;

use std::io::{self, BufRead, Write};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::Duration;

use json::{
    json_opt_f32, json_opt_i32, json_opt_str, json_str, parse_bool_field,
    parse_f64_field, parse_str_field,
};

enum ProbeCmd {
    Ping,
    RefreshMap,
    Hud { handle: usize, pid: u32 },
    Config { poll_ms: u64, allow_write: bool },
    Jump {
        mode: String, grid: (i32, i32), area: Option<String>,
        troop_id: Option<String>, troop_row: Option<i32>,
    },
    AbortJump,
    Quit,
}

fn emit_line(line: &str) {
    let mut out = io::stdout().lock();
    let _ = writeln!(out, "{}", line);
    let _ = out.flush();
}

fn jump_grid(command: &str) -> Option<(i32, i32)> {
    let coord = |key| parse_f64_field(command, key)
        .filter(|v| v.fract() == 0.0 && v.abs() <= 10_000.0)
        .map(|v| v as i32);
    coord("gridX").zip(coord("gridY"))
}

#[test]
fn jumps_only_accept_native_grid() {
    assert_eq!(jump_grid(r#"{"gridX":-116,"gridY":121,"worldX":0}"#), Some((-116, 121)));
    assert_eq!(jump_grid(r#"{"gridX":8,"gridY":7}"#), Some((8, 7)));
    assert_eq!(jump_grid(r#"{"worldX":100,"worldY":200}"#), None);
    assert_eq!(jump_grid(r#"{"gridX":1.25,"gridY":2}"#), None);
    assert_eq!(jump_grid(r#"{"gridX":10001,"gridY":2}"#), None);
}

fn main() {
    let (tx, rx) = mpsc::channel::<ProbeCmd>();
    let abort_jump = Arc::new(AtomicBool::new(false));
    let abort_for_reader = Arc::clone(&abort_jump);
    // 搜索输入时不将键盘焦点还给游戏。读取线程立即更新并按需切焦，避免与正在采样的那一帧竞态。
    let editing = Arc::new(AtomicBool::new(false));
    let editing_for_reader = Arc::clone(&editing);
    let game_hwnd = Arc::new(AtomicUsize::new(0));
    let game_hwnd_for_reader = Arc::clone(&game_hwnd);

    // 独立 stdin 读取线程，保证跳转或轮询期间可即时响应 abort_jump / quit
    thread::spawn(move || {
        let stdin = io::stdin();
        for line in stdin.lock().lines().map_while(Result::ok) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            match parse_str_field(trimmed, "cmd").as_deref() {
                Some("refresh_map") => { let _ = tx.send(ProbeCmd::RefreshMap); }
                Some("ping") => {
                    let _ = tx.send(ProbeCmd::Ping);
                }
                Some("hud") => {
                    let handle = parse_str_field(trimmed, "handle").and_then(|s| s.parse().ok()).unwrap_or(0);
                    let pid = parse_f64_field(trimmed, "pid").unwrap_or(0.0) as u32;
                    let is_editing = handle != 0 && parse_bool_field(trimmed, "editing").unwrap_or(false);
                    let want_focus = parse_bool_field(trimmed, "focus").unwrap_or(false);
                    editing_for_reader.store(is_editing, Ordering::Release);
                    #[cfg(windows)]
                    if want_focus && handle != 0 && pid != 0 {
                        let game = game_hwnd_for_reader.load(Ordering::Acquire);
                        if is_editing {
                            win32::focus_hud(game, (handle, pid));
                        } else if game != 0 {
                            win32::return_hud_focus(game as win32::Hwnd, (handle, pid));
                        }
                    }
                    let _ = tx.send(ProbeCmd::Hud { handle, pid });
                }
                Some("config") => {
                    let poll_ms = parse_f64_field(trimmed, "pollMs").unwrap_or(280.0).clamp(120.0, 2000.0) as u64;
                    let allow_write = parse_bool_field(trimmed, "allowWrite").unwrap_or(false);
                    let _ = tx.send(ProbeCmd::Config { poll_ms, allow_write });
                }
                Some("jump") => {
                    abort_for_reader.store(false, Ordering::Relaxed);
                    let mode = parse_str_field(trimmed, "mode").unwrap_or_else(|| "safe-drag".to_string());
                    let Some(grid) = jump_grid(trimmed) else {
                        emit_line(r#"{"type":"jump","state":"error","message":"无效的异界网格坐标"}"#);
                        continue;
                    };
                    let area = parse_str_field(trimmed, "area");
                    let troop_id = parse_str_field(trimmed, "troopId");
                    let troop_row = parse_f64_field(trimmed, "troopRow").map(|v| v as i32);
                    let _ = tx.send(ProbeCmd::Jump { mode, grid, area, troop_id, troop_row });
                }
                Some("abort_jump") => {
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
    run_windows_loop(rx, abort_jump, editing, game_hwnd);
}

// 只在实际拿到前台且已经松手时尝试一次，不在后台持续请求焦点。
#[cfg(any(windows, test))]
fn should_return_focus(hud_active: bool, pressed: bool, tried: bool, editing: bool) -> bool {
    hud_active && !pressed && !tried && !editing
}

#[test]
fn hud_restores_only_after_release_and_never_from_other_apps() {
    assert!(should_return_focus(true, false, false, false));
    assert!(!should_return_focus(true, false, false, true));
    assert!(!should_return_focus(true, true, false, false));
    assert!(!should_return_focus(true, false, true, false));
    assert!(!should_return_focus(false, false, false, false));
}

#[cfg(windows)]
fn run_windows_loop(
    rx: mpsc::Receiver<ProbeCmd>,
    abort_jump: Arc<AtomicBool>,
    editing: Arc<AtomicBool>,
    game_hwnd: Arc<AtomicUsize>,
) {
    use jumper::{execute_jump, JumpRequest};
    use scanner::AtlasScanner;
    use win32::{enable_dpi_awareness, find_game_window, find_poe2_pid, is_window_foreground, ProcessMem};

    enable_dpi_awareness();

    let mut poll_ms = 280u64;
    let mut allow_write = false;
    let mut proc_mem: Option<ProcessMem> = None;
    let mut scanner = AtlasScanner::new();
    let mut last_status_sig = String::new();
    let mut hud = (0usize, 0u32);
    let mut watch_hud = hud_mouse::watch();
    let mut tried_hud_restore = false;
    let mut previous: Option<scanner::AtlasFrame> = None;
    let mut last_viewport = String::new();
    let mut sampled_at = std::time::Instant::now();
    let mut last_view = None;
    let mut last_castles = None;

    emit_line(r#"{"type":"ready","version":"1.0.0"}"#);

    loop {
        let mut pending_jump: Option<JumpRequest> = None;
        while let Ok(cmd) = rx.try_recv() {
            match cmd {
                ProbeCmd::Ping => emit_line(r#"{"type":"pong","version":"1.0.0"}"#),
                ProbeCmd::RefreshMap => { previous = None; last_castles = None; }
                ProbeCmd::Hud { handle, pid } => hud = (handle, pid),
                ProbeCmd::Config { poll_ms: p, allow_write: aw } => {
                    poll_ms = p;
                    if aw != allow_write {
                        allow_write = aw;
                        proc_mem = None; // 权限变化时重新打开句柄
                    }
                }
                ProbeCmd::Jump { mode, grid, area, troop_id, troop_row } => {
                    pending_jump = Some(JumpRequest {
                        mode, grid, area, troop_id, troop_row,
                    });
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
                previous = None;
                last_castles = None;
                proc_mem = ProcessMem::open(pid, allow_write);
                if proc_mem.is_none() {
                    game_hwnd.store(0, Ordering::Release);
                    watch_hud(0, hud);
                    emit_status(&mut last_status_sig, false, pid, false, false, false, None, "无法打开游戏进程（若游戏以管理员运行，请同样以管理员启动 Pot）");
                    thread::sleep(Duration::from_millis(1200));
                    continue;
                }
            }
            (None, _) => {
                game_hwnd.store(0, Ordering::Release);
                watch_hud(0, hud);
                if proc_mem.is_some() {
                    proc_mem = None;
                    scanner.reset();
                }
                emit_status(&mut last_status_sig, false, 0, false, false, false, None, "等待 Path of Exile 2 客户端启动");
                thread::sleep(Duration::from_millis(1200));
                continue;
            }
        }

        let mem = proc_mem.as_ref().unwrap();
        let (hwnd, rect) = match find_game_window(mem.pid) {
            Some(v) => v,
            None => {
                game_hwnd.store(0, Ordering::Release);
                watch_hud(0, hud);
                previous = None;
                emit_status(&mut last_status_sig, true, mem.pid, false, false, false, None, "未找到可见的游戏窗口");
                thread::sleep(Duration::from_millis(800));
                continue;
            }
        };

        // 优先处理跳转指令
        if let Some(req) = pending_jump {
            abort_jump.store(false, Ordering::Relaxed);
            last_view = None;
            execute_jump(&req, mem, hwnd, rect, &mut scanner, &abort_jump, |st, msg| {
                emit_line(&format!(
                    r#"{{"type":"jump","state":{},"message":{}}}"#,
                    json_str(st),
                    json_str(msg)
                ));
            });
        }

        // 静止时保持原有的焦点、关闭检测和指令响应频率。节点与连线至多延后约一秒。
        let view = scanner.view_key(mem);
        let reuse = previous.is_some() && view.is_some() && last_view == Some((view, rect.w, rect.h))
            && sampled_at.elapsed() < Duration::from_millis(950) && scanner.atlas_visible(mem);
        let frame = if reuse {
            previous.take().unwrap()
        } else {
            let frame = scanner.scan(mem, rect);
            sampled_at = std::time::Instant::now();
            last_view = Some((view, rect.w, rect.h));
            frame
        };
        let active_game = if frame.atlas_open { hwnd as usize } else { 0 };
        game_hwnd.store(active_game, Ordering::Release);
        watch_hud(active_game, hud);
        // 非激活窗口也可能被辅助工具显式置前。拖动时保留捕获，松开后只归还一次焦点。
        let hud_active = frame.atlas_open && win32::is_foreground_hud(hud);
        let pressed = hud_active && win32::is_left_mouse_down();
        let searching = editing.load(Ordering::Acquire);
        if should_return_focus(hud_active, pressed, tried_hud_restore, searching) {
            win32::return_hud_focus(hwnd, hud);
        }
        let game_focused = is_window_foreground(hwnd);
        let hud_focused = hud_active && !game_focused && win32::is_foreground_hud(hud);
        tried_hud_restore = hud_focused && !pressed && !searching;
        emit_status(
            &mut last_status_sig,
            true,
            mem.pid,
            frame.atlas_open,
            game_focused,
            hud_focused,
            Some([rect.x, rect.y, rect.w, rect.h]),
            &scanner.last_status,
        );

        if frame.atlas_open {
            if !reuse {
                // 阵营变动可发生在同一张图上，单独发事件，不触发整图序列化。
                let castles = scanner.castle_header(mem);
                if let Some((faction, total)) = castles.filter(|_| castles != last_castles) {
                    emit_line(&format!(
                        r#"{{"type":"castles","pid":{},"faction":"{}","total":{}}}"#,
                        mem.pid, faction, total
                    ));
                }
                last_castles = castles;
                let changed = previous.as_ref().is_none_or(|prev| !same_map(prev, &frame));
                emit_frame(&frame, [rect.x, rect.y, rect.w, rect.h], changed, &mut last_viewport);
            }
            previous = Some(frame);
            if let Ok(cmd) = rx.recv_timeout(Duration::from_millis(poll_ms)) {
                match cmd {
                    ProbeCmd::Ping => emit_line(r#"{"type":"pong","version":"1.0.0"}"#),
                    ProbeCmd::RefreshMap => { previous = None; last_castles = None; }
                    ProbeCmd::Hud { handle, pid } => hud = (handle, pid),
                    ProbeCmd::Config { poll_ms: p, allow_write: aw } => {
                        poll_ms = p;
                        if aw != allow_write {
                            allow_write = aw;
                            proc_mem = None;
                        }
                    }
                    ProbeCmd::Jump { mode, grid, area, troop_id, troop_row } => {
                        let req = JumpRequest {
                            mode, grid, area, troop_id, troop_row,
                        };
                        abort_jump.store(false, Ordering::Relaxed);
                        last_view = None;
                        execute_jump(&req, mem, hwnd, rect, &mut scanner, &abort_jump, |st, msg| {
                            emit_line(&format!(
                                r#"{{"type":"jump","state":{},"message":{}}}"#,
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
            previous = None;
            last_castles = None;
            let _ = rx.recv_timeout(Duration::from_millis(poll_ms.max(450))).map(|cmd| {
                match cmd {
                    ProbeCmd::Ping => emit_line(r#"{"type":"pong","version":"1.0.0"}"#),
                    ProbeCmd::RefreshMap => { previous = None; last_castles = None; }
                    ProbeCmd::Hud { handle, pid } => hud = (handle, pid),
                    ProbeCmd::Config { poll_ms: p, allow_write: aw } => {
                        poll_ms = p;
                        if aw != allow_write {
                            allow_write = aw;
                            proc_mem = None;
                        }
                    }
                    ProbeCmd::AbortJump => abort_jump.store(true, Ordering::Relaxed),
                    ProbeCmd::Quit => std::process::exit(0),
                    ProbeCmd::Jump { .. } => {
                        emit_line(r#"{"type":"jump","state":"error","message":"请先打开游戏内的异界图谱再点击跳转"}"#);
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
    hud_focused: bool,
    rect: Option<[i32; 4]>,
    msg: &str,
) {
    let rect_json = match rect {
        Some([x, y, w, h]) => format!("[{},{},{},{}]", x, y, w, h),
        None => "null".to_string(),
    };
    let line = format!(
        r#"{{"type":"status","attached":{},"pid":{},"atlasOpen":{},"gameFocused":{},"hudFocused":{},"gameRect":{},"message":{}}}"#,
        attached,
        pid,
        atlas_open,
        game_focused,
        hud_focused,
        rect_json,
        json_str(msg)
    );
    if line != *last_sig {
        *last_sig = line.clone();
        emit_line(&line);
    }
}

#[cfg(windows)]
fn same_map(a: &scanner::AtlasFrame, b: &scanner::AtlasFrame) -> bool {
    a.panel_addr == b.panel_addr && a.edges == b.edges && a.nodes.len() == b.nodes.len()
        && a.nodes.iter().zip(&b.nodes).all(|(x, y)| {
            x.grid_x == y.grid_x && x.grid_y == y.grid_y && x.area_id == y.area_id
                && x.name == y.name && x.biome == y.biome && x.completed == y.completed
                && x.failed == y.failed && x.accessible == y.accessible && x.pin_visible == y.pin_visible
                && x.recruit_row == y.recruit_row && x.recruit_troop_id == y.recruit_troop_id
                && x.recruit_units == y.recruit_units && x.hideout_reward_id == y.hideout_reward_id
                && x.hideout_reward_name == y.hideout_reward_name && x.hideout_scarce == y.hideout_scarce
                && x.content_rows == y.content_rows && x.stat_mechanics == y.stat_mechanics
        })
}

#[cfg(windows)]
fn emit_frame(frame: &scanner::AtlasFrame, rect: [i32; 4], changed: bool, last_viewport: &mut String) {
    let vp_json = match &frame.viewport {
        Some(v) => format!(
            r#"{{"centerX":{:.1},"centerY":{:.1},"worldWidth":{:.1},"worldHeight":{:.1},"screenW":{},"screenH":{},"gameRect":[{},{},{},{}]}}"#,
            v.center_x, v.center_y, v.world_w, v.world_h, v.screen_w, v.screen_h, rect[0], rect[1], rect[2], rect[3]
        ),
        None => "null".to_string(),
    };

    // 屏幕投影仅用于估计视口。平移时只同步视口，静止时不序列化大图。
    if !changed {
        if *last_viewport != vp_json {
            emit_line(&format!(r#"{{"type":"frame","atlasOpen":true,"viewport":{},"nodes":[],"edges":[]}}"#, vp_json));
            *last_viewport = vp_json;
        }
        return;
    }
    last_viewport.clone_from(&vp_json);
    let mut nodes_json = String::with_capacity(frame.nodes.len() * 140 + 4);
    nodes_json.push('[');
    for (i, n) in frame.nodes.iter().enumerate() {
        if i > 0 {
            nodes_json.push(',');
        }
        nodes_json.push_str(&format!(
            r#"{{"gx":{},"gy":{},"wx":{:.1},"wy":{:.1},"sx":{},"sy":{},"id":{},"name":{},"b":{},"visible":{},"acc":{},"done":{},"fail":{},"rr":{},"rtId":{},"ru":{},"hrId":{},"hrName":{},"hrSc":{}"#,
            n.grid_x,
            n.grid_y,
            n.world_x,
            n.world_y,
            json_opt_f32(n.screen_x),
            json_opt_f32(n.screen_y),
            json_str(&n.area_id),
            json_str(&n.name),
            n.biome,
            n.pin_visible,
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
        if !n.content_rows.is_empty() {
            nodes_json.push_str(r#","cr":["#);
            for (j, row) in n.content_rows.iter().enumerate() {
                if j > 0 {
                    nodes_json.push(',');
                }
                nodes_json.push_str(&row.to_string());
            }
            nodes_json.push(']');
        }
        if !n.stat_mechanics.is_empty() {
            nodes_json.push_str(r#","ms":["#);
            for (j, mech) in n.stat_mechanics.iter().enumerate() {
                if j > 0 {
                    nodes_json.push(',');
                }
                nodes_json.push_str(&json_str(mech));
            }
            nodes_json.push(']');
        }
        nodes_json.push('}');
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


    emit_line(&format!(
        r#"{{"type":"frame","atlasOpen":true,"viewport":{},"nodes":{},"edges":{}}}"#,
        vp_json, nodes_json, edges_json
    ));
}
