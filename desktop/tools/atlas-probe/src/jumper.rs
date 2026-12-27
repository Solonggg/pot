//! 异界精准跳转引擎（对齐 PoE2 1.0 原生地图标签 `favourite_pins` / `PanToGrid` 镜头逻辑）：
//!   1. `camera-write`（标签式镜头直跳）：
//!      - 完全复刻 PoE2 1.0 原生地图标签点击后的平滑镜头飞行曲线（`0x140DC2320` 二次缓入缓出）：
//!        沿 `AtlasPanel +0x318 -> WorldMapScene +0x1988 -> CameraObj +0x98 -> CameraState`
//!        平滑插值写入 `CameraPosX = gx * 500.0`、`CameraPosY = gy * 500.0`、`CameraPosZ = 0.0` 并置 `CameraDirty(+0x448) = 0`；
//!      - 抵达后在游戏视口安全中区发送零点击的滚轮往返微扰（±1 格，复原原始缩放），触发 PoE2 原生
//!        `SetZoom (0x140D5DB20) -> PanMap (0x140D5DE90) -> UpdateCam (0x140D12A10) -> StreamAroundCam (0x140D2DFF0)`，
//!        立刻向服务端请求流式加载目标孤岛地形与图钉，随后再次精准锁定 `(dest_x, dest_y)` 并复原鼠标指针位置。
//!   2. `safe-drag`（纯只读闭环拖拽）：
//!      - 启动前先等待物理左键释放（避免 HUD 点击松手事件渗入游戏），切换前台焦点后稳定 60ms；
//!      - 全程通过纯只读 3D 相机坐标 `read_camera_grid` 实时闭环追踪镜头精确位置，横跨无节点黑色空洞零漂移；
//!      - 若连续 2 段拖拽镜头几乎零位移（例如游戏处于手柄模式或管理员权限拦截输入），立刻如实报错提示，绝不误报抵达。
//! author: wangjie

#![cfg(windows)]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use crate::scanner::{
    grid_to_world_f32, world_to_grid_f32, Affine2D, AtlasScanner, GRID_TO_CAM_SCALE,
};
use crate::win32::{
    drag_stroke, focus_window, get_cursor_pos, is_escape_down, is_right_mouse_down,
    is_window_foreground, move_cursor_abs, send_mouse_wheel, wait_left_mouse_up, ClientRectScreen,
    Hwnd, ProcessMem,
};

#[derive(Clone, Debug)]
pub struct JumpRequest {
    pub mode: String, // "safe-drag" | "camera-write"
    pub target_wx: f32,
    pub target_wy: f32,
    pub target_grid: Option<(i32, i32)>,
    pub cached: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JumpOutcome {
    Arrived,
    Aborted,
    Error,
}

// 游戏从已加载区块向相邻区块扩展。对同一片区域里的历史记录，
// 从最近的已加载边缘向目标推进半个区块。跨岛的空白间隔不做插值。
fn approach_grid(
    loaded: impl Iterator<Item = (i32, i32)>,
    goal: (i32, i32),
) -> Option<(i32, i32)> {
    let distance = |&(x, y): &(i32, i32)| x.abs_diff(goal.0).max(y.abs_diff(goal.1));
    let edge = loaded.min_by_key(distance)?;
    let gap = distance(&edge);
    if !(13..=48).contains(&gap) {
        return None;
    }
    Some((
        edge.0 + (goal.0 - edge.0).clamp(-8, 8),
        edge.1 + (goal.1 - edge.1).clamp(-8, 8),
    ))
}

#[test]
fn only_bridge_nearby_unloaded_regions() {
    let goal = (44, 83);
    assert_eq!(approach_grid([goal].into_iter(), goal), None);
    assert_eq!(approach_grid([(45, 79)].into_iter(), goal), None);
    assert_eq!(approach_grid([(0, 0)].into_iter(), goal), None);
    assert_eq!(approach_grid([(0, 0), (30, 60)].into_iter(), goal), Some((38, 68)));
    assert_eq!(approach_grid([(30, 60)].into_iter(), (28, 33)), Some((28, 52)));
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
    let (target_gx, target_gy) = match req.target_grid {
        Some((gx, gy)) => (gx as f32, gy as f32),
        None => world_to_grid_f32(req.target_wx, req.target_wy),
    };
    let (target_wx, target_wy) = grid_to_world_f32(target_gx, target_gy);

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
        let cached_goal = req.target_grid.filter(|_| req.cached);
        let mut previous = None;
        let mut tried_goal = false;
        for step in 0..4 {
            if !is_window_foreground(hwnd) || abort.load(Ordering::Relaxed)
                || is_escape_down() || is_right_mouse_down()
            {
                emit("aborted", "已停止跳转");
                return JumpOutcome::Aborted;
            }
            let via = cached_goal
                .filter(|_| step < 2 && !tried_goal)
                .and_then(|goal| approach_grid(scanner.loaded_grids(), goal))
                .filter(|&grid| Some(grid) != previous);
            let (x, y) = via.map(|(x, y)| (x as f32, y as f32)).unwrap_or((target_gx, target_gy));
            // 只发送一次最终状态，避免中间区块到达后浮窗提前恢复交互。
            let mut arrival = String::new();
            let result = execute_camera_pan(
                mem, hwnd, rect, scanner, abort, x, y, req.target_grid,
                &mut |state, message| {
                    if state == "arrived" {
                        arrival = message.to_owned();
                    } else {
                        emit(state, message);
                    }
                },
            );
            if result != JumpOutcome::Arrived {
                return result;
            }
            previous = via;
            if via.is_some() {
                continue;
            }
            if cached_goal.is_none_or(|goal| scanner.loaded_grids().any(|pt| pt == goal)) {
                emit("arrived", &arrival);
                return JumpOutcome::Arrived;
            }
            if tried_goal {
                break;
            }
            tried_goal = true;
        }
        emit("error", "已定位，游戏尚未加载目标区块");
        return JumpOutcome::Error;
    }

    execute_safe_drag(
        req,
        mem,
        rect,
        scanner,
        abort,
        target_gx,
        target_gy,
        target_wx,
        target_wy,
        &mut emit,
    )
}

/// 复刻 PoE2 1.0 原生地图标签（`favourite_pins` → `0x140D12020 PanToGrid` → `0x140DC2320`）的平滑镜头平移。
#[allow(clippy::too_many_arguments)]
fn execute_camera_pan<F>(
    mem: &ProcessMem,
    hwnd: Hwnd,
    rect: ClientRectScreen,
    scanner: &mut AtlasScanner,
    abort: &Arc<AtomicBool>,
    target_gx: f32,
    target_gy: f32,
    target_grid: Option<(i32, i32)>,
    emit: &mut F,
) -> JumpOutcome
where
    F: FnMut(&str, &str),
{
    if !mem.allow_write {
        emit(
            "error",
            "未获得相机写入权限（请确认跳转模式已切换为「标签式镜头直跳」；若游戏以管理员运行请同样以管理员启动 Pot）",
        );
        return JumpOutcome::Error;
    }

    let addrs = scanner.resolve_camera_addrs(mem, None).or_else(|| {
        let _ = scanner.scan_fast_viewport(mem, rect, target_grid);
        scanner.resolve_camera_addrs(mem, None)
    });
    let Some(addrs) = addrs else {
        emit("error", "未定位到 PoE2 3D 异界相机（请确认游戏已打开异界图谱界面）");
        return JumpOutcome::Error;
    };

    let Some((start_x, start_y)) = mem.read_f32_pair(addrs.pos_addr) else {
        emit("error", "无法读取当前异界相机坐标");
        return JumpOutcome::Error;
    };
    let start_z = mem.read_f32(addrs.z_addr).unwrap_or(0.0);
    let saved_cursor = get_cursor_pos();

    let write_cam = |x: f32, y: f32| -> bool {
        if !mem.write_f32_pair(addrs.pos_addr, x, y) {
            return false;
        }
        let _ = mem.write_f32(addrs.z_addr, start_z);
        let _ = mem.write_u32(addrs.dirty_addr, 0);
        true
    };

    let dest_x = target_gx * GRID_TO_CAM_SCALE;
    let dest_y = target_gy * GRID_TO_CAM_SCALE;
    let total_dist = (dest_x - start_x).hypot(dest_y - start_y);

    emit("flying", "正在按地图标签曲线平移镜头…");

    // 14 步 × 18ms ≈ 250ms 二次缓入缓出平滑平移（同 0x140DC236A..0x140DC23A2）
    let steps: usize = if total_dist < 40.0 { 1 } else { 14 };
    for step in 1..=steps {
        if !is_window_foreground(hwnd) || abort.load(Ordering::Relaxed) || is_escape_down() || is_right_mouse_down() {
            emit("aborted", "已停止跳转");
            return JumpOutcome::Aborted;
        }
        let t = (step as f32) / (steps as f32);
        let eased = if t < 0.5 {
            2.0 * t * t
        } else {
            let k = 2.0 - 2.0 * t;
            1.0 - 0.5 * k * k
        };
        let cur_x = start_x + (dest_x - start_x) * eased;
        let cur_y = start_y + (dest_y - start_y) * eased;
        if !write_cam(cur_x, cur_y) {
            emit(
                "error",
                "写入 PoE2 异界相机坐标失败（请尝试以管理员身份启动 Pot）",
            );
            return JumpOutcome::Error;
        }
        if step < steps {
            thread::sleep(Duration::from_millis(18));
        }
    }

    // 精确落盘目标坐标，然后主动触发 PoE2 原生 StreamAroundCam (0x140D2DFF0) 拉取目标孤岛地形与图钉
    let _ = write_cam(dest_x, dest_y);
    emit("centering", "正在触发目标孤岛流式加载…");

    let safe_x = rect.x + rect.w / 2;
    let safe_y = rect.y + ((rect.h as f32) * 0.56).round() as i32;
    let mut stream_triggered = false;

    // 方案 A（首选）：零点击滚轮 ±1 格微扰 → 必经 SetZoom(0x140D5DB20) -> PanMap(0x140D5DE90, r8b=1) -> UpdateCam -> StreamAroundCam(0x140D2DFF0)
    let z0 = mem.read_f32(addrs.zoom_addr);
    let first_delta: i32 = if z0.map(|z| z > 1.35).unwrap_or(false) {
        -120
    } else {
        120
    };
    send_mouse_wheel(safe_x, safe_y, first_delta);
    thread::sleep(Duration::from_millis(48));
    let _ = write_cam(dest_x, dest_y);
    let z1 = mem.read_f32(addrs.zoom_addr);
    let first_changed = match (z0, z1) {
        (Some(a), Some(b)) => (a - b).abs() > 1e-4,
        _ => false,
    };
    if first_changed {
        stream_triggered = true;
        // 立刻还原玩家原始缩放，并第二次触发 StreamAroundCam，同时复写精确目标坐标消除光标锚点偏移
        send_mouse_wheel(safe_x, safe_y, -first_delta);
        thread::sleep(Duration::from_millis(48));
        let _ = write_cam(dest_x, dest_y);
    } else {
        // 若首次方向已贴近缩放边界，尝试反方向 1 格并复原
        send_mouse_wheel(safe_x, safe_y, -first_delta);
        thread::sleep(Duration::from_millis(48));
        let _ = write_cam(dest_x, dest_y);
        let z2 = mem.read_f32(addrs.zoom_addr);
        if match (z0, z2) {
            (Some(a), Some(b)) => (a - b).abs() > 1e-4,
            _ => false,
        } {
            stream_triggered = true;
            send_mouse_wheel(safe_x, safe_y, first_delta);
            thread::sleep(Duration::from_millis(48));
            let _ = write_cam(dest_x, dest_y);
        }
    }

    // 方案 B（兜底）：若滚轮未改缩放（例如自定义滚轮键位），用 12px 居中轻拖触发 PanMap -> StreamAroundCam 再精准复位
    if !stream_triggered {
        let before = mem.read_f32_pair(addrs.pos_addr);
        if drag_stroke(safe_x - 6, safe_y, safe_x + 6, safe_y, 10) {
            let after = mem.read_f32_pair(addrs.pos_addr);
            if let (Some((bx, by)), Some((ax, ay))) = (before, after) {
                if (ax - bx).hypot(ay - by) > 2.0 {
                    stream_triggered = true;
                }
            }
            let _ = write_cam(dest_x, dest_y);
        }
    }

    // 等待目标孤岛图钉流式落地并再次锁死精准中心（避免微扰后游戏帧异步覆盖）
    for _ in 0..4 {
        if !is_window_foreground(hwnd) || abort.load(Ordering::Relaxed) || is_escape_down() || is_right_mouse_down() {
            emit("aborted", "已停止跳转");
            return JumpOutcome::Aborted;
        }
        thread::sleep(Duration::from_millis(55));
        if let Some((gx, gy)) = scanner.read_camera_grid(mem) {
            if (gx - target_gx).hypot(gy - target_gy) > 0.35 {
                let _ = write_cam(dest_x, dest_y);
            }
        }
        if target_grid.is_some() {
            let sample = scanner.scan_fast_viewport(mem, rect, target_grid);
            if !sample.atlas_open {
                emit("aborted", "异界界面已关闭");
                return JumpOutcome::Aborted;
            }
            if let Some((sx, sy)) = sample.target_screen {
                if sx >= 0.0 && sx <= rect.w as f32 && sy >= 0.0 && sy <= rect.h as f32 {
                    break;
                }
            }
        }
    }

    // 复原用户鼠标指针，方便继续在浮窗列表中连续点击下一条
    if let Some((ox, oy)) = saved_cursor {
        move_cursor_abs(ox, oy);
    }

    if let Some((final_gx, final_gy)) = scanner.read_camera_grid(mem) {
        if (final_gx - target_gx).hypot(final_gy - target_gy) <= 1.2 {
            if stream_triggered {
                emit("arrived", "已精准定位到目标坐标");
            } else {
                emit(
                    "arrived",
                    "镜头已移至目标坐标（手柄模式下轻推右摇杆即可加载地形）",
                );
            }
            return JumpOutcome::Arrived;
        }
    }
    emit("error", "镜头位置被游戏重置，请确认异界界面处于开启状态后重试");
    JumpOutcome::Error
}

#[allow(clippy::too_many_arguments)]
fn execute_safe_drag<F>(
    req: &JumpRequest,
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
    let sw = rect.w as f32;
    let sh = rect.h as f32;

    let mut est_center: Option<(f32, f32)> = None;
    let mut last_af: Option<Affine2D> = scanner.last_affine;
    let mut last_world_w = scanner.last_world_size.0;
    let mut last_world_h = scanner.last_world_size.1;
    let mut drag_gain = 1.0f32;
    let mut last_locked_dist = f32::MAX;
    let mut stall_ticks = 0u32;
    let mut zero_move_streak = 0u32;
    let mut void_steps = 0u32;

    for _step in 0..120 {
        if abort.load(Ordering::Relaxed) || is_escape_down() || is_right_mouse_down() {
            emit("aborted", "已停止跳转");
            return JumpOutcome::Aborted;
        }
        if started.elapsed() > max_duration {
            emit("aborted", "跳转超时，已停止（可再次点击继续逼近）");
            return JumpOutcome::Aborted;
        }

        let sample = scanner.scan_fast_viewport(mem, rect, req.target_grid);
        if !sample.atlas_open {
            emit("aborted", "异界界面已关闭");
            return JumpOutcome::Aborted;
        }

        if let Some(vp) = &sample.viewport {
            last_world_w = vp.world_w;
            last_world_h = vp.world_h;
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
        let dist_cells = live_cam_grid
            .map(|(cgx, cgy)| (target_gx - cgx).hypot(target_gy - cgy))
            .unwrap_or(dist / 50.0);

        // 阶段 B：目标节点实时屏幕坐标进入安全区且方向与仿射一致时，做像素级居中
        if let Some((sx, sy)) = sample.target_screen {
            let near_screen =
                sx >= -sw * 0.25 && sx <= sw * 1.25 && sy >= -sh * 0.25 && sy <= sh * 1.25;
            let dir_consistent = match last_af {
                Some(af) => {
                    let (px, py) = af.delta_world_to_screen(dwx, dwy);
                    let rx = sx - sw * 0.5;
                    let ry = sy - sh * 0.5;
                    let p_len = px.hypot(py);
                    let r_len = rx.hypot(ry);
                    if p_len < 75.0 || r_len < 75.0 {
                        true
                    } else {
                        (px * rx + py * ry) / (p_len * r_len) > 0.65
                    }
                }
                None => true,
            };

            if near_screen && dir_consistent {
                let err_x = sw * 0.5 - sx;
                let err_y = sh * 0.5 - sy;
                let err = err_x.hypot(err_y);
                if err <= 24.0 {
                    emit("arrived", "已精准定位到目标坐标");
                    return JumpOutcome::Arrived;
                }
                emit("centering", "目标已进入视野，正在居中镜头…");
                let Some((moved_x, moved_y)) = drag_by_screen_delta(rect, err_x * 0.85, err_y * 0.85) else {
                    emit("aborted", "检测到手动操作，已停止跳转");
                    return JumpOutcome::Aborted;
                };
                if let Some((cgx0, cgy0)) = live_cam_grid {
                    if let Some((cgx1, cgy1)) = scanner.read_camera_grid(mem) {
                        if (cgx1 - cgx0).hypot(cgy1 - cgy0) < 0.04 && err > 48.0 {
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
                        }
                    }
                }
                if let Some(af) = last_af {
                    if let Some((ddwx, ddwy)) = af.screen_delta_to_world(-moved_x, -moved_y) {
                        est_center = Some((cur_cx + ddwx * drag_gain, cur_cy + ddwy * drag_gain));
                    }
                }
                thread::sleep(Duration::from_millis(35));
                continue;
            }
        }

        // 基于精确 3D 相机坐标判定是否已精准到达（不再在远距离虚报“附近”）
        if live_cam_grid.is_some() && dist_cells <= 0.6 {
            emit("arrived", "已精准定位到目标坐标");
            return JumpOutcome::Arrived;
        }
        if req.target_grid.is_none() && dist <= last_world_w.min(last_world_h) * 0.08 {
            emit("arrived", "已抵达目标坐标");
            return JumpOutcome::Arrived;
        }

        if locked_now {
            if dist >= last_locked_dist - 12.0 {
                stall_ticks += 1;
                if stall_ticks >= 4 {
                    if dist_cells <= 1.2 {
                        emit("arrived", "已定位到目标坐标");
                        return JumpOutcome::Arrived;
                    }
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

        let Some((moved_x, moved_y)) = drag_by_screen_delta(rect, want_dx, want_dy) else {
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

/// 在游戏中央安全区执行单次限幅拖拽（避开顶部搜索栏、右侧小地图与底部快捷栏）。
/// 返回实际执行的屏幕像素位移 (dx, dy)；若被用户中断则返回 None。
fn drag_by_screen_delta(rect: ClientRectScreen, want_dx: f32, want_dy: f32) -> Option<(f32, f32)> {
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
    if drag_stroke(x0, y0, x1, y1, steps) {
        Some((dx, dy))
    } else {
        None
    }
}
