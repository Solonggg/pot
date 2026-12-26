//! PoE2 1.0 原生异界书签自动添加引擎（零封包伪造 / 零 DLL 注入 / 零代码段钩子）：
//!   完全模拟玩家真实键鼠操作，经由只读 UI 投影精确定位每一个原生控件并逐项闭环验证：
//!     1. 复用精准跳转引擎把镜头平移到目标节点并等图钉流式稳定；
//!     2. 右键目标 EndgameMapPin 中心，唤出 PoE2 原生 MapPinEditor；
//!     3. 通过带 RAII 自动复原的剪贴板 Ctrl+A → Ctrl+V 填入清晰书签名（免疫中英文输入法干扰）；
//!     4. 确认保存按钮（+0x2E8）处于可用状态后左键点击，并轮询实机书签数组确认写入成功；
//!     5. 严格遵守 PoE2 官方 16 个书签上限、自动跳过已标节点与起点 (8,7)、按 Esc 即时中止并复原光标与剪贴板。
//! author: wangjie

#![cfg(windows)]

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use crate::jumper::{execute_jump_with_opts, JumpOutcome, JumpRequest};
use crate::scanner::{
    project_ui_element_center, AtlasScanner, PinEditorAddrs, MAX_POE2_BOOKMARKS,
};
use crate::win32::{
    focus_window, get_cursor_pos, is_escape_down, is_window_foreground, left_click_abs,
    move_cursor_abs, right_click_abs, send_ctrl_key, send_key_vk, wait_left_mouse_up,
    ClientRectScreen, ClipboardGuard, Hwnd, ProcessMem, VK_A, VK_ESCAPE, VK_V,
};

#[derive(Clone, Debug)]
pub struct BookmarkTarget {
    pub world_x: f32,
    pub world_y: f32,
    pub grid_x: i32,
    pub grid_y: i32,
    pub label: String,
}

fn sanitize_label(raw: &str) -> String {
    let mut out = String::new();
    for ch in raw.trim().chars() {
        if ch.is_control() {
            continue;
        }
        if out.chars().count() >= 24 {
            break;
        }
        out.push(ch);
    }
    if out.is_empty() {
        "Pot".to_string()
    } else {
        out
    }
}

fn check_abort(abort: &Arc<AtomicBool>) -> bool {
    abort.load(Ordering::Relaxed) || is_escape_down()
}

fn close_editor_if_open(mem: &ProcessMem, scanner: &mut AtlasScanner) {
    if let Some((_, st)) = scanner.read_pin_editor_state(mem) {
        if st.visible {
            send_key_vk(VK_ESCAPE as u16);
            let t0 = Instant::now();
            while t0.elapsed() < Duration::from_millis(450) {
                thread::sleep(Duration::from_millis(35));
                if let Some((_, s2)) = scanner.read_pin_editor_state(mem) {
                    if !s2.visible {
                        break;
                    }
                } else {
                    break;
                }
            }
        }
    }
}

/// 等待目标图钉出现在客户端视野安全区内且屏幕位置稳定（连续两帧偏移 < 4px）。
fn wait_pin_settled(
    mem: &ProcessMem,
    rect: ClientRectScreen,
    scanner: &mut AtlasScanner,
    abort: &Arc<AtomicBool>,
    gx: i32,
    gy: i32,
) -> Option<(u64, f32, f32)> {
    let sw = rect.w as f32;
    let sh = rect.h as f32;
    let t0 = Instant::now();
    let mut prev: Option<(u64, f32, f32)> = None;
    let mut stable_hits = 0u8;

    while t0.elapsed() < Duration::from_millis(1600) {
        if check_abort(abort) {
            return None;
        }
        if let Some((el, sx, sy)) = scanner.find_pin_screen_by_grid(mem, rect, gx, gy) {
            let in_safe = sx >= sw * 0.08 && sx <= sw * 0.92 && sy >= sh * 0.08 && sy <= sh * 0.92;
            if in_safe {
                if let Some((pel, px, py)) = prev {
                    if pel == el && (sx - px).hypot(sy - py) < 4.0 {
                        stable_hits += 1;
                        if stable_hits >= 2 {
                            return Some((el, sx, sy));
                        }
                    } else {
                        stable_hits = 0;
                    }
                }
                prev = Some((el, sx, sy));
            }
        }
        thread::sleep(Duration::from_millis(55));
    }
    prev
}

/// 右键图钉唤出 MapPinEditor（支持 2 次自动重试，兼容流式微抖与缩放误差）。
fn open_editor_for_pin(
    mem: &ProcessMem,
    rect: ClientRectScreen,
    scanner: &mut AtlasScanner,
    abort: &Arc<AtomicBool>,
    gx: i32,
    gy: i32,
    initial_pin: (u64, f32, f32),
) -> Option<(PinEditorAddrs, bool)> {
    let offsets: [(i32, i32); 2] = [(0, 0), (0, -4)];
    for (attempt, &(ox, oy)) in offsets.iter().enumerate() {
        if check_abort(abort) {
            return None;
        }
        let (pin_el, sx, sy) = if attempt == 0 {
            initial_pin
        } else {
            scanner
                .find_pin_screen_by_grid(mem, rect, gx, gy)
                .unwrap_or(initial_pin)
        };
        let click_x = rect.x + sx.round() as i32 + ox;
        let click_y = rect.y + sy.round() as i32 + oy;
        right_click_abs(click_x, click_y);

        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_millis(820) {
            if check_abort(abort) {
                return None;
            }
            if let Some((addrs, st)) = scanner.read_pin_editor_state(mem) {
                if st.visible && (st.target_pin == pin_el || st.target_pin != 0) {
                    return Some((addrs, st.at_limit));
                }
            }
            thread::sleep(Duration::from_millis(35));
        }
        thread::sleep(Duration::from_millis(120));
    }
    None
}

#[allow(clippy::too_many_arguments)]
pub fn execute_auto_bookmarks<F>(
    mode: &str,
    targets: &[BookmarkTarget],
    mem: &ProcessMem,
    hwnd: Hwnd,
    rect: ClientRectScreen,
    scanner: &mut AtlasScanner,
    abort: &Arc<AtomicBool>,
    mut emit: F,
) where
    F: FnMut(&str, &str),
{
    if targets.is_empty() {
        emit("done", "没有需要添加书签的目标");
        return;
    }

    let saved_cursor = get_cursor_pos();
    let mut clipboard = ClipboardGuard::capture();

    emit("running", "正在准备自动加入书签（按 Esc 可随时取消）…");
    wait_left_mouse_up(320);
    for _ in 0..6 {
        focus_window(hwnd);
        if is_window_foreground(hwnd) {
            break;
        }
        thread::sleep(Duration::from_millis(20));
    }
    thread::sleep(Duration::from_millis(60));

    let Some(existing_list) = scanner.read_bookmarks(mem) else {
        emit("error", "未定位到游戏书签编辑器（请确认游戏已打开异界界面）");
        return;
    };
    let mut existing: HashSet<(i32, i32)> = existing_list.iter().map(|b| (b.gx, b.gy)).collect();
    let mut cur_count = existing_list.len();

    let mut queue: Vec<BookmarkTarget> = Vec::new();
    let mut skipped_existing = 0usize;
    let mut seen_req: HashSet<(i32, i32)> = HashSet::new();
    for t in targets {
        let key = (t.grid_x, t.grid_y);
        // PoE2 禁止给异界起点 (8, 7) 加书签
        if key == (8, 7) || !seen_req.insert(key) {
            continue;
        }
        if existing.contains(&key) {
            skipped_existing += 1;
            continue;
        }
        queue.push(t.clone());
    }

    if queue.is_empty() {
        emit(
            "done",
            &format!("所选目标均已加入书签（当前 {}/{}）", cur_count, MAX_POE2_BOOKMARKS),
        );
        return;
    }
    if cur_count >= MAX_POE2_BOOKMARKS {
        emit(
            "error",
            &format!(
                "游戏书签已满（{}/{}），请先在游戏内删除不需要的书签",
                cur_count, MAX_POE2_BOOKMARKS
            ),
        );
        return;
    }

    // 若玩家之前顺手打开着书签弹窗，先礼貌关闭避免干扰
    close_editor_if_open(mem, scanner);

    let remaining_slots = MAX_POE2_BOOKMARKS.saturating_sub(cur_count);
    let plan_total = queue.len().min(remaining_slots);
    let mut added = 0usize;
    let mut failed = 0usize;
    let mut hit_limit = false;
    let mut aborted = false;

    for (idx, target) in queue.iter().enumerate() {
        if check_abort(abort) {
            aborted = true;
            break;
        }
        if cur_count >= MAX_POE2_BOOKMARKS {
            hit_limit = true;
            break;
        }

        let label = sanitize_label(&target.label);
        emit(
            "running",
            &format!(
                "正在加入书签 ({}/{})：{}（按 Esc 取消）",
                idx + 1,
                plan_total,
                label
            ),
        );

        // 1. 跳转镜头到目标节点（关闭内部光标复原，由本批处理统一复原）
        let jump_req = JumpRequest {
            mode: mode.to_string(),
            target_wx: target.world_x,
            target_wy: target.world_y,
            target_grid: Some((target.grid_x, target.grid_y)),
        };
        let mut jump_err = String::new();
        let outcome = execute_jump_with_opts(
            &jump_req,
            mem,
            hwnd,
            rect,
            scanner,
            abort,
            false,
            |st, msg| {
                if st == "error" {
                    jump_err = msg.to_string();
                }
            },
        );
        match outcome {
            JumpOutcome::Aborted => {
                aborted = true;
                break;
            }
            JumpOutcome::Error => {
                failed += 1;
                if added == 0 && idx == 0 {
                    if let Some((ox, oy)) = saved_cursor {
                        move_cursor_abs(ox, oy);
                    }
                    emit(
                        "error",
                        if jump_err.is_empty() {
                            "无法移动镜头到目标节点，自动加书签已终止"
                        } else {
                            &jump_err
                        },
                    );
                    return;
                }
                continue;
            }
            JumpOutcome::Arrived => {}
        }

        if check_abort(abort) {
            aborted = true;
            break;
        }

        // 2. 等待图钉流式加载并稳定在视口内
        let Some(pin_hit) = wait_pin_settled(mem, rect, scanner, abort, target.grid_x, target.grid_y)
        else {
            if check_abort(abort) {
                aborted = true;
                break;
            }
            failed += 1;
            continue;
        };

        // 3. 右键图钉打开 PoE2 原生 MapPinEditor
        let Some((addrs, at_limit)) =
            open_editor_for_pin(mem, rect, scanner, abort, target.grid_x, target.grid_y, pin_hit)
        else {
            if check_abort(abort) {
                aborted = true;
                break;
            }
            failed += 1;
            if added == 0 && idx == 0 {
                if let Some((ox, oy)) = saved_cursor {
                    move_cursor_abs(ox, oy);
                }
                emit(
                    "error",
                    "未能打开游戏书签弹窗（请确认游戏处于键鼠模式且异界界面已打开；若游戏以管理员运行，请同样以管理员启动 Pot）",
                );
                return;
            }
            continue;
        };

        if at_limit {
            close_editor_if_open(mem, scanner);
            hit_limit = true;
            break;
        }

        // 4. 通过剪贴板 Ctrl+A -> Ctrl+V 填入书签名（绕过输入法），并等待 SaveBtn 启用
        let _ = clipboard.set_text(&label);
        let mut save_ready = false;
        for paste_try in 0..2 {
            if check_abort(abort) {
                aborted = true;
                break;
            }
            if let Some((tx, ty)) = project_ui_element_center(mem, addrs.textbox, rect) {
                left_click_abs(rect.x + tx.round() as i32, rect.y + ty.round() as i32);
                thread::sleep(Duration::from_millis(45));
            }
            send_ctrl_key(VK_A);
            thread::sleep(Duration::from_millis(30));
            send_ctrl_key(VK_V);
            thread::sleep(Duration::from_millis(85));

            let t0 = Instant::now();
            while t0.elapsed() < Duration::from_millis(if paste_try == 0 { 520 } else { 320 }) {
                if check_abort(abort) {
                    aborted = true;
                    break;
                }
                if let Some((_, st)) = scanner.read_pin_editor_state(mem) {
                    if !st.visible {
                        break;
                    }
                    if st.save_enabled {
                        save_ready = true;
                        break;
                    }
                }
                thread::sleep(Duration::from_millis(35));
            }
            if save_ready || aborted {
                break;
            }
        }

        if aborted {
            close_editor_if_open(mem, scanner);
            break;
        }
        if !save_ready {
            close_editor_if_open(mem, scanner);
            failed += 1;
            continue;
        }

        // 5. 点击 SaveBtn (+0x2E8) 保存书签，并等待弹窗关闭 + 实机书签数组确认落盘
        if let Some((bx, by)) = project_ui_element_center(mem, addrs.save_btn, rect) {
            left_click_abs(rect.x + bx.round() as i32, rect.y + by.round() as i32);
        } else {
            close_editor_if_open(mem, scanner);
            failed += 1;
            continue;
        }

        let mut confirmed = false;
        let t_save = Instant::now();
        while t_save.elapsed() < Duration::from_millis(1800) {
            if check_abort(abort) {
                aborted = true;
                break;
            }
            let closed = scanner
                .read_pin_editor_state(mem)
                .map(|(_, s)| !s.visible)
                .unwrap_or(true);
            if closed {
                if let Some(fresh) = scanner.read_bookmarks(mem) {
                    cur_count = fresh.len();
                    if fresh.iter().any(|b| b.gx == target.grid_x && b.gy == target.grid_y) {
                        confirmed = true;
                        break;
                    }
                }
            }
            thread::sleep(Duration::from_millis(55));
        }

        if confirmed {
            added += 1;
            existing.insert((target.grid_x, target.grid_y));
            if cur_count >= MAX_POE2_BOOKMARKS {
                hit_limit = true;
                break;
            }
            thread::sleep(Duration::from_millis(160));
        } else {
            close_editor_if_open(mem, scanner);
            if aborted {
                break;
            }
            failed += 1;
        }
    }

    // 结束前兜底关掉可能残留的编辑器并复原用户光标（剪贴板由 ClipboardGuard 自动复原）
    close_editor_if_open(mem, scanner);
    if let Some((ox, oy)) = saved_cursor {
        move_cursor_abs(ox, oy);
    }

    if aborted {
        emit(
            "aborted",
            &format!(
                "已取消加书签（已添加 {} 个，当前 {}/{}）",
                added, cur_count, MAX_POE2_BOOKMARKS
            ),
        );
        return;
    }

    if added == 0 && failed > 0 {
        emit(
            "error",
            &format!(
                "自动加书签未成功（失败 {} 个，当前 {}/{}）",
                failed, cur_count, MAX_POE2_BOOKMARKS
            ),
        );
        return;
    }

    let mut parts = vec![format!("已加入 {} 个书签", added)];
    if skipped_existing > 0 {
        parts.push(format!("跳过 {} 个已有", skipped_existing));
    }
    if hit_limit {
        parts.push(format!("已达上限 {}/{}", cur_count, MAX_POE2_BOOKMARKS));
    } else {
        parts.push(format!("当前 {}/{}", cur_count, MAX_POE2_BOOKMARKS));
    }
    if failed > 0 {
        parts.push(format!("{} 个未成功", failed));
    }
    emit("done", &parts.join("，"));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_bookmark_label_length_and_controls() {
        assert_eq!(sanitize_label("  魔血\n~185D  "), "魔血~185D");
        assert_eq!(sanitize_label("   "), "Pot");
        let long = "一二三四五六七八九十一二三四五六七八九十一二三四五六七八";
        assert_eq!(sanitize_label(long).chars().count(), 24);
    }
}
