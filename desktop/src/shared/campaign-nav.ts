/**
 * PoE2 1.0.0 战役图内开荒导航与地形翻转规律库（零读内存，配合 Client.txt 进图日志实时联动）。
 *
 * 区域名与 WorldAreas.Id 全部对齐 1.0.0 实机 worldareas.datc64（覆盖英/繁/简三语进图日志），
 * 永久奖励自动关联 shared/campaign-rewards.ts 单一真相表，无重复维护。
 *
 * author: wangjie
 */
import { CAMPAIGN_PERMANENT_REWARDS, type CampaignRewardSpec } from './campaign-rewards'

export type CompassHint = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' | 'EDGE' | 'CENTER' | 'LOOP'

export interface ZoneExitHint {
  to: { cn: string; tw: string; en: string }
  compass: CompassHint
  tip: { cn: string; tw: string; en: string }
}

export interface CampaignZoneGuide {
  act: 1 | 2 | 3 | 4 | 5 | 6
  areaId: string
  names: { en: string; tw: string; cn: string }
  /** 常见别称/历史译名（提升不同客户端语言日志匹配容错） */
  aliases?: readonly string[]
  /** 地形翻转/拼图识别特征与寻路规律（简洁 1–3 条，方便开荒扫读） */
  layoutRules: readonly { cn: string; tw: string; en: string }[]
  /** 本图关键出入口方向特征 */
  exits: readonly ZoneExitHint[]
}

export interface ResolvedZoneNav {
  guide: CampaignZoneGuide
  rewards: readonly CampaignRewardSpec[]
}

export const CAMPAIGN_ZONE_GUIDES: readonly CampaignZoneGuide[] = [
  // ==================== 第一章 Act 1 ====================
  {
    act: 1,
    areaId: 'G1_2',
    names: { en: 'Clearfell', tw: '皆伐', cn: '皆伐' },
    layoutRules: [
      {
        cn: '地图按象限随机翻转，先找路边「篝火/马车」地标：贝伊拉营地常在北/东北侧树林空地，泥沼陋居贴近一侧外缘。',
        tw: '地圖按象限隨機翻轉，先找路邊「營火/馬車」地標：貝伊拉營地常在北/東北側林間空地，泥沼陋居貼近一側外緣。',
        en: 'Layout flips by quadrant: look for the roadside campfire landmark — Beira camps in an open clearing; Mud Burrow hugs an outer edge.'
      },
      {
        cn: '主干土路两端分别连向皆伐营地与葛瑞尔林，顺主路推到底即见下一图出口。',
        tw: '主幹土路兩端分別連向皆伐營地與葛瑞爾林，順主路推到底即見下一圖出口。',
        en: 'The main dirt road connects Clearfell Encampment to The Grelwood — follow it end-to-end.'
      }
    ],
    exits: [
      { to: { cn: '泥沼陋居', tw: '泥沼陋居', en: 'Mud Burrow' }, compass: 'EDGE', tip: { cn: '外缘洞口（支线）', tw: '外緣洞口（支線）', en: 'Outer edge cave' } },
      { to: { cn: '葛瑞尔林', tw: '葛瑞爾林', en: 'The Grelwood' }, compass: 'NE', tip: { cn: '顺主路远端出口', tw: '順主路遠端出口', en: 'Far end of main road' } }
    ]
  },
  {
    act: 1,
    areaId: 'G1_4',
    names: { en: 'The Grelwood', tw: '葛瑞爾林', cn: '葛瑞尔林' },
    layoutRules: [
      {
        cn: '传送点与树妖任务点固定在地图正中巨树旁；三处出口（赤谷、缠缚阴林、荆棘小路）呈三角形分布在三个外角。',
        tw: '傳送點與樹妖任務點固定在地圖正中巨樹旁；三處出口（赤谷、纏縛陰林、荊棘小路）呈三角形分布於三個外角。',
        en: 'Waypoint & Brambleghast tree sit dead center; Red Vale and Grim Tangle sit at opposite outer corners.'
      }
    ],
    exits: [
      { to: { cn: '赤谷', tw: '赤谷', en: 'The Red Vale' }, compass: 'EDGE', tip: { cn: '三个外角之一，红叶地表提示', tw: '三個外角之一，紅葉地表提示', en: 'Outer corner with reddish foliage' } },
      { to: { cn: '缠缚阴林', tw: '纏縛陰林', en: 'The Grim Tangle' }, compass: 'EDGE', tip: { cn: '另一外角，荆棘藤蔓路口', tw: '另一外角，荊棘藤蔓路口', en: 'Outer corner with thorny vines' } }
    ]
  },
  {
    act: 1,
    areaId: 'G1_7',
    names: { en: 'Cemetery of the Eternals', tw: '不朽帝國之墓', cn: '不朽帝国之墓' },
    layoutRules: [
      {
        cn: '进图贴外围石墙顺时针绕圈即可依次找到「政务官陵墓」与「配偶的墓室」两处地下入口。',
        tw: '進圖貼外圍石牆順時針繞圈即可依序找到「政務官陵墓」與「配偶的墓室」兩處地下入口。',
        en: 'Hug the outer cemetery wall to quickly locate both Mausoleum of the Praetor and Tomb of the Consort.'
      }
    ],
    exits: [
      { to: { cn: '猎场', tw: '獵場', en: 'Hunting Grounds' }, compass: 'NE', tip: { cn: '击败拉克兰后从墓园大门直通', tw: '擊敗拉克蘭後從墓園大門直通', en: 'Through the gate after Lachlann' } }
    ]
  },
  {
    act: 1,
    areaId: 'G1_11',
    names: { en: 'Hunting Grounds', tw: '獵場', cn: '猎场' },
    layoutRules: [
      {
        cn: '贴外圈边界走效率最高：鸦铃（+2天赋）围栏竞技场、弗雷索恩出口与奥格姆农地出口均分布在地图外缘不同边。',
        tw: '貼外圈邊界走效率最高：鴉鈴（+2天賦）圍欄競技場、弗雷索恩出口與奧格姆農地出口均分布於地圖外緣不同邊。',
        en: 'Hug the outer perimeter: Crowbell arena (+2 passives), Freythorn, and Ogham Farmlands all spawn along outer edges.'
      }
    ],
    exits: [
      { to: { cn: '弗雷索恩', tw: '弗雷索恩', en: 'Freythorn' }, compass: 'EDGE', tip: { cn: '必去！拿 +30 精魂', tw: '必去！拿 +30 精魂', en: 'Must visit (+30 Spirit)' } },
      { to: { cn: '奥格姆农地', tw: '奧格姆農地', en: 'Ogham Farmlands' }, compass: 'EDGE', tip: { cn: '主线推进（拿 +2 天赋）', tw: '主線推進（拿 +2 天賦）', en: 'Mainline (+2 Passives)' } }
    ]
  },
  {
    act: 1,
    areaId: 'G1_12',
    names: { en: 'Freythorn', tw: '弗雷索恩', cn: '弗雷索恩' },
    layoutRules: [
      {
        cn: '3 座前置迷雾祭坛分布在前半段环路，全部清完后沿着发光藤蔓/路标前往尽头大祭坛击败迷雾之王（+30精魂）。',
        tw: '3 座前置迷霧祭壇分布於前半段環路，全清後沿發光藤蔓前往盡頭大祭壇擊敗迷霧之王（+30精魂）。',
        en: 'Clear 3 outer Ritual altars first, then follow the path to the final arena for King in the Mists (+30 Spirit).'
      }
    ],
    exits: [
      { to: { cn: '迷雾之王祭坛', tw: '迷霧之王祭壇', en: 'King in the Mists' }, compass: 'LOOP', tip: { cn: '完成 3 个小祭坛后自动解锁', tw: '完成 3 個小祭壇後自動解鎖', en: 'Unlocks after 3 rituals' } }
    ]
  },
  {
    act: 1,
    areaId: 'G1_13_1',
    names: { en: 'Ogham Farmlands', tw: '奧格姆農地', cn: '奥格姆农地' },
    layoutRules: [
      {
        cn: '沿田间主干土路推进，乌娜的小屋（鲁特琴 +2天赋）紧挨主路旁的木栅栏院落；奥格姆村在地图对角尽头。',
        tw: '沿田間主幹土路推進，烏娜的小屋（魯特琴 +2天賦）緊挨主路旁的木柵欄院落；奧格姆村在地圖對角盡頭。',
        en: "Follow the main dirt road — Una's Hut (+2 passives) sits right beside a fenced yard along the road; Ogham Village is at the far corner."
      }
    ],
    exits: [
      { to: { cn: '奥格姆村', tw: '奧格姆村', en: 'Ogham Village' }, compass: 'NE', tip: { cn: '主路远端出口', tw: '主路遠端出口', en: 'Far end of road' } }
    ]
  },
  {
    act: 1,
    areaId: 'G1_15',
    names: { en: 'Ogham Manor', tw: '奧格姆宅第', cn: '奥格姆宅第' },
    layoutRules: [
      {
        cn: '宅第为多层室内回廊（每次镜像翻转）：第一层先在主干岔路找「礼拜堂」击杀烛光（+20生命），下层楼梯位于每层最远对角。',
        tw: '宅第為多層室內迴廊（每次鏡像翻轉）：第一層先在岔路找「禮拜堂」擊殺燭光（+20生命），下層樓梯位於每層最遠對角。',
        en: 'Multi-floor mirrored corridors: find Candlemass chapel (+20 Life) on Floor 1; stairs down always spawn at the opposite corner.'
      }
    ],
    exits: [
      { to: { cn: '宅第下层 / 伯爵', tw: '宅第下層 / 伯爵', en: 'Lower Floors / Count Geonor' }, compass: 'EDGE', tip: { cn: '每层朝入口斜对角推进', tw: '每層朝入口斜對角推進', en: 'Head diagonally opposite from entrance' } }
    ]
  },

  // ==================== 第二章 Act 2 ====================
  {
    act: 2,
    areaId: 'G2_4_1',
    names: { en: 'Keth', tw: '凱斯城', cn: '凯斯城' },
    layoutRules: [
      {
        cn: '蛇后卡巴拉（+2天赋）在废墟一侧的圆形毒雾石柱广场；顺路清蛇人小怪拿到「卡巴拉部落圣物」（带去泰坦之谷换 +1 护符栏）。',
        tw: '蛇后卡巴拉（+2天賦）在廢墟一側的圓形毒霧石柱廣場；順路清蛇人小怪拿到「卡巴拉部落聖物」（帶去泰坦之谷換 +1 護符欄）。',
        en: 'Kabala (+2 passives) sits in a circular pillared pit; kill snake mobs here for the Kabala Clan Relic (for Valley of the Titans).'
      }
    ],
    exits: [
      { to: { cn: '失落之城', tw: '失落之城', en: 'The Lost City' }, compass: 'EDGE', tip: { cn: '废墟尽头高台拱门', tw: '廢墟盡頭高台拱門', en: 'Archway at far end of ruins' } }
    ]
  },
  {
    act: 2,
    areaId: 'G2_5_2',
    names: { en: 'The Bone Pits', tw: '骨坑', cn: '骨坑' },
    layoutRules: [
      {
        cn: '顺路清理骨坑内敌人即可掉落「太阳部落圣物」（与凯斯城圣物二选一或双镶泰坦之谷祭坛拿 +1 护符栏）。',
        tw: '順路清理骨坑內敵人即可掉落「太陽部落聖物」（供泰坦之谷祭壇解鎖 +1 護符欄）。',
        en: 'Kill enemies here to drop the Sun Clan Relic (bring to Valley of the Titans altar for +1 Charm Slot).'
      }
    ],
    exits: []
  },
  {
    act: 2,
    areaId: 'G2_6',
    names: { en: 'Valley of the Titans', tw: '泰坦之谷', cn: '泰坦之谷' },
    layoutRules: [
      {
        cn: '远古勋章祭坛就在传送点紧邻石台上（放入圣物立刻永久 +1 护符栏，可随时免费回来切换充能/持续）；三座封印柱沿外圈高地分布。',
        tw: '遠古獎章祭壇就在傳送點緊鄰石台上（放入聖物立刻永久 +1 護符欄，可隨時免費切換）；三座封印柱沿外圈分布。',
        en: 'Medallion Altar (+1 Charm Slot) is right next to the Waypoint; the 3 ancient seals lie around the outer rim.'
      }
    ],
    exits: [
      { to: { cn: '泰坦石窟', tw: '泰坦石窟', en: 'The Titan Grotto' }, compass: 'EDGE', tip: { cn: '激活三座封印后在巨像入口开启', tw: '啟動三座封印後在巨像入口開啟', en: 'Opens after activating 3 seals' } }
    ]
  },
  {
    act: 2,
    areaId: 'G2_8',
    names: { en: 'Deshar', tw: '戴斯哈', cn: '戴斯哈' },
    aliases: ['G2_8a'],
    layoutRules: [
      {
        cn: '城市巷道会左右翻转：遗书（+2天赋）在支巷尽头的倒地信使处（小地图有明显任务感叹号）；悼念之路在城区深处边缘。',
        tw: '城市巷道會左右翻轉：遺書（+2天賦）在支巷盡頭的倒地信使處（小地圖有明顯任務驚嘆號）；悼念之路在城區深處邊緣。',
        en: 'Alleys mirror left/right: Final Letter (+2 passives) lies on a fallen corpse in a side alley; Path of Mourning is at the far edge.'
      }
    ],
    exits: [
      { to: { cn: '悼念之路', tw: '悼念之路', en: 'Path of Mourning' }, compass: 'NE', tip: { cn: '通往戴斯哈尖塔', tw: '通往戴斯哈尖塔', en: 'Leads to Spires of Deshar' } }
    ]
  },
  {
    act: 2,
    areaId: 'G2_9_2',
    names: { en: 'The Spires of Deshar', tw: '戴斯哈尖塔', cn: '戴斯哈尖塔' },
    layoutRules: [
      {
        cn: '通道呈长条阶梯状：途中留意侧翼短平台上的「卡洛翰的姐妹神殿」（带闪电石像，交互即永久 +10% 闪电抗性）。',
        tw: '通道呈長條階梯狀：途中留意側翼短平台上的「卡洛翰的姐妹神殿」（互動即永久 +10% 閃電抗性）。',
        en: 'Linear elevated walkways: watch for a side alcove housing the Sisters of Garukhan shrine (+10% Lightning Res).'
      }
    ],
    exits: []
  },

  // ==================== 第三章 Act 3 ====================
  {
    act: 3,
    areaId: 'G3_3',
    names: { en: 'Jungle Ruins', tw: '叢林遺跡', cn: '丛林遗迹' },
    layoutRules: [
      {
        cn: '剧毒墓穴入口就在传送点不远处的岩壁边；神威银拳（+2天赋）在遗址中后段的石柱空地（注意闪避巨柱砸击）。',
        tw: '劇毒墓穴入口就在傳送點不遠處的岩壁邊；神威銀拳（+2天賦）在遺址中後段的石柱空地。',
        en: 'Venom Crypts entrance spawns near the Waypoint; Mighty Silverfist (+2 passives) roams a stone-pillar clearing.'
      }
    ],
    exits: [
      { to: { cn: '剧毒墓穴', tw: '劇毒墓穴', en: 'The Venom Crypts' }, compass: 'CENTER', tip: { cn: '紧邻传送点附近（永久毒药 3选1）', tw: '緊鄰傳送點附近（永久毒藥 3選1）', en: 'Near Waypoint (Venom Draught)' } },
      { to: { cn: '感染荒地', tw: '感染荒地', en: 'Infested Barrens' }, compass: 'EDGE', tip: { cn: '主线推进方向', tw: '主線推進方向', en: 'Mainline exit' } }
    ]
  },
  {
    act: 3,
    areaId: 'G3_4',
    names: { en: 'The Venom Crypts', tw: '劇毒墓穴', cn: '剧毒墓穴' },
    layoutRules: [
      {
        cn: '单层洞穴贴单侧石壁一路深入，在最深处毒液池尸体处拾取毒瓶，回城交任务三选一（晕眩/异常/回魔永久加成，选后不可更改）。',
        tw: '單層洞穴貼單側石壁一路深入，在最深處毒液池拾取毒瓶，回城三選一永久加成（選後不可更改）。',
        en: 'Single-floor cave: hug one wall to the venom pool corpse; return to town for permanent 1-of-3 Venom Draught (permanent choice!).'
      }
    ],
    exits: []
  },
  {
    act: 3,
    areaId: 'G3_6_1',
    names: { en: "Jiquani's Machinarium", tw: '吉卡尼的機械迷城', cn: '吉卡尼的机械迷城' },
    layoutRules: [
      {
        cn: '房间呈棋盘网格拼接：多捡 1 颗小型灵魂核心留给支路火焰密室，击败里面的黑颚即可获得 +10% 火焰抗性。',
        tw: '房間呈棋盤網格拼接：多撿 1 顆小型靈魂核心留給支路火焰密室，擊敗黑顎即可獲得 +10% 火焰抗性。',
        en: 'Grid-based temple rooms: save an extra Small Soul Core for the side forge door to fight Blackjaw (+10% Fire Res).'
      }
    ],
    exits: [
      { to: { cn: '吉卡尼的圣域', tw: '吉卡尼的聖域', en: "Jiquani's Sanctum" }, compass: 'EDGE', tip: { cn: '主通道尽头核心大门', tw: '主通道盡頭核心大門', en: 'Main core-locked exit' } }
    ]
  },
  {
    act: 3,
    areaId: 'G3_7',
    names: { en: 'The Azak Bog', tw: '阿札克泥沼', cn: '阿扎克泥沼' },
    layoutRules: [
      {
        cn: '沿火把与木栈道走向一路推进到最远端角落高台，击败沼泽女巫·尹娜杜克领取 +30 精魂。',
        tw: '沿火把與木棧道走向推進到最遠端角落高台，擊敗沼澤女巫·尹娜杜克領取 +30 精魂。',
        en: 'Follow torches & wooden walkways to the far corner ritual platform for Ignagduk (+30 Spirit).'
      }
    ],
    exits: []
  },
  {
    act: 3,
    areaId: 'G3_16',
    names: { en: 'Aggorat', tw: '阿戈拉', cn: '阿戈拉' },
    layoutRules: [
      {
        cn: '从奥札尔或本图怪物掉落「祭祀心脏」后，寻找广场中央/侧翼带红光的鲜血献祭台插刀即可拿 +2 天赋点；漆黑密室在城最深处。',
        tw: '取得「祭祀心臟」後，在廣場帶紅光的鮮血獻祭台插刀即可拿 +2 天賦點；漆黑密室在城最深處。',
        en: 'Bring the Sacrificial Heart to the glowing Blood Sacrifice altar (+2 passives); The Black Chambers lies at the far end.'
      }
    ],
    exits: [
      { to: { cn: '漆黑密室', tw: '漆黑密室', en: 'The Black Chambers' }, compass: 'NE', tip: { cn: '第三章最终头目区', tw: '第三章最終頭目區', en: 'Act 3 final boss zone' } }
    ]
  },

  // ==================== 第四章 Act 4 ====================
  {
    act: 4,
    areaId: 'G4_1_1',
    names: { en: 'Isle of Kin', tw: '金氏島', cn: '金氏岛' },
    layoutRules: [
      {
        cn: '沿海岸与山道环岛推进，眼盲巨兽（+2天赋）坐落于岛内角斗空地；火山迷窟入口在岛屿高地深处。',
        tw: '沿海岸與山道環島推進，眼盲巨獸（+2天賦）坐落於島內角鬥空地；火山迷窟入口在島嶼高地深處。',
        en: 'Follow island paths to the arena clearing for The Blind Beast (+2 passives); Volcanic Warrens is further inland.'
      }
    ],
    exits: [
      { to: { cn: '火山迷窟', tw: '火山迷窟', en: 'Volcanic Warrens' }, compass: 'EDGE', tip: { cn: '岛屿高地洞口', tw: '島嶼高地洞口', en: 'Highland cave entrance' } }
    ]
  },
  {
    act: 4,
    areaId: 'G4_3_1',
    names: { en: 'Whakapanu Island', tw: '瓦卡帕努島', cn: '瓦卡帕努岛' },
    layoutRules: [
      {
        cn: '沿浅滩海岸线寻找巨型白鲨头目（大白鲨），击败后可任选一套永久防御专精（全域30%防御 或 元素护甲/偏斜/充能）。',
        tw: '沿淺灘海岸線尋找大白鯊頭目，擊敗後可二選一永久防禦專精。',
        en: 'Sweep the shoreline to hunt the Great White One for your permanent 1-of-2 defensive mastery bonus.'
      }
    ],
    exits: [
      { to: { cn: '吟谣洞窟', tw: '吟謠洞窟', en: 'Singing Caverns' }, compass: 'EDGE', tip: { cn: '海岸洞穴入口', tw: '海岸洞穴入口', en: 'Coastal cave' } }
    ]
  },
  {
    act: 4,
    areaId: 'G4_4_1',
    names: { en: 'Eye of Hinekora', tw: '悉妮蔻拉之眼', cn: '悉妮蔻拉之眼' },
    layoutRules: [
      {
        cn: '在悉妮蔻拉之眼找到娜瓦莉憩地并交互即可永久 +5% 最大魔力，随后进入亡者之殿完成先祖考验。',
        tw: '在悉妮蔻拉之眼找到娜瓦莉憩地互動即可永久 +5% 最大魔力，隨後進入亡者之殿。',
        en: "Locate Navali's Rest for permanent +5% Maximum Mana, then proceed into Halls of the Dead."
      }
    ],
    exits: [
      { to: { cn: '亡者之殿', tw: '亡者之殿', en: 'Halls of the Dead' }, compass: 'NE', tip: { cn: '内含 +2 天赋 & 3 项先祖刺青', tw: '內含 +2 天賦 & 3 項先祖刺青', en: '+2 Passives & 3 Ancestral Tattoos' } }
    ]
  },
  {
    act: 4,
    areaId: 'G4_4_2',
    names: { en: 'Halls of the Dead', tw: '亡者之殿', cn: '亡者之殿' },
    layoutRules: [
      {
        cn: '本图含两重永久收益：沿路完成塔赫亚/塔萨里奥/拿马乎三处考验领「先祖刺青」（属性/抗性），底部击败白之亚玛拿 +2 天赋点。',
        tw: '本圖含雙重永久收益：沿路完成三場先祖考驗領「先祖刺青」，底部擊敗白之亞瑪拿 +2 天賦點。',
        en: 'Complete all 3 ancestral trials (Tawhoa / Tasalio / Ngamahu) for permanent Tattoos, and defeat Yama at the bottom for +2 Passives.'
      }
    ],
    exits: [
      { to: { cn: '祖灵的试炼', tw: '祖靈的試煉', en: 'Trial of the Ancestors' }, compass: 'EDGE', tip: { cn: '底部击败白之亚玛后进入', tw: '底部擊敗白之亞瑪後進入', en: 'Past Yama at the bottom' } }
    ]
  },
  {
    act: 4,
    areaId: 'G4_5_1',
    names: { en: 'Abandoned Prison', tw: '廢棄監獄', cn: '废弃监狱' },
    layoutRules: [
      {
        cn: '监牢呈方形牢房网格：注意主通道旁的正义女神雕像（或深入单独禁闭室），交互二选一永久药剂生命/魔力恢复 +30%。',
        tw: '監牢呈方形牢房網格：尋找正義女神雕像（或進入單獨禁閉室），二選一永久藥劑生命/魔力恢復 +30%。',
        en: 'Square prison grid: locate the Goddess of Justice (in Prison / Solitary Confinement) for permanent +30% Flask Life or Mana Recovery.'
      }
    ],
    exits: [
      { to: { cn: '单独禁闭室', tw: '單獨禁閉室', en: 'Solitary Confinement' }, compass: 'EDGE', tip: { cn: '牢区深处铁门', tw: '牢區深處鐵門', en: 'Deep prison gate' } }
    ]
  },
  {
    act: 4,
    areaId: 'G4_5_2',
    names: { en: 'Solitary Confinement', tw: '單獨禁閉室', cn: '单独禁闭室' },
    layoutRules: [
      {
        cn: '顺潮湿监道向深处推进，找到正义女神天秤即可二选一永久药剂恢复 +30%。',
        tw: '順潮濕監道向深處推進，找到正義女神天秤即可二選一永久藥劑恢復 +30%。',
        en: 'Push deep into the flooded cells to find the Goddess of Justice altar (+30% Flask Recovery).'
      }
    ],
    exits: []
  },

  // ==================== 第五章 Act 5 ====================
  {
    act: 5,
    areaId: 'G5_3_1',
    names: { en: 'The Cisterns', tw: '蓄水池', cn: '蓄水池' },
    layoutRules: [
      {
        cn: '蓄水池为对称下水道网：寻找「水车」房间，打碎水车上所有蟑螂巢恢复水流，回藏匿处找 NPC 领神秘药瓶饮用即可永久 +5% 最大生命！',
        tw: '蓄水池為對稱下水道網：尋找「水車」房間，清除所有堵塞物恢復水流，回藏匿處領取神祕藥瓶永久 +5% 最大生命！',
        en: 'Symmetric sewer grid: find the Waterwheel room, destroy all Roach Nests to clear the blockage, then return to The Hideaway for +5% Max Life.'
      }
    ],
    exits: []
  },
  {
    act: 5,
    areaId: 'G5_4',
    names: { en: 'Den of Pleasure', tw: '逸樂之窟', cn: '逸乐之窟' },
    layoutRules: [
      {
        cn: '沿回廊寻找「血肉剧场」入口，击败演出头目欧尔曼多后直接获得 +2 武器套装天赋点。',
        tw: '沿迴廊尋找「血肉劇場」入口，擊敗頭目歐爾曼多直接獲得 +2 武器套裝天賦點。',
        en: 'Locate the Theater of Flesh arena inside Den of Pleasure and defeat Armando for +2 Weapon Set Passive Points.'
      }
    ],
    exits: []
  },
  {
    act: 5,
    areaId: 'G5_6',
    names: { en: 'The Grand Arena', tw: '衛士角鬥場', cn: '卫士角斗场' },
    layoutRules: [
      {
        cn: '沿竞技场环廊推进至中心/尽头擂台，击败特拉特斯独眼巨人·萨克斯即可获得 +2 武器套装天赋点。',
        tw: '沿競技場環廊推進至擂台，擊敗獨眼巨人·薩克斯即可獲得 +2 武器套裝天賦點。',
        en: 'Follow the arena rings to fight Thrax, Cyclops of Trarthus for +2 Weapon Set Passive Points.'
      }
    ],
    exits: []
  },
  {
    act: 5,
    areaId: 'G5_8_2',
    names: { en: 'Blighted Crypt', tw: '凋落陵墓', cn: '凋落陵墓' },
    layoutRules: [
      {
        cn: '从神圣陵墓进入地下凋落陵墓，沿菌丝脉络追踪至最深处「凋落根源」头目房，击杀即永久 +40 精魂！',
        tw: '從神聖陵墓進入凋落陵墓，沿菌絲脈絡深入「凋落根源」頭目房，擊殺即永久 +40 精魂！',
        en: 'Follow the blight tendrils deep to the Source of the Blight boss room for permanent +40 Spirit!'
      }
    ],
    exits: []
  },

  // ==================== 第六章 Act 6 ====================
  {
    act: 6,
    areaId: 'G6_5',
    names: { en: "Oriana's Dream", tw: '歐莉雅娜之夢', cn: '欧莉雅娜之梦' },
    layoutRules: [
      {
        cn: '沿梦境大道直行至「破碎者教堂」，击败教堂头目即可获得第六章永久 +2 武器套装天赋点。',
        tw: '沿夢境大道直行至「破碎者教堂」，擊敗頭目即可獲得第六章永久 +2 武器套裝天賦點。',
        en: 'Push straight through to the Church of the Fractured and defeat the boss for +2 Weapon Set Passive Points.'
      }
    ],
    exits: [
      { to: { cn: '巨兽领域', tw: '巨獸領域', en: 'Domain of the Beast' }, compass: 'NE', tip: { cn: '主线终局入口', tw: '主線終局入口', en: 'Campaign finale' } }
    ]
  }
]

const normZoneKey = (s: string): string => s.trim().toLowerCase().replace(/^the\s+/, '')

const GUIDE_BY_AREA = new Map<string, CampaignZoneGuide>()
const GUIDE_BY_NAME = new Map<string, CampaignZoneGuide>()
for (const g of CAMPAIGN_ZONE_GUIDES) {
  GUIDE_BY_AREA.set(g.areaId, g)
  for (const n of [g.names.en, g.names.tw, g.names.cn, ...(g.aliases ?? [])]) {
    if (!n) continue
    GUIDE_BY_NAME.set(n.trim().toLowerCase(), g)
    GUIDE_BY_NAME.set(normZoneKey(n), g)
  }
}

/** 查指定 areaId 关联的永久角色奖励列表（复用 campaign-rewards 单一真相表）。 */
export function rewardsForAreaId(areaId: string): CampaignRewardSpec[] {
  return CAMPAIGN_PERMANENT_REWARDS.filter((r) => r.areaIds.includes(areaId))
}

/** 按 Client.txt 解析出的三语区域名匹配导航指引（支持英文、繁中、简中，容忍是否带 "The "）。 */
export function matchCampaignZone(zoneName: string): ResolvedZoneNav | null {
  const raw = zoneName.trim().toLowerCase()
  if (!raw) return null
  const guide = GUIDE_BY_NAME.get(raw) ?? GUIDE_BY_NAME.get(normZoneKey(raw))
  if (!guide) return null
  return { guide, rewards: rewardsForAreaId(guide.areaId) }
}

/** 按 areaId 精确获取导航指引（供手动下拉/快选切换）。 */
export function getCampaignZoneById(areaId: string): ResolvedZoneNav | null {
  const guide = GUIDE_BY_AREA.get(areaId)
  if (!guide) return null
  return { guide, rewards: rewardsForAreaId(guide.areaId) }
}
