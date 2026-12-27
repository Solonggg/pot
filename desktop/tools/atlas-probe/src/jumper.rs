//! 游戏原生二维网格跳转。直跳只设置一次镜头平面位置，保持高度和缩放。
//! 两种模式结束后都只读校验，图钉屏幕投影不参与跳转结果判定。
//! author: wangjie

#![cfg(windows)]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use crate::scanner::{
    grid_to_world_f32, Affine2D, AtlasScanner, LiveNode, GRID_TO_CAM_SCALE,
};
use crate::win32::{
    drag_stroke, focus_window, get_cursor_pos, is_escape_down, is_right_mouse_down,
    is_window_foreground, move_cursor_abs, refresh_atlas_view, wait_left_mouse_up, ClientRectScreen,
    Hwnd, ProcessMem,
};

#[derive(Clone, Debug)]
pub struct JumpRequest {
    pub mode: String, // "safe-drag" | "camera-write"
    pub grid: (i32, i32),
    pub area: Option<String>,
    pub troop_id: Option<String>,
    pub troop_row: Option<i32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JumpOutcome {
    Arrived,
    Aborted,
    Error,
}

/// 同一格子上的地图或招募兵种可能已更换，缺少可对照的兵种时不能误报成功。
fn check_pin(req: &JumpRequest, pins: &[LiveNode]) -> Result<(), &'static str> {
    let Some(area) = req.area.as_deref() else { return Ok(()); };
    let pin = pins.iter().find(|n| (n.grid_x, n.grid_y) == req.grid)
        .ok_or("镜头已到，游戏未加载目标地形")?;
    if pin.area_id != area { return Err("该格地图已变化，正在更新记录"); }
    if req.troop_id.is_some() || req.troop_row.is_some() {
        if pin.completed || pin.failed || pin.recruit_units == Some(0) {
            return Err("该前哨已不可招募");
        }
        let same = req.troop_id.as_ref().zip(pin.recruit_troop_id.as_ref()).map(|(a, b)| a == b)
            .or_else(|| req.troop_row.zip(pin.recruit_row).map(|(a, b)| a == b));
        match same {
            Some(true) => {}
            Some(false) => return Err("该前哨兵种已变化，正在更新记录"),
            None => return Err("已到达前哨，游戏暂未返回可招募的兵种"),
        }
    }
    Ok(())
}

#[test]
fn check_raw_grid_and_troop_without_pixel_centering() {
    let req = JumpRequest {
        mode: "camera-write".into(), grid: (-116, 121), area: Some("post".into()),
        troop_id: None, troop_row: Some(93),
    };
    let mut pin = LiveNode {
        grid_x: -116, grid_y: 121, pin_visible: true, area_id: "post".into(), recruit_row: Some(93),
        screen_x: Some(500.), screen_y: Some(1120.), ..LiveNode::default()
    };
    let check = |pin: &LiveNode| check_pin(&req, std::slice::from_ref(pin));
    assert!(check(&pin).is_ok());
    pin.screen_x = None;
    assert!(check(&pin).is_ok());
    pin.pin_visible = false;
    // 去迷雾后可见的地形不一定带有原版图钉。只按原始格、地图及兵种判定。
    assert!(check(&pin).is_ok());
    pin.pin_visible = true;
    pin.grid_x = -124;
    assert!(check(&pin).is_err());
    pin.grid_x = -116;
    pin.recruit_row = Some(11);
    assert!(check(&pin).is_err());
    pin.recruit_row = None;
    assert!(check(&pin).is_err());
    pin.recruit_row = Some(93);
    pin.area_id = "other".into();
    assert!(check(&pin).is_err());
    assert!(check_pin(&req, &[]).is_err());
}

pub fn execute_jump<F>(
    req: &JumpRequest,
    mem: &ProcessMem,
    hwnd: Hwnd,
    rect: ClientRectScreen,
    scanner: &mut AtlasScanner,
    abort: &Arc<AtomicBool>,
    mut emit: F,
) -> JumpOutcome
where
    F: FnMut(&str, &str),
{
    let (target_gx, target_gy) = (req.grid.0 as f32, req.grid.1 as f32);

    emit("flying", "正在定位目标坐标…");
    // 先等待点击 HUD「跳转」按钮或小地图的物理鼠标左键彻底松开，再切焦点进游戏
    wait_left_mouse_up(280);
    for _ in 0..6 {
        if is_window_foreground(hwnd) { break; }
        focus_window(hwnd);
        if is_window_foreground(hwnd) {
            break;
        }
        thread::sleep(Duration::from_millis(20));
    }
    thread::sleep(Duration::from_millis(60));

    if !is_window_foreground(hwnd) || abort.load(Ordering::Relaxed) {
        emit("aborted", "游戏不在前台或跳转已取消");
        return JumpOutcome::Aborted;
    }

    if req.mode == "camera-write" {
        if !mem.allow_write || !scanner.atlas_visible(mem) {
            emit("error", "请确认已打开异界并允许镜头直跳");
            return JumpOutcome::Error;
        }
        let Some(camera) = scanner.resolve_camera_addrs(mem, None) else {
            emit("error", "未定位到异界镜头");
            return JumpOutcome::Error;
        };
        if is_escape_down() || is_right_mouse_down() || abort.load(Ordering::Relaxed) || !is_window_foreground(hwnd) {
            emit("aborted", "已停止跳转");
            return JumpOutcome::Aborted;
        }
        let (x, y) = (target_gx * GRID_TO_CAM_SCALE, target_gy * GRID_TO_CAM_SCALE);
        if !mem.write_f32_pair(camera.pos_addr, x, y) || !mem.write_u32(camera.dirty_addr, 0) {
            emit("error", "无法定位异界镜头");
            return JumpOutcome::Error;
        }
        // 游戏在下一帧才更新视口。跨区时给地形和图钉各一次零增量刷新机会。
        // 不移动指针，不改变缩放。玩家切窗、退出或自行移走镜头即停止。
        for delay in [32, 80] {
            thread::sleep(Duration::from_millis(delay));
            if abort.load(Ordering::Relaxed) || !is_window_foreground(hwnd) || is_escape_down()
                || is_right_mouse_down() || !scanner.atlas_visible(mem)
                || !scanner.read_camera_grid(mem).is_some_and(|(gx, gy)| {
                    gx.round() == target_gx && gy.round() == target_gy
                }) {
                break;
            }
            refresh_atlas_view(hwnd, rect);
        }
    } else {
        let (wx, wy) = grid_to_world_f32(target_gx, target_gy);
        let result = execute_safe_drag(hwnd, mem, rect, scanner, abort, target_gx, target_gy, wx, wy,
            &mut |state, message| { if state != "arrived" { emit(state, message); } });
        if result != JumpOutcome::Arrived { return result; }
    }

    // 从此处开始只读，不再调整镜头或触发滚轮。给异步到达的图钉留出有限等待时间。
    emit("centering", "正在核对目标网格…");
    let mut reason = "游戏尚未加载目标区块";
    for delay in [30, 120, 200, 300, 450, 550, 650] {
        // 慢区块可能在一秒后才返回。等待时仍然响应取消，不反复扫描。
        for _ in 0..delay / 10 {
            if abort.load(Ordering::Relaxed) || !is_window_foreground(hwnd) || is_escape_down() || is_right_mouse_down() {
                emit("aborted", "已停止跳转");
                return JumpOutcome::Aborted;
            }
            thread::sleep(Duration::from_millis(10));
        }
        if !is_window_foreground(hwnd) || abort.load(Ordering::Relaxed) || is_escape_down()
            || is_right_mouse_down() || !scanner.atlas_visible(mem) {
            emit("aborted", "已停止跳转");
            return JumpOutcome::Aborted;
        }
        let on_grid = scanner.read_camera_grid(mem).is_some_and(|(x, y)| {
            x.round() == target_gx && y.round() == target_gy
        });
        if !on_grid {
            reason = "镜头未停在所选网格";
            continue;
        }
        if req.area.is_some() {
            let frame = scanner.scan(mem, rect);
            if !frame.atlas_open {
                emit("aborted", "异界界面已关闭");
                return JumpOutcome::Aborted;
            }
            if let Err(message) = check_pin(req, &frame.nodes) {
                reason = message;
                continue;
            }
        }
        emit("arrived", &format!("已定位到 ({}, {})", req.grid.0, req.grid.1));
        return JumpOutcome::Arrived;
    }
    emit("error", reason);
    JumpOutcome::Error
}

#[allow(clippy::too_many_arguments)]
fn execute_safe_drag<F>(
    hwnd: Hwnd,
    mem: &ProcessMem,
    rect: ClientRectScreen,
    scanner: &mut AtlasScanner,
    abort: &Arc<AtomicBool>,
    target_gx: f32,
    target_gy: f32,
    target_wx: f32,
    target_wy: f32,
    emit: &mut F,
) -> JumpOutcome
where
    F: FnMut(&str, &str),
{
    let started = Instant::now();
    let max_duration = Duration::from_secs(25);
    let mut est_center: Option<(f32, f32)> = None;
    let mut last_af: Option<Affine2D> = scanner.last_affine;
    let mut drag_gain = 1.0f32;
    let mut last_locked_dist = f32::MAX;
    let mut stall_ticks = 0u32;
    let mut zero_move_streak = 0u32;
    let mut void_steps = 0u32;

    // 拖动模式需要使用真实指针。结束、取消、异常共用退出路径，
    // 只在指针仍停在最后一次自动拖动的终点时还原，避免抢回用户移动的鼠标。
    let mut cursor = DragCursor { hwnd, origin: get_cursor_pos(), end: None };
    for _step in 0..120 {
        if !is_window_foreground(hwnd) || abort.load(Ordering::Relaxed) || is_escape_down() || is_right_mouse_down() {
            emit("aborted", "已停止跳转");
            return JumpOutcome::Aborted;
        }
        if started.elapsed() > max_duration {
            emit("aborted", "跳转超时，已停止（可再次点击继续逼近）");
            return JumpOutcome::Aborted;
        }

        let sample = scanner.scan(mem, rect);
        if !sample.atlas_open {
            emit("aborted", "异界界面已关闭");
            return JumpOutcome::Aborted;
        }

        if let Some(vp) = &sample.viewport {
            if let Some(af) = vp.affine {
                last_af = Some(af);
            }
        }

        // 优先使用纯只读 3D 相机坐标作为精确反馈（跨纯黑大空洞也零丢失、零漂移）
        let live_cam_grid = scanner.read_camera_grid(mem);
        let mut locked_now = false;
        if let Some((cgx, cgy)) = live_cam_grid {
            locked_now = true;
            void_steps = 0;
            est_center = Some(grid_to_world_f32(cgx, cgy));
        } else if let Some(vp) = &sample.viewport {
            locked_now = true;
            void_steps = 0;
            est_center = Some((vp.center_x, vp.center_y));
        } else {
            void_steps += 1;
            if void_steps > 24 {
                emit("aborted", "长时间未检测到区块节点（可能触达异界边界），已停止");
                return JumpOutcome::Aborted;
            }
        }

        let (cur_cx, cur_cy) = match est_center {
            Some(c) => c,
            None => {
                emit("error", "未检测到当前镜头位置，请先在异界拖动一下视图后再跳转");
                return JumpOutcome::Error;
            }
        };

        let dwx = target_wx - cur_cx;
        let dwy = target_wy - cur_cy;
        let dist = dwx.hypot(dwy);
        if live_cam_grid.is_some_and(|(x, y)| x.round() == target_gx && y.round() == target_gy) {
            return JumpOutcome::Arrived;
        }

        if locked_now {
            if dist >= last_locked_dist - 12.0 {
                stall_ticks += 1;
                if stall_ticks >= 4 {
                    emit(
                        "error",
                        "拖拽未能继续移动镜头，请检查游戏输入模式和窗口权限",
                    );
                    return JumpOutcome::Error;
                }
            } else {
                last_locked_dist = dist;
                stall_ticks = 0;
            }
        }

        let (want_dx, want_dy) = match last_af {
            Some(af) => {
                let (px, py) = af.delta_world_to_screen(dwx, dwy);
                (-px / drag_gain, -py / drag_gain)
            }
            None => (-dwx * 0.65, -dwy * 0.65),
        };

        if void_steps > 0 {
            emit("flying", "正在跨越区块空洞飞向目标坐标…");
        } else {
            emit("flying", "正在移动镜头前往目标坐标…");
        }

        let Some((moved_x, moved_y)) = drag_by_screen_delta(&mut cursor, rect, want_dx, want_dy) else {
            emit("aborted", "检测到手动操作，已停止跳转");
            return JumpOutcome::Aborted;
        };

        let predicted_delta = last_af.and_then(|af| af.screen_delta_to_world(-moved_x, -moved_y));
        if let Some((pdx, pdy)) = predicted_delta {
            est_center = Some((cur_cx + pdx * drag_gain, cur_cy + pdy * drag_gain));
        }

        // 用真实相机位移做即时闭环反馈与手柄/权限拦截检测
        if let Some((cgx0, cgy0)) = live_cam_grid {
            if let Some((cgx1, cgy1)) = scanner.read_camera_grid(mem) {
                let moved_cells = (cgx1 - cgx0).hypot(cgy1 - cgy0);
                let after_dist_cells = (target_gx - cgx1).hypot(target_gy - cgy1);
                if moved_cells < 0.08 && after_dist_cells > 1.2 {
                    zero_move_streak += 1;
                    if zero_move_streak >= 2 {
                        emit(
                            "error",
                            "鼠标拖拽未移动镜头，请确认游戏使用键鼠且与 Pot 权限一致",
                        );
                        return JumpOutcome::Error;
                    }
                } else {
                    zero_move_streak = 0;
                    let (after_wx, after_wy) = grid_to_world_f32(cgx1, cgy1);
                    est_center = Some((after_wx, after_wy));
                    if let Some((pdx, pdy)) = predicted_delta {
                        let pred_len = pdx.hypot(pdy);
                        if pred_len > 80.0 {
                            let adx = after_wx - cur_cx;
                            let ady = after_wy - cur_cy;
                            let dot = adx * pdx + ady * pdy;
                            if dot > 0.0 {
                                let ratio = (dot / (pred_len * pred_len)).clamp(0.45, 1.85);
                                drag_gain = drag_gain * 0.65 + ratio * 0.35;
                            }
                        }
                    }
                }
            }
        }
    }

    emit("aborted", "距离过远，已停止跳转（可再次点击继续逼近）");
    JumpOutcome::Aborted
}

struct DragCursor {
    hwnd: Hwnd,
    origin: Option<(i32, i32)>,
    end: Option<(i32, i32)>,
}

fn at_drag_end(end: (i32, i32), current: (i32, i32)) -> bool {
    end.0.abs_diff(current.0) <= 1 && end.1.abs_diff(current.1) <= 1
}

impl Drop for DragCursor {
    fn drop(&mut self) {
        if let (Some((x, y)), Some(end), Some(pos)) = (self.origin, self.end, get_cursor_pos()) {
            if is_window_foreground(self.hwnd) && !crate::win32::is_left_mouse_down() && at_drag_end(end, pos) {
                move_cursor_abs(x, y);
            }
        }
    }
}

#[test]
fn leave_user_moves_alone_after_drag() {
    assert!(at_drag_end((210, 309), (211, 308)));
    assert!(!at_drag_end((210, 309), (225, 309)));
}

/// 在游戏中央安全区执行单次限幅拖拽（避开顶部搜索栏、右侧小地图与底部快捷栏）。
/// 返回实际执行的屏幕像素位移 (dx, dy)；若被用户中断则返回 None。
fn drag_by_screen_delta(cursor: &mut DragCursor, rect: ClientRectScreen, want_dx: f32, want_dy: f32) -> Option<(f32, f32)> {
    let max_x = (rect.w as f32) * 0.56;
    let max_y = (rect.h as f32) * 0.48;
    let scale = (max_x / want_dx.abs().max(1.0))
        .min(max_y / want_dy.abs().max(1.0))
        .min(1.0);
    let dx = want_dx * scale;
    let dy = want_dy * scale;
    if dx.hypot(dy) < 4.0 {
        return Some((0.0, 0.0));
    }
    let cx = rect.x + rect.w / 2;
    let cy = rect.y + rect.h / 2;
    let x0 = cx - (dx * 0.5).round() as i32;
    let y0 = cy - (dy * 0.5).round() as i32;
    let x1 = cx + (dx * 0.5).round() as i32;
    let y1 = cy + (dy * 0.5).round() as i32;
    let steps = ((dx.hypot(dy) / 70.0).ceil() as usize).clamp(10, 18);
    if !is_window_foreground(cursor.hwnd) || cursor.end.is_some_and(|end|
        !get_cursor_pos().is_some_and(|p| at_drag_end(end, p))) {
        return None;
    }
    if drag_stroke(x0, y0, x1, y1, steps) {
        cursor.end = Some((x1, y1));
        Some((dx, dy))
    } else {
        None
    }
}
