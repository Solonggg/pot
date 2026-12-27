//! 非激活 HUD 的左键后备路径。仅观察当前游戏前台的面板，不拦截或发送系统输入。
use crate::{emit_line, win32};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

type Target = (usize, (usize, u32));

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}

fn near(start: (i32, i32, u32), x: i32, y: i32) -> bool {
    let radius = 6.0 * start.2 as f64 / 96.0;
    (x as f64 - start.0 as f64).hypot(y as f64 - start.1 as f64) <= radius
}

// 地图扫描间隔超过 280ms，鼠标按下和松开不能放进扫描循环。
pub fn watch() -> impl FnMut(usize, (usize, u32)) {
    let (tx, rx) = mpsc::channel::<Target>();
    thread::spawn(move || {
        let mut target: Target = (0, (0, 0));
        let mut pressed = true; // 切入时已按下的按键不算一次点击
        let mut start = None;
        loop {
            if target.0 == 0 {
                let Ok(next) = rx.recv() else { break };
                target = next;
            }
            let (game, hud) = target;
            let active = win32::is_window_foreground(game as win32::Hwnd);
            let delay = if active { 6 } else { 60 };
            match rx.recv_timeout(Duration::from_millis(delay)) {
                Ok(next) => {
                    target = next;
                    start = None;
                    pressed = true;
                    continue;
                }
                Err(RecvTimeoutError::Disconnected) => break,
                Err(RecvTimeoutError::Timeout) => {}
            }
            if !active || !win32::is_window_foreground(game as win32::Hwnd) {
                start = None;
                pressed = true;
                continue;
            }
            let down = win32::is_left_mouse_down();
            if down && !pressed {
                start = win32::hud_point(game, hud).map(|pt| (pt, now_ms()));
            } else if let Some((pt, at)) = start {
                // 按下、中途和松开都使用 HUD 客户区坐标，兼容窗口偏移和副屏。
                match win32::hud_point(game, hud) {
                    Some((x, y, dpi)) if dpi == pt.2 && near(pt, x, y) => {
                        if !down {
                            start = None;
                            emit_line(&format!(
                                r#"{{"type":"hudClick","handle":"{}","down":{},"up":{},"x":{},"y":{},"endX":{},"endY":{},"dpi":{}}}"#,
                                hud.0,
                                at,
                                now_ms(),
                                pt.0,
                                pt.1,
                                x,
                                y,
                                dpi
                            ));
                        }
                    }
                    _ => start = None,
                }
            }
            pressed = down;
        }
    });
    let mut current = (0, (0, 0));
    move |game, hud| {
        let next = if game == 0 || hud.0 == 0 {
            (0, (0, 0))
        } else {
            (game, hud)
        };
        if current != next {
            current = next;
            let _ = tx.send(next);
        }
    }
}

#[test]
fn movement_tolerance_follows_hud_dpi() {
    assert!(near((100, 80, 144), 109, 80));
    assert!(!near((100, 80, 144), 109, 81));
    assert!(!near((100, 80, 96), 107, 80));
}
