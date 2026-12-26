//! 两阶段跨未加载空洞闭环跳转引擎：
//!   - 严格规避 PoE2 1.0 倾斜透视相机的远距坐标翻转：
//!       * 阶段 A（远距直飞）：目标尚未真正进入屏幕范围时，始终使用屏幕中央节点拟合的仿射模型（Phase A）飞向目标世界坐标；
//!       * 阶段 B（精准居中）：仅当目标节点的实时屏幕坐标落入屏幕附近（±25%）且方向与仿射预测一致（夹角 < 45°）时，
//!         才使用实时屏幕坐标做像素级居中，杜绝“朝反方向拖飞到没有招募点的空地”；
//!   - 任何时刻检测到用户手动移动鼠标、点右键或按 Esc，立刻松开左键并终止跳转，绝不抢鼠标。
//! author: wangjie

#![cfg(windows)]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use crate::scanner::{AtlasScanner, ViewportInfo};
use crate::win32::{
    drag_stroke, focus_window, is_escape_down, is_right_mouse_down, ClientRectScreen, Hwnd,
    ProcessMem,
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
    emit("flying", "开始跨区跳转…");
    focus_window(hwnd);
    thread::sleep(Duration::from_millis(25));

    let started = Instant::now();
    let max_duration = Duration::from_secs(15);
    let mut last_dist = f32::MAX;
    let mut stall_ticks = 0u32;

    if req.mode == "camera-write" && mem.allow_write {
        if let Some(cam_addr) = scanner.camera_pan_addr {
            if mem.read_f32_pair(cam_addr).is_some()
                && mem.write_f32_pair(cam_addr, req.target_wx, req.target_wy)
            {
                emit("centering", "直写相机瞬移完成，正在居中…");
                thread::sleep(Duration::from_millis(120));
            }
        }
    }

    let sw = rect.w as f32;
    let sh = rect.h as f32;

    for _step in 0..64 {
        if abort.load(Ordering::Relaxed) || is_escape_down() || is_right_mouse_down() {
            emit("aborted", "已停止跳转");
            return;
        }
        if started.elapsed() > max_duration {
            emit("aborted", "跳转超时，已停止");
            return;
        }

        let sample = scanner.scan_fast_viewport(mem, rect, req.target_grid);
        if !sample.atlas_open {
            emit("aborted", "异界界面已关闭");
            return;
        }

        let vp: ViewportInfo = match sample.viewport {
            Some(v) => v,
            None => {
                emit("error", "无法解算当前异界视口投影");
                return;
            }
        };

        let dwx = req.target_wx - vp.center_x;
        let dwy = req.target_wy - vp.center_y;
        let dist = dwx.hypot(dwy);

        // 阶段 B：仅当目标节点的屏幕坐标真正处于屏幕及紧邻周边（避免 PoE2 倾斜相机背后翻转坐标！）
        // 且方向与仿射预测一致（夹角 <= 45°）时，使用其实时屏幕坐标做像素级精准居中
        if let Some((sx, sy)) = sample.target_screen {
            let near_screen = sx >= -sw * 0.25 && sx <= sw * 1.25 && sy >= -sh * 0.25 && sy <= sh * 1.25;
            let dir_consistent = match vp.affine {
                Some(af) => {
                    let (px, py) = af.delta_world_to_screen(dwx, dwy);
                    let rx = sx - sw * 0.5;
                    let ry = sy - sh * 0.5;
                    let p_len = px.hypot(py);
                    let r_len = rx.hypot(ry);
                    if p_len < 60.0 || r_len < 60.0 {
                        true
                    } else {
                        (px * rx + py * ry) / (p_len * r_len) > 0.70
                    }
                }
                None => true,
            };

            if near_screen && dir_consistent {
                let err_x = sw * 0.5 - sx;
                let err_y = sh * 0.5 - sy;
                let err = err_x.hypot(err_y);
                if err <= 32.0 {
                    emit("arrived", "已精准定位到目标位置");
                    return;
                }
                emit("centering", "目标已进入视野，正在居中…");
                if !drag_by_screen_delta(rect, err_x * 0.88, err_y * 0.88) {
                    emit("aborted", "检测到手动操作，已停止跳转");
                    return;
                }
                thread::sleep(Duration::from_millis(28));
                continue;
            }
        }

        // 阶段 A：目标尚在屏幕外或远方孤岛，严格沿屏幕中心拟合仿射方向跨越空洞
        if req.target_grid.is_none() && dist <= vp.world_w.min(vp.world_h) * 0.10 {
            emit("arrived", "已抵达目标区块");
            return;
        }
        if dist >= last_dist - 15.0 {
            stall_ticks += 1;
            if stall_ticks >= 5 {
                emit("aborted", "视口未继续收敛（可能触达异界边界），已停止");
                return;
            }
        } else {
            last_dist = dist;
            stall_ticks = 0;
        }

        let (dx_screen, dy_screen) = match vp.affine {
            Some(af) => {
                let (px, py) = af.delta_world_to_screen(dwx, dwy);
                (-px, -py)
            }
            None => (-dwx, -dwy),
        };
        if !drag_by_screen_delta(rect, dx_screen, dy_screen) {
            emit("aborted", "检测到手动操作，已停止跳转");
            return;
        }
        thread::sleep(Duration::from_millis(28));
    }

    emit("aborted", "距离过远，已停止跳转（可再次点击继续逼近）");
}

/// 在游戏中央安全区执行单次限幅拖拽（避开顶部搜索栏、侧栏与底部栏）。
fn drag_by_screen_delta(rect: ClientRectScreen, want_dx: f32, want_dy: f32) -> bool {
    let max_x = (rect.w as f32) * 0.50;
    let max_y = (rect.h as f32) * 0.44;
    let scale = (max_x / want_dx.abs().max(1.0))
        .min(max_y / want_dy.abs().max(1.0))
        .min(1.0);
    let dx = want_dx * scale;
    let dy = want_dy * scale;
    if dx.hypot(dy) < 5.0 {
        return true;
    }
    let cx = rect.x + rect.w / 2;
    let cy = rect.y + rect.h / 2;
    let x0 = cx - (dx * 0.5).round() as i32;
    let y0 = cy - (dy * 0.5).round() as i32;
    let x1 = cx + (dx * 0.5).round() as i32;
    let y1 = cy + (dy * 0.5).round() as i32;
    let steps = ((dx.hypot(dy) / 85.0).ceil() as usize).clamp(5, 12);
    drag_stroke(x0, y0, x1, y1, steps)
}
