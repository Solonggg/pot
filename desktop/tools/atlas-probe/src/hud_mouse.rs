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

struct Press {
    handle: usize,
    point: (i32, i32, u32),
    at: u128,
    last: (i32, i32),
    dragging: bool,
}

impl Press {
    fn emit(&self, kind: &str, phase: &str, x: i32, y: i32) {
        emit_line(&format!(
            r#"{{"type":"{}","phase":"{}","handle":"{}","down":{},"up":{},"x":{},"y":{},"endX":{},"endY":{},"dpi":{}}}"#,
            kind,
            phase,
            self.handle,
            self.at,
            now_ms(),
            self.point.0,
            self.point.1,
            x,
            y,
            self.point.2
        ));
    }

    fn sample(&mut self, x: i32, y: i32, down: bool) {
        if !self.dragging && !near(self.point, x, y) {
            self.dragging = true;
            self.emit("hudDrag", "start", x, y);
        } else if self.dragging && down && self.last != (x, y) {
            self.emit("hudDrag", "move", x, y);
        }
        self.last = (x, y);
    }
}

// 连续手势只有一个结束事件。切窗、失去目标、换 DPI 时也要释放面板。
impl Drop for Press {
    fn drop(&mut self) {
        if self.dragging {
            self.emit("hudDrag", "end", self.last.0, self.last.1);
        }
    }
}

// 地图扫描间隔超过 280ms，鼠标按下和松开不能放进扫描循环。
pub fn watch() -> impl FnMut(usize, (usize, u32)) {
    let (tx, rx) = mpsc::channel::<Target>();
    thread::spawn(move || {
        let mut target: Target = (0, (0, 0));
        let mut pressed = true; // 切入时已按下的按键不算一次点击
        let mut start: Option<Press> = None;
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
                start = win32::hud_point(game, hud, false).map(|point| Press {
                    handle: hud.0,
                    point,
                    at: now_ms(),
                    last: (point.0, point.1),
                    dragging: false,
                });
            } else if let Some(press) = &mut start {
                match win32::hud_point(game, hud, true) {
                    Some((x, y, dpi)) if dpi == press.point.2 => {
                        press.sample(x, y, down);
                        if !down {
                            if !press.dragging && win32::hud_point(game, hud, false).is_some() {
                                press.emit("hudClick", "click", x, y);
                            }
                            start = None;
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
