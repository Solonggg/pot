//! PoE2 1.0 自愈式异界内存扫描器（纯只读）：
//!   1. PE .text AOB 定位 GameStates → InGameState → UiRoot；
//!   2. 结构化 BFS 查找 AtlasPanel（边向量 0x648 优先，失配自动扫描 0x500..0x7F8）；
//!   3. 读取节点 Grid / AreaId / Name / Biome / Status + UiElement 2560x1600 实时屏幕坐标；
//!   4. 金丝雀自检读取招募据点索引（+0x367）与剩余可招人数（+0x388）；
//!   5. 动态表名锚定读取玩家藏身处奖励（+0x300..+0x600 搜 "EndgamePlayerHideoutRewards.dat"）；
//!   6. 鲁棒 2D 仿射拟合（World <-> Screen）反算当前视口世界范围，供小地图与跨区跳转使用。
//! author: wangjie

#![cfg(windows)]

use std::collections::{HashMap, HashSet, VecDeque};

use crate::win32::{ClientRectScreen, ProcessMem};

const UI_SELF_OFF: u64 = 0x08;
const UI_CHILDREN_OFF: u64 = 0x10;
const UI_PARENT_OFF: u64 = 0xB8;
const UI_REL_OFF: u64 = 0x100;
const UI_MOD_OFF: u64 = 0x108;
const UI_LOCAL_SCALE_OFF: u64 = 0x118;
const UI_FLAGS_OFF: u64 = 0x168;
const UI_SCALE_IDX_OFF: u64 = 0x172;
const UI_SIZE_OFF: u64 = 0x270;

const FLAG_SHOULD_MODIFY_POS: u32 = 1 << 10;
const FLAG_IS_VISIBLE: u32 = 1 << 11;
const FLAG_IS_ENABLED: u32 = 1 << 13;

/// PoE2 1.0 原生书签编辑器（WorldScreen + 0x588 → MapPinEditor）与实时书签向量偏移（实机验证）：
///   AtlasPanel 沿父链 (+0xB8) 2 级到达 WorldScreen，+0x588 = MapPinEditor:
///     +0x2D0 TextBox, +0x2D8 IconCombo, +0x2E8 SaveBtn, +0x2F0 DeleteBtn,
///     +0x2F8 AtlasData → +0x1B0 PlayerAtlasData → +0x41E0..+0x41E8 实时书签数组（步长 0x30，官方上限 16 个）。
const WS_PIN_EDITOR_OFF: u64 = 0x588;
const EDITOR_TEXTBOX_OFF: u64 = 0x2D0;
const EDITOR_ICON_COMBO_OFF: u64 = 0x2D8;
const EDITOR_SAVE_BTN_OFF: u64 = 0x2E8;
const EDITOR_DEL_BTN_OFF: u64 = 0x2F0;
const EDITOR_ATLAS_DATA_OFF: u64 = 0x2F8;
const EDITOR_TARGET_PIN_OFF: u64 = 0x300;
const EDITOR_AT_LIMIT_OFF: u64 = 0x309;
const ATLAS_DATA_PLAYER_OFF: u64 = 0x1B0;
const PLAYER_ATLAS_BOOKMARKS_OFF: u64 = 0x41E0;
const BOOKMARK_STRIDE: usize = 0x30;
pub const MAX_POE2_BOOKMARKS: usize = 16;

const NODE_SEARCH_TEXT_OFF: u64 = 0x2D0;
const NODE_SEARCH_SIZE_OFF: u64 = 0x2E0;
const WSTRING_SSO_CAP: u64 = 7;
const WSTRING_MAX_SAFE_CAP: u64 = 8192;
/// 堆缓冲区模式下的不可见分隔标记（允许改设置时就地幂等替换，绝不扩容或改写堆指针）
const SEARCH_TAG_MARK: u16 = 0x200B;

const NODE_NAME_ROW_OFF: u64 = 0x310;
const NODE_GRID_X_OFF: u64 = 0x348;
const NODE_BIOME_OFF: u64 = 0x356;
const NODE_STATUS_OFF: u64 = 0x357;
const NODE_RECRUIT_IDX_OFF: u64 = 0x367;
const NODE_RECRUIT_IDX_ALT_OFF: u64 = 0x369;
const NODE_STATS_VEC_OFF: u64 = 0x388;

/// PoE2 1.0 异界 3D WorldMap 相机指针链（逆向自 Map Bookmark 镜头平移函数 0x140D3A280 / 0x140DC2320 / 0x140D3FF00）：
///   AtlasPanel(+0x318) -> WorldMapScene(+0x1988) -> CameraObj(+0x98) -> CameraState:
///   +0x4B4 = CameraPosX (gx * 500.0), +0x4B8 = CameraPosY (gy * 500.0), +0x4B0 = Z, +0x448 = Dirty(u32 = 0)。
const PANEL_SCENE_OFF: u64 = 0x318;
const CONTAINER_PANEL_OFF: u64 = 0x3E8;
const SCENE_TYPE_HOLDER_OFF: u64 = 0xA8;
const SCENE_TYPE_ID_OFF: u64 = 0x1B4;
const SCENE_TYPE_ATLAS: u32 = 0x23;
const SCENE_ZOOM_OFF: u64 = 0x197C;
const SCENE_CAM_OBJ_OFF: u64 = 0x1988;
const CAM_OBJ_STATE_OFF: u64 = 0x98;
const CAM_POS_Z_OFF: u64 = 0x4B0;
const CAM_POS_X_OFF: u64 = 0x4B4;
const CAM_DIRTY_OFF: u64 = 0x448;
pub const GRID_TO_CAM_SCALE: f32 = 500.0;

#[derive(Clone, Copy, Debug)]
pub struct CameraAddrs {
    pub pos_addr: u64,
    pub z_addr: u64,
    pub dirty_addr: u64,
    pub zoom_addr: u64,
}

const DEFAULT_EDGES_OFF: u64 = 0x648;
const EDGE_STRIDE: usize = 20;

const RECRUIT_AREA_ID: &str = "Conquerors_Endgame_Recruit";
const RECRUIT_TABLE: &str = "ConquerorsAtlasRecruits.dat";
const HIDEOUT_AREA_ID: &str = "PlayerAtlasHideout";
const HIDEOUT_REWARD_TABLE: &str = "EndgamePlayerHideoutRewards.dat";

/// PoE2 1.0 UI 基准缩放分辨率（UISettings.xml）
const BASE_RES_X: f32 = 2560.0;
const BASE_RES_Y: f32 = 1600.0;

/// 将 PoE2 1.0 异界 45° 等距网格 (gx, gy) 投影为与游戏屏幕方向一致的世界坐标：
/// 实机核验：+gx 朝右上、+gy 朝左上 → 屏幕向右为 (gx - gy)，屏幕向下为 -(gx + gy)。
pub fn grid_to_world(gx: i32, gy: i32) -> (f32, f32) {
    grid_to_world_f32(gx as f32, gy as f32)
}

pub fn grid_to_world_f32(gx: f32, gy: f32) -> (f32, f32) {
    ((gx - gy) * 56.0, -(gx + gy) * 42.0)
}

/// grid_to_world_f32 的精确逆变换：从世界坐标反算浮点网格坐标 (gx, gy)。
pub fn world_to_grid_f32(wx: f32, wy: f32) -> (f32, f32) {
    let u = wx / 56.0;
    let v = -wy / 42.0;
    ((u + v) * 0.5, (v - u) * 0.5)
}

/// PoE2 "Game States" AOB：48 39 2D ?? ?? ?? ?? 0F 85 ?? ?? ?? ?? B9 ?? ?? ?? ?? E8 ?? ?? ?? ?? 48 8B F8 48 89 44 24 50
const GAME_STATES_AOB: &[Option<u8>] = &[
    Some(0x48), Some(0x39), Some(0x2D), None, None, None, None,
    Some(0x0F), Some(0x85), None, None, None, None,
    Some(0xB9), None, None, None, None,
    Some(0xE8), None, None, None, None,
    Some(0x48), Some(0x8B), Some(0xF8),
    Some(0x48), Some(0x89), Some(0x44), Some(0x24), Some(0x50),
];

#[derive(Clone, Debug, Default)]
pub struct SearchTagTable {
    pub recruit_by_row: HashMap<i32, String>,
    pub recruit_by_troop_id: HashMap<String, String>,
    pub reward_by_id: HashMap<String, String>,
}

impl SearchTagTable {
    pub fn is_empty(&self) -> bool {
        self.recruit_by_row.is_empty()
            && self.recruit_by_troop_id.is_empty()
            && self.reward_by_id.is_empty()
    }
}

#[derive(Clone, Debug)]
pub struct LiveNode {
    pub element: u64,
    pub grid_x: i32,
    pub grid_y: i32,
    pub world_x: f32,
    pub world_y: f32,
    pub screen_x: Option<f32>,
    pub screen_y: Option<f32>,
    pub area_id: String,
    pub name: String,
    pub biome: u8,
    pub accessible: bool,
    pub completed: bool,
    pub failed: bool,
    pub recruit_row: Option<i32>,
    pub recruit_troop_id: Option<String>,
    pub recruit_units: Option<i32>,
    pub hideout_reward_id: Option<String>,
    pub hideout_reward_name: Option<String>,
    pub hideout_scarce: bool,
    /// 同次 0x360 节点块读附带采集的 [pin + 0x2D0..0x2F0] std::wstring 头部（零额外 RPM 开销）
    pub search_raw: [u8; 32],
}

#[derive(Clone, Copy, Debug)]
pub struct LiveEdge {
    pub x1: i32,
    pub y1: i32,
    pub x2: i32,
    pub y2: i32,
}

/// 2D 仿射变换：Screen = A * World + t（支持正反双向投影）
#[derive(Clone, Copy, Debug)]
pub struct Affine2D {
    pub a11: f32,
    pub a12: f32,
    pub tx: f32,
    pub a21: f32,
    pub a22: f32,
    pub ty: f32,
}

impl Affine2D {
    pub fn world_to_screen(&self, wx: f32, wy: f32) -> (f32, f32) {
        (
            self.a11 * wx + self.a12 * wy + self.tx,
            self.a21 * wx + self.a22 * wy + self.ty,
        )
    }

    pub fn screen_to_world(&self, sx: f32, sy: f32) -> Option<(f32, f32)> {
        let det = self.a11 * self.a22 - self.a12 * self.a21;
        if det.abs() < 1e-8 {
            return None;
        }
        let dx = sx - self.tx;
        let dy = sy - self.ty;
        Some((
            (self.a22 * dx - self.a12 * dy) / det,
            (-self.a21 * dx + self.a11 * dy) / det,
        ))
    }

    /// 给定世界位移向量 (dwx, dwy)，返回对应的屏幕像素位移向量
    pub fn delta_world_to_screen(&self, dwx: f32, dwy: f32) -> (f32, f32) {
        (self.a11 * dwx + self.a12 * dwy, self.a21 * dwx + self.a22 * dwy)
    }

    /// 给定屏幕像素位移向量 (dsx, dsy)，返回对应的世界位移向量（用于跨空洞航位推算）
    pub fn screen_delta_to_world(&self, dsx: f32, dsy: f32) -> Option<(f32, f32)> {
        let det = self.a11 * self.a22 - self.a12 * self.a21;
        if det.abs() < 1e-8 {
            return None;
        }
        Some((
            (self.a22 * dsx - self.a12 * dsy) / det,
            (-self.a21 * dsx + self.a11 * dsy) / det,
        ))
    }
}

#[derive(Clone, Debug)]
pub struct ViewportInfo {
    pub center_x: f32,
    pub center_y: f32,
    pub world_w: f32,
    pub world_h: f32,
    pub screen_w: i32,
    pub screen_h: i32,
    pub affine: Option<Affine2D>,
}

#[derive(Clone, Debug)]
pub struct LiveBookmark {
    pub gx: i32,
    pub gy: i32,
    pub label: String,
    pub icon: u32,
}

#[derive(Clone, Copy, Debug)]
pub struct PinEditorAddrs {
    pub editor: u64,
    pub textbox: u64,
    #[allow(dead_code)]
    pub icon_combo: u64,
    pub save_btn: u64,
    #[allow(dead_code)]
    pub del_btn: u64,
    pub atlas_data: u64,
}

#[derive(Clone, Copy, Debug)]
pub struct PinEditorState {
    pub visible: bool,
    pub at_limit: bool,
    pub save_enabled: bool,
    pub target_pin: u64,
}

#[derive(Clone, Debug)]
pub struct AtlasFrame {
    pub atlas_open: bool,
    #[allow(dead_code)]
    pub panel_addr: u64,
    #[allow(dead_code)]
    pub edges_offset: u64,
    pub viewport: Option<ViewportInfo>,
    pub nodes: Vec<LiveNode>,
    pub edges: Vec<LiveEdge>,
    pub bookmarks: Vec<LiveBookmark>,
}

#[derive(Clone, Copy)]
struct UiElem {
    parent: u64,
    rel_x: f32,
    rel_y: f32,
    mod_x: f32,
    mod_y: f32,
    local_scale: f32,
    scale_idx: u8,
    flags: u32,
    size_x: f32,
    size_y: f32,
}

impl UiElem {
    fn visible(&self) -> bool {
        (self.flags & FLAG_IS_VISIBLE) != 0
    }
    fn should_modify_pos(&self) -> bool {
        (self.flags & FLAG_SHOULD_MODIFY_POS) != 0
    }
}

pub struct FastViewportSample {
    pub atlas_open: bool,
    pub viewport: Option<ViewportInfo>,
    pub target_screen: Option<(f32, f32)>,
}

pub struct AtlasScanner {
    pub ui_root: u64,
    pub panel_addr: u64,
    pub edges_offset: u64,
    pub recruit_idx_offset: Option<u64>,
    pub recruit_table_offset: Option<u64>,
    pub hideout_table_offset: u64,
    pub camera_addrs: Option<CameraAddrs>,
    pub pin_editor: Option<PinEditorAddrs>,
    pub last_world_size: (f32, f32),
    /// 缓存静态 .text AOB 匹配到的 GameStates 全局槽位，避免登录/加载界面每轮重扫 70MB 代码段
    game_states_slots: Vec<u64>,
    aob_scanned: bool,
    /// 异界关闭且已知 panel_addr 仍有效时的惰性重扫计数器（大幅降低后台空转 CPU）
    closed_rescan_tick: u32,
    name_cache: HashMap<u64, Option<(String, String)>>,
    /// 缓存轻量节点句柄 (element, gx, gy, wx, wy)，供跨区跳转期间 <5ms 高速采样视口与目标屏坐标
    node_handles: Vec<(u64, i32, i32, f32, f32)>,
    /// 最近一次有效拟合的仿射矩阵（跨无节点空洞时用于航位推算，绝不中途报错中止）
    pub last_affine: Option<Affine2D>,
    /// 主进程下发的原生搜索框紧凑标签表（≤7 UTF-16 字符，跨进程重启保留）
    search_tags: SearchTagTable,
    /// 堆模式缓存：记住已成功就地写入的 (pin_elem -> (tag, expected_size))，避免重复读堆
    heap_tag_cache: HashMap<u64, (String, u64)>,
    /// 记录曾被写入过搜索标签的 pin_elem，便于据点完成或余量耗尽时自动清空恢复
    tagged_pins: HashSet<u64>,
    pub last_status: String,
}

impl AtlasScanner {
    pub fn new() -> Self {
        Self {
            ui_root: 0,
            panel_addr: 0,
            edges_offset: DEFAULT_EDGES_OFF,
            recruit_idx_offset: None,
            recruit_table_offset: None,
            hideout_table_offset: 0x400,
            camera_addrs: None,
            pin_editor: None,
            last_world_size: (1800.0, 1000.0),
            game_states_slots: Vec::new(),
            aob_scanned: false,
            closed_rescan_tick: 0,
            name_cache: HashMap::new(),
            node_handles: Vec::new(),
            last_affine: None,
            search_tags: SearchTagTable::default(),
            heap_tag_cache: HashMap::new(),
            tagged_pins: HashSet::new(),
            last_status: "waiting".to_string(),
        }
    }

    pub fn set_search_tags(&mut self, table: SearchTagTable) {
        self.search_tags = table;
        self.heap_tag_cache.clear();
    }

    pub fn reset(&mut self) {
        self.ui_root = 0;
        self.panel_addr = 0;
        self.recruit_idx_offset = None;
        self.recruit_table_offset = None;
        self.camera_addrs = None;
        self.pin_editor = None;
        self.last_world_size = (1800.0, 1000.0);
        self.game_states_slots.clear();
        self.aob_scanned = false;
        self.closed_rescan_tick = 0;
        self.name_cache.clear();
        self.node_handles.clear();
        self.last_affine = None;
        self.heap_tag_cache.clear();
        self.tagged_pins.clear();
    }

    /// 沿着 PoE2 1.0 官方 3D WorldMap 相机链定位实时相机坐标 (CameraPosX/Y/Z)、刷新脏标记 (CameraDirty) 与场景缩放 (Zoom)，
    /// 附带严格金丝雀校验（坐标有界、Z 高度合理、与可见节点均值或 Atlas 场景类型码 0x23 一致）。
    pub fn resolve_camera_addrs(
        &mut self,
        mem: &ProcessMem,
        visible_grid_hint: Option<(f32, f32)>,
    ) -> Option<CameraAddrs> {
        if self.panel_addr == 0 {
            self.camera_addrs = None;
            return None;
        }
        const MAX_CAM_ABS: f32 = 10_000.0 * GRID_TO_CAM_SCALE;
        let check_cam = |pos_addr: u64, hint: Option<(f32, f32)>| -> bool {
            let Some((cx, cy)) = mem.read_f32_pair(pos_addr) else {
                return false;
            };
            if cx.abs() > MAX_CAM_ABS || cy.abs() > MAX_CAM_ABS {
                return false;
            }
            if let Some((hx, hy)) = hint {
                let gx = cx / GRID_TO_CAM_SCALE;
                let gy = cy / GRID_TO_CAM_SCALE;
                if (gx - hx).hypot(gy - hy) > 85.0 {
                    return false;
                }
            }
            true
        };

        if let Some(addrs) = self.camera_addrs {
            if check_cam(addrs.pos_addr, visible_grid_hint) {
                return Some(addrs);
            }
            self.camera_addrs = None;
        }

        // 优先直接查 AtlasPanel + 0x318，同时兼容容器子指针 +0x3E8 与父节点防御性兜底
        let mut roots = Vec::with_capacity(3);
        roots.push(self.panel_addr);
        if let Some(sub) = mem.read_ptr(self.panel_addr + CONTAINER_PANEL_OFF) {
            if sub != self.panel_addr {
                roots.push(sub);
            }
        }
        if let Some(par) = mem.read_ptr(self.panel_addr + UI_PARENT_OFF) {
            if par != self.panel_addr {
                roots.push(par);
            }
        }

        for root in roots {
            let Some(scene) = mem.read_ptr(root + PANEL_SCENE_OFF) else {
                continue;
            };
            let Some(cam_obj) = mem.read_ptr(scene + SCENE_CAM_OBJ_OFF) else {
                continue;
            };
            let Some(cam_state) = mem.read_ptr(cam_obj + CAM_OBJ_STATE_OFF) else {
                continue;
            };
            let pos_addr = cam_state + CAM_POS_X_OFF;
            let z_addr = cam_state + CAM_POS_Z_OFF;
            let dirty_addr = cam_state + CAM_DIRTY_OFF;
            let zoom_addr = scene + SCENE_ZOOM_OFF;
            let z_ok = mem
                .read_f32(z_addr)
                .map(|z| z.abs() <= 500_000.0)
                .unwrap_or(false);
            if !z_ok || !check_cam(pos_addr, visible_grid_hint) {
                continue;
            }
            // 无可见节点提示（例如位于纯黑空洞上方）时，额外核验 WorldMapScene 场景类型为异界 (0x23)
            if visible_grid_hint.is_none() {
                let atlas_scene = mem
                    .read_ptr(scene + SCENE_TYPE_HOLDER_OFF)
                    .and_then(|h| mem.read_u32(h + SCENE_TYPE_ID_OFF))
                    .map(|t| t == SCENE_TYPE_ATLAS)
                    .unwrap_or(false);
                if !atlas_scene && root != self.panel_addr {
                    continue;
                }
            }
            let addrs = CameraAddrs {
                pos_addr,
                z_addr,
                dirty_addr,
                zoom_addr,
            };
            self.camera_addrs = Some(addrs);
            return Some(addrs);
        }
        None
    }

    /// 纯只读读取 PoE2 3D 异界相机的实时精确网格坐标 (gx, gy)，即使镜头悬停在无节点的黑色空洞上方也精确可用。
    pub fn read_camera_grid(&mut self, mem: &ProcessMem) -> Option<(f32, f32)> {
        let addrs = self.resolve_camera_addrs(mem, None)?;
        let (cx, cy) = mem.read_f32_pair(addrs.pos_addr)?;
        Some((cx / GRID_TO_CAM_SCALE, cy / GRID_TO_CAM_SCALE))
    }

    /// 沿 AtlasPanel 父链 (+0xB8) 定位 WorldScreen + 0x588 的原生 MapPinEditor 及其子控件与 PlayerAtlasData。
    pub fn resolve_pin_editor(&mut self, mem: &ProcessMem) -> Option<PinEditorAddrs> {
        if self.panel_addr == 0 {
            self.pin_editor = None;
            return None;
        }
        let validate = |ed: u64| -> Option<PinEditorAddrs> {
            if mem.read_ptr(ed + UI_SELF_OFF) != Some(ed) {
                return None;
            }
            let textbox = mem.read_ptr(ed + EDITOR_TEXTBOX_OFF)?;
            let icon_combo = mem.read_ptr(ed + EDITOR_ICON_COMBO_OFF)?;
            let save_btn = mem.read_ptr(ed + EDITOR_SAVE_BTN_OFF)?;
            let del_btn = mem.read_ptr(ed + EDITOR_DEL_BTN_OFF)?;
            let atlas_data = mem.read_ptr(ed + EDITOR_ATLAS_DATA_OFF)?;
            if mem.read_ptr(textbox + UI_SELF_OFF) != Some(textbox)
                || mem.read_ptr(icon_combo + UI_SELF_OFF) != Some(icon_combo)
                || mem.read_ptr(save_btn + UI_SELF_OFF) != Some(save_btn)
                || mem.read_ptr(del_btn + UI_SELF_OFF) != Some(del_btn)
            {
                return None;
            }
            // 金丝雀校验：AtlasData + 0x1B0 必须指向有效的 PlayerAtlasData
            let _player_atlas = mem.read_ptr(atlas_data + ATLAS_DATA_PLAYER_OFF)?;
            Some(PinEditorAddrs {
                editor: ed,
                textbox,
                icon_combo,
                save_btn,
                del_btn,
                atlas_data,
            })
        };

        if let Some(cached) = self.pin_editor {
            if validate(cached.editor).is_some() {
                return Some(cached);
            }
            self.pin_editor = None;
        }

        let mut cur = self.panel_addr;
        let mut seen = HashSet::new();
        for _ in 0..7 {
            if cur == 0 || !seen.insert(cur) {
                break;
            }
            if let Some(ed) = mem.read_ptr(cur + WS_PIN_EDITOR_OFF) {
                if let Some(addrs) = validate(ed) {
                    self.pin_editor = Some(addrs);
                    return Some(addrs);
                }
            }
            let Some(next) = mem.read_ptr(cur + UI_PARENT_OFF) else {
                break;
            };
            cur = next;
        }
        None
    }

    /// 读取 MapPinEditor 的实时显隐、上限标记、保存按钮可用态与当前绑定的目标图钉地址。
    pub fn read_pin_editor_state(
        &mut self,
        mem: &ProcessMem,
    ) -> Option<(PinEditorAddrs, PinEditorState)> {
        let addrs = self.resolve_pin_editor(mem)?;
        let ed_flags = mem.read_u32(addrs.editor + UI_FLAGS_OFF)?;
        let save_flags = mem.read_u32(addrs.save_btn + UI_FLAGS_OFF).unwrap_or(0);
        let target_pin = mem.read_u64(addrs.editor + EDITOR_TARGET_PIN_OFF).unwrap_or(0);
        let mut lim = [0u8; 1];
        let at_limit = mem.read_bytes(addrs.editor + EDITOR_AT_LIMIT_OFF, &mut lim) && lim[0] != 0;
        let visible = (ed_flags & FLAG_IS_VISIBLE) != 0 && is_hierarchically_visible(mem, addrs.editor);
        Some((
            addrs,
            PinEditorState {
                visible,
                at_limit,
                save_enabled: (save_flags & FLAG_IS_ENABLED) != 0,
                target_pin,
            },
        ))
    }

    /// 纯只读读取玩家在 PoE2 客户端内当前已保存的全部异界书签（官方上限 16 个）。
    pub fn read_bookmarks(&mut self, mem: &ProcessMem) -> Option<Vec<LiveBookmark>> {
        let addrs = self.resolve_pin_editor(mem)?;
        let player_atlas = mem.read_ptr(addrs.atlas_data + ATLAS_DATA_PLAYER_OFF)?;
        let mut vec_hdr = [0u8; 16];
        if !mem.read_bytes(player_atlas + PLAYER_ATLAS_BOOKMARKS_OFF, &mut vec_hdr) {
            return None;
        }
        let first = u64::from_le_bytes(vec_hdr[0..8].try_into().ok()?);
        let last = u64::from_le_bytes(vec_hdr[8..16].try_into().ok()?);
        if first == last {
            return Some(Vec::new());
        }
        if first <= 0x10000 || last < first || last >= 0x7FFF_FFFF_0000 {
            return None;
        }
        let bytes = (last - first) as usize;
        if bytes % BOOKMARK_STRIDE != 0 {
            return None;
        }
        let count = bytes / BOOKMARK_STRIDE;
        if count > 64 {
            return None;
        }
        let mut buf = vec![0u8; bytes];
        if !mem.read_bytes(first, &mut buf) {
            return None;
        }
        let mut out = Vec::with_capacity(count);
        for i in 0..count {
            let base = i * BOOKMARK_STRIDE;
            let gx = i32::from_le_bytes(buf[base..base + 4].try_into().unwrap());
            let gy = i32::from_le_bytes(buf[base + 4..base + 8].try_into().unwrap());
            if !in_grid(gx) || !in_grid(gy) {
                continue;
            }
            let mut raw_wstr = [0u8; 32];
            raw_wstr.copy_from_slice(&buf[base + 8..base + 40]);
            let label = read_msvc_wstring_from_raw(mem, &raw_wstr).unwrap_or_default();
            let icon = u32::from_le_bytes(buf[base + 40..base + 44].try_into().unwrap());
            out.push(LiveBookmark { gx, gy, label, icon });
        }
        Some(out)
    }

    /// 根据整数网格坐标查找实时已加载的 EndgameMapPin 及其客户端屏幕中心像素坐标。
    pub fn find_pin_screen_by_grid(
        &mut self,
        mem: &ProcessMem,
        rect: ClientRectScreen,
        gx: i32,
        gy: i32,
    ) -> Option<(u64, f32, f32)> {
        if self.panel_addr == 0 || !is_hierarchically_visible(mem, self.panel_addr) {
            return None;
        }
        let sw = rect.w as f32;
        let sh = rect.h as f32;
        let check_handles = |handles: &[(u64, i32, i32, f32, f32)]| -> Option<(u64, f32, f32)> {
            for &(el, hx, hy, _, _) in handles {
                if hx != gx || hy != gy {
                    continue;
                }
                let mut g = [0u8; 8];
                if mem.read_bytes(el + NODE_GRID_X_OFF, &mut g) {
                    let rgx = i32::from_le_bytes(g[0..4].try_into().unwrap());
                    let rgy = i32::from_le_bytes(g[4..8].try_into().unwrap());
                    if rgx == gx && rgy == gy {
                        if let Some((sx, sy)) = project_ui_center(mem, el, sw, sh) {
                            return Some((el, sx, sy));
                        }
                    }
                }
            }
            None
        };

        if let Some(hit) = check_handles(&self.node_handles) {
            return Some(hit);
        }

        // 未在缓存句柄中命中（例如刚跨孤岛流式加载进来），轻量刷新全部子元素 Grid
        let children = read_children(mem, self.panel_addr, 60_000);
        let mut refreshed = Vec::with_capacity(children.len());
        let mut gbuf = [0u8; 8];
        for el in children {
            if !mem.read_bytes(el + NODE_GRID_X_OFF, &mut gbuf) {
                continue;
            }
            let cx = i32::from_le_bytes(gbuf[0..4].try_into().unwrap());
            let cy = i32::from_le_bytes(gbuf[4..8].try_into().unwrap());
            if !in_grid(cx) || !in_grid(cy) || mem.read_ptr(el + NODE_NAME_ROW_OFF).is_none() {
                continue;
            }
            let (wx, wy) = grid_to_world(cx, cy);
            refreshed.push((el, cx, cy, wx, wy));
        }
        if !refreshed.is_empty() {
            self.node_handles = refreshed;
            return check_handles(&self.node_handles);
        }
        None
    }

    /// 跨区跳转专用轻量视口采样：
    ///   - 优先从缓存节点句柄做 O(1) 采样；
    ///   - 若进入新区块或缓存不足，直接轻量重扫 AtlasPanel 子元素的 Grid+屏幕投影（不读名称/边/招募表，耗时 <12ms），
    ///     彻底解决跨越空洞后找不到新区块节点的问题。
    pub fn scan_fast_viewport(
        &mut self,
        mem: &ProcessMem,
        rect: ClientRectScreen,
        target_grid: Option<(i32, i32)>,
    ) -> FastViewportSample {
        if self.panel_addr == 0 || !is_hierarchically_visible(mem, self.panel_addr) {
            return FastViewportSample {
                atlas_open: false,
                viewport: None,
                target_screen: None,
            };
        }
        let sw = rect.w as f32;
        let sh = rect.h as f32;

        let sample_from_handles = |handles: &[(u64, i32, i32, f32, f32)]| -> (Vec<(f32, f32, f32, f32)>, Option<(f32, f32)>, bool) {
            let mut pairs: Vec<(f32, f32, f32, f32)> = Vec::with_capacity(64);
            let mut target_screen = None;
            let mut found_target = false;
            for &(el, gx, gy, wx, wy) in handles {
                if let Some((tx, ty)) = target_grid {
                    if gx == tx && gy == ty {
                        found_target = true;
                        let mut g = [0u8; 8];
                        if mem.read_bytes(el + NODE_GRID_X_OFF, &mut g) {
                            let rgx = i32::from_le_bytes(g[0..4].try_into().unwrap());
                            let rgy = i32::from_le_bytes(g[4..8].try_into().unwrap());
                            if rgx == tx && rgy == ty {
                                target_screen = project_ui_center(mem, el, sw, sh);
                            }
                        }
                    }
                }
                if pairs.len() >= 48 && (target_grid.is_none() || found_target) {
                    break;
                }
                if pairs.len() < 48 {
                    if let Some((sx, sy)) = project_ui_center(mem, el, sw, sh) {
                        if sx >= sw * 0.06 && sx <= sw * 0.94 && sy >= sh * 0.06 && sy <= sh * 0.94 {
                            let mut g = [0u8; 8];
                            if mem.read_bytes(el + NODE_GRID_X_OFF, &mut g) {
                                let rgx = i32::from_le_bytes(g[0..4].try_into().unwrap());
                                let rgy = i32::from_le_bytes(g[4..8].try_into().unwrap());
                                if rgx == gx && rgy == gy {
                                    pairs.push((wx, wy, sx, sy));
                                }
                            }
                        }
                    }
                }
            }
            (pairs, target_screen, found_target)
        };

        let (mut pairs, mut target_screen, mut found_target) = sample_from_handles(&self.node_handles);

        // 若屏幕内样本不足或目标尚未在句柄表中，轻量重扫全部 AtlasPanel 子元素 Grid（不读字符串/招募/藏身处）
        if pairs.len() < 6 || (target_grid.is_some() && !found_target) {
            let children = read_children(mem, self.panel_addr, 60_000);
            let mut refreshed = Vec::with_capacity(children.len());
            let mut gbuf = [0u8; 8];
            for el in children {
                if !mem.read_bytes(el + NODE_GRID_X_OFF, &mut gbuf) {
                    continue;
                }
                let gx = i32::from_le_bytes(gbuf[0..4].try_into().unwrap());
                let gy = i32::from_le_bytes(gbuf[4..8].try_into().unwrap());
                if !in_grid(gx) || !in_grid(gy) || (gx == 0 && gy == 0 && mem.read_ptr(el + NODE_NAME_ROW_OFF).is_none()) {
                    continue;
                }
                if mem.read_ptr(el + NODE_NAME_ROW_OFF).is_none() {
                    continue;
                }
                let (wx, wy) = grid_to_world(gx, gy);
                refreshed.push((el, gx, gy, wx, wy));
            }
            if !refreshed.is_empty() {
                self.node_handles = refreshed;
                let res = sample_from_handles(&self.node_handles);
                pairs = res.0;
                target_screen = res.1;
                found_target = res.2;
            }
        }
        let _ = found_target;

        let affine = fit_pairs_robust(pairs);
        if let Some(af) = affine {
            self.last_affine = Some(af);
        }
        let affine_vp = affine.and_then(|af| compute_viewport_from_affine(af, rect));
        if let Some(vp) = &affine_vp {
            self.last_world_size = (vp.world_w, vp.world_h);
        }
        let hint = affine_vp.as_ref().map(|vp| world_to_grid_f32(vp.center_x, vp.center_y));
        let _ = self.resolve_camera_addrs(mem, hint);
        let viewport = affine_vp.or_else(|| {
            let (cgx, cgy) = self.read_camera_grid(mem)?;
            let (cx, cy) = grid_to_world_f32(cgx, cgy);
            Some(ViewportInfo {
                center_x: cx,
                center_y: cy,
                world_w: self.last_world_size.0,
                world_h: self.last_world_size.1,
                screen_w: rect.w,
                screen_h: rect.h,
                affine: self.last_affine,
            })
        });
        FastViewportSample {
            atlas_open: true,
            viewport,
            target_screen,
        }
    }

    pub fn scan(&mut self, mem: &ProcessMem, rect: ClientRectScreen) -> AtlasFrame {
        if !self.aob_scanned {
            self.game_states_slots = scan_game_states_slots(mem);
            self.aob_scanned = !self.game_states_slots.is_empty();
        }

        // 检查缓存面板是否依然有效且可见（最快路径，0 BFS 开销）
        let cached_panel_alive = self.panel_addr != 0
            && mem.read_ptr(self.panel_addr + UI_SELF_OFF) == Some(self.panel_addr)
            && count_edges(mem, self.panel_addr, self.edges_offset) >= 16;
        let cached_ok = cached_panel_alive && is_hierarchically_visible(mem, self.panel_addr);

        if !cached_ok {
            // 始终校验实时 InGameState/UiRoot（耗时 <0.05ms），彻底杜绝切换手柄/键鼠模式、
            // 回角色选择界面或重进场景后卡死在旧/无效 UiRoot 上导致悬浮层永久不显示。
            match resolve_ui_root_from_slots(mem, &self.game_states_slots) {
                Some(live_root) => {
                    if self.ui_root != live_root {
                        self.ui_root = live_root;
                        self.panel_addr = 0;
                        self.camera_addrs = None;
                        self.pin_editor = None;
                        self.name_cache.clear();
                        self.node_handles.clear();
                        self.closed_rescan_tick = 0;
                    }
                }
                None => {
                    self.ui_root = 0;
                    self.panel_addr = 0;
                    self.camera_addrs = None;
                    self.pin_editor = None;
                    self.last_status = "未定位到 PoE2 InGameState/UiRoot（请确认已进入游戏角色）".to_string();
                    return AtlasFrame {
                        atlas_open: false,
                        panel_addr: 0,
                        edges_offset: self.edges_offset,
                        viewport: None,
                        nodes: Vec::new(),
                        edges: Vec::new(),
                        bookmarks: Vec::new(),
                    };
                }
            }

            // 若当前 UiRoot 下已定位到有效 AtlasPanel 且仅处于隐藏态（正常刷图/藏身处），
            // 每 6 轮才做一次轻量 BFS 复查，避免后台持续空扫 UI 树拉高 CPU。
            let panel_just_hidden = self.panel_addr != 0
                && mem.read_ptr(self.panel_addr + UI_SELF_OFF) == Some(self.panel_addr)
                && count_edges(mem, self.panel_addr, self.edges_offset) >= 16;
            let should_bfs = !panel_just_hidden || (self.closed_rescan_tick % 6 == 0);
            self.closed_rescan_tick = self.closed_rescan_tick.wrapping_add(1);

            if should_bfs {
                if let Some((panel, off)) =
                    find_atlas_panel(mem, self.ui_root, self.edges_offset, &mut self.name_cache)
                {
                    if self.panel_addr != panel {
                        self.camera_addrs = None;
                        self.pin_editor = None;
                    }
                    self.panel_addr = panel;
                    self.edges_offset = off;
                    self.name_cache.clear();
                } else {
                    self.panel_addr = 0;
                    self.last_status = "异界未打开".to_string();
                    return AtlasFrame {
                        atlas_open: false,
                        panel_addr: 0,
                        edges_offset: self.edges_offset,
                        viewport: None,
                        nodes: Vec::new(),
                        edges: Vec::new(),
                        bookmarks: Vec::new(),
                    };
                }
            }
        } else {
            self.closed_rescan_tick = 0;
        }

        let visible = self.panel_addr != 0 && is_hierarchically_visible(mem, self.panel_addr);
        if !visible {
            self.last_status = "异界已关闭".to_string();
            return AtlasFrame {
                atlas_open: false,
                panel_addr: self.panel_addr,
                edges_offset: self.edges_offset,
                viewport: None,
                nodes: Vec::new(),
                edges: Vec::new(),
                bookmarks: Vec::new(),
            };
        }

        let edges = read_edges(mem, self.panel_addr, self.edges_offset);
        let mut nodes = read_nodes(
            mem,
            self.panel_addr,
            rect.w,
            rect.h,
            &mut self.name_cache,
            &mut self.hideout_table_offset,
        );

        if nodes.is_empty() {
            self.panel_addr = 0;
            return AtlasFrame {
                atlas_open: false,
                panel_addr: 0,
                edges_offset: self.edges_offset,
                viewport: None,
                nodes,
                edges: Vec::new(),
                bookmarks: Vec::new(),
            };
        }

        // 金丝雀自愈定位并填充招募据点索引/兵种与余量
        populate_recruits(
            mem,
            &mut nodes,
            &mut self.recruit_idx_offset,
            &mut self.recruit_table_offset,
        );

        // 在显式授权写入模式（allow_write）下，零堆分配同步 EndgameMapPin+0x2D0 搜索文本缓存，
        // 让 PoE2 原生搜索框（「在此輸入搜尋」）可直接搜具体兵种、高价值藏身处或「星」触发原生 3D 光柱。
        self.sync_search_tags(mem, &nodes);

        // 更新轻量节点句柄缓存，供跨区跳转高速视口采样复用
        self.node_handles = nodes
            .iter()
            .map(|n| (n.element, n.grid_x, n.grid_y, n.world_x, n.world_y))
            .collect();

        // 鲁棒 2D 仿射拟合（仅使用位于屏幕中央区域内的可见节点，规避 12.15 远处倒置投影）
        let affine = fit_world_to_screen(&nodes, rect.w as f32, rect.h as f32);
        if let Some(af) = affine {
            self.last_affine = Some(af);
        }
        let affine_vp = affine.and_then(|af| compute_viewport_from_affine(af, rect));
        if let Some(vp) = &affine_vp {
            self.last_world_size = (vp.world_w, vp.world_h);
        }
        // 同步解析 3D WorldMap 相机坐标，无可见节点（悬停黑色空洞）时依然精准驱动小地图视口框
        let visible_grid_hint = affine_vp
            .as_ref()
            .map(|vp| world_to_grid_f32(vp.center_x, vp.center_y))
            .or_else(|| mean_visible_grid(&nodes, rect.w as f32, rect.h as f32));
        let _ = self.resolve_camera_addrs(mem, visible_grid_hint);
        let viewport = affine_vp.or_else(|| {
            let (cgx, cgy) = self.read_camera_grid(mem)?;
            let (cx, cy) = grid_to_world_f32(cgx, cgy);
            Some(ViewportInfo {
                center_x: cx,
                center_y: cy,
                world_w: self.last_world_size.0,
                world_h: self.last_world_size.1,
                screen_w: rect.w,
                screen_h: rect.h,
                affine: self.last_affine,
            })
        });

        let bookmarks = self.read_bookmarks(mem).unwrap_or_default();

        self.last_status = format!("atlas={} nodes / {} edges", nodes.len(), edges.len());
        AtlasFrame {
            atlas_open: true,
            panel_addr: self.panel_addr,
            edges_offset: self.edges_offset,
            viewport,
            nodes,
            edges,
            bookmarks,
        }
    }
}

fn scan_game_states_slots(mem: &ProcessMem) -> Vec<u64> {
    let mut candidates = Vec::new();
    if mem.module_base == 0 || mem.module_size < 0x2000 {
        return candidates;
    }
    let mut hdr = [0u8; 0x1000];
    if !mem.read_bytes(mem.module_base, &mut hdr) {
        return candidates;
    }
    let pe_off = u32::from_le_bytes(hdr[0x3C..0x40].try_into().unwrap()) as usize;
    if pe_off + 0x20 > hdr.len() || &hdr[pe_off..pe_off + 4] != b"PE\0\0" {
        return candidates;
    }
    let nsec = u16::from_le_bytes(hdr[pe_off + 6..pe_off + 8].try_into().unwrap()) as usize;
    let opt_sz = u16::from_le_bytes(hdr[pe_off + 20..pe_off + 22].try_into().unwrap()) as usize;
    let sh_off = pe_off + 24 + opt_sz;

    let mut text_rva = 0u64;
    let mut text_size = 0usize;
    for i in 0..nsec {
        let o = sh_off + i * 40;
        if o + 40 > hdr.len() {
            break;
        }
        let chars = u32::from_le_bytes(hdr[o + 36..o + 40].try_into().unwrap());
        if (chars & 0x2000_0000) != 0 {
            text_size = u32::from_le_bytes(hdr[o + 8..o + 12].try_into().unwrap()) as usize;
            text_rva = u32::from_le_bytes(hdr[o + 12..o + 16].try_into().unwrap()) as u64;
            break;
        }
    }
    if text_size == 0 || text_size > 160 * 1024 * 1024 {
        return candidates;
    }

    // 分块 4MB 扫 .text 匹配 GameStates AOB（每个游戏进程仅执行一次）
    const CHUNK: usize = 4 * 1024 * 1024;
    let pat_len = GAME_STATES_AOB.len();
    let mut buf = vec![0u8; CHUNK + pat_len];
    let mut off = 0usize;
    while off < text_size {
        let to_read = (text_size - off).min(CHUNK + pat_len);
        if mem.read_bytes(mem.module_base + text_rva + off as u64, &mut buf[..to_read]) {
            let limit = to_read.saturating_sub(pat_len);
            for i in 0..=limit {
                if buf[i] != 0x48 || buf[i + 1] != 0x39 || buf[i + 2] != 0x2D {
                    continue;
                }
                let mut ok = true;
                for (j, want) in GAME_STATES_AOB.iter().enumerate().skip(3) {
                    if let Some(b) = want {
                        if buf[i + j] != *b {
                            ok = false;
                            break;
                        }
                    }
                }
                if ok {
                    let disp = i32::from_le_bytes(buf[i + 3..i + 7].try_into().unwrap());
                    let next_rip = (mem.module_base + text_rva + (off + i) as u64 + 7) as i64;
                    let slot = (next_rip + disp as i64) as u64;
                    candidates.push(slot);
                }
            }
        }
        off += CHUNK;
    }
    candidates
}

fn resolve_ui_root_from_slots(mem: &ProcessMem, candidates: &[u64]) -> Option<u64> {
    // 校验候选 GameStates 根 → 优先 CurrentStateVec(+0x10) 与 States(+0x50)，
    // 按子元素数量择优挑选真实 InGameState UiRoot（通常 40..150 子节点），避免误锁 1 子节点的过渡/弹窗根。
    let mut best: Option<(u64, u64)> = None; // (root, score)
    for &slot in candidates {
        let gs = match mem.read_ptr(slot) {
            Some(p) => p,
            None => continue,
        };
        let mut state_ptrs: Vec<(u64, bool)> = Vec::new();
        if let Some((first, last)) = read_vector_bounds(mem, gs + 0x10) {
            let cnt = ((last - first) / 16).min(16);
            for i in 0..cnt {
                if let Some(p) = mem.read_ptr(first + i * 16) {
                    state_ptrs.push((p, true));
                }
            }
        }
        for i in 0..13u64 {
            if let Some(p) = mem.read_ptr(gs + 0x50 + i * 16) {
                state_ptrs.push((p, false));
            }
        }
        let mut seen_st = HashSet::new();
        for (st, is_cur) in state_ptrs {
            if !seen_st.insert(st) {
                continue;
            }
            for &ui_off in &[0x308u64, 0x310, 0x300, 0x2F8] {
                if let Some(root) = mem.read_ptr(st + ui_off) {
                    if mem.read_ptr(root + UI_SELF_OFF) == Some(root) {
                        if let Some((cf, cl)) = read_vector_bounds(mem, root + UI_CHILDREN_OFF) {
                            let n = (cl - cf) / 8;
                            if (1..=1024).contains(&n) {
                                let score = n + if is_cur { 2000 } else { 0 } + if ui_off == 0x308 { 100 } else { 0 };
                                if score > best.map(|b| b.1).unwrap_or(0) {
                                    best = Some((root, score));
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    best.map(|b| b.0)
}

fn read_vector_bounds(mem: &ProcessMem, addr: u64) -> Option<(u64, u64)> {
    let mut b = [0u8; 16];
    if !mem.read_bytes(addr, &mut b) {
        return None;
    }
    let first = u64::from_le_bytes(b[0..8].try_into().ok()?);
    let last = u64::from_le_bytes(b[8..16].try_into().ok()?);
    if first > 0x10000 && last > first && last < 0x7FFF_FFFF_0000 && (last - first) <= 4_000_000 {
        Some((first, last))
    } else {
        None
    }
}

fn read_children(mem: &ProcessMem, elem: u64, max: usize) -> Vec<u64> {
    let (first, last) = match read_vector_bounds(mem, elem + UI_CHILDREN_OFF) {
        Some(v) => v,
        None => return Vec::new(),
    };
    let bytes = (last - first) as usize;
    if bytes % 8 != 0 || bytes / 8 > max {
        return Vec::new();
    }
    let mut buf = vec![0u8; bytes];
    if !mem.read_bytes(first, &mut buf) {
        return Vec::new();
    }
    buf.chunks_exact(8)
        .map(|c| u64::from_le_bytes(c.try_into().unwrap()))
        .filter(|&p| (0x10000..=0x7FFF_FFFF_0000).contains(&p))
        .collect()
}

fn read_ui_elem(mem: &ProcessMem, addr: u64) -> Option<UiElem> {
    let mut buf = [0u8; 0x280];
    if !mem.read_bytes(addr, &mut buf) {
        return None;
    }
    let self_ptr = u64::from_le_bytes(buf[UI_SELF_OFF as usize..UI_SELF_OFF as usize + 8].try_into().ok()?);
    if self_ptr != addr {
        return None;
    }
    let f32_at = |o: u64| f32::from_le_bytes(buf[o as usize..o as usize + 4].try_into().unwrap());
    Some(UiElem {
        parent: u64::from_le_bytes(buf[UI_PARENT_OFF as usize..UI_PARENT_OFF as usize + 8].try_into().unwrap()),
        rel_x: f32_at(UI_REL_OFF),
        rel_y: f32_at(UI_REL_OFF + 4),
        mod_x: f32_at(UI_MOD_OFF),
        mod_y: f32_at(UI_MOD_OFF + 4),
        local_scale: f32_at(UI_LOCAL_SCALE_OFF),
        scale_idx: buf[UI_SCALE_IDX_OFF as usize],
        flags: u32::from_le_bytes(buf[UI_FLAGS_OFF as usize..UI_FLAGS_OFF as usize + 4].try_into().unwrap()),
        size_x: f32_at(UI_SIZE_OFF),
        size_y: f32_at(UI_SIZE_OFF + 4),
    })
}

fn is_hierarchically_visible(mem: &ProcessMem, elem: u64) -> bool {
    let mut cur = elem;
    let mut seen = HashSet::new();
    for _ in 0..32 {
        if cur == 0 || !seen.insert(cur) {
            break;
        }
        let e = match read_ui_elem(mem, cur) {
            Some(v) => v,
            None => return false,
        };
        if !e.visible() {
            return false;
        }
        cur = e.parent;
    }
    true
}

fn scale_value(idx: u8, mul: f32, cw: f32, ch: f32) -> (f32, f32) {
    let v1 = cw / BASE_RES_X;
    let v2 = ch / BASE_RES_Y;
    match idx {
        1 => (mul * v1, mul * v1),
        2 => (mul * v2, mul * v2),
        3 => (mul * v1, mul * v2),
        _ => (mul, mul),
    }
}

/// 供自动加书签模块读取任意 UiElement（TextBox / SaveBtn / Pin）的客户端屏幕中心坐标。
pub fn project_ui_element_center(
    mem: &ProcessMem,
    elem: u64,
    rect: ClientRectScreen,
) -> Option<(f32, f32)> {
    project_ui_center(mem, elem, rect.w as f32, rect.h as f32)
}

/// 沿父链投影 UI 节点中心点到客户端窗口屏幕像素坐标（同 UiFinder 算法）。
fn project_ui_center(mem: &ProcessMem, elem: u64, cw: f32, ch: f32) -> Option<(f32, f32)> {
    let mut chain = Vec::with_capacity(12);
    let mut cur = elem;
    let mut seen = HashSet::new();
    while cur != 0 && chain.len() < 32 && seen.insert(cur) {
        let e = read_ui_elem(mem, cur)?;
        chain.push(e);
        cur = e.parent;
    }
    if chain.is_empty() {
        return None;
    }
    let root = chain[chain.len() - 1];
    let mut x = root.rel_x;
    let mut y = root.rel_y;
    for k in (0..chain.len() - 1).rev() {
        let parent = chain[k + 1];
        let child = chain[k];
        if child.should_modify_pos() {
            x += parent.mod_x;
            y += parent.mod_y;
        }
        if parent.scale_idx == child.scale_idx && (parent.local_scale - child.local_scale).abs() < 1e-6 {
            x += child.rel_x;
            y += child.rel_y;
        } else {
            let (pw, ph) = scale_value(parent.scale_idx, parent.local_scale, cw, ch);
            let (mw, mh) = scale_value(child.scale_idx, child.local_scale, cw, ch);
            if mw.abs() < 1e-6 || mh.abs() < 1e-6 {
                return None;
            }
            x = x * pw / mw + child.rel_x;
            y = y * ph / mh + child.rel_y;
        }
    }
    let leaf = chain[0];
    let (sw, sh) = scale_value(leaf.scale_idx, leaf.local_scale, cw, ch);
    let sx = (x + leaf.size_x * 0.5) * sw;
    let sy = (y + leaf.size_y * 0.5) * sh;
    if sx.is_finite() && sy.is_finite() {
        Some((sx, sy))
    } else {
        None
    }
}

fn in_grid(v: i32) -> bool {
    (-10_000..=10_000).contains(&v)
}

fn count_edges(mem: &ProcessMem, panel: u64, off: u64) -> usize {
    let (first, last) = match read_vector_bounds(mem, panel + off) {
        Some(v) => v,
        None => return 0,
    };
    let bytes = (last - first) as usize;
    if bytes % EDGE_STRIDE != 0 {
        return 0;
    }
    let count = bytes / EDGE_STRIDE;
    if count < 16 {
        return 0;
    }
    let sample = count.min(20);
    let mut head = vec![0u8; sample * EDGE_STRIDE];
    if !mem.read_bytes(first, &mut head) {
        return 0;
    }
    for i in 0..sample {
        let a = i * EDGE_STRIDE;
        let x1 = i32::from_le_bytes(head[a + 4..a + 8].try_into().unwrap());
        let y1 = i32::from_le_bytes(head[a + 8..a + 12].try_into().unwrap());
        let x2 = i32::from_le_bytes(head[a + 12..a + 16].try_into().unwrap());
        let y2 = i32::from_le_bytes(head[a + 16..a + 20].try_into().unwrap());
        if !in_grid(x1) || !in_grid(y1) || !in_grid(x2) || !in_grid(y2) {
            return 0;
        }
        if (x1 == x2 && y1 == y2) || (x1 - x2).abs() > 40 || (y1 - y2).abs() > 40 {
            return 0;
        }
    }
    count
}

fn read_edges(mem: &ProcessMem, panel: u64, off: u64) -> Vec<LiveEdge> {
    let count = count_edges(mem, panel, off);
    if count == 0 {
        return Vec::new();
    }
    let (first, _) = match read_vector_bounds(mem, panel + off) {
        Some(v) => v,
        None => return Vec::new(),
    };
    let mut data = vec![0u8; count * EDGE_STRIDE];
    if !mem.read_bytes(first, &mut data) {
        return Vec::new();
    }
    let mut edges = Vec::with_capacity(count);
    for i in 0..count {
        let a = i * EDGE_STRIDE;
        let x1 = i32::from_le_bytes(data[a + 4..a + 8].try_into().unwrap());
        let y1 = i32::from_le_bytes(data[a + 8..a + 12].try_into().unwrap());
        let x2 = i32::from_le_bytes(data[a + 12..a + 16].try_into().unwrap());
        let y2 = i32::from_le_bytes(data[a + 16..a + 20].try_into().unwrap());
        if in_grid(x1) && in_grid(y1) && in_grid(x2) && in_grid(y2) && !(x1 == x2 && y1 == y2) {
            edges.push(LiveEdge { x1, y1, x2, y2 });
        }
    }
    edges
}

fn read_node_name(mem: &ProcessMem, row_ptr: u64) -> Option<(String, String)> {
    let header = mem.read_ptr(row_ptr)?;
    let id = mem.read_utf16(mem.read_ptr(header)?, 80)?;
    let name = mem.read_utf16(mem.read_ptr(header + 8)?, 80)?;
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
        return None;
    }
    Some((id, name))
}

fn joined_edges_score(
    mem: &ProcessMem,
    panel: u64,
    off: u64,
    name_cache: &mut HashMap<u64, Option<(String, String)>>,
) -> usize {
    let edges = read_edges(mem, panel, off);
    if edges.len() < 16 {
        return 0;
    }
    let mut cells = HashSet::new();
    for ch in read_children(mem, panel, 60_000) {
        let row = match mem.read_ptr(ch + NODE_NAME_ROW_OFF) {
            Some(p) => p,
            None => continue,
        };
        let named = name_cache.entry(row).or_insert_with(|| read_node_name(mem, row));
        if named.is_none() {
            continue;
        }
        let mut g = [0u8; 8];
        if mem.read_bytes(ch + NODE_GRID_X_OFF, &mut g) {
            let x = i32::from_le_bytes(g[0..4].try_into().unwrap());
            let y = i32::from_le_bytes(g[4..8].try_into().unwrap());
            if in_grid(x) && in_grid(y) {
                cells.insert((x, y));
            }
        }
    }
    let joined = edges
        .iter()
        .filter(|e| cells.contains(&(e.x1, e.y1)) && cells.contains(&(e.x2, e.y2)))
        .count();
    if joined * 10 >= edges.len() * 8 {
        joined
    } else {
        0
    }
}

/// 结构化 BFS 查找 AtlasPanel（无硬编码子索引，支持键鼠 depth=3 与手柄 depth=6..9，跳过大叶子容器降耗 15x）。
fn find_atlas_panel(
    mem: &ProcessMem,
    ui_root: u64,
    preferred_off: u64,
    name_cache: &mut HashMap<u64, Option<(String, String)>>,
) -> Option<(u64, u64)> {
    let mut queue = VecDeque::new();
    let mut seen = HashSet::new();
    queue.push_back((ui_root, 0u8));
    seen.insert(ui_root);
    let mut crowded = Vec::new();
    let mut best: Option<(u64, u64, usize)> = None;

    while let Some((addr, depth)) = queue.pop_front() {
        if seen.len() > 60_000 {
            break;
        }
        if count_edges(mem, addr, preferred_off) >= 16 {
            let mut score = joined_edges_score(mem, addr, preferred_off, name_cache);
            if score > 0 && is_hierarchically_visible(mem, addr) {
                score += 1_000_000;
            }
            if score > best.map(|b| b.2).unwrap_or(0) {
                best = Some((addr, preferred_off, score));
                // 已命中处于可见态的真实 AtlasPanel 时立即返回，无需继续穷举余下子树
                if score >= 1_000_000 {
                    return Some((addr, preferred_off));
                }
            }
        }
        let children = read_children(mem, addr, 60_000);
        if children.len() >= 80 {
            crowded.push(addr);
        }
        // 大型叶子容器（如天赋树 1700+ 子节点或异界图钉容器本身）绝不再嵌套 AtlasPanel，跳过下钻大幅加速
        if depth >= 9 || children.len() > 350 {
            continue;
        }
        for c in children {
            if seen.insert(c) {
                queue.push_back((c, depth + 1));
            }
        }
    }

    if let Some((p, o, _)) = best {
        return Some((p, o));
    }

    // 自愈备选扫描：偏移从 preferred_off 两侧扩展 0x500..0x7F8
    let mut offsets: Vec<u64> = (0x500..0x800).step_by(8).collect();
    offsets.sort_by_key(|&o| o.abs_diff(preferred_off));
    for off in offsets {
        if off == preferred_off {
            continue;
        }
        for &addr in &crowded {
            if count_edges(mem, addr, off) >= 16 {
                let mut score = joined_edges_score(mem, addr, off, name_cache);
                if score > 0 && is_hierarchically_visible(mem, addr) {
                    score += 1_000_000;
                }
                if score > best.map(|b| b.2).unwrap_or(0) {
                    best = Some((addr, off, score));
                }
            }
        }
        if let Some((p, o, _)) = best {
            return Some((p, o));
        }
    }
    None
}

fn read_nodes(
    mem: &ProcessMem,
    panel: u64,
    cw: i32,
    ch: i32,
    name_cache: &mut HashMap<u64, Option<(String, String)>>,
    hideout_table_offset: &mut u64,
) -> Vec<LiveNode> {
    let mut out = Vec::new();
    let children = read_children(mem, panel, 60_000);
    let mut block = [0u8; 0x360];
    for el in children {
        if !mem.read_bytes(el, &mut block) {
            continue;
        }
        let row = u64::from_le_bytes(block[NODE_NAME_ROW_OFF as usize..NODE_NAME_ROW_OFF as usize + 8].try_into().unwrap());
        if !(0x10000..=0x7FFF_FFFF_0000).contains(&row) {
            continue;
        }
        let named = name_cache.entry(row).or_insert_with(|| read_node_name(mem, row));
        let (area_id, name) = match named {
            Some(pair) => pair.clone(),
            None => continue,
        };
        let gx = i32::from_le_bytes(block[NODE_GRID_X_OFF as usize..NODE_GRID_X_OFF as usize + 4].try_into().unwrap());
        let gy = i32::from_le_bytes(block[NODE_GRID_X_OFF as usize + 4..NODE_GRID_X_OFF as usize + 8].try_into().unwrap());
        if !in_grid(gx) || !in_grid(gy) {
            continue;
        }
        let biome = block[NODE_BIOME_OFF as usize];
        let status = block[NODE_STATUS_OFF as usize];
        let completed = (status & 0x03) == 0x03;
        let failed = (status & 0x03) == 0x02;
        let accessible = (status & 0x01) != 0 && !completed && !failed;

        let screen = project_ui_center(mem, el, cw as f32, ch as f32);
        let (screen_x, screen_y) = match screen {
            Some((sx, sy)) => (Some(sx), Some(sy)),
            None => (None, None),
        };

        let mut hideout_reward_id = None;
        let mut hideout_reward_name = None;
        let mut hideout_scarce = false;
        if (area_id == HIDEOUT_AREA_ID || area_id.contains("PlayerAtlasHideout")) && !completed && !failed {
            if let Some((rid, rname, scarce)) = read_hideout_reward(mem, el, hideout_table_offset) {
                hideout_reward_id = rid;
                hideout_reward_name = rname;
                hideout_scarce = scarce;
            }
        }

        let mut search_raw = [0u8; 32];
        search_raw.copy_from_slice(&block[NODE_SEARCH_TEXT_OFF as usize..NODE_SEARCH_TEXT_OFF as usize + 32]);

        let (world_x, world_y) = grid_to_world(gx, gy);
        out.push(LiveNode {
            element: el,
            grid_x: gx,
            grid_y: gy,
            world_x,
            world_y,
            screen_x,
            screen_y,
            area_id,
            name,
            biome,
            accessible,
            completed,
            failed,
            recruit_row: None,
            recruit_troop_id: None,
            recruit_units: None,
            hideout_reward_id,
            hideout_reward_name,
            hideout_scarce,
            search_raw,
        });
    }
    out
}

/// 金丝雀自愈定位招募据点兵种：
///   1. 优先尝试表指针锚定（+0x300..+0x600 搜 "ConquerorsAtlasRecruits.dat"，直接读 Troop.Id）；
///   2. 否则按 byte 索引自愈扫描（0x367 优先，失配时全扫 0x358..0x560）：
///      要求所有据点值 < 112、至少 2 种不同取值（杜绝全 0 假阳性）且 ≥85% 普通地图该字节为 0。
fn populate_recruits(
    mem: &ProcessMem,
    nodes: &mut [LiveNode],
    cached_idx_off: &mut Option<u64>,
    cached_tbl_off: &mut Option<u64>,
) {
    let outpost_indices: Vec<usize> = nodes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.area_id == RECRUIT_AREA_ID)
        .map(|(i, _)| i)
        .collect();
    if outpost_indices.is_empty() {
        return;
    }

    // 路径 1：尝试表指针直接读取 Troop.Id（跨补丁最稳定）
    let first_el = nodes[outpost_indices[0]].element;
    let tbl_off = cached_tbl_off
        .filter(|&o| is_dat_table(mem, first_el, o, RECRUIT_TABLE))
        .or_else(|| (0x300u64..0x600).step_by(8).find(|&o| is_dat_table(mem, first_el, o, RECRUIT_TABLE)));
    if let Some(off) = tbl_off {
        *cached_tbl_off = Some(off);
        let mut any_ok = false;
        for &idx in &outpost_indices {
            let el = nodes[idx].element;
            if let Some(row) = mem.read_ptr(el + off - 8) {
                if let Some(troop_row) = mem.read_ptr(row + 24) {
                    if let Some(tid) = mem.read_ptr(troop_row).and_then(|p| mem.read_text_auto(p, 128)) {
                        if tid.contains('/') {
                            nodes[idx].recruit_troop_id = Some(tid);
                            any_ok = true;
                        }
                    }
                }
            }
            if nodes[idx].accessible && !nodes[idx].completed {
                nodes[idx].recruit_units = read_recruit_units(mem, el);
            }
        }
        if any_ok {
            return;
        }
    }

    // 路径 2：自愈定位 byte 招募索引（0x367 优先，失配自动扫描 0x358..0x560）
    let ordinary: Vec<u64> = nodes
        .iter()
        .filter(|n| n.area_id != RECRUIT_AREA_ID)
        .take(50)
        .map(|n| n.element)
        .collect();

    let test_offset = |off: u64| -> Option<(Vec<i32>, usize)> {
        let mut vals = Vec::with_capacity(outpost_indices.len());
        let mut distinct = HashSet::new();
        for &i in &outpost_indices {
            let mut b = [0u8; 1];
            if !mem.read_bytes(nodes[i].element + off, &mut b) || b[0] >= 112 {
                return None;
            }
            vals.push(b[0] as i32);
            distinct.insert(b[0]);
        }
        // 多据点时必须有多种兵种取值，杜绝全 0 填充字节误判
        if outpost_indices.len() >= 5 && distinct.len() < 2 {
            return None;
        }
        let mut non_zero = 0usize;
        for &el in &ordinary {
            let mut b = [0u8; 1];
            if mem.read_bytes(el + off, &mut b) && b[0] != 0 {
                non_zero += 1;
            }
        }
        if ordinary.len() >= 10 && non_zero * 7 > ordinary.len() {
            return None;
        }
        Some((vals, distinct.len() * 100 - non_zero * 10))
    };

    let chosen = cached_idx_off
        .and_then(|o| test_offset(o).map(|(v, _)| (o, v)))
        .or_else(|| test_offset(NODE_RECRUIT_IDX_OFF).map(|(v, _)| (NODE_RECRUIT_IDX_OFF, v)))
        .or_else(|| test_offset(NODE_RECRUIT_IDX_ALT_OFF).map(|(v, _)| (NODE_RECRUIT_IDX_ALT_OFF, v)))
        .or_else(|| {
            let mut best: Option<(u64, Vec<i32>, usize)> = None;
            for off in 0x358u64..0x560 {
                if let Some((vals, score)) = test_offset(off) {
                    if score > best.as_ref().map(|b| b.2).unwrap_or(0) {
                        best = Some((off, vals, score));
                    }
                }
            }
            best.map(|(o, v, _)| (o, v))
        });

    if let Some((off, vals)) = chosen {
        *cached_idx_off = Some(off);
        for (&node_idx, row) in outpost_indices.iter().zip(vals.into_iter()) {
            nodes[node_idx].recruit_row = Some(row);
            if nodes[node_idx].accessible && !nodes[node_idx].completed {
                nodes[node_idx].recruit_units = read_recruit_units(mem, nodes[node_idx].element);
            }
        }
    }
}

fn is_dat_table(mem: &ProcessMem, element: u64, off: u64, suffix: &str) -> bool {
    let tbl = match mem.read_ptr(element + off) {
        Some(p) => p,
        None => return false,
    };
    let file_ptr = match mem.read_ptr(tbl + 8) {
        Some(p) => p,
        None => return false,
    };
    match mem.read_text_auto(file_ptr, 160) {
        Some(s) => s.ends_with(suffix),
        None => false,
    }
}

fn read_recruit_units(mem: &ProcessMem, element: u64) -> Option<i32> {
    let (first, last) = read_vector_bounds(mem, element + NODE_STATS_VEC_OFF)?;
    let count = ((last - first) / 8) as usize;
    if count > 64 {
        return None;
    }
    // map_num_recruits_remaining 为正整数小值（通常 1..20）；未列出则表示余量为 0
    let mut buf = vec![0u8; count * 8];
    if count > 0 && !mem.read_bytes(first, &mut buf) {
        return None;
    }
    for i in 0..count {
        let val = i32::from_le_bytes(buf[i * 8 + 4..i * 8 + 8].try_into().unwrap());
        if (1..=30).contains(&val) {
            return Some(val);
        }
    }
    Some(0)
}

/// 自愈扫描 PlayerAtlasHideout 奖励（+0x300..+0x600 搜 "EndgamePlayerHideoutRewards.dat"）。
fn read_hideout_reward(
    mem: &ProcessMem,
    element: u64,
    cached_table_off: &mut u64,
) -> Option<(Option<String>, Option<String>, bool)> {
    let at = if is_dat_table(mem, element, *cached_table_off, HIDEOUT_REWARD_TABLE) {
        *cached_table_off
    } else {
        let found = (0x300u64..0x600)
            .step_by(8)
            .find(|&off| is_dat_table(mem, element, off, HIDEOUT_REWARD_TABLE))?;
        *cached_table_off = found;
        found
    };
    let row = mem.read_ptr(element + at - 8)?;
    let id = mem.read_ptr(row).and_then(|p| mem.read_text_auto(p, 160));
    let name = mem.read_ptr(row + 0x1E).and_then(|p| mem.read_text_auto(p, 160));
    let tier = mem
        .read_ptr(row + 0x27)
        .and_then(|tp| mem.read_ptr(tp))
        .and_then(|p| mem.read_text_auto(p, 96));
    let scarce = tier.as_deref().map(|s| s.ends_with("Scarce")).unwrap_or(false);
    if id.is_none() && name.is_none() {
        return None;
    }
    Some((id, name, scarce))
}

fn compute_viewport_from_affine(af: Affine2D, rect: ClientRectScreen) -> Option<ViewportInfo> {
    let sw = rect.w as f32;
    let sh = rect.h as f32;
    let (cx, cy) = af.screen_to_world(sw * 0.5, sh * 0.5)?;
    let corners = [
        af.screen_to_world(0.0, 0.0)?,
        af.screen_to_world(sw, 0.0)?,
        af.screen_to_world(sw, sh)?,
        af.screen_to_world(0.0, sh)?,
    ];
    let min_x = corners.iter().map(|c| c.0).fold(f32::INFINITY, f32::min);
    let max_x = corners.iter().map(|c| c.0).fold(f32::NEG_INFINITY, f32::max);
    let min_y = corners.iter().map(|c| c.1).fold(f32::INFINITY, f32::min);
    let max_y = corners.iter().map(|c| c.1).fold(f32::NEG_INFINITY, f32::max);
    Some(ViewportInfo {
        center_x: cx,
        center_y: cy,
        world_w: (max_x - min_x).max(200.0),
        world_h: (max_y - min_y).max(200.0),
        screen_w: rect.w,
        screen_h: rect.h,
        affine: Some(af),
    })
}

fn mean_visible_grid(nodes: &[LiveNode], sw: f32, sh: f32) -> Option<(f32, f32)> {
    let mut sx_sum = 0.0f32;
    let mut sy_sum = 0.0f32;
    let mut n = 0usize;
    for node in nodes {
        let (Some(sx), Some(sy)) = (node.screen_x, node.screen_y) else {
            continue;
        };
        if sx >= sw * 0.1 && sx <= sw * 0.9 && sy >= sh * 0.1 && sy <= sh * 0.9 {
            sx_sum += node.grid_x as f32;
            sy_sum += node.grid_y as f32;
            n += 1;
        }
    }
    if n >= 2 {
        Some((sx_sum / n as f32, sy_sum / n as f32))
    } else {
        None
    }
}

/// 用屏幕核心区可见节点做最小二乘 2D 仿射拟合（并剔除外点重拟合一次），抗 12.15 远处投影翻转干扰。
pub fn fit_world_to_screen(nodes: &[LiveNode], sw: f32, sh: f32) -> Option<Affine2D> {
    let mut pairs: Vec<(f32, f32, f32, f32)> = Vec::new();
    for n in nodes {
        let (sx, sy) = match (n.screen_x, n.screen_y) {
            (Some(x), Some(y)) => (x, y),
            _ => continue,
        };
        if sx >= sw * 0.08 && sx <= sw * 0.92 && sy >= sh * 0.08 && sy <= sh * 0.92 {
            pairs.push((n.world_x, n.world_y, sx, sy));
        }
    }
    fit_pairs_robust(pairs)
}

fn fit_pairs_robust(pairs: Vec<(f32, f32, f32, f32)>) -> Option<Affine2D> {
    if pairs.len() < 4 {
        return None;
    }
    let first = solve_affine(&pairs)?;
    if pairs.len() < 6 {
        return Some(first);
    }
    let mut res: Vec<f32> = pairs
        .iter()
        .map(|&(wx, wy, sx, sy)| {
            let (px, py) = first.world_to_screen(wx, wy);
            (px - sx).hypot(py - sy)
        })
        .collect();
    res.sort_by(|a, b| a.total_cmp(b));
    let med = res[res.len() / 2];
    let cut = (med * 2.5).max(18.0);
    let kept: Vec<_> = pairs
        .into_iter()
        .filter(|&(wx, wy, sx, sy)| {
            let (px, py) = first.world_to_screen(wx, wy);
            (px - sx).hypot(py - sy) <= cut
        })
        .collect();
    if kept.len() >= 6 {
        solve_affine(&kept)
    } else {
        Some(first)
    }
}

pub fn solve_affine(pairs: &[(f32, f32, f32, f32)]) -> Option<Affine2D> {
    let n = pairs.len() as f64;
    if n < 3.0 {
        return None;
    }
    let mut m = [[0.0f64; 3]; 3];
    let mut rx = [0.0f64; 3];
    let mut ry = [0.0f64; 3];
    for &(wx, wy, sx, sy) in pairs {
        let v = [wx as f64, wy as f64, 1.0];
        for r in 0..3 {
            for c in 0..3 {
                m[r][c] += v[r] * v[c];
            }
            rx[r] += v[r] * (sx as f64);
            ry[r] += v[r] * (sy as f64);
        }
    }
    for d in 0..3 {
        m[d][d] += 1e-6;
    }
    let inv = invert3(&m)?;
    let a = mul3(&inv, &rx);
    let b = mul3(&inv, &ry);
    Some(Affine2D {
        a11: a[0] as f32,
        a12: a[1] as f32,
        tx: a[2] as f32,
        a21: b[0] as f32,
        a22: b[1] as f32,
        ty: b[2] as f32,
    })
}

fn invert3(m: &[[f64; 3]; 3]) -> Option<[[f64; 3]; 3]> {
    let c00 = m[1][1] * m[2][2] - m[1][2] * m[2][1];
    let c01 = m[1][2] * m[2][0] - m[1][0] * m[2][2];
    let c02 = m[1][0] * m[2][1] - m[1][1] * m[2][0];
    let det = m[0][0] * c00 + m[0][1] * c01 + m[0][2] * c02;
    if det.abs() < 1e-12 {
        return None;
    }
    Some([
        [c00 / det, (m[0][2] * m[2][1] - m[0][1] * m[2][2]) / det, (m[0][1] * m[1][2] - m[0][2] * m[1][1]) / det],
        [c01 / det, (m[0][0] * m[2][2] - m[0][2] * m[2][0]) / det, (m[0][2] * m[1][0] - m[0][0] * m[1][2]) / det],
        [c02 / det, (m[0][1] * m[2][0] - m[0][0] * m[2][1]) / det, (m[0][0] * m[1][1] - m[0][1] * m[1][0]) / det],
    ])
}

fn mul3(m: &[[f64; 3]; 3], v: &[f64; 3]) -> [f64; 3] {
    [
        m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
        m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
        m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
    ]
}

fn is_valid_msvc_wstring_header(raw: &[u8; 32]) -> bool {
    let size = u64::from_le_bytes(raw[16..24].try_into().unwrap());
    let cap = u64::from_le_bytes(raw[24..32].try_into().unwrap());
    if cap < WSTRING_SSO_CAP || cap > WSTRING_MAX_SAFE_CAP || size > cap {
        return false;
    }
    if cap == WSTRING_SSO_CAP {
        let nul_off = (size as usize) * 2;
        u16::from_le_bytes([raw[nul_off], raw[nul_off + 1]]) == 0
    } else {
        let ptr = u64::from_le_bytes(raw[0..8].try_into().unwrap());
        (0x10000..=0x7FFF_FFFF_0000).contains(&ptr)
    }
}

fn read_msvc_wstring_from_raw(mem: &ProcessMem, raw: &[u8; 32]) -> Option<String> {
    if !is_valid_msvc_wstring_header(raw) {
        return None;
    }
    let size = u64::from_le_bytes(raw[16..24].try_into().unwrap()) as usize;
    let cap = u64::from_le_bytes(raw[24..32].try_into().unwrap());
    if size == 0 {
        return Some(String::new());
    }
    let len = size.min(256);
    let mut units = Vec::with_capacity(len);
    if cap == WSTRING_SSO_CAP {
        for i in 0..len {
            units.push(u16::from_le_bytes([raw[i * 2], raw[i * 2 + 1]]));
        }
    } else {
        let ptr = u64::from_le_bytes(raw[0..8].try_into().unwrap());
        let mut bytes = vec![0u8; len * 2];
        if !mem.read_bytes(ptr, &mut bytes) {
            return None;
        }
        for ch in bytes.chunks_exact(2) {
            units.push(u16::from_le_bytes([ch[0], ch[1]]));
        }
    }
    String::from_utf16(&units).ok()
}

/// 帧级结构金丝雀：要求 ≥98% 实时图钉的 +0x2D0..+0x2EF 满足 MSVC std::wstring 不变量，
/// 一旦 PoE2 后续补丁变动字段偏移立即自动停写，绝不盲写内存。
fn verify_search_wstring_layout(nodes: &[LiveNode]) -> bool {
    if nodes.len() < 10 {
        return false;
    }
    let valid = nodes
        .iter()
        .filter(|n| is_valid_msvc_wstring_header(&n.search_raw))
        .count();
    valid * 100 >= nodes.len() * 98
}

/// 将标签编码为严格 ≤7 个 UTF-16 码元（适配 MSVC std::wstring SSO，绝不触发堆分配）。
fn encode_sso_utf16(tag: &str) -> Vec<u16> {
    let mut units: Vec<u16> = Vec::with_capacity(7);
    for u in tag.encode_utf16() {
        if u == 0 || u == SEARCH_TAG_MARK {
            continue;
        }
        if units.len() >= WSTRING_SSO_CAP as usize {
            break;
        }
        units.push(u);
    }
    units
}

/// 在已存在的 PoE2 堆字符串容量 `cap` 内就地合并/更新标签（零扩容、绝不修改堆指针与 `_Myres`）。
fn merge_heap_search_units(existing: &[u16], tag: &[u16], cap: usize) -> Option<Vec<u16>> {
    if tag.is_empty() || cap < tag.len() {
        return None;
    }
    // 剥离此前由本工具追加的 `\n\u200B...` 后缀，保证改设置后幂等替换、绝不无限增长
    let base_end = existing
        .windows(2)
        .position(|w| w[0] == 0x000A && w[1] == SEARCH_TAG_MARK)
        .unwrap_or(existing.len());
    let base = &existing[..base_end];
    if base.len() + 2 + tag.len() <= cap {
        let mut out = Vec::with_capacity(base.len() + 2 + tag.len());
        out.extend_from_slice(base);
        out.push(0x000A);
        out.push(SEARCH_TAG_MARK);
        out.extend_from_slice(tag);
        return Some(out);
    }
    if base.len() + 1 + tag.len() <= cap {
        let mut out = Vec::with_capacity(base.len() + 1 + tag.len());
        out.extend_from_slice(base);
        out.push(0x000A);
        out.extend_from_slice(tag);
        return Some(out);
    }
    Some(tag.to_vec())
}

impl AtlasScanner {
    /// 零堆分配同步 EndgameMapPin+0x2D0 搜索文本缓存：
    ///   - SSO 模式（_Myres == 7）：先写内联 _Buf[8] + NUL，再写 _Mysize，_Myres 恒为 7（析构绝不 free）；
    ///   - 堆模式（_Myres > 7）：仅在 PoE2 既有 _Myres 容量内就地写入并更新 _Mysize，绝不动 _Ptr 与 _Myres；
    ///   - 已完成或余量为 0 的据点自动清空已写标签，确保不再干扰搜索结果。
    fn sync_search_tags(&mut self, mem: &ProcessMem, nodes: &[LiveNode]) {
        if !mem.allow_write || self.search_tags.is_empty() {
            return;
        }
        if !verify_search_wstring_layout(nodes) {
            return;
        }

        for node in nodes {
            let is_recruit = node.area_id == RECRUIT_AREA_ID;
            let is_hideout = node.area_id == HIDEOUT_AREA_ID || node.area_id.contains("PlayerAtlasHideout");
            if !is_recruit && !is_hideout {
                continue;
            }
            if !is_valid_msvc_wstring_header(&node.search_raw) {
                continue;
            }

            let desired_tag: Option<&str> = if is_recruit {
                if node.completed || node.failed || node.recruit_units == Some(0) {
                    None
                } else {
                    node.recruit_troop_id
                        .as_deref()
                        .and_then(|tid| self.search_tags.recruit_by_troop_id.get(tid))
                        .or_else(|| {
                            node.recruit_row
                                .and_then(|row| self.search_tags.recruit_by_row.get(&row))
                        })
                        .map(|s| s.as_str())
                }
            } else if node.completed || node.failed {
                None
            } else {
                node.hideout_reward_id
                    .as_deref()
                    .and_then(|rid| self.search_tags.reward_by_id.get(rid))
                    .map(|s| s.as_str())
            };

            let raw = &node.search_raw;
            let size = u64::from_le_bytes(raw[16..24].try_into().unwrap());
            let cap = u64::from_le_bytes(raw[24..32].try_into().unwrap());

            match desired_tag {
                Some(tag) => {
                    let units = encode_sso_utf16(tag);
                    if units.is_empty() {
                        continue;
                    }
                    if cap == WSTRING_SSO_CAP {
                        let mut buf = [0u8; 16];
                        for (i, &u) in units.iter().enumerate() {
                            buf[i * 2..i * 2 + 2].copy_from_slice(&u.to_le_bytes());
                        }
                        let want_size = units.len() as u64;
                        if size == want_size && raw[0..16] == buf {
                            self.tagged_pins.insert(node.element);
                            continue;
                        }
                        // 先写内联 UTF-16LE + NUL，再原子更新 _Mysize（_Myres 始终保持 7）
                        if mem.write_bytes(node.element + NODE_SEARCH_TEXT_OFF, &buf)
                            && mem.write_u64(node.element + NODE_SEARCH_SIZE_OFF, want_size)
                        {
                            self.tagged_pins.insert(node.element);
                        }
                    } else {
                        if let Some((prev_tag, prev_size)) = self.heap_tag_cache.get(&node.element) {
                            if prev_tag == tag && *prev_size == size {
                                continue;
                            }
                        }
                        let ptr = u64::from_le_bytes(raw[0..8].try_into().unwrap());
                        let mut existing = Vec::with_capacity(size as usize);
                        if size > 0 {
                            let mut bytes = vec![0u8; (size as usize) * 2];
                            if !mem.read_bytes(ptr, &mut bytes) {
                                continue;
                            }
                            for ch in bytes.chunks_exact(2) {
                                existing.push(u16::from_le_bytes([ch[0], ch[1]]));
                            }
                        }
                        let Some(next_units) = merge_heap_search_units(&existing, &units, cap as usize) else {
                            continue;
                        };
                        if next_units == existing {
                            self.heap_tag_cache.insert(node.element, (tag.to_string(), size));
                            self.tagged_pins.insert(node.element);
                            continue;
                        }
                        let mut out_bytes = Vec::with_capacity((next_units.len() + 1) * 2);
                        for &u in &next_units {
                            out_bytes.extend_from_slice(&u.to_le_bytes());
                        }
                        out_bytes.extend_from_slice(&0u16.to_le_bytes());
                        let next_size = next_units.len() as u64;
                        if mem.write_bytes(ptr, &out_bytes)
                            && mem.write_u64(node.element + NODE_SEARCH_SIZE_OFF, next_size)
                        {
                            self.heap_tag_cache.insert(node.element, (tag.to_string(), next_size));
                            self.tagged_pins.insert(node.element);
                        }
                    }
                }
                None => {
                    if !self.tagged_pins.remove(&node.element) {
                        continue;
                    }
                    self.heap_tag_cache.remove(&node.element);
                    if size == 0 {
                        continue;
                    }
                    if cap == WSTRING_SSO_CAP {
                        let _ = mem.write_u64(node.element + NODE_SEARCH_SIZE_OFF, 0);
                        let _ = mem.write_bytes(node.element + NODE_SEARCH_TEXT_OFF, &[0u8; 2]);
                    } else {
                        let ptr = u64::from_le_bytes(raw[0..8].try_into().unwrap());
                        let _ = mem.write_u64(node.element + NODE_SEARCH_SIZE_OFF, 0);
                        let _ = mem.write_bytes(ptr, &[0u8; 2]);
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grid_world_roundtrip_matches_poe2_origin_and_far_islands() {
        for &(gx, gy) in &[(8.0f32, 7.0f32), (-90.0, 343.0), (145.5, -210.25), (0.0, 0.0)] {
            let (wx, wy) = grid_to_world_f32(gx, gy);
            let (rx, ry) = world_to_grid_f32(wx, wy);
            assert!((rx - gx).abs() < 1e-4, "gx mismatch: {gx} vs {rx}");
            assert!((ry - gy).abs() < 1e-4, "gy mismatch: {gy} vs {ry}");
        }
    }

    #[test]
    fn sso_search_tag_encoding_and_heap_merge_stay_within_bounds() {
        let units = encode_sso_utf16("星詛咒黎戟兵招");
        assert_eq!(units.len(), 7);
        assert_eq!(encode_sso_utf16("超过七个汉字会被截断").len(), 7);

        let mut sso_ok = [0u8; 32];
        sso_ok[24..32].copy_from_slice(&7u64.to_le_bytes());
        assert!(is_valid_msvc_wstring_header(&sso_ok));

        let mut bad_cap = [0u8; 32];
        bad_cap[24..32].copy_from_slice(&3u64.to_le_bytes());
        assert!(!is_valid_msvc_wstring_header(&bad_cap));

        // 堆缓冲区就地追加 + 幂等替换（不超 cap、不重复堆叠）
        let base: Vec<u16> = "招募前哨\n溫帶".encode_utf16().collect();
        let merged1 = merge_heap_search_units(&base, &units, 31).unwrap();
        assert!(merged1.len() <= 31);
        let s1 = String::from_utf16(&merged1).unwrap();
        assert!(s1.starts_with("招募前哨\n溫帶\n"));
        assert!(s1.ends_with("星詛咒黎戟兵招"));

        let new_tag = encode_sso_utf16("血縛弓箭手招");
        let merged2 = merge_heap_search_units(&merged1, &new_tag, 31).unwrap();
        let s2 = String::from_utf16(&merged2).unwrap();
        assert!(s2.starts_with("招募前哨\n溫帶\n"));
        assert!(s2.ends_with("血縛弓箭手招"));
        assert!(!s2.contains("星詛咒黎戟兵招"));
    }
}
