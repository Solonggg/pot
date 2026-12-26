//! 两阶段跨未加载空洞闭环跳转引擎：
//!   - 默认模式（safe-drag）：纯只读内存 + 游戏中央安全区分段模拟左键拖拽，实时跟踪视口收敛，按 Esc 秒停；
//!   - 可选模式（camera-write）：仅当用户显式开启写权限且相机偏移校验通过时，直写 float2 跨空洞瞬移后微调居中，
//!     未通过校验自动优雅回退 safe-drag，绝不乱写未知地址。
//! author: wangjie

#![cfg(windows)]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use crate::scanner::{AtlasScanner, ViewportInfo};
use crate::win32::{drag_stroke, focus_window, is_escape_down, ClientRectScreen, Hwnd, ProcessMem};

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
    let max_duration = Duration::from_secs(9);
    let mut last_dist = f32::MAX;
    let mut stall_ticks = 0u32;

    // 尝试可选直写模式（仅在用户开启 allow_write 且校验到相机平移槽时启用）
    if req.mode == "camera-write" && mem.allow_write {
        if let Some(cam_addr) = scanner.camera_pan_addr {
            if let Some((cx, cy)) = mem.read_f32_pair(cam_addr) {
                let _ = (cx, cy);
                if mem.write_f32_pair(cam_addr, req.target_wx, req.target_wy) {
                    emit("centering", "直写相机瞬移完成，等待区块流式加载并居中…");
                    thread::sleep(Duration::from_millis(120));
                }
            }
        }
    }

    for _step in 0..36 {
        if abort.load(Ordering::Relaxed) || is_escape_down() {
            emit("aborted", "已中断跳转");
            return;
        }
        if started.elapsed() > max_duration {
            emit("aborted", "跳转超时，已自动停止");
            return;
        }

        let frame = scanner.scan(mem, rect);
        if !frame.atlas_open {
            emit("aborted", "异界界面已关闭");
            return;
        }

        // 阶段 B：若目标节点已经流式加载进内存，则直接用其实时屏幕坐标做精准居中
        if let Some((gx, gy)) = req.target_grid {
            if let Some(target_node) = frame.nodes.iter().find(|n| n.grid_x == gx && n.grid_y == gy) {
                if let (Some(sx), Some(sy)) = (target_node.screen_x, target_node.screen_y) {
                    let err_x = rect.w as f32 * 0.5 - sx;
                    let err_y = rect.h as f32 * 0.5 - sy;
                    let err = err_x.hypot(err_y);
                    if err <= 14.0 {
                        emit("arrived", "已精准定位到目标节点");
                        return;
                    }
                    emit("centering", "目标已加载，正在居中微调…");
                    if !drag_by_screen_delta(rect, err_x * 0.85, err_y * 0.85) {
                        emit("aborted", "用户按 Esc 中断");
                        return;
                    }
                    continue;
                }
            }
        }

        // 阶段 A：目标尚未加载（或点击的是小地图空白/区块中心），按实时拟合视口世界坐标闭环跨越空洞
        let vp: ViewportInfo = match frame.viewport {
            Some(v) => v,
            None => {
                emit("error", "无法解算当前异界视口投影");
                return;
            }
        };
        let dwx = req.target_wx - vp.center_x;
        let dwy = req.target_wy - vp.center_y;
        let dist = dwx.hypot(dwy);
        if dist <= vp.world_w.min(vp.world_h) * 0.08 {
            emit("arrived", "已抵达目标区块");
            return;
        }
        if dist >= last_dist - 12.0 {
            stall_ticks += 1;
            if stall_ticks >= 5 {
                emit("aborted", "视口未继续收敛，已停止跳转");
                return;
            }
        } else {
            last_dist = dist;
            stall_ticks = 0;
        }

        // 把世界方向转换为屏幕拖拽向量（往左拖画布 = 相机往右看，因此拖拽方向与目标屏幕偏移相反）
        let (dx_screen, dy_screen) = match vp.affine {
            Some(af) => {
                let (px, py) = af.delta_world_to_screen(dwx, dwy);
                (-px, -py)
            }
            None => (-dwx, -dwy),
        };
        if !drag_by_screen_delta(rect, dx_screen, dy_screen) {
            emit("aborted", "用户按 Esc 中断");
            return;
        }
        thread::sleep(Duration::from_millis(45));
    }

    emit("arrived", "已完成跨区块跳转");
}

/// 在游戏中央安全区（避开顶部搜索栏、右侧任务栏、底部军队栏）执行单次限幅拖拽。
fn drag_by_screen_delta(rect: ClientRectScreen, want_dx: f32, want_dy: f32) -> bool {
    let max_x = (rect.w as f32) * 0.30;
    let max_y = (rect.h as f32) * 0.28;
    let scale = (max_x / want_dx.abs().max(1.0))
        .min(max_y / want_dy.abs().max(1.0))
        .min(1.0);
    let dx = want_dx * scale;
    let dy = want_dy * scale;
    if dx.hypot(dy) < 4.0 {
        return true;
    }
    let cx = rect.x + rect.w / 2;
    let cy = rect.y + rect.h / 2;
    let x0 = cx - (dx * 0.5).round() as i32;
    let y0 = cy - (dy * 0.5).round() as i32;
    let x1 = cx + (dx * 0.5).round() as i32;
    let y1 = cy + (dy * 0.5).round() as i32;
    let steps = ((dx.hypot(dy) / 28.0).ceil() as usize).clamp(5, 16);
    drag_stroke(x0, y0, x1, y1, steps)
}
