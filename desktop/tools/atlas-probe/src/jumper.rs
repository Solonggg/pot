//! 精准坐标点跨区块闭环跳转引擎（支持跨无节点大空洞航位推算 + 4K 物理像素居中）：
//!   1. 严格以节点坐标 (gridX, gridY) -> (worldX, worldY) 为目标，先确保 PoE2 窗口获得前台焦点；
//!   2. 阶段 A（远距直飞 + 跨空洞航位推算）：
//!      - 当屏幕内存在可见节点时，实时用仿射矩阵锁定当前相机世界坐标，并在线校准拖拽增益；
//!      - 当飞越孤岛之间完全无节点的黑色空洞（viewport == None）时，绝不中途报错退出，
//!        而是用已校准的仿射雅可比矩阵对每段拖拽做航位推算，持续直线飞向目标坐标，
//!        待目标孤岛进入屏幕瞬间自动重新锁定并消除累计误差；
//!   3. 阶段 B（像素级坐标点居中）：
//!      - 仅当目标节点的实时屏幕坐标落入屏幕安全范围（±25%）且方向与仿射预测一致（夹角 < 45°）时，
//!        使用其实时屏幕像素坐标将镜头精准居中至目标节点 ≤ 22px 内；
//!   4. 任何时刻检测到用户手动移动鼠标、点右键或按 Esc，立刻松开左键并终止跳转。
//! author: wangjie

#![cfg(windows)]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use crate::scanner::{grid_to_world, Affine2D, AtlasScanner};
use crate::win32::{
    drag_stroke, focus_window, is_escape_down, is_right_mouse_down, is_window_foreground,
    ClientRectScreen, Hwnd, ProcessMem,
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
    // 若传入了精确节点网格坐标，统一按 grid_to_world 锁定坐标点，确保小地图与探针 100% 同源
    let (target_wx, target_wy) = match req.target_grid {
        Some((gx, gy)) => grid_to_world(gx, gy),
        None => (req.target_wx, req.target_wy),
    };

    emit("flying", "正在切换焦点并定位目标坐标…");
    for _ in 0..5 {
        focus_window(hwnd);
        if is_window_foreground(hwnd) {
            break;
        }
        thread::sleep(Duration::from_millis(25));
    }

    let started = Instant::now();
    let max_duration = Duration::from_secs(25);

    if req.mode == "camera-write" && mem.allow_write {
        if let Some(cam_addr) = scanner.camera_pan_addr {
            if mem.read_f32_pair(cam_addr).is_some()
                && mem.write_f32_pair(cam_addr, target_wx, target_wy)
            {
                emit("centering", "直写相机瞬移完成，正在居中…");
                thread::sleep(Duration::from_millis(120));
            }
        }
    }

    let sw = rect.w as f32;
    let sh = rect.h as f32;

    let mut est_center: Option<(f32, f32)> = None;
    let mut last_af: Option<Affine2D> = scanner.last_affine;
    let mut last_world_w = 1800.0f32;
    let mut last_world_h = 1000.0f32;
    let mut drag_gain = 1.0f32;
    let mut last_locked_dist = f32::MAX;
    let mut stall_ticks = 0u32;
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

        let mut locked_now = false;
        if let Some(vp) = sample.viewport {
            locked_now = true;
            void_steps = 0;
            est_center = Some((vp.center_x, vp.center_y));
            last_world_w = vp.world_w;
            last_world_h = vp.world_h;
            if let Some(af) = vp.affine {
                last_af = Some(af);
            }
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
                emit("error", "当前屏幕内未检测到节点，请先将镜头移至任意已探索区块附近再跳转");
                return;
            }
        };

        let dwx = target_wx - cur_cx;
        let dwy = target_wy - cur_cy;
        let dist = dwx.hypot(dwy);

        // 阶段 B：目标节点实时屏幕坐标进入安全区且方向与仿射一致时，直接做像素级居中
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
                if err <= 22.0 {
                    emit("arrived", "已精准定位到目标坐标");
                    return;
                }
                emit("centering", "目标已进入视野，正在居中镜头…");
                let Some((moved_x, moved_y)) = drag_by_screen_delta(rect, err_x * 0.85, err_y * 0.85) else {
                    emit("aborted", "检测到手动操作，已停止跳转");
                    return;
                };
                if let Some(af) = last_af {
                    if let Some((ddwx, ddwy)) = af.screen_delta_to_world(-moved_x, -moved_y) {
                        est_center = Some((cur_cx + ddwx * drag_gain, cur_cy + ddwy * drag_gain));
                    }
                }
                thread::sleep(Duration::from_millis(32));
                continue;
            }
        }

        // 无特定节点（纯空白坐标）抵达阈值判断
        if req.target_grid.is_none() && dist <= last_world_w.min(last_world_h) * 0.08 {
            emit("arrived", "已抵达目标坐标");
            return;
        }
        // 目标节点即使尚未被游戏加载，如果已经非常接近世界坐标且连续多次未继续拉近，提示到达附近
        if locked_now {
            if dist >= last_locked_dist - 12.0 {
                stall_ticks += 1;
                if stall_ticks >= 6 {
                    if dist <= last_world_w.min(last_world_h) * 0.25 {
                        emit("arrived", "镜头已移至目标坐标附近");
                    } else {
                        emit("aborted", "镜头未继续移动（请确认 PoE2 在前台且未触达边界）");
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
            None => (-dwx, -dwy),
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

        // 用已校准雅可比更新航位推算中心（供下一帧空洞续飞与增益在线校准）
        let predicted_delta = last_af.and_then(|af| af.screen_delta_to_world(-moved_x, -moved_y));
        if let Some((pdx, pdy)) = predicted_delta {
            est_center = Some((cur_cx + pdx * drag_gain, cur_cy + pdy * drag_gain));
        }

        thread::sleep(Duration::from_millis(28));

        // 若拖拽前后都可见节点，在线微调 PoE2 3D 镜头拖拽增益（抵抗不同缩放倍率下的过冲/欠冲）
        if locked_now {
            if let Some((pdx, pdy)) = predicted_delta {
                let pred_len = pdx.hypot(pdy);
                if pred_len > 80.0 {
                    let after = scanner.scan_fast_viewport(mem, rect, req.target_grid);
                    if let Some(vp2) = after.viewport {
                        let adx = vp2.center_x - cur_cx;
                        let ady = vp2.center_y - cur_cy;
                        let dot = adx * pdx + ady * pdy;
                        if dot > 0.0 {
                            let ratio = (dot / (pred_len * pred_len)).clamp(0.45, 1.85);
                            drag_gain = drag_gain * 0.65 + ratio * 0.35;
                        }
                        est_center = Some((vp2.center_x, vp2.center_y));
                        if let Some(af2) = vp2.affine {
                            last_af = Some(af2);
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
    let steps = ((dx.hypot(dy) / 95.0).ceil() as usize).clamp(6, 14);
    if drag_stroke(x0, y0, x1, y1, steps) {
        Some((dx, dy))
    } else {
        None
    }
}
