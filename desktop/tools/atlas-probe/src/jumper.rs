//! 异界精准跳转引擎（对齐 PoE2 1.0 原生地图标签 `favourite_pins` / `PanToGrid` 镜头逻辑）：
//!   1. `camera-write`（标签式镜头直跳）：
//!      - 完全复刻 PoE2 1.0 原生地图标签点击后的平滑镜头飞行曲线（`0x140DC2320` 二次缓入缓出）：
//!        沿 `AtlasPanel +0x318 -> WorldMapScene +0x1988 -> CameraObj +0x98 -> CameraState`
//!        平滑插值写入 `CameraPosX = gx * 500.0`、`CameraPosY = gy * 500.0` 并置 `CameraDirty(+0x448) = 0`；
//!      - 游戏每帧 `WorldMapContainer::Update` (`0x140D12A10 -> 0x140D2DFF0`) 会自动流式加载目标孤岛地形与图钉；
//!      - 兼容鼠标键盘与 PlayStation/Xbox 手柄模式（手柄模式下鼠标拖拽会被游戏忽略，标签式镜头直跳依然秒达）。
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
    drag_stroke, focus_window, is_escape_down, is_right_mouse_down, is_window_foreground,
    wait_left_mouse_up, ClientRectScreen, Hwnd, ProcessMem,
};

#[derive(Clone, Debug)]
pub struct JumpRequest {
    pub mode: String, // "safe-drag" | "camera-write"
    pub target_wx: f32,
    pub target_wy: f32,
    pub target_grid: Option<(i32, i32)>,
}

pub fn execute_jump<F>(
    req: &JumpRequest,
    mem: &ProcessMem,
    hwnd: Hwnd,
    rect: ClientRectScreen,
    scanner: &mut AtlasScanner,
    abort: &Arc<AtomicBool>,
    mut emit: F,
) where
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
        focus_window(hwnd);
        if is_window_foreground(hwnd) {
            break;
        }
        thread::sleep(Duration::from_millis(20));
    }
    thread::sleep(Duration::from_millis(60));

    if req.mode == "camera-write" {
        execute_bookmark_pan(
            mem,
            rect,
            scanner,
            abort,
            target_gx,
            target_gy,
            req.target_grid,
            &mut emit,
        );
        return;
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
    );
}

/// 复刻 PoE2 1.0 原生地图标签（`favourite_pins` → `0x140D12020 PanToGrid` → `0x140DC2320`）的平滑镜头平移。
#[allow(clippy::too_many_arguments)]
fn execute_bookmark_pan<F>(
    mem: &ProcessMem,
    rect: ClientRectScreen,
    scanner: &mut AtlasScanner,
    abort: &Arc<AtomicBool>,
    target_gx: f32,
    target_gy: f32,
    target_grid: Option<(i32, i32)>,
    emit: &mut F,
) where
    F: FnMut(&str, &str),
{
    if !mem.allow_write {
        emit(
            "error",
            "未获得相机写入权限（请确认跳转模式已切换为「标签式镜头直跳」；若游戏以管理员运行请同样以管理员启动 Pot）",
        );
        return;
    }

    let addrs = scanner.resolve_camera_addrs(mem, None).or_else(|| {
        let _ = scanner.scan_fast_viewport(mem, rect, target_grid);
        scanner.resolve_camera_addrs(mem, None)
    });
    let Some((cam_addr, dirty_addr)) = addrs else {
        emit("error", "未定位到 PoE2 3D 异界相机（请确认游戏已打开异界图谱界面）");
        return;
    };

    let Some((start_x, start_y)) = mem.read_f32_pair(cam_addr) else {
        emit("error", "无法读取当前异界相机坐标");
        return;
    };

    let dest_x = target_gx * GRID_TO_CAM_SCALE;
    let dest_y = target_gy * GRID_TO_CAM_SCALE;
    let total_dist = (dest_x - start_x).hypot(dest_y - start_y);

    emit("flying", "正在按地图标签曲线平移镜头…");

    // 18 步 × 20ms ≈ 360ms 二次缓入缓出平滑平移（同 0x140DC236A..0x140DC23A2）
    let steps: usize = if total_dist < 40.0 { 1 } else { 18 };
    for step in 1..=steps {
        if abort.load(Ordering::Relaxed) || is_escape_down() || is_right_mouse_down() {
            emit("aborted", "已停止跳转");
            return;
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
        if !mem.write_f32_pair(cam_addr, cur_x, cur_y) {
            emit(
                "error",
                "写入 PoE2 异界相机坐标失败（请尝试以管理员身份启动 Pot）",
            );
            return;
        }
        let _ = mem.write_u32(dirty_addr, 0);
        if step < steps {
            thread::sleep(Duration::from_millis(20));
        }
    }

    // 末尾再落盘一次精确目标值，并等待 PoE2 引擎自动流式加载目标孤岛地形与图钉（0x140D2DFF0）
    let _ = mem.write_f32_pair(cam_addr, dest_x, dest_y);
    let _ = mem.write_u32(dirty_addr, 0);
    emit("centering", "正在同步目标区块视图…");
    thread::sleep(Duration::from_millis(95));

    if let Some((final_gx, final_gy)) = scanner.read_camera_grid(mem) {
        if (final_gx - target_gx).hypot(final_gy - target_gy) <= 1.2 {
            emit("arrived", "已精准定位到目标坐标");
            return;
        }
    }
    emit("error", "镜头位置被游戏重置，请确认异界界面处于开启状态后重试");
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
) where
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
            return;
        }
        if started.elapsed() > max_duration {
            emit("aborted", "跳转超时，已停止（可再次点击继续逼近）");
            return;
        }

        let sample = scanner.scan_fast_viewport(mem, rect, req.target_grid);
        if !sample.atlas_open {
            emit("aborted", "异界界面已关闭");
            return;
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
                return;
            }
        }

        let (cur_cx, cur_cy) = match est_center {
            Some(c) => c,
            None => {
                emit("error", "未检测到当前镜头位置，请先在异界拖动一下视图后再跳转");
                return;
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
                    return;
                }
                emit("centering", "目标已进入视野，正在居中镜头…");
                let Some((moved_x, moved_y)) = drag_by_screen_delta(rect, err_x * 0.85, err_y * 0.85) else {
                    emit("aborted", "检测到手动操作，已停止跳转");
                    return;
                };
                if let Some((cgx0, cgy0)) = live_cam_grid {
                    if let Some((cgx1, cgy1)) = scanner.read_camera_grid(mem) {
                        if (cgx1 - cgx0).hypot(cgy1 - cgy0) < 0.04 && err > 48.0 {
                            zero_move_streak += 1;
                            if zero_move_streak >= 2 {
                                emit(
                                    "error",
                                    "鼠标拖拽未移动镜头（手柄模式会忽略鼠标拖拽，或游戏为管理员权限；请在小地图设置切换为「标签式镜头直跳」）",
                                );
                                return;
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
            return;
        }
        if req.target_grid.is_none() && dist <= last_world_w.min(last_world_h) * 0.08 {
            emit("arrived", "已抵达目标坐标");
            return;
        }

        if locked_now {
            if dist >= last_locked_dist - 12.0 {
                stall_ticks += 1;
                if stall_ticks >= 4 {
                    if dist_cells <= 1.2 {
                        emit("arrived", "已定位到目标坐标");
                    } else {
                        emit(
                            "error",
                            "拖拽未能继续移动镜头（若使用手柄模式或管理员权限运行游戏，请在小地图设置切为「标签式镜头直跳」）",
                        );
                    }
                    return;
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
            return;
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
                            "鼠标拖拽未移动镜头（手柄模式会忽略鼠标拖拽，或游戏为管理员权限；请在「异界导航 → 小地图与跳转」切换为「标签式镜头直跳」）",
                        );
                        return;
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
