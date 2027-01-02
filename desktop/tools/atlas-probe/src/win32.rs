//! Windows 原生 FFI 封装：只读进程句柄、PoE2 窗口探测、可选相机写入与闭环鼠标拖拽输入。
//! 默认仅申请 PROCESS_VM_READ | PROCESS_QUERY_LIMITED_INFORMATION；零 DLL 注入，零代码段改写。
//! author: wangjie

#![cfg(windows)]

use std::ffi::c_void;
use std::mem::{size_of, zeroed};
use std::ptr::null_mut;
use std::thread;
use std::time::Duration;

pub type Handle = *mut c_void;
pub type Hwnd = *mut c_void;

const INVALID_HANDLE_VALUE: Handle = (-1isize) as Handle;
const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
const TH32CS_SNAPMODULE: u32 = 0x0000_0008;
const TH32CS_SNAPMODULE32: u32 = 0x0000_0010;

pub const PROCESS_VM_OPERATION: u32 = 0x0008;
pub const PROCESS_VM_READ: u32 = 0x0010;
pub const PROCESS_VM_WRITE: u32 = 0x0020;
pub const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

const INPUT_MOUSE: u32 = 0;
const MOUSEEVENTF_MOVE: u32 = 0x0001;
const MOUSEEVENTF_LEFTDOWN: u32 = 0x0002;
const MOUSEEVENTF_LEFTUP: u32 = 0x0004;
const MOUSEEVENTF_ABSOLUTE: u32 = 0x8000;
const MOUSEEVENTF_VIRTUALDESK: u32 = 0x4000;


const SM_XVIRTUALSCREEN: i32 = 76;
const SM_YVIRTUALSCREEN: i32 = 77;
const SM_CXVIRTUALSCREEN: i32 = 78;
const SM_CYVIRTUALSCREEN: i32 = 79;

pub const VK_LBUTTON: i32 = 0x01;
pub const VK_RBUTTON: i32 = 0x02;
pub const VK_ESCAPE: i32 = 0x1B;

#[repr(C)]
struct ProcessEntry32W {
    dw_size: u32,
    cnt_usage: u32,
    th32_process_id: u32,
    th32_default_heap_id: usize,
    th32_module_id: u32,
    cnt_threads: u32,
    th32_parent_process_id: u32,
    pc_pri_class_base: i32,
    dw_flags: u32,
    sz_exe_file: [u16; 260],
}

#[repr(C)]
struct ModuleEntry32W {
    dw_size: u32,
    th32_module_id: u32,
    th32_process_id: u32,
    glblcnt_usage: u32,
    proccnt_usage: u32,
    mod_base_addr: *mut u8,
    mod_base_size: u32,
    h_module: Handle,
    sz_module: [u16; 256],
    sz_exe_path: [u16; 260],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Point {
    x: i32,
    y: i32,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct MouseInput {
    dx: i32,
    dy: i32,
    mouse_data: u32,
    dw_flags: u32,
    time: u32,
    dw_extra_info: usize,
}

#[repr(C)]
union InputUnion {
    mi: MouseInput,
    _pad: [u8; 32],
}

#[repr(C)]
struct Input {
    r#type: u32,
    u: InputUnion,
}

#[link(name = "kernel32")]
extern "system" {
    fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> Handle;
    fn Process32FirstW(snap: Handle, entry: *mut ProcessEntry32W) -> i32;
    fn Process32NextW(snap: Handle, entry: *mut ProcessEntry32W) -> i32;
    fn Module32FirstW(snap: Handle, entry: *mut ModuleEntry32W) -> i32;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> Handle;
    fn ReadProcessMemory(
        proc: Handle,
        base: *const c_void,
        buf: *mut c_void,
        size: usize,
        read: *mut usize,
    ) -> i32;
    fn WriteProcessMemory(
        proc: Handle,
        base: *mut c_void,
        buf: *const c_void,
        size: usize,
        written: *mut usize,
    ) -> i32;
    fn CloseHandle(h: Handle) -> i32;
    fn GetCurrentThreadId() -> u32;
    fn GetModuleHandleA(name: *const u8) -> Handle;
    fn GetProcAddress(module: Handle, proc_name: *const u8) -> *const c_void;
}

#[link(name = "user32")]
extern "system" {
    fn EnumWindows(cb: extern "system" fn(Hwnd, isize) -> i32, lparam: isize) -> i32;
    fn GetWindowThreadProcessId(hwnd: Hwnd, pid: *mut u32) -> u32;
    fn IsWindowVisible(hwnd: Hwnd) -> i32;
    fn GetClientRect(hwnd: Hwnd, rect: *mut Rect) -> i32;
    fn ClientToScreen(hwnd: Hwnd, pt: *mut Point) -> i32;
    fn ScreenToClient(hwnd: Hwnd, pt: *mut Point) -> i32;
    fn WindowFromPoint(point: Point) -> Hwnd;
    fn GetAncestor(hwnd: Hwnd, flags: u32) -> Hwnd;
    fn GetDpiForWindow(hwnd: Hwnd) -> u32;
    fn GetWindowRgn(hwnd: Hwnd, region: Handle) -> i32;
    fn GetSystemMetrics(index: i32) -> i32;
    fn SendInput(c_inputs: u32, p_inputs: *const Input, cb_size: i32) -> u32;
    fn GetAsyncKeyState(vkey: i32) -> i16;
    fn SetForegroundWindow(hwnd: Hwnd) -> i32;
    fn BringWindowToTop(hwnd: Hwnd) -> i32;
    fn GetForegroundWindow() -> Hwnd;
    fn AttachThreadInput(id_attach: u32, id_attach_to: u32, attach: i32) -> i32;
    fn GetCursorPos(pt: *mut Point) -> i32;
    fn PostMessageW(hwnd: Hwnd, msg: u32, wp: usize, lp: isize) -> i32;
    fn SetProcessDPIAware() -> i32;
}

#[link(name = "gdi32")]
extern "system" {
    fn CreateRectRgn(left: i32, top: i32, right: i32, bottom: i32) -> Handle;
    fn PtInRegion(region: Handle, x: i32, y: i32) -> i32;
    fn DeleteObject(object: Handle) -> i32;
}

/// 启用 Per-Monitor V2 DPI 感知：确保 4K/150% 等缩放环境下 GetClientRect、GetSystemMetrics、
/// GetCursorPos 与 SendInput 全部使用统一物理像素坐标，彻底消除 1.5x 偏移与误判中止。
pub fn enable_dpi_awareness() {
    unsafe {
        let user32 = GetModuleHandleA(b"user32.dll\0".as_ptr());
        if !user32.is_null() {
            let p = GetProcAddress(user32, b"SetProcessDpiAwarenessContext\0".as_ptr());
            if !p.is_null() {
                let func: extern "system" fn(isize) -> i32 = std::mem::transmute(p);
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                if func(-4) != 0 {
                    return;
                }
            }
        }
        let _ = SetProcessDPIAware();
    }
}

#[derive(Clone, Copy, Debug)]
pub struct ClientRectScreen {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

pub struct ProcessMem {
    pub pid: u32,
    pub handle: Handle,
    pub allow_write: bool,
    pub module_base: u64,
    pub module_size: usize,
}

impl Drop for ProcessMem {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe { CloseHandle(self.handle) };
            self.handle = null_mut();
        }
    }
}

impl ProcessMem {
    pub fn open(pid: u32, allow_write: bool) -> Option<Self> {
        let mut access = PROCESS_VM_READ | PROCESS_QUERY_LIMITED_INFORMATION;
        if allow_write {
            access |= PROCESS_VM_WRITE | PROCESS_VM_OPERATION;
        }
        let handle = unsafe { OpenProcess(access, 0, pid) };
        if handle.is_null() {
            return None;
        }
        let (module_base, module_size) = find_main_module(pid).unwrap_or((0, 0));
        Some(Self {
            pid,
            handle,
            allow_write,
            module_base,
            module_size,
        })
    }

    pub fn read_bytes(&self, addr: u64, out: &mut [u8]) -> bool {
        if addr < 0x10000 || addr > 0x7FFF_FFFF_FFFF || out.is_empty() {
            return false;
        }
        let mut got: usize = 0;
        let ok = unsafe {
            ReadProcessMemory(
                self.handle,
                addr as *const c_void,
                out.as_mut_ptr() as *mut c_void,
                out.len(),
                &mut got,
            )
        };
        ok != 0 && got == out.len()
    }

    pub fn read_u64(&self, addr: u64) -> Option<u64> {
        let mut b = [0u8; 8];
        if self.read_bytes(addr, &mut b) {
            Some(u64::from_le_bytes(b))
        } else {
            None
        }
    }

    pub fn read_ptr(&self, addr: u64) -> Option<u64> {
        let p = self.read_u64(addr)?;
        if (0x10000..=0x7FFF_FFFF_0000).contains(&p) {
            Some(p)
        } else {
            None
        }
    }

    pub fn read_f32_pair(&self, addr: u64) -> Option<(f32, f32)> {
        let mut b = [0u8; 8];
        if !self.read_bytes(addr, &mut b) {
            return None;
        }
        let x = f32::from_le_bytes(b[0..4].try_into().ok()?);
        let y = f32::from_le_bytes(b[4..8].try_into().ok()?);
        if x.is_finite() && y.is_finite() {
            Some((x, y))
        } else {
            None
        }
    }

    pub fn read_u32(&self, addr: u64) -> Option<u32> {
        let mut b = [0u8; 4];
        if self.read_bytes(addr, &mut b) {
            Some(u32::from_le_bytes(b))
        } else {
            None
        }
    }

    pub fn read_f32(&self, addr: u64) -> Option<f32> {
        let mut b = [0u8; 4];
        if !self.read_bytes(addr, &mut b) {
            return None;
        }
        let v = f32::from_le_bytes(b);
        if v.is_finite() { Some(v) } else { None }
    }

    pub fn write_u32(&self, addr: u64, val: u32) -> bool {
        if !self.allow_write || addr < 0x10000 {
            return false;
        }
        let b = val.to_le_bytes();
        let mut wrote: usize = 0;
        let ok = unsafe {
            WriteProcessMemory(
                self.handle,
                addr as *mut c_void,
                b.as_ptr() as *const c_void,
                b.len(),
                &mut wrote,
            )
        };
        ok != 0 && wrote == b.len()
    }

    pub fn write_f32_pair(&self, addr: u64, x: f32, y: f32) -> bool {
        if !self.allow_write || !x.is_finite() || !y.is_finite() || addr < 0x10000 {
            return false;
        }
        let mut b = [0u8; 8];
        b[0..4].copy_from_slice(&x.to_le_bytes());
        b[4..8].copy_from_slice(&y.to_le_bytes());
        let mut wrote: usize = 0;
        let ok = unsafe {
            WriteProcessMemory(
                self.handle,
                addr as *mut c_void,
                b.as_ptr() as *const c_void,
                b.len(),
                &mut wrote,
            )
        };
        ok != 0 && wrote == b.len()
    }

    pub fn read_utf16(&self, addr: u64, max_chars: usize) -> Option<String> {
        if addr < 0x10000 || max_chars == 0 {
            return None;
        }
        let mut buf = vec![0u8; max_chars * 2];
        if !self.read_bytes(addr, &mut buf) {
            // 退回短读（字符串贴近页尾时避免跨页失败）
            buf.resize(64.min(max_chars * 2), 0);
            if !self.read_bytes(addr, &mut buf) {
                return None;
            }
        }
        let mut units = Vec::with_capacity(buf.len() / 2);
        for chunk in buf.chunks_exact(2) {
            let u = u16::from_le_bytes([chunk[0], chunk[1]]);
            if u == 0 {
                break;
            }
            units.push(u);
        }
        if units.is_empty() {
            return None;
        }
        String::from_utf16(&units).ok()
    }

    /// 读取 UTF-16LE（若非可打印字符则退回 ASCII），对齐 PoE2-MapRadar AtlasHideout 行为。
    pub fn read_text_auto(&self, addr: u64, max_bytes: usize) -> Option<String> {
        if addr < 0x10000 || max_bytes < 4 {
            return None;
        }
        let mut buf = vec![0u8; max_bytes];
        if !self.read_bytes(addr, &mut buf) {
            buf.resize(64.min(max_bytes), 0);
            if !self.read_bytes(addr, &mut buf) {
                return None;
            }
        }
        // 1. 尝试 UTF-16LE
        let mut units = Vec::with_capacity(buf.len() / 2);
        let mut found_nul16 = false;
        for chunk in buf.chunks_exact(2) {
            let u = u16::from_le_bytes([chunk[0], chunk[1]]);
            if u == 0 {
                found_nul16 = true;
                break;
            }
            units.push(u);
        }
        if found_nul16 && units.len() >= 2 {
            if let Ok(s) = String::from_utf16(&units) {
                if s.chars().all(|c| !c.is_control()) {
                    return Some(s);
                }
            }
        }
        // 2. 退回单字节 ASCII
        let end = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
        if end >= 2 && buf[..end].iter().all(|&b| (0x20..=0x7E).contains(&b)) {
            return String::from_utf8(buf[..end].to_vec()).ok();
        }
        None
    }
}

const POE2_EXES: &[&str] = &[
    "pathofexilesteam.exe",
    "pathofexile.exe",
    "pathofexile_x64steam.exe",
    "pathofexile_x64.exe",
];

pub fn find_poe2_pid() -> Option<u32> {
    let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snap == INVALID_HANDLE_VALUE || snap.is_null() {
        return None;
    }
    let mut entry: ProcessEntry32W = unsafe { zeroed() };
    entry.dw_size = size_of::<ProcessEntry32W>() as u32;
    let mut found = None;
    if unsafe { Process32FirstW(snap, &mut entry) } != 0 {
        loop {
            let len = entry.sz_exe_file.iter().position(|&c| c == 0).unwrap_or(260);
            let name = String::from_utf16_lossy(&entry.sz_exe_file[..len]).to_ascii_lowercase();
            if POE2_EXES.iter().any(|&exe| exe == name) {
                found = Some(entry.th32_process_id);
                break;
            }
            if unsafe { Process32NextW(snap, &mut entry) } == 0 {
                break;
            }
        }
    }
    unsafe { CloseHandle(snap) };
    found
}

fn find_main_module(pid: u32) -> Option<(u64, usize)> {
    let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid) };
    if snap == INVALID_HANDLE_VALUE || snap.is_null() {
        return None;
    }
    let mut entry: ModuleEntry32W = unsafe { zeroed() };
    entry.dw_size = size_of::<ModuleEntry32W>() as u32;
    let res = if unsafe { Module32FirstW(snap, &mut entry) } != 0 {
        Some((entry.mod_base_addr as u64, entry.mod_base_size as usize))
    } else {
        None
    };
    unsafe { CloseHandle(snap) };
    res
}

struct EnumCtx {
    pid: u32,
    best_hwnd: Hwnd,
    best_rect: Option<ClientRectScreen>,
    best_area: i64,
}

extern "system" fn enum_win_cb(hwnd: Hwnd, lparam: isize) -> i32 {
    let ctx = unsafe { &mut *(lparam as *mut EnumCtx) };
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
    if pid != ctx.pid || unsafe { IsWindowVisible(hwnd) } == 0 {
        return 1;
    }
    let mut rc = Rect::default();
    if unsafe { GetClientRect(hwnd, &mut rc) } == 0 {
        return 1;
    }
    let w = rc.right - rc.left;
    let h = rc.bottom - rc.top;
    if w < 640 || h < 480 {
        return 1;
    }
    let mut pt = Point { x: 0, y: 0 };
    unsafe { ClientToScreen(hwnd, &mut pt) };
    let area = (w as i64) * (h as i64);
    if area > ctx.best_area {
        ctx.best_area = area;
        ctx.best_hwnd = hwnd;
        ctx.best_rect = Some(ClientRectScreen { x: pt.x, y: pt.y, w, h });
    }
    1
}

pub fn find_game_window(pid: u32) -> Option<(Hwnd, ClientRectScreen)> {
    let mut ctx = EnumCtx {
        pid,
        best_hwnd: null_mut(),
        best_rect: None,
        best_area: 0,
    };
    unsafe { EnumWindows(enum_win_cb, (&mut ctx as *mut EnumCtx) as isize) };
    Some((ctx.best_hwnd, ctx.best_rect?))
}

pub fn is_foreground_hud((handle, owner): (usize, u32)) -> bool {
    let hud = handle as Hwnd;
    if owner == 0 || !is_window_foreground(hud) {
        return false;
    }
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(hud, &mut pid) != 0 && pid == owner && IsWindowVisible(hud) != 0
    }
}

/// 系统或辅助工具可能在按下时暂时激活 HUD，松开后才归还游戏焦点。
/// 只允许当前游戏和经过句柄、进程及可见性校验的浮窗，排除 Pot 主窗。
pub fn hud_input_active(game: usize, hud: (usize, u32)) -> bool {
    is_window_foreground(game as Hwnd) || is_foreground_hud(hud)
}

/// 只接收从当前游戏的可见 HUD 裁剪区内开始的左键手势。
/// 非激活透明窗可能命中下方的游戏，其他窗口遮挡时不处理。
pub fn hud_point(game: usize, (handle, owner): (usize, u32), captured: bool) -> Option<(i32, i32, u32)> {
    const GA_ROOT: u32 = 2;
    let hud = handle as Hwnd;
    let mut pid = 0;
    let mut pt = Point::default();
    unsafe {
        if owner == 0 || !hud_input_active(game, (handle, owner))
            || GetWindowThreadProcessId(hud, &mut pid) == 0 || pid != owner
            || IsWindowVisible(hud) == 0 || GetCursorPos(&mut pt) == 0 {
            return None;
        }
        let hit = GetAncestor(WindowFromPoint(pt), GA_ROOT) as usize;
        if (hit != handle && hit != game) || ScreenToClient(hud, &mut pt) == 0 {
            return None;
        }
        let dpi = GetDpiForWindow(hud);
        if dpi == 0 { return None; }
        // 从面板内开始的拖动可能先移出原裁剪区，仍限定在当前游戏或浮窗内。
        if captured { return Some((pt.x, pt.y, dpi)); }
        let region = CreateRectRgn(0, 0, 0, 0);
        if region.is_null() { return None; }
        let inside = GetWindowRgn(hud, region) > 1 && PtInRegion(region, pt.x, pt.y) != 0;
        DeleteObject(region);
        inside.then_some((pt.x, pt.y, dpi))
    }
}

pub fn return_hud_focus(game: Hwnd, hud: (usize, u32)) {
    focus_if_current(game, Some(hud));
}

/// 仅在当前游戏或经过校验的 HUD 处于前台时激活 HUD（供搜索框启用中文输入法，不抢占其他应用）。
pub fn focus_hud(game: usize, hud: (usize, u32)) -> bool {
    let target = hud.0 as Hwnd;
    if game == 0 || target.is_null() || hud.1 == 0 {
        return false;
    }
    let mut pid = 0;
    unsafe {
        if GetWindowThreadProcessId(target, &mut pid) == 0 || pid != hud.1 || IsWindowVisible(target) == 0 {
            return false;
        }
        if GetForegroundWindow() == target {
            return true;
        }
        if !hud_input_active(game, hud) {
            return false;
        }
    }
    wait_left_mouse_up(80);
    unsafe {
        if !hud_input_active(game, hud) {
            return false;
        }
        let fg = GetForegroundWindow();
        if fg == target {
            return true;
        }
        let cur_tid = GetCurrentThreadId();
        let fg_tid = if !fg.is_null() {
            GetWindowThreadProcessId(fg, null_mut())
        } else {
            0
        };
        let target_tid = GetWindowThreadProcessId(target, null_mut());
        let attached_fg = fg_tid != 0 && fg_tid != cur_tid && AttachThreadInput(cur_tid, fg_tid, 1) != 0;
        let attached_tgt = target_tid != 0 && target_tid != cur_tid && AttachThreadInput(cur_tid, target_tid, 1) != 0;
        if hud_input_active(game, hud) {
            BringWindowToTop(target);
            SetForegroundWindow(target);
        }
        if attached_tgt {
            AttachThreadInput(cur_tid, target_tid, 0);
        }
        if attached_fg {
            AttachThreadInput(cur_tid, fg_tid, 0);
        }
        GetForegroundWindow() == target
    }
}

pub fn focus_window(hwnd: Hwnd) {
    focus_if_current(hwnd, None);
}

fn focus_if_current(hwnd: Hwnd, hud: Option<(usize, u32)>) {
    if hwnd.is_null() {
        return;
    }
    unsafe {
        if GetForegroundWindow() == hwnd {
            return;
        }
        let fg = GetForegroundWindow();
        if let Some(expected) = hud {
            if fg as usize != expected.0 || !is_foreground_hud(expected) {
                return;
            }
        }
        let cur_tid = GetCurrentThreadId();
        let fg_tid = if !fg.is_null() {
            GetWindowThreadProcessId(fg, null_mut())
        } else {
            0
        };
        let target_tid = GetWindowThreadProcessId(hwnd, null_mut());
        let attached_fg = fg_tid != 0 && fg_tid != cur_tid && AttachThreadInput(cur_tid, fg_tid, 1) != 0;
        let attached_tgt = target_tid != 0 && target_tid != cur_tid && AttachThreadInput(cur_tid, target_tid, 1) != 0;
        // 归还焦点时再检查一次。切换到 Pot 主窗或任一其他应用时不激活游戏。
        if let Some(expected) = hud {
            if is_foreground_hud(expected) && !is_left_mouse_down() {
                BringWindowToTop(hwnd);
                if is_foreground_hud(expected) {
                    SetForegroundWindow(hwnd);
                }
            }
        } else {
            BringWindowToTop(hwnd);
            SetForegroundWindow(hwnd);
        }
        if attached_tgt {
            AttachThreadInput(cur_tid, target_tid, 0);
        }
        if attached_fg {
            AttachThreadInput(cur_tid, fg_tid, 0);
        }
    }
}

pub fn is_window_foreground(hwnd: Hwnd) -> bool {
    if hwnd.is_null() {
        return false;
    }
    unsafe { GetForegroundWindow() == hwnd }
}

pub fn is_left_mouse_down() -> bool {
    unsafe { (GetAsyncKeyState(VK_LBUTTON) as u16 & 0x8000) != 0 }
}

/// 等待用户松开物理鼠标左键（防止点击 HUD 按钮的抬键事件渗入游戏窗口或打断拖拽）。
pub fn wait_left_mouse_up(max_ms: u64) {
    let rounds = (max_ms / 10).max(1);
    for _ in 0..rounds {
        if !is_left_mouse_down() {
            return;
        }
        thread::sleep(Duration::from_millis(10));
    }
}

pub fn is_escape_down() -> bool {
    unsafe { (GetAsyncKeyState(VK_ESCAPE) as u16 & 0x8000) != 0 }
}

pub fn is_right_mouse_down() -> bool {
    unsafe { (GetAsyncKeyState(VK_RBUTTON) as u16 & 0x8000) != 0 }
}

pub fn get_cursor_pos() -> Option<(i32, i32)> {
    let mut pt = Point::default();
    if unsafe { GetCursorPos(&mut pt) } != 0 {
        Some((pt.x, pt.y))
    } else {
        None
    }
}

fn abs_coords(sx: i32, sy: i32) -> (i32, i32) {
    let vx = unsafe { GetSystemMetrics(SM_XVIRTUALSCREEN) };
    let vy = unsafe { GetSystemMetrics(SM_YVIRTUALSCREEN) };
    let vw = unsafe { GetSystemMetrics(SM_CXVIRTUALSCREEN) }.max(1);
    let vh = unsafe { GetSystemMetrics(SM_CYVIRTUALSCREEN) }.max(1);
    let nx = (((sx - vx) as f64) * 65535.0 / ((vw - 1).max(1) as f64)).round() as i32;
    let ny = (((sy - vy) as f64) * 65535.0 / ((vh - 1).max(1) as f64)).round() as i32;
    (nx.clamp(0, 65535), ny.clamp(0, 65535))
}

fn send_mouse(sx: i32, sy: i32, flags: u32) {
    let (dx, dy) = abs_coords(sx, sy);
    let input = Input {
        r#type: INPUT_MOUSE,
        u: InputUnion {
            mi: MouseInput {
                dx,
                dy,
                mouse_data: 0,
                dw_flags: flags | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
                time: 0,
                dw_extra_info: 0,
            },
        },
    };
    unsafe { SendInput(1, &input, size_of::<Input>() as i32) };
}

pub fn move_cursor_abs(sx: i32, sy: i32) {
    send_mouse(sx, sy, MOUSEEVENTF_MOVE);
}

/// 通过零增量视图事件请求前台异界刷新，不改变光标、相机或按键。
pub fn refresh_atlas_view(hwnd: Hwnd, rect: ClientRectScreen) {
    let Some(pos) = screen_point(rect.x + rect.w / 2, rect.y + rect.h / 2) else { return; };
    const WM_MOUSEWHEEL: u32 = 0x020a;
    if is_window_foreground(hwnd) && !is_left_mouse_down() && !is_right_mouse_down() {
        unsafe { PostMessageW(hwnd, WM_MOUSEWHEEL, 0, pos); }
    }
}

fn screen_point(x: i32, y: i32) -> Option<isize> {
    let x = i16::try_from(x).ok()? as u16;
    let y = i16::try_from(y).ok()? as u16;
    Some(((y as isize) << 16) | x as isize)
}

#[test]
fn refresh_encodes_screen_pixel() {
    assert_eq!(screen_point(1920, 1080), Some(0x0438_0780));
    assert_eq!(screen_point(-16, 512), Some(0x0200_fff0));
    assert_eq!(screen_point(32768, 0), None);
}

/// 在游戏中央安全区执行单段平滑左键拖拽（从 (x0, y0) 拖到 (x1, y1)）。
/// 任何一步检测到 Esc、右键或用户手动抢移鼠标即立刻抬起左键并返回 false。
pub fn drag_stroke(x0: i32, y0: i32, x1: i32, y1: i32, steps: usize) -> bool {
    let n = steps.clamp(10, 18);
    if is_escape_down() || is_right_mouse_down() {
        return false;
    }
    send_mouse(x0, y0, MOUSEEVENTF_MOVE);
    thread::sleep(Duration::from_millis(16));
    if is_escape_down() || is_right_mouse_down() {
        return false;
    }
    send_mouse(x0, y0, MOUSEEVENTF_MOVE | MOUSEEVENTF_LEFTDOWN);
    thread::sleep(Duration::from_millis(24));
    let mut last_x = x0;
    let mut last_y = y0;
    for i in 1..=n {
        if is_escape_down() || is_right_mouse_down() {
            send_mouse(last_x, last_y, MOUSEEVENTF_MOVE | MOUSEEVENTF_LEFTUP);
            return false;
        }
        // 在统一物理像素坐标系下检测用户手动大幅抢移鼠标（> 90px 立即松手终止）
        if i >= 2 {
            if let Some((mx, my)) = get_cursor_pos() {
                if (mx - last_x).abs() > 90 || (my - last_y).abs() > 90 {
                    send_mouse(mx, my, MOUSEEVENTF_MOVE | MOUSEEVENTF_LEFTUP);
                    return false;
                }
            }
        }
        let t = (i as f32) / (n as f32);
        let cx = (x0 as f32 + (x1 - x0) as f32 * t).round() as i32;
        let cy = (y0 as f32 + (y1 - y0) as f32 * t).round() as i32;
        send_mouse(cx, cy, MOUSEEVENTF_MOVE);
        last_x = cx;
        last_y = cy;
        thread::sleep(Duration::from_millis(10));
    }
    thread::sleep(Duration::from_millis(22));
    send_mouse(x1, y1, MOUSEEVENTF_MOVE | MOUSEEVENTF_LEFTUP);
    thread::sleep(Duration::from_millis(45));
    true
}
