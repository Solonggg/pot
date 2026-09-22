var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// bench2-all.ts
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");
var import_node_perf_hooks = require("node:perf_hooks");
var import_sql = __toESM(require("sql.js"));

// desktop/src/shared/gamedb/load.ts
function rows(db, sql) {
  const r = db.exec(sql);
  return r.length ? r[0].values : [];
}
var s = (v) => v == null ? "" : String(v);
var sn = (v) => v == null ? null : String(v);
var num = (v) => v == null ? 0 : Number(v);
function loadModifier(db, meta) {
  const statGroups = rows(db, "SELECT id, name_en, name_tw, name_cn FROM modifier_stat_group ORDER BY sort").filter((r) => !(s(r[1]) === s(r[0]) && r[2] == null && r[3] == null)).map((r) => ({ id: s(r[0]), en: s(r[1]), tw: sn(r[2]), cn: sn(r[3]) }));
  const tagMap = /* @__PURE__ */ new Map();
  for (const r of rows(db, "SELECT key, tag FROM modifier_tag WHERE kind='stat' AND source='trade2'")) {
    const hash = s(r[0]);
    const list = tagMap.get(hash);
    if (list) list.push(s(r[1]));
    else tagMap.set(hash, [s(r[1])]);
  }
  const STAT_PREFIX_ORDER = ["pseudo", "explicit", "implicit", "fractured", "crafted", "enchant", "rune", "desecrated", "sanctum", "skill"];
  const PREFIX_GROUP = { rune: "augment" };
  const stats = [];
  for (const prefix of STAT_PREFIX_ORDER) {
    const gid = PREFIX_GROUP[prefix] ?? prefix;
    for (const r of rows(
      db,
      `SELECT hash, text_en, text_tw, text_cn FROM modifier_stat WHERE in_${prefix} = 1 ORDER BY sort`
    )) {
      const hash = s(r[0]);
      const tags = tagMap.get(hash);
      stats.push([`${prefix}.${hash}`, gid, s(r[1]), sn(r[2]), sn(r[3]), tags ?? []]);
    }
  }
  const items = rows(
    db,
    "SELECT category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, is_unique FROM trade_item ORDER BY sort"
  ).map((r) => [s(r[0]), s(r[1]), sn(r[2]), sn(r[3]), sn(r[4]), sn(r[5]), sn(r[6]), num(r[7])]);
  const currencies = rows(
    db,
    "SELECT market_id, name_en, market_name_tw, market_name_cn, COALESCE(icon, market_image) FROM item WHERE market_id IS NOT NULL ORDER BY market_sort"
  ).map((r) => ({
    id: s(r[0]),
    en: s(r[1]),
    tw: sn(r[2]),
    cn: sn(r[3]),
    image: sn(r[4])
  }));
  const optByFilter = /* @__PURE__ */ new Map();
  for (const r of rows(
    db,
    "SELECT group_id, filter_id, option_id, name_en, name_tw, name_cn FROM market_filter_option ORDER BY sort"
  )) {
    const key = s(r[0]) + "\0" + s(r[1]);
    const opt = { id: s(r[2]), en: s(r[3]), tw: sn(r[4]), cn: sn(r[5]) };
    const l = optByFilter.get(key);
    if (l) l.push(opt);
    else optByFilter.set(key, [opt]);
  }
  const filters = rows(db, "SELECT group_id, id, name_en, name_tw, name_cn FROM market_filter ORDER BY sort").map((r) => {
    const key = s(r[0]) + "\0" + s(r[1]);
    const opts = optByFilter.get(key) ?? null;
    return { group: s(r[0]), id: s(r[1]), en: sn(r[2]), tw: sn(r[3]), cn: sn(r[4]), options: opts };
  });
  const leagues = rows(db, "SELECT id, realm, text FROM league ORDER BY sort").map((r) => ({
    id: s(r[0]),
    realm: s(r[1]),
    text: s(r[2])
  }));
  return {
    version: meta["modifier_version"] ?? "",
    statGroups,
    stats,
    filters,
    currencies,
    items,
    leagues
  };
}
var COARSE_CODES = /* @__PURE__ */ new Set(["Gem", "Currency", "Charm", "Map Fragment", "Vault Key", "Jewel", "Unique", "Wombgift"]);
function loadCraft(db, meta) {
  const classList = rows(
    db,
    "SELECT code, group_code, name_en, name_cn, name_tw FROM item_class ORDER BY sort"
  ).filter((r) => !COARSE_CODES.has(s(r[0]))).map((r) => ({
    code: s(r[0]),
    group: s(r[1]),
    label: { en: s(r[2]), cn: s(r[3]) || s(r[2]), tw: s(r[4]) || s(r[2]) }
  }));
  const classByCode = /* @__PURE__ */ new Map();
  for (const c of classList) {
    classByCode.set(c.code, {
      code: c.code,
      group: c.group,
      label: c.label,
      prefix: [],
      suffix: [],
      desecrated: { prefix: [], suffix: [] },
      corrupted: [],
      essence: [],
      socketable: []
    });
  }
  for (const r of rows(
    db,
    "SELECT class_code, pool, gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw FROM modifier ORDER BY id"
  )) {
    const cls = classByCode.get(s(r[0]));
    if (!cls) continue;
    const scope = r[8];
    const hash = r[9];
    const statId = hash != null ? scope != null ? `${s(scope)}.${s(hash)}` : s(hash) : null;
    const mod = {
      family: s(r[3]),
      name: s(r[4]),
      tier: num(r[5]),
      ilvl: num(r[6]),
      weight: num(r[7]),
      textEn: s(r[10]),
      textCn: sn(r[11]),
      textTw: sn(r[12]),
      statId
    };
    const pool = s(r[1]);
    const gen = s(r[2]);
    if (pool === "normal") (gen === "prefix" ? cls.prefix : cls.suffix).push(mod);
    else if (pool === "desecrated") (gen === "prefix" ? cls.desecrated.prefix : cls.desecrated.suffix).push(mod);
    else if (pool === "corrupted") cls.corrupted.push(mod);
  }
  for (const r of rows(
    db,
    `SELECT e.class_code, e.gen, e.is_perfect, e.removes, e.stat_id, e.text_en, e.text_cn, e.text_tw, i.name_en
     FROM item_currency_effect e JOIN item i ON i.id = e.item_id WHERE e.kind = 'essence' ORDER BY e.id`
  )) {
    const cls = classByCode.get(s(r[0]));
    if (!cls) continue;
    const ess = {
      gen: s(r[1]) === "prefix" ? "prefix" : "suffix",
      essenceName: s(r[8]),
      isPerfect: num(r[2]) === 1,
      removes: num(r[3]) === 1,
      statId: sn(r[4]),
      textEn: s(r[5]),
      textCn: sn(r[6]),
      textTw: sn(r[7])
    };
    cls.essence.push(ess);
  }
  for (const r of rows(
    db,
    `SELECT e.class_code, e.stat_id, e.text_en, e.text_cn, e.text_tw, i.name_en
     FROM item_currency_effect e JOIN item i ON i.id = e.item_id WHERE e.kind = 'socketable' ORDER BY e.id`
  )) {
    const cls = classByCode.get(s(r[0]));
    if (!cls) continue;
    const soc = {
      name: s(r[5]),
      statId: sn(r[1]),
      textEn: s(r[2]),
      textCn: sn(r[3]),
      textTw: sn(r[4])
    };
    cls.socketable.push(soc);
  }
  const familyLabels = {};
  for (const r of rows(db, "SELECT family, name_cn, name_tw FROM modifier_family WHERE name_cn IS NOT NULL")) {
    familyLabels[s(r[0])] = { cn: s(r[1]), tw: s(r[2]) };
  }
  const currencyAlias = {};
  for (const r of rows(db, "SELECT name_en, market_name_cn, market_name_tw FROM item WHERE market_id IS NOT NULL")) {
    currencyAlias[s(r[0])] = { cn: sn(r[1]), tw: sn(r[2]) };
  }
  for (const r of rows(db, "SELECT term_en, term_cn, term_tw FROM item_term")) {
    currencyAlias[s(r[0])] = { cn: sn(r[1]), tw: sn(r[2]) };
  }
  const ttModText = (tt) => {
    if (typeof tt !== "string" || !tt) return null;
    try {
      const lines = JSON.parse(tt).lines ?? [];
      const mods = lines.filter((l) => l.k === "mod").map((l) => (l.s ?? []).map((seg) => seg.t ?? "").join(""));
      return mods.length ? mods.join("\n") : null;
    } catch {
      return null;
    }
  };
  const currencyEffects = {};
  for (const r of rows(
    db,
    "SELECT i.name_en, d.tt_en, d.tt_cn, d.tt_tw FROM item_currency_detail d JOIN item i ON i.id = d.item_id"
  )) {
    const en = s(r[0]);
    if (!en || en in currencyEffects) continue;
    currencyEffects[en] = { en: ttModText(r[1]), cn: ttModText(r[2]), tw: ttModText(r[3]) };
  }
  const currencyImages = {};
  for (const r of rows(
    db,
    "SELECT name_en, COALESCE(icon, market_image) FROM item WHERE market_id IS NOT NULL AND COALESCE(icon, market_image) IS NOT NULL ORDER BY market_sort"
  )) {
    const en = s(r[0]);
    if (en && !(en in currencyImages)) currencyImages[en] = s(r[1]);
  }
  const weights = {};
  for (const r of rows(db, "SELECT base, gen, tmpl_key, tier, weight FROM modifier_weight ORDER BY base, gen, tmpl_key, tier")) {
    const base = s(r[0]);
    const gen = s(r[1]);
    const key = s(r[2]);
    const tier = num(r[3]);
    const w = num(r[4]);
    const byGen = weights[base] ??= {};
    const byKey = byGen[gen] ??= {};
    const arr = byKey[key] ??= [];
    arr[tier - 1] = w;
  }
  const exclMap = /* @__PURE__ */ new Map();
  for (const r of rows(db, "SELECT group_no, tmpl_key FROM modifier_exclusion ORDER BY group_no")) {
    const gno = num(r[0]);
    const list = exclMap.get(gno);
    if (list) list.push(s(r[1]));
    else exclMap.set(gno, [s(r[1])]);
  }
  const exclusions = [...exclMap.keys()].sort((a, b) => a - b).map((k) => exclMap.get(k));
  const tags = { byStat: {}, byFamily: {} };
  for (const r of rows(db, "SELECT kind, key, tag FROM modifier_tag WHERE source='poe2db'")) {
    const kind = s(r[0]);
    let key = s(r[1]);
    if (kind === "stat" && /^stat_\d+$/.test(key)) key = key.slice(5);
    const bucket = kind === "stat" ? tags.byStat : tags.byFamily;
    (bucket[key] ??= []).push(s(r[2]));
  }
  return {
    version: meta["craft_version"] ?? "",
    classes: [...classByCode.values()],
    weights,
    exclusions,
    tags,
    familyLabels,
    currencyAlias,
    currencyEffects,
    currencyImages
  };
}
var EMPTY_ATLAS = {
  version: "",
  sourceNote: { cn: "", tw: "", en: "" },
  mechanics: []
};
function loadAtlas(db) {
  try {
    const r = rows(db, "SELECT json FROM atlas_payload WHERE key = 'data'");
    if (!r.length) return EMPTY_ATLAS;
    return JSON.parse(s(r[0][0]));
  } catch {
    return EMPTY_ATLAS;
  }
}
function loadGameData(db, atlas) {
  const meta = {};
  for (const r of rows(db, "SELECT key, value FROM meta")) meta[s(r[0])] = s(r[1]);
  return {
    modifier: loadModifier(db, meta),
    craft: loadCraft(db, meta),
    atlas: atlas ?? loadAtlas(db),
    meta
  };
}

// desktop/src/shared/craft-solver/state.ts
function tierMatches(actualTier, target) {
  if (target.mode === "any") return actualTier != null;
  if (actualTier == null || target.tier == null) return false;
  if (target.mode === "minimum") return actualTier <= target.tier;
  return actualTier === target.tier;
}
function sourceMatches(affix, target) {
  return target.source === "any" || affix.source === target.source;
}
function sameTargetIdentity(affix, target) {
  return affix.gen === target.gen && (affix.statId === target.statId || affix.family === target.family);
}
function targetSatisfiedBy(affix, target) {
  return sameTargetIdentity(affix, target) && sourceMatches(affix, target) && tierMatches(affix.tier, target.tier);
}

// desktop/src/shared/craft-solver/mdp/state.ts
var isTargetWordOnSide = (affix, gen, targets) => targets.some((t) => t.gen === gen && targetSatisfiedBy(affix, t));
function toAbstract(state, targets, lowThr = 0) {
  const all = [...state.prefix, ...state.suffix, ...state.sockets];
  const targetHits = targets.map((t) => {
    const hit = all.find((a) => targetSatisfiedBy(a, t));
    if (!hit) return "miss";
    return hit.fractured ? "hit-fractured" : "hit";
  });
  let pLow = 0, pHigh = 0, sLow = 0, sHigh = 0;
  for (const gen of ["prefix", "suffix"]) {
    for (const a of state[gen]) {
      if (isTargetWordOnSide(a, gen, targets)) continue;
      const low = a.ilvl != null && a.ilvl < lowThr;
      if (gen === "prefix") low ? pLow++ : pHigh++;
      else low ? sLow++ : sHigh++;
    }
  }
  const crafted = all.filter((a) => a.crafted).length || (state.craftedUsed ? 1 : 0);
  return {
    rarity: state.rarity,
    corrupted: state.corrupted,
    craftedCount: crafted,
    astridUsed: false,
    serleUsed: false,
    desecratedUsed: state.desecratedUsed,
    fractureUsed: all.some((a) => a.fractured),
    targetHits,
    prefixFillLow: pLow,
    prefixFillHigh: pHigh,
    suffixFillLow: sLow,
    suffixFillHigh: sHigh
  };
}
var HIT_NUM = { miss: 0, hit: 1, "hit-fractured": 2 };
var RARITY_NUM = { normal: 0, magic: 1, rare: 2 };
function packState(s2) {
  if (s2.targetHits.length > 12) throw new Error(`packState: targetHits ${s2.targetHits.length} \u8D85\u8FC7 12 \u76EE\u6807\u4E0A\u9650`);
  let acc = RARITY_NUM[s2.rarity];
  acc = acc * 2 + (s2.corrupted ? 1 : 0);
  acc = acc * 4 + s2.craftedCount;
  acc = acc * 2 + (s2.astridUsed ? 1 : 0);
  acc = acc * 2 + (s2.serleUsed ? 1 : 0);
  acc = acc * 2 + (s2.desecratedUsed ? 1 : 0);
  acc = acc * 2 + (s2.fractureUsed ? 1 : 0);
  for (const h of s2.targetHits) acc = acc * 3 + HIT_NUM[h];
  acc = acc * 8 + s2.prefixFillLow;
  acc = acc * 8 + s2.prefixFillHigh;
  acc = acc * 8 + s2.suffixFillLow;
  acc = acc * 8 + s2.suffixFillHigh;
  return acc;
}
function isGoal(s2) {
  return s2.targetHits.every((h) => h !== "miss");
}
var fillOf = (s2, gen) => gen === "prefix" ? s2.prefixFillLow + s2.prefixFillHigh : s2.suffixFillLow + s2.suffixFillHigh;
var sideCap = (s2, gen) => gen === "suffix" && s2.serleUsed ? 4 : 3;
var craftedCap = (s2) => s2.astridUsed ? 2 : 1;
function slotUsage(s2, targets) {
  let prefix = fillOf(s2, "prefix");
  let suffix = fillOf(s2, "suffix");
  s2.targetHits.forEach((h, i) => {
    if (h === "miss") return;
    if (targets[i].source === "socket") return;
    if (targets[i].gen === "prefix") prefix++;
    else suffix++;
  });
  return { prefix, suffix };
}

// desktop/src/shared/craft-solver/mdp/behaviors/shared.ts
var essenceCoversTarget = (essences, t, perfect) => (t.source === "any" || t.source === "essence") && // 普通精髓(蓝→金)只保证「出现」、不保 T 阶,仅当目标不限 T(tier.mode==='any')才算保证;完美精髓保顶阶
(perfect || t.tier.mode === "any") && essences.some((e) => e.isPerfect === perfect && e.gen === t.gen && (e.statId === t.statId || e.family === t.family));
var desecrateCoversTarget = (mods, t) => (t.source === "any" || t.source === "desecrated") && mods.some((m) => m.gen === t.gen && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier));
var socketCoversTarget = (socks, t) => (t.source === "any" || t.source === "socket") && socks.some((sk) => sk.statId === t.statId);
var occupiedFamilies = (s2, ctx) => {
  const occ = /* @__PURE__ */ new Set();
  s2.targetHits.forEach((h, i) => {
    if (h !== "miss") occ.add(ctx.targets[i].family);
  });
  return occ;
};
var anchorTags = (s2, ctx) => {
  const tags = /* @__PURE__ */ new Set();
  s2.targetHits.forEach((h, i) => {
    if (h === "miss") return;
    const t = ctx.targets[i];
    for (const m of ctx.pools.normal) if (m.gen === t.gen && (m.statId === t.statId || m.family === t.family)) m.tags?.forEach((g) => tags.add(g));
  });
  return tags;
};
var sidePool = (mods, gen, itemLevel, occ) => mods.filter((m) => m.gen === gen && (m.ilvl == null || m.ilvl <= itemLevel) && !occ.has(m.family));
var weightOf = (pool) => pool.reduce((a, m) => a + m.weight, 0);
var targetWeight = (pool, t) => pool.filter((m) => (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)).reduce((a, m) => a + m.weight, 0);
var cloneState = (s2) => ({
  rarity: s2.rarity,
  corrupted: s2.corrupted,
  craftedCount: s2.craftedCount,
  astridUsed: s2.astridUsed,
  serleUsed: s2.serleUsed,
  desecratedUsed: s2.desecratedUsed,
  fractureUsed: s2.fractureUsed,
  targetHits: s2.targetHits,
  prefixFillLow: s2.prefixFillLow,
  prefixFillHigh: s2.prefixFillHigh,
  suffixFillLow: s2.suffixFillLow,
  suffixFillHigh: s2.suffixFillHigh
});
var withHit = (s2, i, hit) => {
  const c = cloneState(s2);
  const th = s2.targetHits.slice();
  th[i] = hit;
  c.targetHits = th;
  return c;
};
var FILL_KEY = {
  prefix: { low: "prefixFillLow", high: "prefixFillHigh" },
  suffix: { low: "suffixFillLow", high: "suffixFillHigh" }
};
var withFill = (s2, gen, tier) => {
  const c = cloneState(s2);
  if (gen === "prefix") {
    if (tier === "low") c.prefixFillLow++;
    else c.prefixFillHigh++;
  } else if (tier === "low") c.suffixFillLow++;
  else c.suffixFillHigh++;
  return c;
};
var dropFill = (s2, gen, tier) => {
  const c = cloneState(s2);
  if (gen === "prefix") {
    if (tier === "low") c.prefixFillLow--;
    else c.prefixFillHigh--;
  } else if (tier === "low") c.suffixFillLow--;
  else c.suffixFillHigh--;
  return c;
};
var asRare = (s2) => {
  const c = cloneState(s2);
  c.rarity = "rare";
  return c;
};
var asMagic = (s2) => {
  const c = cloneState(s2);
  c.rarity = "magic";
  return c;
};
function mergeTransitions(ts) {
  const m = /* @__PURE__ */ new Map();
  for (const t of ts) {
    const k = packState(t.next);
    const e = m.get(k);
    if (e) e.prob += t.prob;
    else m.set(k, { prob: t.prob, next: t.next });
  }
  return [...m.values()];
}
var HIT_N = { miss: 0, hit: 1, "hit-fractured": 2 };
function poolAgg(s2, gen, ctx, minFloor, homo) {
  let key = 0;
  for (const h of s2.targetHits) key = key * 3 + HIT_N[h];
  key = ((key * 2 + (gen === "prefix" ? 0 : 1)) * 256 + minFloor) * 2 + (homo ? 1 : 0);
  const cached = ctx.aggCache?.get(key);
  if (cached) return cached;
  const occ = occupiedFamilies(s2, ctx);
  let pool = sidePool(ctx.pools.normal, gen, ctx.itemLevel, occ);
  if (minFloor > 0) pool = pool.filter((m) => (m.ilvl ?? 0) >= minFloor);
  if (homo) {
    const tags = anchorTags(s2, ctx);
    pool = tags.size ? pool.filter((m) => m.tags?.some((g) => tags.has(g))) : pool;
  }
  const lowThr = ctx.lowThr ?? 0;
  const targetW = ctx.targets.map((t, i) => {
    if (t.gen !== gen || s2.targetHits[i] !== "miss") return 0;
    if (t.source !== "normal" && t.source !== "any") return 0;
    return targetWeight(pool, t);
  });
  let fillLow = 0, fillHigh = 0;
  for (const m of pool) {
    const isTargetMod = ctx.targets.some((t, i) => s2.targetHits[i] === "miss" && t.gen === gen && (t.source === "normal" || t.source === "any") && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier));
    if (isTargetMod) continue;
    if (m.ilvl < lowThr) fillLow += m.weight;
    else fillHigh += m.weight;
  }
  const agg = { total: weightOf(pool), targetW, fillLow, fillHigh };
  ctx.aggCache?.set(key, agg);
  return agg;
}
function addOneWord(s2, gen, ctx, transform = (x) => x, minFloor = 0, homo = false) {
  const use = slotUsage(s2, ctx.targets);
  if ((gen === "prefix" ? use.prefix : use.suffix) >= sideCap(s2, gen)) return [];
  const a = poolAgg(s2, gen, ctx, minFloor, homo);
  if (a.total <= 0) return [];
  const out = [];
  a.targetW.forEach((w, i) => {
    if (w > 0) out.push({ prob: w / a.total, next: transform(withHit(s2, i, "hit")) });
  });
  if (a.fillLow / a.total > 1e-9) out.push({ prob: a.fillLow / a.total, next: transform(withFill(s2, gen, "low")) });
  if (a.fillHigh / a.total > 1e-9) out.push({ prob: a.fillHigh / a.total, next: transform(withFill(s2, gen, "high")) });
  return out;
}
function addTwoWords(s2, gen, ctx, minFloor, homo = false) {
  const out = [];
  for (const f of addOneWord(s2, gen, ctx, (x) => x, minFloor, homo)) {
    const second = addOneWord(f.next, gen, ctx, (x) => x, minFloor, homo);
    if (!second.length) out.push(f);
    else for (const g of second) out.push({ prob: f.prob * g.prob, next: g.next });
  }
  return mergeTransitions(out);
}
function addOneWordAnySide(s2, ctx, transform, minFloor = 0, homo = false) {
  const use = slotUsage(s2, ctx.targets);
  const empty = { total: 0, targetW: [], fillLow: 0, fillHigh: 0 };
  const aP = use.prefix < sideCap(s2, "prefix") ? poolAgg(s2, "prefix", ctx, minFloor, homo) : empty;
  const aS = use.suffix < sideCap(s2, "suffix") ? poolAgg(s2, "suffix", ctx, minFloor, homo) : empty;
  const total = aP.total + aS.total;
  if (total <= 0) return [];
  const out = [];
  const sideBranches = (gen, a) => {
    a.targetW.forEach((w, i) => {
      if (w > 0) out.push({ prob: w / total, next: transform(withHit(s2, i, "hit")) });
    });
    if (a.fillLow / total > 1e-9) out.push({ prob: a.fillLow / total, next: transform(withFill(s2, gen, "low")) });
    if (a.fillHigh / total > 1e-9) out.push({ prob: a.fillHigh / total, next: transform(withFill(s2, gen, "high")) });
  };
  sideBranches("prefix", aP);
  sideBranches("suffix", aS);
  return out;
}
function deleteDistribution(s2, ctx, gen) {
  const hitIdx = s2.targetHits.map((h, i) => h === "hit" ? i : -1).filter((i) => i >= 0 && ctx.targets[i].source !== "socket" && (!gen || ctx.targets[i].gen === gen));
  const cells = [];
  for (const g of ["prefix", "suffix"]) {
    if (gen && g !== gen) continue;
    for (const tier of ["low", "high"]) {
      const n = s2[FILL_KEY[g][tier]];
      if (n > 0) cells.push({ n, make: () => dropFill(s2, g, tier) });
    }
  }
  const N = cells.reduce((a, c) => a + c.n, 0) + hitIdx.length;
  if (N <= 0) return [];
  const out = cells.map((c) => ({ prob: c.n / N, afterDel: c.make() }));
  for (const i of hitIdx) out.push({ prob: 1 / N, afterDel: withHit(s2, i, "miss") });
  return out;
}
function whittleDelete(s2, ctx) {
  const cells = [];
  for (const g of ["prefix", "suffix"]) {
    const n = s2[FILL_KEY[g].low];
    if (n > 0) cells.push({ n, make: () => dropFill(s2, g, "low") });
  }
  const NLow = cells.reduce((a, c) => a + c.n, 0);
  if (NLow > 0) return cells.map((c) => ({ prob: c.n / NLow, afterDel: c.make() }));
  return deleteDistribution(s2, ctx);
}
function fractureBranches(s2, targets) {
  const hits = s2.targetHits.map((h, i) => h === "hit" ? i : -1).filter((i) => i >= 0 && targets[i].source !== "socket");
  const fills = fillOf(s2, "prefix") + fillOf(s2, "suffix");
  const N = hits.length + fills;
  if (N <= 0) return [];
  const out = hits.map((i) => ({ prob: 1 / N, next: { ...withHit(s2, i, "hit-fractured"), fractureUsed: true } }));
  if (fills > 0) out.push({ prob: fills / N, next: { ...s2, fractureUsed: true } });
  return out;
}
var hitCount = (x) => x.targetHits.filter((h) => h !== "miss").length;
function foldLock(s2, action, raw) {
  if (!action.lock || !raw.length) return raw;
  const cur = hitCount(s2);
  const forward = action.kind === "fracture" ? raw.filter((t) => t.next.targetHits.some((h, i) => h === "hit-fractured" && s2.targetHits[i] === "hit")) : raw.filter((t) => hitCount(t.next) > cur);
  const pF = forward.reduce((a, t) => a + t.prob, 0);
  if (pF <= 1e-12) return [];
  action.lockTries = 1 / pF;
  return forward.map((t) => ({ prob: t.prob / pF, next: t.next }));
}
var setHitById = (s2, ctx, targetId) => {
  const i = ctx.targets.findIndex((t) => t.targetId === targetId);
  if (i < 0) return s2;
  const th = [...s2.targetHits];
  th[i] = "hit";
  return { ...s2, targetHits: th };
};
var removeOneFill = (s2) => {
  for (const k of ["suffixFillLow", "suffixFillHigh", "prefixFillLow", "prefixFillHigh"]) {
    if (s2[k] > 0) return { ...s2, [k]: s2[k] - 1 };
  }
  return s2;
};
var HINEKORA = "Hinekora's Lock";
var lockItems = (action) => action.lock ? [{ currency: HINEKORA, count: Math.max(1, action.lockTries ?? 1) }] : [];
var targetById = (targets, id) => targets.find((t) => t.targetId === id);
var MACRO_KINDS = /* @__PURE__ */ new Set([
  "essence",
  "perfect-essence",
  "desecrate",
  "socket",
  "serle",
  "astrid"
]);
var MDP_CURRENCY = {
  transmute: "Orb of Transmutation",
  alchemy: "Orb of Alchemy",
  augment: "Orb of Augmentation",
  regal: "Regal Orb",
  exalt: "Exalted Orb",
  chaos: "Chaos Orb",
  annul: "Orb of Annulment",
  essence: "Essence",
  "perfect-essence": "Perfect Essence",
  desecrate: "Abyssal Bone",
  socket: "Artificer's Orb",
  fracture: "Fracturing Orb",
  serle: "Serle's Triumph",
  astrid: "Astrid's Creativity"
};

// desktop/src/shared/craft-solver/mdp/behaviors/transmute.ts
var transmute = {
  kind: "transmute",
  enumerate(s2, _ctx) {
    if (s2.rarity !== "normal") return [];
    return [{ kind: "transmute", label: "\u8715\u53D8\u77F3" }];
  },
  transitions(s2, _a, ctx) {
    return mergeTransitions(addOneWordAnySide(s2, ctx, asMagic));
  },
  costItems() {
    return [{ currency: "Orb of Transmutation", count: 1 }];
  },
  effect() {
    return { setRarity: "magic", added: { side: "random", count: 1 } };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/augment.ts
var augment = {
  kind: "augment",
  enumerate(s2, ctx) {
    if (s2.rarity !== "magic") return [];
    if (ctx.total < 2) return [{ kind: "augment", label: "\u589E\u5E45\u77F3" }];
    return [];
  },
  transitions(s2, _a, ctx) {
    return mergeTransitions(addOneWordAnySide(s2, ctx, (x) => x));
  },
  costItems() {
    return [{ currency: "Orb of Augmentation", count: 1 }];
  },
  effect() {
    return { added: { side: "random", count: 1 } };
  }
};

// desktop/src/shared/craft-solver/omens.ts
var OMEN_EXALT = {
  prefix: "Omen of Sinistral Exaltation",
  suffix: "Omen of Dextral Exaltation"
};
var OMEN_CRYSTAL = {
  prefix: "Omen of Sinistral Crystallisation",
  suffix: "Omen of Dextral Crystallisation"
};
var OMEN_HOMOGENISING = "Omen of Homogenising Exaltation";
var OMEN_ERASE = {
  prefix: "Omen of Sinistral Erasure",
  suffix: "Omen of Dextral Erasure"
};
var OMEN_ANNUL = {
  prefix: "Omen of Sinistral Annulment",
  suffix: "Omen of Dextral Annulment"
};
var OMEN_CROWN = {
  prefix: "Omen of Sinistral Coronation",
  suffix: "Omen of Dextral Coronation"
};
var OMEN_ALCH = {
  prefix: "Omen of Sinistral Alchemy",
  suffix: "Omen of Dextral Alchemy"
};
var OMEN_NECRO = {
  prefix: "Omen of Sinistral Necromancy",
  suffix: "Omen of Dextral Necromancy"
};
var OMEN_GREATER_EXALT = "Omen of Greater Exaltation";
var OMEN_WHITTLE = "Omen of Whittling";
var OMEN_GREATER_ANNUL = "Omen of Greater Annulment";
var OMEN_HOMO_CROWN = "Omen of Homogenising Coronation";
var OMEN_ECHOES = "Omen of Abyssal Echoes";
var OMEN_LICH = {
  "Ulaman's": "Omen of the Sovereign",
  "Amanamu's": "Omen of the Liege",
  "Kurgal's": "Omen of the Blackblooded"
};

// desktop/src/shared/craft-solver/mdp/behaviors/regal.ts
var regal = {
  kind: "regal",
  enumerate(s2, ctx) {
    if (s2.rarity !== "magic") return [];
    const acts = [];
    const openOn = (gen) => gen === "prefix" ? ctx.openPrefix : ctx.openSuffix;
    for (const gen of [void 0, "prefix", "suffix"]) {
      for (const homo of ctx.homogenisingOk && ctx.anchored ? [false, true] : [false]) {
        if (gen && (!openOn(gen) || !ctx.missGen.has(gen))) continue;
        acts.push({ kind: "regal", label: "\u5BCC\u8C6A\u77F3", ...gen ? { gen } : {}, ...homo ? { homogenising: true } : {} });
      }
    }
    return acts;
  },
  transitions(s2, action, ctx) {
    return mergeTransitions(action.gen ? addOneWord(s2, action.gen, ctx, asRare, 0, !!action.homogenising) : addOneWordAnySide(s2, ctx, asRare, 0, !!action.homogenising));
  },
  costItems(action) {
    const items = [{ currency: "Regal Orb", count: 1 }];
    if (action.gen) items.push({ currency: OMEN_CROWN[action.gen], count: 1 });
    if (action.homogenising) items.push({ currency: OMEN_HOMO_CROWN, count: 1 });
    return items;
  },
  effect(action) {
    return { setRarity: "rare", added: { side: action.gen ?? "random", count: 1, ...action.homogenising ? { homogenising: true } : {} } };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/alchemy.ts
var alchemy = {
  kind: "alchemy",
  enumerate(s2, _ctx) {
    if (s2.rarity !== "normal" && s2.rarity !== "magic") return [];
    return [void 0, "prefix", "suffix"].map((gen) => ({ kind: "alchemy", label: "\u70B9\u91D1\u77F3", ...gen ? { gen } : {} }));
  },
  transitions(s2, action, ctx) {
    const use0 = slotUsage(s2, ctx.targets);
    const need = Math.max(0, 4 - (use0.prefix + use0.suffix));
    let cur = [{ prob: 1, next: asRare(s2) }];
    for (let k = 0; k < need; k++) {
      const step = [];
      for (const t of cur) {
        let added;
        if (action.gen) {
          const useNow = slotUsage(t.next, ctx.targets);
          const sideFree = (action.gen === "prefix" ? useNow.prefix : useNow.suffix) < sideCap(t.next, action.gen);
          added = sideFree ? addOneWord(t.next, action.gen, ctx) : addOneWordAnySide(t.next, ctx, (x) => x);
        } else {
          added = addOneWordAnySide(t.next, ctx, (x) => x);
        }
        if (!added.length) {
          step.push(t);
          continue;
        }
        for (const a of added) step.push({ prob: t.prob * a.prob, next: a.next });
      }
      cur = mergeTransitions(step);
    }
    return cur;
  },
  costItems(action) {
    const items = [{ currency: "Orb of Alchemy", count: 1 }];
    if (action.gen) items.push({ currency: OMEN_ALCH[action.gen], count: 1 });
    return items;
  },
  effect(action) {
    return { setRarity: "rare", added: { side: action.gen ?? "both", count: 4 } };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/essence.ts
var essence = {
  kind: "essence",
  enumerate(s2, ctx) {
    if (s2.rarity !== "magic") return [];
    if (s2.craftedCount >= craftedCap(s2)) return [];
    const acts = [];
    for (const t of ctx.missing) if (essenceCoversTarget(ctx.pools.essence, t, false)) acts.push({ kind: "essence", label: "\u7CBE\u9AD3", gen: t.gen, targetId: t.targetId });
    return acts;
  },
  transitions(s2, action, ctx) {
    const n = { ...setHitById(s2, ctx, action.targetId), rarity: "rare", craftedCount: s2.craftedCount + 1 };
    return [{ prob: 1, next: n }];
  },
  costItems(action, ctx) {
    const t = targetById(ctx.targets, action.targetId);
    const ess = t ? ctx.pools.essence.find((e) => e.isPerfect === false && e.gen === t.gen && (e.statId === t.statId || e.family === t.family)) : void 0;
    return [{ currency: ess?.essenceName ?? MDP_CURRENCY.essence, count: 1 }];
  },
  effect(action) {
    return { setRarity: "rare", added: { side: action.gen, count: 1, ...action.targetId ? { guaranteedTargetId: action.targetId } : {} }, slots: ["crafted"] };
  }
};

// desktop/src/shared/craft-solver/catalog.ts
var EXALT_VARIANTS = [
  { name: "Exalted Orb", minModLevel: 0 },
  { name: "Greater Exalted Orb", minModLevel: 35 },
  { name: "Perfect Exalted Orb", minModLevel: 50 }
];
var EXALT_FLOORS = EXALT_VARIANTS.filter((v) => v.minModLevel > 0).map((v) => ({ name: v.name, floor: v.minModLevel }));
var CHAOS_FLOORS = [
  { name: "Greater Chaos Orb", floor: 35 },
  { name: "Perfect Chaos Orb", floor: 50 }
];
var BONE_ARMOUR = /* @__PURE__ */ new Set(["Buckler", "Focus", "Shield", "Helmet", "Body Armour", "Gloves", "Boots"]);
var BONE_JEWELLERY = /* @__PURE__ */ new Set(["Amulet", "Ring", "Belt", "Talisman"]);
var BONE_JEWEL = /* @__PURE__ */ new Set(["Ruby", "Emerald", "Sapphire", "Diamond", "Time-Lost Ruby", "Time-Lost Emerald", "Time-Lost Sapphire", "Time-Lost Diamond"]);
var BONE_MAP = /* @__PURE__ */ new Set(["Waystone Low", "Waystone Mid", "Waystone Top"]);
function bonePartFor(baseCode) {
  if (BONE_ARMOUR.has(baseCode)) return "rib";
  if (BONE_JEWELLERY.has(baseCode)) return "collarbone";
  if (BONE_JEWEL.has(baseCode)) return "cranium";
  if (BONE_MAP.has(baseCode)) return "vertebrae";
  return "jawbone";
}
function boneLichOk(baseCode) {
  const p = bonePartFor(baseCode);
  return p === "jawbone" || p === "collarbone";
}
var BONE_VARIANTS = [
  { name: "Gnawed Jawbone", part: "jawbone", subtype: "Gnawed", floor: 0 },
  { name: "Gnawed Rib", part: "rib", subtype: "Gnawed", floor: 0 },
  { name: "Gnawed Collarbone", part: "collarbone", subtype: "Gnawed", floor: 0 },
  { name: "Preserved Jawbone", part: "jawbone", subtype: "Preserved", floor: 0 },
  { name: "Preserved Rib", part: "rib", subtype: "Preserved", floor: 0 },
  { name: "Preserved Collarbone", part: "collarbone", subtype: "Preserved", floor: 0 },
  { name: "Preserved Cranium", part: "cranium", subtype: "Preserved", floor: 0 },
  { name: "Preserved Vertebrae", part: "vertebrae", subtype: "Preserved", floor: 0 },
  { name: "Ancient Jawbone", part: "jawbone", subtype: "Ancient", floor: 40 },
  { name: "Ancient Rib", part: "rib", subtype: "Ancient", floor: 40 },
  { name: "Ancient Collarbone", part: "collarbone", subtype: "Ancient", floor: 40 }
];
var BONE_FLOORS = BONE_VARIANTS.filter((v) => v.floor > 0);
function bonesForBase(baseCode) {
  const part = bonePartFor(baseCode);
  return BONE_VARIANTS.filter((v) => v.part === part && (v.subtype === "Preserved" || v.subtype === "Ancient")).sort((a, b) => a.floor - b.floor);
}

// desktop/src/shared/craft-solver/mdp/behaviors/exalt.ts
var exalt = {
  kind: "exalt",
  enumerate(s2, ctx) {
    if (s2.rarity !== "rare") return [];
    const acts = [];
    const openOn = (gen) => gen === "prefix" ? ctx.openPrefix : ctx.openSuffix;
    for (const gen of ["prefix", "suffix"]) {
      if (!openOn(gen) || !ctx.missGen.has(gen)) continue;
      const usedSide = gen === "prefix" ? ctx.use.prefix : ctx.use.suffix;
      const floors = [0, ...EXALT_FLOORS.map((v) => v.floor)];
      const counts = sideCap(s2, gen) - usedSide >= 2 ? [1, 2] : [1];
      const homos = ctx.homogenisingOk && ctx.anchored ? [false, true] : [false];
      for (const floor of floors) for (const count of counts) for (const homo of homos) for (const lock of [false, true]) {
        acts.push({
          kind: "exalt",
          label: "\u5D07\u9AD8\u77F3" + (floor ? "\xB7\u9AD8\u9636" : "") + (count === 2 ? "\xB7\u76DB\u5927" : "") + (homo ? "\xB7\u540C\u5316" : "") + (lock ? "\xB7\u9884\u77E5" : ""),
          gen,
          ...floor ? { minFloor: floor } : {},
          ...count === 2 ? { greater: true } : {},
          ...homo ? { homogenising: true } : {},
          ...lock ? { lock: true } : {}
        });
      }
    }
    return acts;
  },
  transitions(s2, action, ctx) {
    return action.greater ? addTwoWords(s2, action.gen, ctx, action.minFloor ?? 0, !!action.homogenising) : mergeTransitions(addOneWord(s2, action.gen, ctx, (x) => x, action.minFloor ?? 0, !!action.homogenising));
  },
  costItems(action) {
    const orb = EXALT_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? "Exalted Orb";
    const items = [{ currency: orb, count: 1 }];
    if (action.gen) items.push({ currency: OMEN_EXALT[action.gen], count: 1 });
    if (action.greater) items.push({ currency: OMEN_GREATER_EXALT, count: 1 });
    if (action.homogenising) items.push({ currency: OMEN_HOMOGENISING, count: 1 });
    return [...items, ...lockItems(action)];
  },
  effect(action) {
    return {
      added: {
        side: action.gen,
        count: action.greater ? 2 : 1,
        ...action.minFloor ? { minFloor: action.minFloor } : {},
        ...action.homogenising ? { homogenising: true } : {}
      }
    };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/chaos.ts
var chaos = {
  kind: "chaos",
  enumerate(s2, ctx) {
    if (s2.rarity !== "rare" || ctx.total < 1) return [];
    const acts = [];
    for (const removal of [void 0, "prefix", "suffix", "whittle"]) {
      if ((removal === "prefix" || removal === "suffix") && (removal === "prefix" ? ctx.use.prefix : ctx.use.suffix) === 0) continue;
      for (const floor of [0, ...CHAOS_FLOORS.map((v) => v.floor)]) for (const lock of [false, true]) {
        acts.push({
          kind: "chaos",
          label: "\u6DF7\u6C8C\u77F3" + (removal === "whittle" ? "\xB7\u524A\u5207" : removal ? "\xB7\u62B9\u9664" : "") + (floor ? "\xB7\u9AD8\u9636" : "") + (lock ? "\xB7\u9884\u77E5" : ""),
          ...removal ? { removal } : {},
          ...floor ? { minFloor: floor } : {},
          ...lock ? { lock: true } : {}
        });
      }
    }
    return acts;
  },
  transitions(s2, action, ctx) {
    const dels = action.removal === "whittle" ? whittleDelete(s2, ctx) : deleteDistribution(s2, ctx, action.removal === "prefix" || action.removal === "suffix" ? action.removal : void 0);
    const floor = action.minFloor ?? 0;
    const cache = ctx.chaosAddCache;
    const out = [];
    for (const d of dels) {
      const key = packState(d.afterDel) * 64 + floor;
      let adds = cache?.get(key);
      if (!adds) {
        adds = mergeTransitions(addOneWordAnySide(d.afterDel, ctx, (x) => x, floor));
        cache?.set(key, adds);
      }
      if (!adds.length) {
        out.push({ prob: d.prob, next: d.afterDel });
        continue;
      }
      for (const a of adds) out.push({ prob: d.prob * a.prob, next: a.next });
    }
    return mergeTransitions(out);
  },
  costItems(action) {
    const orb = CHAOS_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? "Chaos Orb";
    const items = [{ currency: orb, count: 1 }];
    if (action.removal === "whittle") items.push({ currency: OMEN_WHITTLE, count: 1 });
    else if (action.removal) items.push({ currency: OMEN_ERASE[action.removal], count: 1 });
    return [...items, ...lockItems(action)];
  },
  effect(action) {
    const side = action.removal ?? "random";
    return {
      removed: { side, count: 1 },
      added: { side: "random", count: 1, ...action.minFloor ? { minFloor: action.minFloor } : {} }
    };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/annul.ts
var annul = {
  kind: "annul",
  enumerate(s2, ctx) {
    if (s2.rarity !== "rare" || ctx.total < 1) return [];
    const acts = [];
    for (const gen of [void 0, "prefix", "suffix"]) {
      if (gen && (gen === "prefix" ? ctx.use.prefix : ctx.use.suffix) === 0) continue;
      for (const two of ctx.total >= 2 ? [false, true] : [false]) {
        acts.push({ kind: "annul", label: "\u6E6E\u706D\u77F3" + (gen ? "\xB7\u5E9F\u6B62" : "") + (two ? "\xB7\u5927\u5E45" : ""), ...gen ? { gen } : {}, ...two ? { annulCount: 2 } : {} });
      }
    }
    return acts;
  },
  transitions(s2, action, ctx) {
    let cur = deleteDistribution(s2, ctx, action.gen).map((d) => ({ prob: d.prob, next: d.afterDel }));
    if (action.annulCount === 2) {
      const step = [];
      for (const t of cur) {
        const second = deleteDistribution(t.next, ctx, action.gen);
        if (!second.length) {
          step.push(t);
          continue;
        }
        for (const d of second) step.push({ prob: t.prob * d.prob, next: d.afterDel });
      }
      cur = step;
    }
    return mergeTransitions(cur);
  },
  costItems(action) {
    const items = [{ currency: "Orb of Annulment", count: 1 }];
    if (action.gen) items.push({ currency: OMEN_ANNUL[action.gen], count: 1 });
    if (action.annulCount === 2) items.push({ currency: OMEN_GREATER_ANNUL, count: 1 });
    return items;
  },
  effect(action) {
    return { removed: { side: action.gen ?? "random", count: action.annulCount ?? 1 } };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/perfect-essence.ts
var perfectEssence = {
  kind: "perfect-essence",
  enumerate(s2, ctx) {
    if (s2.rarity !== "rare") return [];
    if (ctx.total < 1 || s2.craftedCount >= craftedCap(s2)) return [];
    const acts = [];
    for (const t of ctx.missing) if (essenceCoversTarget(ctx.pools.essence, t, true)) acts.push({ kind: "perfect-essence", label: "\u5B8C\u7F8E\u7CBE\u9AD3", gen: t.gen, targetId: t.targetId });
    return acts;
  },
  transitions(s2, action, ctx) {
    const n = { ...setHitById(removeOneFill(s2), ctx, action.targetId), craftedCount: s2.craftedCount + 1 };
    return [{ prob: 1, next: n }];
  },
  costItems(action, ctx) {
    const t = targetById(ctx.targets, action.targetId);
    const ess = t ? ctx.pools.essence.find((e) => e.isPerfect === true && e.gen === t.gen && (e.statId === t.statId || e.family === t.family)) : void 0;
    const items = [{ currency: ess?.essenceName ?? MDP_CURRENCY["perfect-essence"], count: 1 }];
    if (t) items.push({ currency: OMEN_CRYSTAL[t.gen], count: 1 });
    return items;
  },
  effect(action) {
    return {
      added: { side: action.gen, count: 1, ...action.targetId ? { guaranteedTargetId: action.targetId } : {} },
      removed: { side: "random", count: 1 },
      slots: ["crafted"]
    };
  }
};

// desktop/src/shared/craft-solver/pool.ts
function revealHitChance(singleHit, choices = 3) {
  if (singleHit <= 0) return 0;
  if (singleHit >= 1) return 1;
  return 1 - Math.pow(1 - singleHit, choices);
}

// desktop/src/shared/craft-solver/mdp/behaviors/desecrate.ts
var boneFor = (baseCode, minFloor = 0) => {
  const variants = bonesForBase(baseCode);
  const v = variants.find((x) => x.floor === minFloor) ?? variants.find((x) => x.floor === 0) ?? variants[0];
  return v?.name ?? "Preserved Jawbone";
};
var lichOk = (baseCode) => boneLichOk(baseCode);
var desecrateReveals = (pools, t, echoes, minFloor = 0) => {
  if (!t) return 1;
  const side = [...pools.normal, ...pools.desecrated].filter((m) => m.gen === t.gen && m.ilvl >= minFloor);
  const total = side.reduce((a, m) => a + m.weight, 0);
  const tw = side.filter((m) => (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)).reduce((a, m) => a + m.weight, 0);
  if (total <= 0 || tw <= 0) return 1;
  const p3 = revealHitChance(tw / total, 3);
  const p = echoes ? 1 - (1 - p3) * (1 - p3) : p3;
  return p > 0 ? 1 / p : 1;
};
var lichOmenFor = (pools, t) => {
  if (!t) return null;
  const m = pools.desecrated.find((x) => x.gen === t.gen && (x.statId === t.statId || x.family === t.family));
  if (!m?.name) return null;
  for (const [prefix, omen] of Object.entries(OMEN_LICH)) if (m.name.startsWith(prefix)) return omen;
  return null;
};
var desecrate = {
  kind: "desecrate",
  enumerate(s2, ctx) {
    if (s2.rarity !== "rare" || s2.desecratedUsed) return [];
    const acts = [];
    const openOn = (gen) => gen === "prefix" ? ctx.openPrefix : ctx.openSuffix;
    for (const t of ctx.missing) if (openOn(t.gen) && desecrateCoversTarget([...ctx.pools.normal, ...ctx.pools.desecrated], t)) {
      for (const floor of ctx.boneFloors) for (const echoes of [false, true]) {
        acts.push({
          kind: "desecrate",
          label: "\u9057\u9AA8\u4EB5\u6E0E" + (floor ? "\xB7\u53E4\u8001" : "") + (echoes ? "\xB7\u56DE\u54CD" : ""),
          gen: t.gen,
          targetId: t.targetId,
          ...floor ? { minFloor: floor } : {},
          ...echoes ? { echoes: true } : {}
        });
      }
    }
    return acts;
  },
  transitions(s2, action, ctx) {
    const n = { ...setHitById(s2, ctx, action.targetId), desecratedUsed: true };
    return [{ prob: 1, next: n }];
  },
  costItems(action, ctx) {
    const t = targetById(ctx.targets, action.targetId);
    const lich = lichOk(ctx.baseCode) ? lichOmenFor(ctx.pools, t) : null;
    const reveals = lich ? 1 : desecrateReveals(ctx.pools, t, !!action.echoes, action.minFloor ?? 0);
    const items = [{ currency: boneFor(ctx.baseCode, action.minFloor ?? 0), count: reveals }];
    if (t?.gen) items.push({ currency: OMEN_NECRO[t.gen], count: reveals });
    if (lich) items.push({ currency: lich, count: 1 });
    if (action.echoes && !lich) items.push({ currency: OMEN_ECHOES, count: reveals });
    return items;
  },
  effect(action) {
    return { added: { side: action.gen, count: 1, ...action.targetId ? { guaranteedTargetId: action.targetId } : {} }, slots: ["desecrated"] };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/fracture.ts
var fracture = {
  kind: "fracture",
  enumerate(s2, ctx) {
    if (s2.rarity !== "rare") return [];
    if (s2.fractureUsed || ctx.total < 4 || !s2.targetHits.some((h) => h === "hit")) return [];
    return [false, true].map((lock) => ({ kind: "fracture", label: "\u5206\u88C2\u77F3" + (lock ? "\xB7\u9884\u77E5" : ""), ...lock ? { lock: true } : {} }));
  },
  transitions(s2, _a, ctx) {
    return fractureBranches(s2, ctx.targets);
  },
  costItems(action) {
    return [{ currency: "Fracturing Orb", count: 1 }, ...lockItems(action)];
  },
  effect() {
    return { slots: ["fracture"] };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/socket.ts
var socket = {
  kind: "socket",
  enumerate(_s, ctx) {
    const acts = [];
    for (const t of ctx.missing) if (t.source === "socket" && socketCoversTarget(ctx.pools.socket, t)) acts.push({ kind: "socket", label: "\u7B26\u6587/\u9B42\u6838", gen: t.gen, targetId: t.targetId });
    return acts;
  },
  transitions(s2, action, ctx) {
    return [{ prob: 1, next: setHitById(s2, ctx, action.targetId) }];
  },
  costItems(action, ctx) {
    const t = targetById(ctx.targets, action.targetId);
    const rune = t ? ctx.pools.socket.find((sk) => sk.statId === t.statId) : void 0;
    const items = [{ currency: MDP_CURRENCY.socket, count: 1 }];
    if (rune) items.push({ currency: rune.name, count: 1 });
    return items;
  },
  effect(action) {
    return { added: { side: action.gen, count: 1, ...action.targetId ? { guaranteedTargetId: action.targetId } : {} }, slots: ["socket"] };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/serle.ts
var serle = {
  kind: "serle",
  enumerate(s2, ctx) {
    if (s2.serleUsed || !ctx.missGen.has("suffix")) return [];
    return [{ kind: "serle", label: "\u745F\u96F7\u7684\u51EF\u65CB(+1\u540E\u7F00)" }];
  },
  transitions(s2, _a, _ctx) {
    return [{ prob: 1, next: { ...s2, serleUsed: true } }];
  },
  costItems() {
    return [{ currency: "Serle's Triumph", count: 1 }, { currency: MDP_CURRENCY.socket, count: 1 }];
  },
  effect() {
    return { slots: ["capSuffix"] };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/astrid.ts
var astrid = {
  kind: "astrid",
  enumerate(s2, ctx) {
    if (s2.astridUsed || s2.craftedCount < craftedCap(s2)) return [];
    if (!ctx.missing.some((t) => essenceCoversTarget(ctx.pools.essence, t, true) || s2.rarity === "magic" && essenceCoversTarget(ctx.pools.essence, t, false))) return [];
    return [{ kind: "astrid", label: "\u963F\u65AF\u5782\u5FB7\u7684\u521B\u9020(\u5DE5\u827A+1)" }];
  },
  transitions(s2, _a, _ctx) {
    return [{ prob: 1, next: { ...s2, astridUsed: true } }];
  },
  costItems() {
    return [{ currency: "Astrid's Creativity", count: 1 }, { currency: MDP_CURRENCY.socket, count: 1 }];
  },
  effect() {
    return { slots: ["capCrafted"] };
  }
};

// desktop/src/shared/craft-solver/mdp/behaviors/registry.ts
var REGISTRY_ORDER = [
  transmute,
  augment,
  regal,
  alchemy,
  essence,
  exalt,
  chaos,
  annul,
  perfectEssence,
  desecrate,
  fracture,
  socket,
  serle,
  astrid
];
var REGISTRY = Object.fromEntries(
  REGISTRY_ORDER.map((b) => [b.kind, b])
);

// desktop/src/shared/craft-solver/mdp/actions.ts
function enumerateActions(s2, targets, pools, homogenisingOk = false, boneFloors = [0]) {
  if (s2.corrupted) return [];
  const missing = targets.filter((_, i) => s2.targetHits[i] === "miss");
  if (missing.length === 0) return [];
  const use = slotUsage(s2, targets);
  const ctx = {
    targets,
    pools,
    homogenisingOk,
    boneFloors,
    missing,
    use,
    openPrefix: use.prefix < sideCap(s2, "prefix"),
    openSuffix: use.suffix < sideCap(s2, "suffix"),
    total: use.prefix + use.suffix,
    missGen: new Set(missing.map((t) => t.gen)),
    anchored: s2.targetHits.some((h) => h !== "miss")
    // 同化需要锚点(§4.3-A 忽略填充 tag)
  };
  const acts = [];
  for (const b of REGISTRY_ORDER) acts.push(...b.enumerate(s2, ctx));
  return acts;
}

// desktop/src/shared/craft-solver/mdp/cost.ts
function mdpCostItems(action, targets, pools, baseCode) {
  return REGISTRY[action.kind].costItems(action, { targets, pools, baseCode });
}

// desktop/src/shared/craft-solver/mdp/transition.ts
function lowThreshold(targets, pools) {
  let thr = Infinity;
  for (const t of targets) {
    for (const m of [...pools.normal, ...pools.desecrated]) {
      if (m.gen === t.gen && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)) thr = Math.min(thr, m.ilvl);
    }
  }
  return Number.isFinite(thr) ? thr : 0;
}
var LOCKABLE_KIND = { exalt: 1, chaos: 2, fracture: 3 };
var GEN_N = { prefix: 1, suffix: 2 };
var REMOVAL_N = { prefix: 1, suffix: 2, whittle: 3 };
function applyAction(s2, action, ctx) {
  if (MACRO_KINDS.has(action.kind)) return [];
  const kindN = LOCKABLE_KIND[action.kind];
  const cache = kindN != null ? ctx.rawCache : void 0;
  let raw;
  let key = 0;
  if (cache) {
    key = (((kindN * 4 + (action.gen ? GEN_N[action.gen] : 0)) * 64 + (action.minFloor ?? 0)) * 8 + (action.greater ? 4 : 0) + (action.homogenising ? 2 : 0) + (action.echoes ? 1 : 0)) * 4 + (action.removal ? REMOVAL_N[action.removal] : 0);
    raw = cache.get(key);
  }
  if (!raw) {
    raw = REGISTRY[action.kind].transitions(s2, action, ctx);
    cache?.set(key, raw);
  }
  return foldLock(s2, action, raw);
}

// desktop/src/shared/craft-solver/mdp/macro.ts
function applyMacro(s2, action, ctx) {
  return MACRO_KINDS.has(action.kind) ? REGISTRY[action.kind].transitions(s2, action, ctx) : [];
}

// desktop/src/shared/craft-solver/mdp/step.ts
function transition(s2, action, ctx) {
  const m = applyMacro(s2, action, ctx);
  return m.length ? m : applyAction(s2, action, ctx);
}

// desktop/src/shared/craft-solver/mdp2/states.ts
var F_RARITY = 0;
var F_CORRUPTED = 1;
var F_CRAFTED = 2;
var F_ASTRID = 3;
var F_SERLE = 4;
var F_DESECRATED = 5;
var F_FRACTURE = 6;
var F_HIT0 = 7;
var RARITY_NAME = ["normal", "magic", "rare"];
var HIT_NAME = ["miss", "hit", "hit-fractured"];
function makeLayout(targetCount) {
  const T = targetCount;
  const NF = 11 + T;
  const radix = new Int32Array(NF);
  const diffRadix = new Int32Array(NF);
  const diffBias = new Int32Array(NF);
  const head = [3, 2, 4, 2, 2, 2, 2];
  for (let i = 0; i < 7; i++) {
    radix[i] = head[i];
    diffRadix[i] = head[i] * 2 - 1;
    diffBias[i] = head[i] - 1;
  }
  for (let i = 0; i < T; i++) {
    radix[F_HIT0 + i] = 3;
    diffRadix[F_HIT0 + i] = 5;
    diffBias[F_HIT0 + i] = 2;
  }
  for (let i = 0; i < 4; i++) {
    const k = F_HIT0 + T + i;
    radix[k] = 8;
    diffRadix[k] = 15;
    diffBias[k] = 7;
  }
  const place = new Float64Array(NF);
  let p = 1;
  for (let i = NF - 1; i >= 0; i--) {
    place[i] = p;
    p *= radix[i];
  }
  let span = 1;
  for (let i = 0; i < NF; i++) span *= diffRadix[i];
  if (span > Number.MAX_SAFE_INTEGER) throw new Error(`mdp2: \u76EE\u6807\u6570 ${T} \u7684\u5DEE\u5411\u91CF\u8FDB\u5236\u4E58\u79EF ${span} \u8D85\u8FC7 2^53`);
  return { targetCount: T, fieldCount: NF, fillBase: F_HIT0 + T, radix, place, diffRadix, diffBias, diffSpan: span };
}
function decodeState(layout, packed, out) {
  let acc = packed;
  for (let i = layout.fieldCount - 1; i >= 0; i--) {
    const r = layout.radix[i];
    const d = acc % r;
    out[i] = d;
    acc = (acc - d) / r;
  }
}
function fieldsToAbstract(layout, fields) {
  const T = layout.targetCount;
  const hits = new Array(T);
  for (let i = 0; i < T; i++) hits[i] = HIT_NAME[fields[F_HIT0 + i]];
  const fb = layout.fillBase;
  return {
    rarity: RARITY_NAME[fields[F_RARITY]],
    corrupted: fields[F_CORRUPTED] === 1,
    craftedCount: fields[F_CRAFTED],
    astridUsed: fields[F_ASTRID] === 1,
    serleUsed: fields[F_SERLE] === 1,
    desecratedUsed: fields[F_DESECRATED] === 1,
    fractureUsed: fields[F_FRACTURE] === 1,
    targetHits: hits,
    prefixFillLow: fields[fb],
    prefixFillHigh: fields[fb + 1],
    suffixFillLow: fields[fb + 2],
    suffixFillHigh: fields[fb + 3]
  };
}
function encodeDiff(layout, src, dst) {
  let acc = 0;
  for (let i = 0; i < layout.fieldCount; i++) acc = acc * layout.diffRadix[i] + (dst[i] - src[i] + layout.diffBias[i]);
  return acc;
}
function decodeDiff(layout, code, out) {
  let acc = code;
  for (let i = layout.fieldCount - 1; i >= 0; i--) {
    const r = layout.diffRadix[i];
    const d = acc % r;
    out[i] = d - layout.diffBias[i];
    acc = (acc - d) / r;
  }
}
var hashKey = (key) => {
  const lo = key % 4294967296;
  let h = Math.imul(lo | 0, 2654435761) ^ Math.imul((key - lo) / 4294967296 | 0, 2246822519);
  h ^= h >>> 15;
  h = Math.imul(h, 625341585);
  h ^= h >>> 13;
  return h;
};
var PackedTable = class {
  slots;
  mask;
  keys;
  size = 0;
  constructor(initialSlots = 1024) {
    let cap = 16;
    while (cap < initialSlots) cap *= 2;
    this.slots = new Int32Array(cap).fill(-1);
    this.mask = cap - 1;
    this.keys = new Float64Array(cap >> 1);
  }
  /** 查找已有 id；不存在返回 -1 */
  find(key) {
    let i = hashKey(key) & this.mask;
    for (; ; ) {
      const id = this.slots[i];
      if (id < 0) return -1;
      if (this.keys[id] === key) return id;
      i = i + 1 & this.mask;
    }
  }
  /** 查找或插入，返回稠密 id */
  intern(key) {
    let i = hashKey(key) & this.mask;
    for (; ; ) {
      const id2 = this.slots[i];
      if (id2 < 0) break;
      if (this.keys[id2] === key) return id2;
      i = i + 1 & this.mask;
    }
    const id = this.size++;
    if (id >= this.keys.length) {
      const nk = new Float64Array(this.keys.length * 2);
      nk.set(this.keys);
      this.keys = nk;
    }
    this.keys[id] = key;
    this.slots[i] = id;
    if (this.size * 2 > this.slots.length) this.rehash();
    return id;
  }
  rehash() {
    const cap = this.slots.length * 2;
    const slots = new Int32Array(cap).fill(-1);
    const mask = cap - 1;
    for (let id = 0; id < this.size; id++) {
      let i = hashKey(this.keys[id]) & mask;
      while (slots[i] >= 0) i = i + 1 & mask;
      slots[i] = id;
    }
    this.slots = slots;
    this.mask = mask;
  }
  /** 槽位表 + 键表的字节数 */
  byteLength() {
    return this.slots.byteLength + this.keys.byteLength;
  }
};

// desktop/src/shared/craft-solver/mdp2/templates.ts
var PAGE_BITS = 16;
var PAGE_SIZE = 1 << PAGE_BITS;
var PAGE_MASK = PAGE_SIZE - 1;
var f64 = new Float64Array(1);
var f64bits = new Uint32Array(f64.buffer);
var TemplateStore = class {
  diffPages = [];
  probPages = [];
  /** 下一个可写分支的全局下标 */
  cursor = 0;
  startArr = new Int32Array(1024);
  countArr = new Int32Array(1024);
  hashArr = new Int32Array(1024);
  slots;
  mask;
  sealed = false;
  size = 0;
  branchTotal = 0;
  constructor() {
    this.slots = new Int32Array(1 << 14).fill(-1);
    this.mask = this.slots.length - 1;
  }
  start(t) {
    return this.startArr[t];
  }
  count(t) {
    return this.countArr[t];
  }
  diffAt(b) {
    return this.diffPages[b >>> PAGE_BITS][b & PAGE_MASK];
  }
  probAt(b) {
    return this.probPages[b >>> PAGE_BITS][b & PAGE_MASK];
  }
  /** 查找或写入一个模板，返回模板 id。diff 必须已按升序排好 */
  intern(diff, prob, n) {
    if (this.sealed) throw new Error("mdp2: \u6A21\u677F\u8868\u5DF2\u5C01\u5B58\uFF0C\u4E0D\u80FD\u518D\u5199\u5165");
    let h = Math.imul(n, 2654435761);
    for (let k = 0; k < n; k++) {
      h = Math.imul(h ^ diff[k], 2654435761);
      f64[0] = prob[k];
      h = Math.imul(h ^ f64bits[0], 2654435761);
      h = Math.imul(h ^ f64bits[1], 2654435761);
    }
    let i = h & this.mask;
    for (; ; ) {
      const t2 = this.slots[i];
      if (t2 < 0) break;
      if (this.hashArr[t2] === h && this.countArr[t2] === n && this.equals(t2, diff, prob, n)) return t2;
      i = i + 1 & this.mask;
    }
    const t = this.size++;
    if (t >= this.startArr.length) {
      const cap = this.startArr.length * 2;
      const ns = new Int32Array(cap);
      ns.set(this.startArr);
      this.startArr = ns;
      const nc = new Int32Array(cap);
      nc.set(this.countArr);
      this.countArr = nc;
      const nh = new Int32Array(cap);
      nh.set(this.hashArr);
      this.hashArr = nh;
    }
    if ((this.cursor & PAGE_MASK) + n > PAGE_SIZE) this.cursor = (this.cursor & ~PAGE_MASK) + PAGE_SIZE;
    while (this.cursor >>> PAGE_BITS >= this.diffPages.length) {
      this.diffPages.push(new Int32Array(PAGE_SIZE));
      this.probPages.push(new Float64Array(PAGE_SIZE));
    }
    const page = this.cursor >>> PAGE_BITS;
    const off = this.cursor & PAGE_MASK;
    const dp = this.diffPages[page];
    const pp = this.probPages[page];
    for (let k = 0; k < n; k++) {
      dp[off + k] = diff[k];
      pp[off + k] = prob[k];
    }
    this.startArr[t] = this.cursor;
    this.countArr[t] = n;
    this.hashArr[t] = h;
    this.cursor += n;
    this.branchTotal += n;
    this.slots[i] = t;
    if (this.size * 2 > this.slots.length) this.rehash();
    return t;
  }
  equals(t, diff, prob, n) {
    const b0 = this.startArr[t];
    const page = this.diffPages[b0 >>> PAGE_BITS];
    const pp = this.probPages[b0 >>> PAGE_BITS];
    const off = b0 & PAGE_MASK;
    for (let k = 0; k < n; k++) {
      if (page[off + k] !== diff[k] || pp[off + k] !== prob[k]) return false;
    }
    return true;
  }
  rehash() {
    const cap = this.slots.length * 2;
    const slots = new Int32Array(cap).fill(-1);
    const mask = cap - 1;
    for (let t = 0; t < this.size; t++) {
      let i = this.hashArr[t] & mask;
      while (slots[i] >= 0) i = i + 1 & mask;
      slots[i] = t;
    }
    this.slots = slots;
    this.mask = mask;
  }
  /** 建图结束后封存：去重用的哈希槽与模板哈希值不再需要，释放掉；封存后 intern 直接抛错 */
  seal() {
    this.sealed = true;
    this.slots = new Int32Array(0);
    this.mask = 0;
    this.hashArr = new Int32Array(0);
  }
  /** 各段字节数（pagesBytes 含页尾留白，usedBytes 只算已写分支） */
  bytes() {
    const pages = this.diffPages.length * PAGE_SIZE * 12;
    const index = this.startArr.byteLength + this.countArr.byteLength + this.hashArr.byteLength;
    return { pages, index, hashTable: this.slots.byteLength, used: this.branchTotal * 12 };
  }
};

// desktop/src/shared/craft-solver/mdp2/graph.ts
var PAGE_BITS2 = 16;
var PAGE_SIZE2 = 1 << PAGE_BITS2;
var PAGE_MASK2 = PAGE_SIZE2 - 1;
var PagedI32 = class {
  pages = [];
  len = 0;
  push(v) {
    if (this.len >>> PAGE_BITS2 >= this.pages.length) this.pages.push(new Int32Array(PAGE_SIZE2));
    this.pages[this.len >>> PAGE_BITS2][this.len & PAGE_MASK2] = v;
    this.len++;
  }
  get(i) {
    return this.pages[i >>> PAGE_BITS2][i & PAGE_MASK2];
  }
  set(i, v) {
    this.pages[i >>> PAGE_BITS2][i & PAGE_MASK2] = v;
  }
  byteLength() {
    return this.pages.length * PAGE_SIZE2 * 4;
  }
  release() {
    this.pages = [];
  }
};
var PagedF32 = class {
  pages = [];
  len = 0;
  push(v) {
    if (this.len >>> PAGE_BITS2 >= this.pages.length) this.pages.push(new Float32Array(PAGE_SIZE2));
    this.pages[this.len >>> PAGE_BITS2][this.len & PAGE_MASK2] = v;
    this.len++;
  }
  get(i) {
    return this.pages[i >>> PAGE_BITS2][i & PAGE_MASK2];
  }
  set(i, v) {
    this.pages[i >>> PAGE_BITS2][i & PAGE_MASK2] = v;
  }
  byteLength() {
    return this.pages.length * PAGE_SIZE2 * 4;
  }
  release() {
    this.pages = [];
  }
};
function popcount(x) {
  let v = x - (x >>> 1 & 1431655765);
  v = (v & 858993459) + (v >>> 2 & 858993459);
  v = v + (v >>> 4) & 252645135;
  return Math.imul(v, 16843009) >>> 24;
}
var RANK_WORDS = 16;
var LockTries = class {
  bits;
  prefix;
  vals;
  count = 0;
  constructor(src, n) {
    const words = n + 31 >>> 5;
    this.bits = new Uint32Array(words);
    this.prefix = new Int32Array(((words + RANK_WORDS - 1) / RANK_WORDS | 0) + 1);
    let c = 0;
    for (let i = 0; i < n; i++) {
      if (src.get(i) !== 0) {
        this.bits[i >>> 5] |= 1 << (i & 31);
        c++;
      }
    }
    this.count = c;
    this.vals = new Float32Array(c);
    let w = 0;
    for (let i = 0; i < n; i++) {
      const v = src.get(i);
      if (v !== 0) this.vals[w++] = v;
    }
    let acc = 0;
    for (let b = 0; b * RANK_WORDS < words; b++) {
      this.prefix[b] = acc;
      for (let t = b * RANK_WORDS; t < Math.min(words, (b + 1) * RANK_WORDS); t++) acc += popcount(this.bits[t]);
    }
    this.prefix[this.prefix.length - 1] = acc;
  }
  at(i) {
    const w = i >>> 5;
    const bit = 1 << (i & 31);
    if ((this.bits[w] & bit) === 0) return 0;
    const b = w / RANK_WORDS | 0;
    let r = this.prefix[b];
    for (let t = b * RANK_WORDS; t < w; t++) r += popcount(this.bits[t]);
    r += popcount(this.bits[w] & bit - 1);
    return this.vals[r];
  }
  byteLength() {
    return this.bits.byteLength + this.prefix.byteLength + this.vals.byteLength;
  }
};
var KINDS = [
  "transmute",
  "alchemy",
  "augment",
  "regal",
  "exalt",
  "chaos",
  "annul",
  "essence",
  "perfect-essence",
  "desecrate",
  "socket",
  "fracture",
  "serle",
  "astrid"
];
var KIND_N = {};
KINDS.forEach((k, i) => {
  KIND_N[k] = i;
});
var GEN_N2 = { prefix: 1, suffix: 2 };
var GEN_OF = [void 0, "prefix", "suffix"];
var REMOVAL_N2 = { prefix: 1, suffix: 2, whittle: 3 };
var REMOVAL_OF = [void 0, "prefix", "suffix", "whittle"];
var FLOOR_RADIX = 128;
var MASK_OF_KIND = {
  transmute: 5,
  alchemy: 5,
  regal: 5,
  augment: 4,
  exalt: 4,
  chaos: 4,
  annul: 3,
  "perfect-essence": 3,
  fracture: 3,
  essence: 2,
  desecrate: 1,
  socket: 1,
  serle: 0,
  astrid: 0
};
var MASK_COUNT = 6;
function maskFields(layout) {
  const T = layout.targetCount;
  const hits = [];
  for (let i = 0; i < T; i++) hits.push(F_HIT0 + i);
  const fills = [layout.fillBase, layout.fillBase + 1, layout.fillBase + 2, layout.fillBase + 3];
  return [
    Int32Array.from([]),
    Int32Array.from(hits),
    Int32Array.from([F_RARITY, ...hits]),
    Int32Array.from([...hits, ...fills]),
    Int32Array.from([F_SERLE, ...hits, ...fills]),
    Int32Array.from([F_RARITY, F_SERLE, ...hits, ...fills])
  ];
}
var KeyCache = class {
  slots;
  mask;
  keyA;
  keyB;
  tpl;
  cost;
  lock;
  capacity;
  released = false;
  size = 0;
  hits = 0;
  misses = 0;
  constructor(capacity) {
    let cap = 1024;
    while (cap < capacity) cap *= 2;
    this.capacity = cap;
    this.slots = new Int32Array(cap * 2).fill(-1);
    this.mask = this.slots.length - 1;
    this.keyA = new Int32Array(cap);
    this.keyB = new Float64Array(cap);
    this.tpl = new Int32Array(cap);
    this.cost = new Float64Array(cap);
    this.lock = new Float32Array(cap);
  }
  hash(a, b) {
    const lo = b % 4294967296;
    let h = Math.imul(a | 0, 2654435761) ^ Math.imul(lo | 0, 2246822519) ^ Math.imul((b - lo) / 4294967296 | 0, 3266489909);
    h ^= h >>> 15;
    h = Math.imul(h, 625341585);
    h ^= h >>> 13;
    return h;
  }
  /** 命中返回条目下标，未命中返回 -1 */
  lookup(a, b) {
    if (this.released) throw new Error("mdp2: \u6A21\u677F\u952E\u7F13\u5B58\u5DF2\u91CA\u653E\uFF0C\u4E0D\u80FD\u518D\u67E5\u8868");
    let i = this.hash(a, b) & this.mask;
    for (; ; ) {
      const e = this.slots[i];
      if (e < 0) {
        this.misses++;
        return -1;
      }
      if (this.keyA[e] === a && this.keyB[e] === b) {
        this.hits++;
        return e;
      }
      i = i + 1 & this.mask;
    }
  }
  put(a, b, tpl, cost, lock) {
    if (this.released) throw new Error("mdp2: \u6A21\u677F\u952E\u7F13\u5B58\u5DF2\u91CA\u653E\uFF0C\u4E0D\u80FD\u518D\u5199\u5165");
    if (this.size >= this.capacity) return;
    let i = this.hash(a, b) & this.mask;
    while (this.slots[i] >= 0) i = i + 1 & this.mask;
    const e = this.size++;
    this.keyA[e] = a;
    this.keyB[e] = b;
    this.tpl[e] = tpl;
    this.cost[e] = cost;
    this.lock[e] = lock;
    this.slots[i] = e;
  }
  byteLength() {
    return this.slots.byteLength + this.keyA.byteLength + this.keyB.byteLength + this.tpl.byteLength + this.cost.byteLength + this.lock.byteLength;
  }
  /** 建图结束后释放（只在建图期有用）；释放后 lookup/put 直接抛错 */
  release() {
    this.released = true;
    this.slots = new Int32Array(0);
    this.keyA = new Int32Array(0);
    this.keyB = new Float64Array(0);
    this.tpl = new Int32Array(0);
    this.cost = new Float64Array(0);
    this.lock = new Float32Array(0);
  }
};
var VERIFY_EVERY = 64;
var VERIFY_FIRST = 16;
var unitCostOf = (a) => a.lock ? Math.max(1, a.lockTries ?? 1) : 1;
function encodeAction(a, targetIdx, targetCount) {
  const floor = a.minFloor ?? 0;
  if (floor < 0 || floor >= FLOOR_RADIX) throw new Error(`mdp2: minFloor ${floor} \u8D85\u51FA\u7F16\u7801\u8303\u56F4`);
  let c = KIND_N[a.kind];
  c = c * 3 + (a.gen ? GEN_N2[a.gen] : 0);
  c = c * FLOOR_RADIX + floor;
  c = c * 2 + (a.greater ? 1 : 0);
  c = c * 2 + (a.homogenising ? 1 : 0);
  c = c * 4 + (a.removal ? REMOVAL_N2[a.removal] : 0);
  c = c * 2 + (a.annulCount === 2 ? 1 : 0);
  c = c * 2 + (a.lock ? 1 : 0);
  c = c * 2 + (a.echoes ? 1 : 0);
  c = c * (targetCount + 1) + (a.targetId != null ? (targetIdx.get(a.targetId) ?? -1) + 1 : 0);
  return c;
}
function decodeActionCode(code, targets) {
  const T = targets.length;
  let c = code;
  const ti = c % (T + 1);
  c = (c - ti) / (T + 1);
  const echoes = c % 2 === 1;
  c = (c - c % 2) / 2;
  const lock = c % 2 === 1;
  c = (c - c % 2) / 2;
  const annul2 = c % 2 === 1;
  c = (c - c % 2) / 2;
  const rem = c % 4;
  c = (c - rem) / 4;
  const homo = c % 2 === 1;
  c = (c - c % 2) / 2;
  const greater = c % 2 === 1;
  c = (c - c % 2) / 2;
  const floor = c % FLOOR_RADIX;
  c = (c - floor) / FLOOR_RADIX;
  const gen = c % 3;
  c = (c - gen) / 3;
  const kind = KINDS[c];
  const removal = REMOVAL_OF[rem];
  const genName = GEN_OF[gen];
  const a = { kind, label: "" };
  if (genName) a.gen = genName;
  if (ti > 0) a.targetId = targets[ti - 1].targetId;
  if (floor) a.minFloor = floor;
  if (greater) a.greater = true;
  if (homo) a.homogenising = true;
  if (removal) a.removal = removal;
  if (annul2) a.annulCount = 2;
  if (lock) a.lock = true;
  if (echoes) a.echoes = true;
  a.label = labelOf(kind, { floor, greater, homo, removal, lock, echoes, gen: genName, annul2 });
  return a;
}
function labelOf(kind, p) {
  switch (kind) {
    case "transmute":
      return "\u8715\u53D8\u77F3";
    case "augment":
      return "\u589E\u5E45\u77F3";
    case "regal":
      return "\u5BCC\u8C6A\u77F3";
    case "alchemy":
      return "\u70B9\u91D1\u77F3";
    case "essence":
      return "\u7CBE\u9AD3";
    case "perfect-essence":
      return "\u5B8C\u7F8E\u7CBE\u9AD3";
    case "socket":
      return "\u7B26\u6587/\u9B42\u6838";
    case "serle":
      return "\u745F\u96F7\u7684\u51EF\u65CB(+1\u540E\u7F00)";
    case "astrid":
      return "\u963F\u65AF\u5782\u5FB7\u7684\u521B\u9020(\u5DE5\u827A+1)";
    case "fracture":
      return "\u5206\u88C2\u77F3" + (p.lock ? "\xB7\u9884\u77E5" : "");
    case "exalt":
      return "\u5D07\u9AD8\u77F3" + (p.floor ? "\xB7\u9AD8\u9636" : "") + (p.greater ? "\xB7\u76DB\u5927" : "") + (p.homo ? "\xB7\u540C\u5316" : "") + (p.lock ? "\xB7\u9884\u77E5" : "");
    case "chaos":
      return "\u6DF7\u6C8C\u77F3" + (p.removal === "whittle" ? "\xB7\u524A\u5207" : p.removal ? "\xB7\u62B9\u9664" : "") + (p.floor ? "\xB7\u9AD8\u9636" : "") + (p.lock ? "\xB7\u9884\u77E5" : "");
    case "annul":
      return "\u6E6E\u706D\u77F3" + (p.gen ? "\xB7\u5E9F\u6B62" : "") + (p.annul2 ? "\xB7\u5927\u5E45" : "");
    case "desecrate":
      return "\u9057\u9AA8\u4EB5\u6E0E" + (p.floor ? "\xB7\u53E4\u8001" : "") + (p.echoes ? "\xB7\u56DE\u54CD" : "");
  }
}
function buildGraph(input, opts = {}) {
  const tStart = Date.now();
  const targets = input.targets;
  const T = targets.length;
  const layout = makeLayout(T);
  const NF = layout.fieldCount;
  const costOf = opts.costOf ?? unitCostOf;
  const keyReuse = opts.keyReuse !== false;
  const stateCap = opts.stateCap ?? 2e5;
  const lowThr = typeof process !== "undefined" && process.env?.MDP_NO_TIER ? 0 : lowThreshold(targets, input.pools);
  const boneFloors = bonesForBase(input.state.baseCode).map((v) => v.floor);
  const ctx = {
    targets,
    pools: input.pools,
    itemLevel: input.state.itemLevel,
    homogenisingOk: opts.homogenisingOk,
    lowThr,
    aggCache: /* @__PURE__ */ new Map()
  };
  const disabledSet = new Set(opts.disabled ?? []);
  const targetIdx = /* @__PURE__ */ new Map();
  targets.forEach((t, i) => targetIdx.set(t.targetId, i));
  const states = new PackedTable(1 << 12);
  const diffs = new PackedTable(1 << 10);
  let diffCodeOf = new Float64Array(1024);
  const templates = new TemplateStore();
  const cache = new KeyCache(keyReuse ? opts.keyCacheSize ?? 1 << 19 : 1024);
  const masks = maskFields(layout);
  const maskedPacked = new Float64Array(MASK_COUNT);
  const actTpl = new PagedI32();
  const actCost = new PagedF32();
  const actCode = new PagedI32();
  const actLock = new PagedF32();
  let actStartArr = new Int32Array(1 << 12);
  let nProcessed = 0;
  const domOwnerP = new PagedI32();
  const domCodeP = new PagedI32();
  const domTriesP = new PagedF32();
  let domHead = new Int32Array(64);
  let domNext = new Int32Array(256);
  let domCodeScr = new Int32Array(256);
  let domTriesScr = new Float32Array(256);
  let domLen = 0;
  const pushDominated = (e, code, tries) => {
    if (domLen >= domNext.length) {
      const cap = domNext.length * 2;
      const nn = new Int32Array(cap);
      nn.set(domNext);
      domNext = nn;
      const nc = new Int32Array(cap);
      nc.set(domCodeScr);
      domCodeScr = nc;
      const nt = new Float32Array(cap);
      nt.set(domTriesScr);
      domTriesScr = nt;
    }
    domNext[domLen] = domHead[e];
    domCodeScr[domLen] = code;
    domTriesScr[domLen] = tries;
    domHead[e] = domLen++;
  };
  const fields = new Int32Array(NF);
  const dstFields = new Int32Array(NF);
  let scrDi = new Int32Array(64);
  let scrP = new Float64Array(64);
  let vfDi = new Int32Array(64);
  let vfP = new Float64Array(64);
  let keyVerifies = 0;
  let keyVerifiableHits = 0;
  const kindHits = new Int32Array(KINDS.length);
  const verifyHit = (s2, action, ce, tid, packed2) => {
    keyVerifies++;
    const bad = (why) => {
      throw new Error(`mdp2: \u6A21\u677F\u952E\u590D\u7528\u590D\u6838\u5931\u8D25\uFF08${why}\uFF09kind=${action.kind} label=${action.label} \u72B6\u6001packed=${packed2} \u63A9\u7801=${MASK_OF_KIND[action.kind]}`);
    };
    const raw = transition(s2, action, ctx);
    let m = 0;
    for (let k = 0; k < raw.length; k++) {
      const p = raw[k].prob;
      if (!(p > 1e-12)) continue;
      const di = diffs.find(packState(raw[k].next) - packed2);
      if (di < 0) bad("\u51FA\u73B0\u6A21\u677F\u91CC\u6CA1\u6709\u7684\u540E\u7EE7");
      if (m + 1 > vfDi.length) {
        const nd = new Int32Array(vfDi.length * 2);
        nd.set(vfDi);
        vfDi = nd;
        const np = new Float64Array(vfP.length * 2);
        np.set(vfP);
        vfP = np;
      }
      let j = m;
      while (j > 0 && vfDi[j - 1] > di) {
        vfDi[j] = vfDi[j - 1];
        vfP[j] = vfP[j - 1];
        j--;
      }
      vfDi[j] = di;
      vfP[j] = p;
      m++;
    }
    const n = templates.count(tid);
    if (n !== m) bad(`\u5206\u652F\u6570 \u6A21\u677F=${n} \u91CD\u7B97=${m}`);
    const b0 = templates.start(tid);
    for (let k = 0; k < n; k++) {
      if (templates.diffAt(b0 + k) !== vfDi[k]) bad(`\u7B2C ${k} \u6761\u5DEE\u5411\u91CF \u6A21\u677F=${templates.diffAt(b0 + k)} \u91CD\u7B97=${vfDi[k]}`);
      const a = templates.probAt(b0 + k);
      const b = vfP[k];
      if (a !== b && Math.abs(a - b) > 1e-11 * Math.max(Math.abs(a), Math.abs(b))) bad(`\u7B2C ${k} \u6761\u6982\u7387 \u6A21\u677F=${a} \u91CD\u7B97=${b}`);
    }
    const c0 = cache.cost[ce];
    const c1 = costOf(action);
    if (c0 !== c1 && Math.abs(c0 - c1) > 1e-11 * Math.max(Math.abs(c0), Math.abs(c1))) bad(`\u6210\u672C \u7F13\u5B58=${c0} \u91CD\u7B97=${c1}`);
    const k0 = cache.lock[ce];
    const k1 = Math.fround(action.lockTries ?? 0);
    if (k0 !== k1) bad(`\u9884\u77E5\u8F6E\u6570 \u7F13\u5B58=${k0} \u91CD\u7B97=${k1}`);
  };
  const start = toAbstract(input.state, targets, lowThr);
  const startId = states.intern(packState(start));
  let qHead = 0;
  let truncated = false;
  let transitionCalls = 0;
  let branches = 0;
  while (qHead < states.size) {
    if (states.size > stateCap) {
      truncated = true;
      break;
    }
    const id = qHead++;
    const packed2 = states.keys[id];
    if (nProcessed + 2 > actStartArr.length) {
      const na = new Int32Array(actStartArr.length * 2);
      na.set(actStartArr);
      actStartArr = na;
    }
    actStartArr[nProcessed] = actTpl.len;
    nProcessed++;
    decodeState(layout, packed2, fields);
    const s2 = fieldsToAbstract(layout, fields);
    if (isGoal(s2)) continue;
    ctx.rawCache = /* @__PURE__ */ new Map();
    ctx.chaosAddCache = /* @__PURE__ */ new Map();
    for (let m = 0; m < MASK_COUNT; m++) {
      const mf = masks[m];
      let acc = 0;
      for (let k = 0; k < mf.length; k++) acc += fields[mf[k]] * layout.place[mf[k]];
      maskedPacked[m] = acc;
    }
    const buckets = /* @__PURE__ */ new Map();
    const entryTpl = [];
    const entryCost = [];
    const entryAct = [];
    domLen = 0;
    for (const action of enumerateActions(s2, targets, input.pools, ctx.homogenisingOk, boneFloors)) {
      const code = encodeAction(action, targetIdx, T);
      const mk = MASK_OF_KIND[action.kind];
      const ce = keyReuse ? cache.lookup(code, maskedPacked[mk]) : -1;
      let tid = -1;
      let cost = 0;
      let tries = 0;
      let n = 0;
      if (ce >= 0) {
        tid = cache.tpl[ce];
        if (tid < 0) continue;
        cost = cache.cost[ce];
        tries = cache.lock[ce];
        n = templates.count(tid);
        if (n > scrDi.length) {
          scrDi = new Int32Array(n * 2);
          scrP = new Float64Array(n * 2);
        }
        const b0 = templates.start(tid);
        for (let k = 0; k < n; k++) {
          const di = templates.diffAt(b0 + k);
          scrDi[k] = di;
          scrP[k] = templates.probAt(b0 + k);
          states.intern(packed2 + diffs.keys[di]);
        }
        keyVerifiableHits++;
        const kn = KIND_N[action.kind];
        kindHits[kn]++;
        if (kindHits[kn] <= VERIFY_FIRST || keyVerifiableHits % VERIFY_EVERY === 0) verifyHit(s2, action, ce, tid, packed2);
      } else {
        transitionCalls++;
        const raw = transition(s2, action, ctx);
        let keep = 0;
        for (let k = 0; k < raw.length; k++) if (raw[k].prob > 1e-12) keep++;
        if (keep === 0) {
          if (keyReuse) cache.put(code, maskedPacked[mk], -1, 0, 0);
          continue;
        }
        if (disabledSet.size && mdpCostItems(action, targets, input.pools, input.state.baseCode).some((it) => disabledSet.has(it.currency))) {
          if (keyReuse) cache.put(code, maskedPacked[mk], -1, 0, 0);
          continue;
        }
        cost = costOf(action);
        if (!Number.isFinite(cost)) {
          if (keyReuse) cache.put(code, maskedPacked[mk], -1, 0, 0);
          continue;
        }
        tries = action.lockTries ?? 0;
        if (keep > scrDi.length) {
          scrDi = new Int32Array(keep * 2);
          scrP = new Float64Array(keep * 2);
        }
        for (let k = 0; k < raw.length; k++) {
          const p = raw[k].prob;
          if (!(p > 1e-12)) continue;
          const pn = packState(raw[k].next);
          const delta = pn - packed2;
          let di = diffs.find(delta);
          if (di < 0) {
            di = diffs.intern(delta);
            if (di >= diffCodeOf.length) {
              const nd = new Float64Array(diffCodeOf.length * 2);
              nd.set(diffCodeOf);
              diffCodeOf = nd;
            }
            decodeState(layout, pn, dstFields);
            diffCodeOf[di] = encodeDiff(layout, fields, dstFields);
          }
          states.intern(pn);
          let j = n;
          while (j > 0 && scrDi[j - 1] > di) {
            scrDi[j] = scrDi[j - 1];
            scrP[j] = scrP[j - 1];
            j--;
          }
          scrDi[j] = di;
          scrP[j] = p;
          n++;
        }
        tid = templates.intern(scrDi, scrP, n);
        if (keyReuse) cache.put(code, maskedPacked[mk], tid, cost, tries);
      }
      let h = Math.imul(n, 2654435761);
      for (let k = 0; k < n; k++) h = Math.imul(h ^ scrDi[k], 2654435761);
      let dup = -1;
      const bucket = buckets.get(h);
      if (bucket) {
        outer: for (let bi = 0; bi < bucket.length; bi++) {
          const cand = bucket[bi];
          const ct = entryTpl[cand];
          if (templates.count(ct) !== n) continue;
          const b0 = templates.start(ct);
          for (let k = 0; k < n; k++) {
            if (templates.diffAt(b0 + k) !== scrDi[k]) continue outer;
            const a = templates.probAt(b0 + k);
            const b2 = scrP[k];
            if (a !== b2 && Math.abs(a - b2) > 1e-11 * Math.max(Math.abs(a), Math.abs(b2))) continue outer;
          }
          dup = cand;
          break;
        }
      }
      if (dup >= 0) {
        const ai = entryAct[dup];
        if (cost < entryCost[dup]) {
          pushDominated(dup, actCode.get(ai), actLock.get(ai));
          entryCost[dup] = cost;
          entryTpl[dup] = tid;
          actTpl.set(ai, tid);
          actCost.set(ai, cost);
          actCode.set(ai, code);
          actLock.set(ai, tries);
        } else {
          pushDominated(dup, code, tries);
        }
        continue;
      }
      let b = buckets.get(h);
      if (!b) {
        b = [];
        buckets.set(h, b);
      }
      const e = entryTpl.length;
      if (e >= domHead.length) {
        const nh = new Int32Array(domHead.length * 2);
        nh.set(domHead);
        domHead = nh;
      }
      domHead[e] = -1;
      b.push(e);
      entryAct.push(actTpl.len);
      entryTpl.push(tid);
      entryCost.push(cost);
      actTpl.push(tid);
      actCost.push(cost);
      actCode.push(code);
      actLock.push(tries);
      branches += n;
    }
    for (let e = 0; e < entryAct.length; e++) {
      for (let k = domHead[e]; k >= 0; k = domNext[k]) {
        domOwnerP.push(entryAct[e]);
        domCodeP.push(domCodeScr[k]);
        domTriesP.push(domTriesScr[k]);
      }
    }
  }
  const stateCount = states.size;
  const actionCount = actTpl.len;
  const actStart = new Int32Array(stateCount + 1);
  for (let i = 0; i <= stateCount; i++) actStart[i] = i < nProcessed ? actStartArr[i] : actionCount;
  const packed = states.keys.subarray(0, stateCount);
  const diffCount = diffs.size;
  const keyCachePeak = keyReuse ? cache.byteLength() : 0;
  cache.release();
  ctx.rawCache = void 0;
  ctx.chaosAddCache = void 0;
  ctx.aggCache = void 0;
  const codeDict = new PackedTable(1 << 12);
  for (let i = 0; i < actionCount; i++) codeDict.intern(actCode.get(i));
  for (let i = 0; i < domOwnerP.len; i++) codeDict.intern(domCodeP.get(i));
  const codeDictSize = codeDict.size;
  const codeWide = codeDictSize > 65535;
  const codeOf = codeWide ? new Int32Array(0) : Int32Array.from(codeDict.keys.subarray(0, codeDictSize));
  const codeArr = codeWide ? new Int32Array(actionCount) : new Uint16Array(actionCount);
  for (let i = 0; i < actionCount; i++) codeArr[i] = codeWide ? actCode.get(i) : codeDict.find(actCode.get(i));
  actCode.release();
  const tplWide = templates.size > 65535;
  const tplArr = tplWide ? new Int32Array(actionCount) : new Uint16Array(actionCount);
  for (let i = 0; i < actionCount; i++) tplArr[i] = actTpl.get(i);
  actTpl.release();
  const costArr = new Float32Array(actionCount);
  for (let i = 0; i < actionCount; i++) costArr[i] = actCost.get(i);
  actCost.release();
  const lockTries = new LockTries(actLock, actionCount);
  actLock.release();
  templates.seal();
  const domCount = domOwnerP.len;
  const domOwner = new Int32Array(domCount);
  const domCodeArr = codeWide ? new Int32Array(domCount) : new Uint16Array(domCount);
  for (let i = 0; i < domCount; i++) {
    domOwner[i] = domOwnerP.get(i);
    domCodeArr[i] = codeWide ? domCodeP.get(i) : codeDict.find(domCodeP.get(i));
  }
  const domTries = new LockTries(domTriesP, domCount);
  const dominated = {
    count: domCount,
    owner: domOwner,
    codeAt: (k) => codeWide ? domCodeArr[k] : codeOf[domCodeArr[k]],
    triesAt: (k) => domTries.at(k)
  };
  domOwnerP.release();
  domCodeP.release();
  domTriesP.release();
  domHead = new Int32Array(0);
  domNext = new Int32Array(0);
  domCodeScr = new Int32Array(0);
  domTriesScr = new Float32Array(0);
  const substAt = [];
  const substCode = [];
  const substCost = [];
  const lockOverride = /* @__PURE__ */ new Map();
  const tplBytes = templates.bytes();
  const bytes = {
    stateTable: states.byteLength(),
    actStart: actStart.byteLength,
    actTpl: tplArr.byteLength,
    actCost: costArr.byteLength,
    actCode: codeArr.byteLength + codeOf.byteLength,
    actLockTries: lockTries.byteLength(),
    tplPages: tplBytes.pages,
    tplIndex: tplBytes.index,
    tplHashTable: tplBytes.hashTable,
    diffDict: diffs.byteLength() + diffCodeOf.byteLength,
    dominated: domOwner.byteLength + domCodeArr.byteLength + domTries.byteLength(),
    // 建图期峰值，返回前已释放，不计入 total
    keyCachePeak
  };
  bytes.graphCore = bytes.actStart + bytes.actTpl + bytes.actCost + bytes.actCode + bytes.actLockTries + bytes.tplPages + bytes.tplIndex + bytes.diffDict + bytes.stateTable + bytes.dominated;
  bytes.total = bytes.graphCore + bytes.tplHashTable;
  const stats = {
    buildMs: Date.now() - tStart,
    states: stateCount,
    actions: actionCount,
    branches,
    templates: templates.size,
    templateBranches: templates.branchTotal,
    diffVectors: diffCount,
    transitionCalls,
    keyHits: cache.hits,
    keyVerifiableHits,
    keyVerifies,
    dominatedMembers: domCount,
    keyCacheEntries: keyReuse ? cache.size : 0,
    keyCacheCapacity: keyReuse ? cache.capacity : 0,
    bytes
  };
  if (typeof process !== "undefined" && process.env?.MDP_DEBUG) {
    console.log(`[mdp2] build states=${stateCount} actions=${actionCount} branches=${branches} templates=${templates.size} tplBranches=${templates.branchTotal} diffs=${diffCount} transitionCalls=${transitionCalls} keyHits=${cache.hits} keyVerifiable=${keyVerifiableHits} keyVerifies=${keyVerifies} dominated=${domCount}(${bytes.dominated}B) codes=${codeDictSize}${codeWide ? "(Int32)" : "(Uint16)"} lockActions=${lockTries.count} buildMs=${stats.buildMs}`);
  }
  const diffDeltaOf = diffs.keys.subarray(0, diffCount);
  return {
    layout,
    targets,
    startId,
    stateCount,
    processed: nProcessed,
    truncated,
    packed,
    states,
    actStart,
    actionCount,
    templates,
    diffDeltaOf,
    diffCodeOf: diffCodeOf.subarray(0, diffCount),
    diffCount,
    actTplAt: (i) => tplArr[i],
    actCostAt: (i) => costArr[i],
    actCodeAt: (i) => codeWide ? codeArr[i] : codeOf[codeArr[i]],
    actLockTriesAt: (i) => lockOverride.size ? lockOverride.get(i) ?? lockTries.at(i) : lockTries.at(i),
    dominated,
    substitute: (i, code, cost, tries) => {
      let slot = code;
      if (!codeWide) {
        slot = codeDict.find(code);
        if (slot < 0) throw new Error(`mdp2: \u66FF\u6362\u52A8\u4F5C\u7684\u7F16\u7801 ${code} \u4E0D\u5728\u7F16\u7801\u5B57\u5178\u91CC`);
      }
      substAt.push(i);
      substCode.push(codeArr[i]);
      substCost.push(costArr[i]);
      codeArr[i] = slot;
      costArr[i] = cost;
      lockOverride.set(i, tries);
    },
    restoreSubstitutions: () => {
      for (let k = substAt.length - 1; k >= 0; k--) {
        const i = substAt[k];
        codeArr[i] = substCode[k];
        costArr[i] = substCost[k];
      }
      substAt.length = 0;
      substCode.length = 0;
      substCost.length = 0;
      lockOverride.clear();
    },
    stats
  };
}
function decodeAction(g, actionIdx) {
  const a = decodeActionCode(g.actCodeAt(actionIdx), g.targets);
  if (a.lock) a.lockTries = g.actLockTriesAt(actionIdx);
  return a;
}

// desktop/src/shared/craft-solver/mdp2/linear.ts
var REL_TOL = 1e-12;
var MAX_ITERS = 200;
var CLOSED_EPS = 1e-12;
var PolicyEvaluator = class {
  // —— 全状态工作区 ——
  capN = 0;
  comp = new Int32Array(0);
  order = new Int32Array(0);
  blockStart = new Int32Array(0);
  blockCount = 0;
  pos = new Int32Array(0);
  tIdx = new Int32Array(0);
  tLow = new Int32Array(0);
  tStk = new Int32Array(0);
  tOnStk = new Uint8Array(0);
  dfsV = new Int32Array(0);
  dfsE = new Int32Array(0);
  blkEscape = new Float64Array(0);
  unit = new Float64Array(0);
  trStart = new Int32Array(0);
  trCol = new Int32Array(0);
  trProb = new Float64Array(0);
  trCap = 0;
  maxBlockN = 0;
  maxBlockNnz = 0;
  // —— 块工作区 ——
  capBlockN = 0;
  capBlockNnz = 0;
  bPtr = new Int32Array(0);
  bCol = new Int32Array(0);
  bVal = new Float64Array(0);
  bLu = new Float64Array(0);
  bDiag = new Int32Array(0);
  bScat = new Int32Array(0);
  bRhs = new Float64Array(0);
  acc = new Float64Array(0);
  accMark = new Uint8Array(0);
  touched = new Int32Array(0);
  vx = new Float64Array(0);
  vr = new Float64Array(0);
  vrh = new Float64Array(0);
  vp = new Float64Array(0);
  vv = new Float64Array(0);
  vs = new Float64Array(0);
  vt = new Float64Array(0);
  vph = new Float64Array(0);
  vsh = new Float64Array(0);
  vtmp = new Float64Array(0);
  /** 本块是否有后继取到 ∞ */
  extInf = false;
  /** 解 V = c + P V；goal 行无出边，c[goal] 传 0 即得 V=0 */
  solve(csr, cost) {
    const t0 = performance.now();
    this.prepare(csr);
    const value = new Float64Array(csr.n);
    const stats = this.runBlocks(csr.rowStart, csr.col, csr.prob, cost, value, false);
    stats.ms = performance.now() - t0;
    return { value, stats };
  }
  /** 解 (I − Pᵀ) v = e_start，即起点出发对各状态的期望访问次数 */
  solveTransposed(csr, startId) {
    const t0 = performance.now();
    this.prepare(csr);
    this.buildTranspose(csr);
    const rhs = this.unit;
    rhs.fill(0, 0, csr.n);
    rhs[startId] = 1;
    const value = new Float64Array(csr.n);
    const stats = this.runBlocks(this.trStart, this.trCol, this.trProb, rhs, value, true);
    stats.ms = performance.now() - t0;
    return { value, stats };
  }
  // ═══════════ 准备：容量、Tarjan、块规模 ═══════════
  prepare(csr) {
    this.ensureStateCapacity(csr.n);
    this.tarjan(csr);
    this.measureBlocks(csr);
    this.ensureBlockCapacity(this.maxBlockN, this.maxBlockNnz);
  }
  ensureStateCapacity(n) {
    if (n <= this.capN) return;
    this.capN = n;
    this.comp = new Int32Array(n);
    this.order = new Int32Array(n);
    this.blockStart = new Int32Array(n + 1);
    this.pos = new Int32Array(n);
    this.tIdx = new Int32Array(n);
    this.tLow = new Int32Array(n);
    this.tStk = new Int32Array(n);
    this.tOnStk = new Uint8Array(n);
    this.dfsV = new Int32Array(n);
    this.dfsE = new Int32Array(n);
    this.blkEscape = new Float64Array(n);
    this.unit = new Float64Array(n);
  }
  ensureBlockCapacity(bn, bnnz) {
    if (bn > this.capBlockN) {
      this.capBlockN = bn;
      this.bPtr = new Int32Array(bn + 1);
      this.bDiag = new Int32Array(bn);
      this.bScat = new Int32Array(bn);
      this.bScat.fill(-1);
      this.bRhs = new Float64Array(bn);
      this.acc = new Float64Array(bn);
      this.accMark = new Uint8Array(bn);
      this.touched = new Int32Array(bn);
      this.vx = new Float64Array(bn);
      this.vr = new Float64Array(bn);
      this.vrh = new Float64Array(bn);
      this.vp = new Float64Array(bn);
      this.vv = new Float64Array(bn);
      this.vs = new Float64Array(bn);
      this.vt = new Float64Array(bn);
      this.vph = new Float64Array(bn);
      this.vsh = new Float64Array(bn);
      this.vtmp = new Float64Array(bn);
    }
    if (bnnz > this.capBlockNnz) {
      this.capBlockNnz = bnnz;
      this.bCol = new Int32Array(bnnz);
      this.bVal = new Float64Array(bnnz);
      this.bLu = new Float64Array(bnnz);
    }
  }
  /** 迭代式 Tarjan：块按出栈顺序排进 order，天然是 sink 先的拓扑序 */
  tarjan(csr) {
    const n = csr.n;
    const { rowStart, col } = csr;
    const { comp, order, blockStart, tIdx, tLow, tStk, tOnStk, dfsV, dfsE } = this;
    tIdx.fill(-1, 0, n);
    tOnStk.fill(0, 0, n);
    let counter = 0;
    let stkLen = 0;
    let ow = 0;
    let blocks = 0;
    blockStart[0] = 0;
    for (let root = 0; root < n; root++) {
      if (tIdx[root] !== -1) continue;
      let depth = 0;
      tIdx[root] = tLow[root] = counter++;
      tStk[stkLen++] = root;
      tOnStk[root] = 1;
      dfsV[depth] = root;
      dfsE[depth] = rowStart[root];
      depth++;
      while (depth > 0) {
        const v = dfsV[depth - 1];
        const e = dfsE[depth - 1];
        if (e < rowStart[v + 1]) {
          dfsE[depth - 1] = e + 1;
          const w = col[e];
          if (tIdx[w] === -1) {
            tIdx[w] = tLow[w] = counter++;
            tStk[stkLen++] = w;
            tOnStk[w] = 1;
            dfsV[depth] = w;
            dfsE[depth] = rowStart[w];
            depth++;
          } else if (tOnStk[w] !== 0 && tIdx[w] < tLow[v]) tLow[v] = tIdx[w];
        } else {
          depth--;
          if (depth > 0) {
            const parent = dfsV[depth - 1];
            if (tLow[v] < tLow[parent]) tLow[parent] = tLow[v];
          }
          if (tLow[v] === tIdx[v]) {
            for (; ; ) {
              const w = tStk[--stkLen];
              tOnStk[w] = 0;
              comp[w] = blocks;
              order[ow++] = w;
              if (w === v) break;
            }
            blocks++;
            blockStart[blocks] = ow;
          }
        }
      }
    }
    this.blockCount = blocks;
  }
  /** 每块的最大逃逸概率与块内原始边数，顺带定出块工作区容量 */
  measureBlocks(csr) {
    const n = csr.n;
    const { rowStart, col, prob } = csr;
    const { comp, blockStart, blkEscape } = this;
    const blocks = this.blockCount;
    blkEscape.fill(0, 0, blocks);
    const edgeCnt = this.pos;
    edgeCnt.fill(0, 0, blocks);
    for (let i = 0; i < n; i++) {
      const ci = comp[i];
      let inside = 0;
      let cnt = 0;
      for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
        if (comp[col[e]] === ci) {
          inside += prob[e];
          cnt++;
        }
      }
      edgeCnt[ci] += cnt;
      const esc = 1 - inside;
      if (esc > blkEscape[ci]) blkEscape[ci] = esc;
    }
    let maxN = 1;
    let maxNnz = 1;
    for (let b = 0; b < blocks; b++) {
      const size = blockStart[b + 1] - blockStart[b];
      if (size > maxN) maxN = size;
      if (size > 1) {
        const need = edgeCnt[b] + size;
        if (need > maxNnz) maxNnz = need;
      }
    }
    this.maxBlockN = maxN;
    this.maxBlockNnz = maxNnz;
    this.pos.fill(-1, 0, n);
  }
  buildTranspose(csr) {
    const n = csr.n;
    const { rowStart, col, prob } = csr;
    const nnz = rowStart[n];
    if (n + 1 > this.trStart.length) this.trStart = new Int32Array(n + 1);
    if (nnz > this.trCap) {
      this.trCap = nnz;
      this.trCol = new Int32Array(nnz);
      this.trProb = new Float64Array(nnz);
    }
    const { trStart, trCol, trProb } = this;
    trStart.fill(0, 0, n + 1);
    for (let e = 0; e < nnz; e++) trStart[col[e] + 1]++;
    for (let i = 0; i < n; i++) trStart[i + 1] += trStart[i];
    const cursor = this.dfsE;
    for (let i = 0; i <= n - 1; i++) cursor[i] = trStart[i];
    for (let i = 0; i < n; i++) {
      for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
        const w = cursor[col[e]]++;
        trCol[w] = i;
        trProb[w] = prob[e];
      }
    }
  }
  // ═══════════ 逐块求解 ═══════════
  runBlocks(rowStart, col, prob, rhsBase, value, reverse) {
    const { order, blockStart, pos, blkEscape } = this;
    const blocks = this.blockCount;
    let iterSum = 0;
    let iterMax = 0;
    let fallbacks = 0;
    for (let k = 0; k < blocks; k++) {
      const b = reverse ? blocks - 1 - k : k;
      const bs = blockStart[b];
      const be = blockStart[b + 1];
      const size = be - bs;
      const closed = blkEscape[b] < CLOSED_EPS;
      if (size === 1) {
        const sid = order[bs];
        let self = 0;
        let rhs = rhsBase[sid];
        let inf = false;
        for (let e = rowStart[sid]; e < rowStart[sid + 1]; e++) {
          const tgt = col[e];
          const p = prob[e];
          if (tgt === sid) {
            self += p;
            continue;
          }
          const vt = value[tgt];
          if (vt === Infinity) {
            if (p > 0) inf = true;
          } else rhs += p * vt;
        }
        if (inf) value[sid] = Infinity;
        else if (closed) value[sid] = reverse ? rhs === 0 ? 0 : Infinity : Infinity;
        else value[sid] = rhs / (1 - self);
        continue;
      }
      for (let i = bs; i < be; i++) pos[order[i]] = i - bs;
      const nnz = this.extractBlock(rowStart, col, prob, rhsBase, value, bs, size);
      if (this.extInf) {
        for (let i = bs; i < be; i++) value[order[i]] = Infinity;
      } else if (closed) {
        let v = Infinity;
        if (reverse) {
          let allZero = true;
          for (let i = 0; i < size; i++) if (this.bRhs[i] !== 0) {
            allZero = false;
            break;
          }
          if (allZero) v = 0;
        }
        for (let i = bs; i < be; i++) value[order[i]] = v;
      } else {
        const iters = this.bicgstab(size, nnz);
        if (iters >= 0) {
          iterSum += iters;
          if (iters > iterMax) iterMax = iters;
          for (let i = 0; i < size; i++) value[order[bs + i]] = this.vx[i];
        } else {
          fallbacks++;
          const x = this.sparseLu(size);
          for (let i = 0; i < size; i++) value[order[bs + i]] = x[i];
        }
      }
      for (let i = bs; i < be; i++) pos[order[i]] = -1;
    }
    return {
      blocks,
      maxBlock: this.maxBlockN,
      bicgstabIters: iterSum,
      maxBicgstabIters: iterMax,
      fallbacks,
      ms: 0
    };
  }
  /**
   * 抽出一个多点块：块外后继的已知值并入右端，自环预折叠，得到 A = I − C（列号升序、对角显式）。
   * 返回非零元个数。
   */
  extractBlock(rowStart, col, prob, rhsBase, value, bs, size) {
    const { order, pos, bPtr, bCol, bVal, bRhs, acc, accMark, touched } = this;
    let w = 0;
    let blockInf = false;
    for (let li = 0; li < size; li++) {
      const sid = order[bs + li];
      let self = 0;
      let rhs = rhsBase[sid];
      let cnt = 0;
      for (let e = rowStart[sid]; e < rowStart[sid + 1]; e++) {
        const tgt = col[e];
        const p = prob[e];
        if (tgt === sid) {
          self += p;
          continue;
        }
        const lj = pos[tgt];
        if (lj >= 0) {
          if (accMark[lj] === 0) {
            accMark[lj] = 1;
            acc[lj] = 0;
            touched[cnt++] = lj;
          }
          acc[lj] += p;
        } else {
          const vt = value[tgt];
          if (vt === Infinity) {
            if (p > 0) blockInf = true;
          } else rhs += p * vt;
        }
      }
      for (let a = 1; a < cnt; a++) {
        const key = touched[a];
        let q = a - 1;
        while (q >= 0 && touched[q] > key) {
          touched[q + 1] = touched[q];
          q--;
        }
        touched[q + 1] = key;
      }
      const f = 1 / (1 - self);
      bPtr[li] = w;
      bRhs[li] = rhs * f;
      let placed = false;
      for (let a = 0; a < cnt; a++) {
        const lj = touched[a];
        if (!placed && lj > li) {
          bCol[w] = li;
          bVal[w] = 1;
          w++;
          placed = true;
        }
        bCol[w] = lj;
        bVal[w] = -acc[lj] * f;
        w++;
        accMark[lj] = 0;
      }
      if (!placed) {
        bCol[w] = li;
        bVal[w] = 1;
        w++;
      }
    }
    bPtr[size] = w;
    this.extInf = blockInf;
    return w;
  }
  // ═══════════ ILU(0) 预条件 BiCGSTAB ═══════════
  /** 按 A 的非零结构做不完全 LU；A 是 M-矩阵，分解正常存在 */
  ilu0(n, nnz) {
    const { bPtr, bCol, bVal, bLu, bDiag, bScat } = this;
    for (let t = 0; t < nnz; t++) bLu[t] = bVal[t];
    for (let i = 0; i < n; i++) {
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) bScat[bCol[t]] = t;
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) {
        const k = bCol[t];
        if (k >= i) break;
        const dk = bDiag[k];
        const mult = bLu[t] / bLu[dk];
        bLu[t] = mult;
        if (mult === 0) continue;
        for (let s2 = dk + 1; s2 < bPtr[k + 1]; s2++) {
          const p = bScat[bCol[s2]];
          if (p >= 0) bLu[p] -= mult * bLu[s2];
        }
      }
      const dp = bScat[i];
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) bScat[bCol[t]] = -1;
      if (dp < 0 || !Number.isFinite(bLu[dp]) || bLu[dp] === 0) return false;
      bDiag[i] = dp;
    }
    return true;
  }
  /** 解 M z = v（L 单位下三角、U 上三角都压在 bLu 里） */
  iluApply(n, v, z) {
    const { bPtr, bCol, bLu, bDiag } = this;
    for (let i = 0; i < n; i++) {
      let s2 = v[i];
      for (let t = bPtr[i]; t < bDiag[i]; t++) s2 -= bLu[t] * z[bCol[t]];
      z[i] = s2;
    }
    for (let i = n - 1; i >= 0; i--) {
      let s2 = z[i];
      for (let t = bDiag[i] + 1; t < bPtr[i + 1]; t++) s2 -= bLu[t] * z[bCol[t]];
      z[i] = s2 / bLu[bDiag[i]];
    }
  }
  matvec(n, x, y) {
    const { bPtr, bCol, bVal } = this;
    for (let i = 0; i < n; i++) {
      let s2 = 0;
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) s2 += bVal[t] * x[bCol[t]];
      y[i] = s2;
    }
  }
  /** 解结果留在 vx；返回迭代数，-1 表示需要退回稀疏 LU */
  bicgstab(n, nnz) {
    const { bRhs, vx, vr, vrh, vp, vv, vs, vt, vph, vsh, vtmp } = this;
    vx.fill(0, 0, n);
    for (let i = 0; i < n; i++) {
      vr[i] = bRhs[i];
      vrh[i] = bRhs[i];
    }
    if (this.relres(n) < REL_TOL) return 0;
    if (!this.ilu0(n, nnz)) return -1;
    let rho = 1;
    let rhoOld = 1;
    let alpha = 1;
    let omega = 1;
    for (let it = 0; it < MAX_ITERS; it++) {
      rho = 0;
      for (let i = 0; i < n; i++) rho += vrh[i] * vr[i];
      if (!Number.isFinite(rho) || rho === 0) return -1;
      if (it === 0) {
        for (let i = 0; i < n; i++) vp[i] = vr[i];
      } else {
        const beta = rho / rhoOld * (alpha / omega);
        if (!Number.isFinite(beta)) return -1;
        for (let i = 0; i < n; i++) vp[i] = vr[i] + beta * (vp[i] - omega * vv[i]);
      }
      this.iluApply(n, vp, vph);
      this.matvec(n, vph, vv);
      let den = 0;
      for (let i = 0; i < n; i++) den += vrh[i] * vv[i];
      if (den === 0 || !Number.isFinite(den)) return -1;
      alpha = rho / den;
      for (let i = 0; i < n; i++) vs[i] = vr[i] - alpha * vv[i];
      this.iluApply(n, vs, vsh);
      this.matvec(n, vsh, vt);
      let ts = 0;
      let tt = 0;
      for (let i = 0; i < n; i++) {
        ts += vt[i] * vs[i];
        tt += vt[i] * vt[i];
      }
      omega = tt === 0 ? 0 : ts / tt;
      for (let i = 0; i < n; i++) vx[i] += alpha * vph[i] + omega * vsh[i];
      for (let i = 0; i < n; i++) vr[i] = vs[i] - omega * vt[i];
      rhoOld = rho;
      if (!Number.isFinite(vx[0])) return -1;
      if (this.relres(n) < REL_TOL) {
        this.matvec(n, vx, vtmp);
        for (let i = 0; i < n; i++) vr[i] = bRhs[i] - vtmp[i];
        if (this.relres(n) < REL_TOL) return it + 1;
      }
      if (omega === 0) return -1;
    }
    return -1;
  }
  /** 相对残差：max|r| / max(1, max|x|) */
  relres(n) {
    const { vr, vx } = this;
    let mr = 0;
    let mx = 1;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(vr[i]);
      if (a > mr) mr = a;
      const c = Math.abs(vx[i]);
      if (c > mx) mx = c;
    }
    return mr / mx;
  }
  // ═══════════ 兜底：最小度稀疏 LU（x = b + C x 形式，GTH 式无主元消元） ═══════════
  sparseLu(n) {
    const { bPtr, bCol, bVal, bRhs } = this;
    const ridx = new Array(n);
    const rval = new Array(n);
    const b = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const ji = [];
      const jv = [];
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) {
        const j = bCol[t];
        if (j === i) continue;
        ji.push(j);
        jv.push(-bVal[t]);
      }
      ridx[i] = ji;
      rval[i] = jv;
      b[i] = bRhs[i];
    }
    const refs = new Array(n);
    for (let i = 0; i < n; i++) for (const j of ridx[i]) {
      let s2 = refs[j];
      if (!s2) {
        s2 = /* @__PURE__ */ new Set();
        refs[j] = s2;
      }
      s2.add(i);
    }
    const alive = new Uint8Array(n).fill(1);
    const degOf = new Int32Array(n).fill(-1);
    const buckets = /* @__PURE__ */ new Map();
    let minDeg = 0;
    const setDeg = (i, d) => {
      const old = degOf[i];
      if (old === d) return;
      if (old >= 0) buckets.get(old).delete(i);
      degOf[i] = d;
      let bk = buckets.get(d);
      if (!bk) {
        bk = /* @__PURE__ */ new Set();
        buckets.set(d, bk);
      }
      bk.add(i);
      if (d < minDeg) minDeg = d;
    };
    for (let i = 0; i < n; i++) setDeg(i, ridx[i].length);
    const w = new Float64Array(n);
    const mark = new Uint8Array(n);
    const list = [];
    const order = [];
    for (let step = 0; step < n; step++) {
      let k = -1;
      while (k < 0) {
        const bk = buckets.get(minDeg);
        if (bk && bk.size) k = bk.values().next().value;
        else minDeg++;
      }
      buckets.get(minDeg).delete(k);
      degOf[k] = -1;
      alive[k] = 0;
      const ki = ridx[k];
      const kv = rval[k];
      let selfC = 0;
      let wp = 0;
      for (let t = 0; t < ki.length; t++) {
        if (ki[t] === k) selfC += kv[t];
        else {
          ki[wp] = ki[t];
          kv[wp] = kv[t];
          wp++;
        }
      }
      ki.length = wp;
      kv.length = wp;
      if (1 - selfC < CLOSED_EPS) {
        b[k] = Infinity;
        ki.length = 0;
        kv.length = 0;
      } else {
        const f = 1 / (1 - selfC);
        b[k] *= f;
        for (let t = 0; t < ki.length; t++) kv[t] *= f;
      }
      order.push(k);
      const rs = refs[k];
      refs[k] = null;
      if (rs) {
        for (const rr of rs) {
          if (!alive[rr] || rr === k) continue;
          const ri = ridx[rr];
          const rv = rval[rr];
          let a = 0;
          for (let t = 0; t < ri.length; t++) {
            const j = ri[t];
            if (j === k) {
              a += rv[t];
              continue;
            }
            if (!mark[j]) {
              mark[j] = 1;
              w[j] = 0;
              list.push(j);
            }
            w[j] += rv[t];
          }
          if (a !== 0) {
            b[rr] += a * b[k];
            for (let t = 0; t < ki.length; t++) {
              const j = ki[t];
              if (!mark[j]) {
                mark[j] = 1;
                w[j] = 0;
                list.push(j);
                let s2 = refs[j];
                if (!s2) {
                  s2 = /* @__PURE__ */ new Set();
                  refs[j] = s2;
                }
                s2.add(rr);
              }
              w[j] += a * kv[t];
            }
          }
          ri.length = 0;
          rv.length = 0;
          for (let t = 0; t < list.length; t++) {
            const j = list[t];
            mark[j] = 0;
            const v = w[j];
            if (v !== 0) {
              ri.push(j);
              rv.push(v);
            }
          }
          list.length = 0;
          setDeg(rr, ri.length);
        }
      }
    }
    const xs = new Float64Array(n);
    for (let oi = order.length - 1; oi >= 0; oi--) {
      const k = order[oi];
      let v = b[k];
      const ki = ridx[k];
      const kv = rval[k];
      for (let t = 0; t < ki.length; t++) {
        const c = kv[t];
        if (c !== 0) v += c * xs[ki[t]];
      }
      xs[k] = v;
    }
    return xs;
  }
};

// desktop/src/shared/craft-solver/mdp2/solve.ts
var TIE_REL = 1e-9;
var V_TOL = 1e-9;
var MAX_ROUNDS = 200;
var DIVERGE = 1e9;
function markGoals(layout, packed, n) {
  const flags = new Uint8Array(n);
  const f = new Int32Array(layout.fieldCount);
  const T = layout.targetCount;
  for (let i = 0; i < n; i++) {
    decodeState(layout, packed[i], f);
    let ok = 1;
    for (let k = 0; k < T; k++) if (f[F_HIT0 + k] === 0) {
      ok = 0;
      break;
    }
    flags[i] = ok;
  }
  return flags;
}
function markDiffGain(layout, g) {
  const gain = new Uint8Array(g.diffCount);
  const d = new Int32Array(layout.fieldCount);
  const T = layout.targetCount;
  for (let i = 0; i < g.diffCount; i++) {
    decodeDiff(layout, g.diffCodeOf[i], d);
    for (let k = 0; k < T; k++) if (d[F_HIT0 + k] > 0) {
      gain[i] = 1;
      break;
    }
  }
  return gain;
}
function solveGraph(g, opts = {}) {
  const tAll = performance.now();
  const n = g.stateCount;
  const mask = opts.actionMask;
  if (mask && mask.length !== g.actionCount) throw new Error(`mdp2: actionMask \u957F\u5EA6 ${mask.length} \u4E0E\u52A8\u4F5C\u6570 ${g.actionCount} \u4E0D\u7B26`);
  const layout = g.layout;
  const tpls = g.templates;
  const states = g.states;
  const actStart = g.actStart;
  const packed = g.packed;
  const deltaOf = g.diffDeltaOf;
  const isGoalFlag = markGoals(layout, packed, n);
  const policy = new Int32Array(n).fill(-1);
  const value = new Float64Array(n);
  const initPolicy = opts.initPolicy;
  if (initPolicy) {
    if (initPolicy.length !== n) throw new Error(`mdp2: initPolicy \u957F\u5EA6 ${initPolicy.length} \u4E0E\u72B6\u6001\u6570 ${n} \u4E0D\u7B26`);
    for (let i = 0; i < n; i++) {
      const j = initPolicy[i];
      if (j < -1 || j >= actStart[i + 1] - actStart[i]) {
        throw new Error(`mdp2: initPolicy[${i}]=${j} \u8D8A\u754C\uFF08\u8BE5\u72B6\u6001\u52A8\u4F5C\u6570 ${actStart[i + 1] - actStart[i]}\uFF09`);
      }
      if (j >= 0 && mask && mask[actStart[i] + j]) {
        throw new Error(`mdp2: initPolicy[${i}]=${j} \u9009\u4E2D\u4E86\u88AB\u63A9\u7801\u7684\u52A8\u4F5C`);
      }
    }
    policy.set(initPolicy);
  } else {
    const diffGain = markDiffGain(layout, g);
    for (let i = 0; i < n; i++) {
      const a0 = actStart[i];
      const a1 = actStart[i + 1];
      let bestJ = -1;
      let bestScore = -1;
      let bestCost = Infinity;
      for (let a = a0; a < a1; a++) {
        if (mask && mask[a]) continue;
        const t = g.actTplAt(a);
        const b0 = tpls.start(t);
        const cnt = tpls.count(t);
        let hit = 0;
        for (let k = 0; k < cnt; k++) if (diffGain[tpls.diffAt(b0 + k)] !== 0) hit += tpls.probAt(b0 + k);
        const c = g.actCostAt(a);
        const score = hit / (c > 0 ? c : 1e-9);
        if (score > bestScore || score === bestScore && c < bestCost) {
          bestScore = score;
          bestCost = c;
          bestJ = a - a0;
        }
      }
      policy[i] = bestJ;
    }
  }
  const rowStart = new Int32Array(n + 1);
  const cost = new Float64Array(n);
  let nnzCap = 0;
  let col = new Int32Array(0);
  let prob = new Float64Array(0);
  const csr = { n, rowStart, col, prob };
  const materialize = () => {
    let need = 0;
    for (let i = 0; i < n; i++) {
      const j = policy[i];
      if (j >= 0) need += tpls.count(g.actTplAt(actStart[i] + j));
    }
    if (need > nnzCap) {
      nnzCap = need;
      col = new Int32Array(need);
      prob = new Float64Array(need);
      csr.col = col;
      csr.prob = prob;
    }
    let w = 0;
    for (let i = 0; i < n; i++) {
      rowStart[i] = w;
      const j = policy[i];
      if (j < 0) {
        cost[i] = isGoalFlag[i] !== 0 ? 0 : Infinity;
        continue;
      }
      const a = actStart[i] + j;
      cost[i] = g.actCostAt(a);
      const t = g.actTplAt(a);
      const b0 = tpls.start(t);
      const cnt = tpls.count(t);
      const p0 = packed[i];
      for (let k = 0; k < cnt; k++) {
        col[w] = states.find(p0 + deltaOf[tpls.diffAt(b0 + k)]);
        prob[w] = tpls.probAt(b0 + k);
        w++;
      }
    }
    rowStart[n] = w;
    return w;
  };
  const diffNext = new Int32Array(g.diffCount);
  const diffVal = new Float64Array(g.diffCount);
  const diffStamp = new Int32Array(g.diffCount).fill(-1);
  let stamp = 0;
  const qAt = (i, p0, a) => {
    const t = g.actTplAt(a);
    const b0 = tpls.start(t);
    const cnt = tpls.count(t);
    let selfP = 0;
    let q = g.actCostAt(a);
    for (let k = 0; k < cnt; k++) {
      const b = b0 + k;
      const d = tpls.diffAt(b);
      if (diffStamp[d] !== stamp) {
        diffStamp[d] = stamp;
        const nx = states.find(p0 + deltaOf[d]);
        diffNext[d] = nx;
        diffVal[d] = nx < 0 ? Infinity : value[nx];
      }
      const p = tpls.probAt(b);
      if (diffNext[d] === i) selfP += p;
      else q += p * diffVal[d];
    }
    return selfP >= 1 - 1e-12 ? Infinity : q / (1 - selfP);
  };
  const improve = () => {
    let switches = 0;
    for (let i = 0; i < n; i++) {
      const a0 = actStart[i];
      const a1 = actStart[i + 1];
      if (a0 === a1) continue;
      const p0 = packed[i];
      const cur = policy[i];
      const keep = cur >= 0 && (!mask || mask[a0 + cur] === 0) ? cur : -1;
      stamp++;
      const qKeep = keep >= 0 ? qAt(i, p0, a0 + keep) : Infinity;
      let best = qKeep;
      let bestJ = keep;
      for (let a = a0; a < a1; a++) {
        const j = a - a0;
        if (j === keep || mask && mask[a] || g.actCostAt(a) >= best) continue;
        const qa = qAt(i, p0, a);
        if (qa < best) {
          best = qa;
          bestJ = j;
        }
      }
      if (!Number.isFinite(best)) bestJ = -1;
      else if (keep >= 0 && Number.isFinite(qKeep) && qKeep <= best * (1 + TIE_REL) + 1e-12) bestJ = keep;
      if (bestJ !== cur) {
        policy[i] = bestJ;
        switches++;
      }
    }
    return switches;
  };
  const maxRel = (a, b) => {
    let m = 0;
    for (let i = 0; i < n; i++) {
      const x = a[i];
      const y = b[i];
      if (x === y) continue;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity;
      const r = Math.abs(y - x) / Math.max(1, Math.abs(x));
      if (r > m) m = r;
    }
    return m;
  };
  const ev = new PolicyEvaluator();
  const debug = typeof process !== "undefined" && !!process.env?.MDP_DEBUG;
  const rounds = [];
  let materializeMs = 0;
  let evaluateMs = 0;
  let improveMs = 0;
  let converged = false;
  let nnz = 0;
  for (let r = 0; r < MAX_ROUNDS; r++) {
    const t1 = performance.now();
    nnz = materialize();
    const t2 = performance.now();
    const res = ev.solve(csr, cost);
    const t3 = performance.now();
    let negativeClamps = 0;
    for (let i = 0; i < n; i++) {
      const v = res.value[i];
      if (v < -1e-6 * Math.max(1, Math.abs(v))) negativeClamps++;
      res.value[i] = !Number.isFinite(v) || v > DIVERGE ? Infinity : v > 0 ? v : 0;
    }
    if (negativeClamps && debug) console.warn(`[mdp2] pi=${r} \u628A ${negativeClamps} \u4E2A\u663E\u8457\u8D1F V \u94B3\u6210 0\uFF08\u7EBF\u6027\u89E3\u7CBE\u5EA6\u4E0D\u8DB3\uFF09`);
    const vRel = r === 0 ? Infinity : maxRel(value, res.value);
    value.set(res.value);
    let switches = 0;
    let t4 = t3;
    if (vRel < V_TOL) converged = true;
    else {
      switches = improve();
      t4 = performance.now();
      if (switches === 0) converged = true;
    }
    materializeMs += t2 - t1;
    evaluateMs += t3 - t2;
    improveMs += t4 - t3;
    rounds.push({
      materializeMs: t2 - t1,
      evaluateMs: t3 - t2,
      improveMs: t4 - t3,
      switches,
      v0: value[g.startId],
      vRel,
      blocks: res.stats.blocks,
      maxBlock: res.stats.maxBlock,
      bicgstabIters: res.stats.bicgstabIters,
      fallbacks: res.stats.fallbacks,
      negativeClamps
    });
    if (debug) {
      console.log(`[mdp2] pi=${r} V0=${value[g.startId].toFixed(4)} matMs=${(t2 - t1).toFixed(0)} evalMs=${(t3 - t2).toFixed(0)} impMs=${(t4 - t3).toFixed(0)} switches=${switches} vRel=${Number.isFinite(vRel) ? vRel.toExponential(2) : "inf"} blocks=${res.stats.blocks} maxBlock=${res.stats.maxBlock} iters=${res.stats.bicgstabIters} fb=${res.stats.fallbacks} negClamp=${negativeClamps}`);
    }
    if (converged) break;
  }
  const bytes = {
    graphCore: g.stats.bytes.graphCore,
    csr: rowStart.byteLength + col.byteLength + prob.byteLength + cost.byteLength,
    valuePolicy: value.byteLength + policy.byteLength,
    diffScratch: diffNext.byteLength + diffVal.byteLength + diffStamp.byteLength + isGoalFlag.byteLength
  };
  bytes.total = bytes.graphCore + bytes.csr + bytes.valuePolicy + bytes.diffScratch;
  return {
    graph: g,
    value,
    policy,
    startId: g.startId,
    converged,
    rounds: rounds.length,
    stats: {
      buildMs: g.stats.buildMs,
      totalMs: performance.now() - tAll,
      materializeMs,
      evaluateMs,
      improveMs,
      nnz,
      rounds,
      bytes
    }
  };
}

// desktop/src/shared/craft-solver/mdp2/plan.ts
var effectOf = (a) => REGISTRY[a.kind].effect(a);
var SOLVE_CAP = 1e7;
function isSolvable(res) {
  const v = res.value[res.startId];
  return res.converged && !res.graph.truncated && Number.isFinite(v) && v < SOLVE_CAP;
}
function hitsOf(g, fields, id) {
  decodeState(g.layout, g.packed[id], fields);
  let c = 0;
  for (let k = 0; k < g.layout.targetCount; k++) if (fields[F_HIT0 + k] !== 0) c++;
  return c;
}
function branchesOf(g, stateId, actionIdx) {
  const a = g.actStart[stateId] + actionIdx;
  const t = g.actTplAt(a);
  const b0 = g.templates.start(t);
  const n = g.templates.count(t);
  const p0 = g.packed[stateId];
  const out = [];
  for (let k = 0; k < n; k++) {
    out.push({ nx: g.states.find(p0 + g.diffDeltaOf[g.templates.diffAt(b0 + k)]), p: g.templates.probAt(b0 + k) });
  }
  return out;
}
function stepForward(res, trans, forward, id) {
  const cands = forward.length ? forward : trans.filter((t) => t.nx !== id);
  let best = -1;
  let bestV = Infinity;
  let first = -1;
  for (const t of cands) {
    if (t.nx < 0) continue;
    if (first < 0) first = t.nx;
    if (res.value[t.nx] < bestV) {
      bestV = res.value[t.nx];
      best = t.nx;
    }
  }
  return best >= 0 ? best : first;
}
function walkPolicy(res, fields, fromId, startOrder = 1) {
  const g = res.graph;
  const steps = [];
  const visited = /* @__PURE__ */ new Set();
  let id = fromId;
  let order = startOrder;
  while (id >= 0 && !visited.has(id)) {
    if (g.actStart[id] === g.actStart[id + 1]) break;
    visited.add(id);
    const j = res.policy[id];
    if (j < 0) break;
    const action = decodeAction(g, g.actStart[id] + j);
    const trans = branchesOf(g, id, j);
    const cur = hitsOf(g, fields, id);
    const forward = trans.filter((t) => t.nx >= 0 && hitsOf(g, fields, t.nx) > cur);
    let forwardProb = 0;
    for (const t of forward) forwardProb += t.p;
    steps.push({ order: order++, action, expectedTriesHere: res.value[id], forwardProb, effect: effectOf(action) });
    id = stepForward(res, trans, forward, id);
  }
  return steps;
}
function extractPlan(res) {
  return extractPlanFrom(res, res.startId);
}
function extractPlanFrom(res, fromId) {
  if (fromId < 0 || fromId >= res.graph.stateCount) return { solvable: false, expectedTotal: Infinity, steps: [] };
  const expectedTotal = res.value[fromId];
  if (!isSolvable(res)) return { solvable: false, expectedTotal, steps: [] };
  const fields = new Int32Array(res.graph.layout.fieldCount);
  return { solvable: Number.isFinite(expectedTotal), expectedTotal, steps: walkPolicy(res, fields, fromId) };
}

// desktop/src/shared/craft-solver/mdp2/explain.ts
function policyContext(res, ev = new PolicyEvaluator()) {
  const g = res.graph;
  const n = g.stateCount;
  const tpls = g.templates;
  const rowStart = new Int32Array(n + 1);
  const cost = new Float64Array(n);
  const ops = new Float64Array(n);
  let need = 0;
  for (let i = 0; i < n; i++) {
    const j = res.policy[i];
    if (j >= 0) need += tpls.count(g.actTplAt(g.actStart[i] + j));
  }
  const col = new Int32Array(need);
  const prob = new Float64Array(need);
  const fields = new Int32Array(g.layout.fieldCount);
  const T = g.layout.targetCount;
  let w = 0;
  for (let i = 0; i < n; i++) {
    rowStart[i] = w;
    const j = res.policy[i];
    if (j < 0) {
      decodeState(g.layout, g.packed[i], fields);
      let goal = true;
      for (let k = 0; k < T; k++) if (fields[F_HIT0 + k] === 0) {
        goal = false;
        break;
      }
      cost[i] = goal ? 0 : Infinity;
      ops[i] = goal ? 0 : Infinity;
      continue;
    }
    const a = g.actStart[i] + j;
    cost[i] = g.actCostAt(a);
    ops[i] = Math.max(1, g.actLockTriesAt(a));
    const t = g.actTplAt(a);
    const b0 = tpls.start(t);
    const cnt = tpls.count(t);
    const p0 = g.packed[i];
    for (let k = 0; k < cnt; k++) {
      col[w] = g.states.find(p0 + g.diffDeltaOf[tpls.diffAt(b0 + k)]);
      prob[w] = tpls.probAt(b0 + k);
      w++;
    }
  }
  rowStart[n] = w;
  return { csr: { n, rowStart, col, prob }, cost, ops, ev };
}
var effectOf2 = (a) => REGISTRY[a.kind].effect(a);
function extractExplain(res, costItemsOf, ctx = policyContext(res)) {
  if (!isSolvable(res)) return null;
  const g = res.graph;
  const n = g.stateCount;
  const T = g.layout.targetCount;
  const { rowStart, col, prob } = ctx.csr;
  const mu = ctx.ev.solveTransposed(ctx.csr, res.startId).value;
  const localOf = new Int32Array(n).fill(-1);
  const discovered = new Int32Array(n);
  localOf[res.startId] = 0;
  discovered[0] = res.startId;
  let nLocal = 1;
  for (let q = 0; q < nLocal; q++) {
    const i = discovered[q];
    for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
      const nx = col[e];
      if (nx >= 0 && localOf[nx] < 0) {
        localOf[nx] = nLocal;
        discovered[nLocal++] = nx;
      }
    }
  }
  const fields = new Int32Array(g.layout.fieldCount);
  const hitsAt = new Int32Array(n).fill(-1);
  const maskAt = new Int32Array(n);
  const keyOf = new Array(n).fill(null);
  const actionOf = new Array(n).fill(null);
  const itemsOf = new Array(n).fill(null);
  const live2 = [];
  for (let q = 0; q < nLocal; q++) {
    const i = discovered[q];
    const w = mu[i];
    if (!(w > 0) || !Number.isFinite(w)) continue;
    decodeState(g.layout, g.packed[i], fields);
    let h = 0;
    let mask = 0;
    for (let k = 0; k < T; k++) if (fields[F_HIT0 + k] !== 0) {
      h++;
      mask |= 1 << k;
    }
    hitsAt[i] = h;
    maskAt[i] = mask;
    const j = res.policy[i];
    if (j < 0) continue;
    const action = decodeAction(g, g.actStart[i] + j);
    const items = costItemsOf(action);
    actionOf[i] = action;
    itemsOf[i] = items;
    keyOf[i] = `${action.kind}|${action.gen ?? ""}|${items.map((it) => it.currency).sort().join("+")}`;
    live2.push(i);
  }
  const hitsFor = (id) => {
    if (hitsAt[id] >= 0) return hitsAt[id];
    decodeState(g.layout, g.packed[id], fields);
    let h = 0;
    let m = 0;
    for (let k = 0; k < T; k++) if (fields[F_HIT0 + k] !== 0) { h++; m |= 1 << k; }
    hitsAt[id] = h;
    maskAt[id] = m;
    return h;
  };
  const FULL_MASK = (1 << T) - 1;
  const maskFor = (id) => { hitsFor(id); return maskAt[id]; };
  const aggs = /* @__PURE__ */ new Map();
  for (const i of live2) {
    const key = keyOf[i];
    const action = actionOf[i];
    const w = mu[i];
    let agg = aggs.get(key);
    if (!agg) {
      agg = {
        key,
        kind: action.kind,
        gen: action.gen ?? null,
        firstSeen: localOf[i],
        uses: 0,
        cost: 0,
        hitsW: 0,
        hitRatesW: new Array(T).fill(0),
        stayW: 0,
        billW: /* @__PURE__ */ new Map(),
        links: /* @__PURE__ */ new Map(),
        repMu: -1,
        repEffect: effectOf2(action),
        repLabel: action.label ?? null,
        gainW: new Array(T).fill(0),
        lossW: new Array(T).fill(0)
      };
      aggs.set(key, agg);
    }
    agg.uses += w;
    agg.cost += w * ctx.cost[i];
    const h = hitsAt[i];
    agg.hitsW += w * h;
    const mask = maskAt[i];
    for (let k = 0; k < T; k++) if (mask & 1 << k) agg.hitRatesW[k] += w;
    for (const it of itemsOf[i]) agg.billW.set(it.currency, (agg.billW.get(it.currency) ?? 0) + w * it.count);
    if (w > agg.repMu) {
      agg.repMu = w;
      agg.repEffect = effectOf2(action);
      agg.repLabel = action.label ?? null;
    }
    for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
      const nx = col[e];
      const wp = w * prob[e];
      const nmask = nx >= 0 ? maskFor(nx) : FULL_MASK;
      if (nmask !== mask) {
        for (let k = 0; k < T; k++) {
          const b = 1 << k;
          if ((nmask & b) && !(mask & b)) agg.gainW[k] += wp;
          else if (!(nmask & b) && (mask & b)) agg.lossW[k] += wp;
        }
      }
      if (nx === i) {
        agg.stayW += wp;
        continue;
      }
      const destKey = nx >= 0 ? keyOf[nx] : null;
      if (destKey === key) {
        agg.stayW += wp;
        continue;
      }
      const dk = destKey ?? "goal";
      let link = agg.links.get(dk);
      if (!link) {
        link = { f: 0, l: 0, b: 0 };
        agg.links.set(dk, link);
      }
      const dh = nx >= 0 ? hitsFor(nx) : h + 1;
      if (destKey === null || dh > h) link.f += wp;
      else if (dh < h) link.b += wp;
      else link.l += wp;
    }
  }
  const ordered = [...aggs.values()].sort((a, b) => a.hitsW / a.uses - b.hitsW / b.uses || a.firstSeen - b.firstSeen);
  const idxOfKey = /* @__PURE__ */ new Map();
  ordered.forEach((a, i) => idxOfKey.set(a.key, i));
  const bill = /* @__PURE__ */ new Map();
  const stages = ordered.map((a) => {
    for (const [cur, cnt] of a.billW) bill.set(cur, (bill.get(cur) ?? 0) + cnt);
    const linkList = (pick) => [...a.links.entries()].map(([k, l]) => ({ to: k === "goal" ? -1 : idxOfKey.get(k), prob: pick(l) / a.uses })).filter((x) => x.prob > 1e-9).sort((x, y) => y.prob - x.prob);
    const forwardTo = linkList((l) => l.f);
    const lateralTo = linkList((l) => l.l);
    const backwardTo = linkList((l) => l.b);
    const sum = (list) => list.reduce((s2, x) => s2 + x.prob, 0);
    return {
      kind: a.kind,
      gen: a.gen,
      costItems: [...a.billW.entries()].map(([currency, cnt]) => ({ currency, count: cnt / a.uses })).sort((x, y) => y.count - x.count),
      effect: a.repEffect,
      uses: a.uses,
      cost: a.cost,
      label: a.repLabel,
      meanHits: a.hitsW / a.uses,
      targetHeldRates: a.hitRatesW.map((x) => x / a.uses),
      targetGainRates: a.gainW.map((x) => x / a.uses),
      targetLossRates: a.lossW.map((x) => x / a.uses),
      targetHitRates: a.hitRatesW.map((x) => x / a.uses),
      outcome: { forward: sum(forwardTo), stay: a.stayW / a.uses, lateral: sum(lateralTo), backward: sum(backwardTo) },
      forwardTo,
      lateralTo,
      backwardTo
    };
  });
  return {
    stages,
    expectedTotal: res.value[res.startId],
    costSum: stages.reduce((s2, st) => s2 + st.cost, 0),
    bill: [...bill.entries()].map(([currency, count]) => ({ currency, count })).sort((x, y) => y.count - x.count)
  };
}

// desktop/src/shared/craft-solver/mdp2/moments.ts
function exactOf(mean, m2) {
  if (!Number.isFinite(mean) || !Number.isFinite(m2)) return { mean, variance: Infinity, sd: Infinity };
  const variance = Math.max(0, m2 - mean * mean);
  return { mean, variance, sd: Math.sqrt(variance) };
}
function secondMoment(ctx, mean, c) {
  const n = ctx.csr.n;
  const rhs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const ci = c[i];
    rhs[i] = Number.isFinite(ci) && Number.isFinite(mean[i]) ? ci * (2 * mean[i] - ci) : Infinity;
  }
  return ctx.ev.solve(ctx.csr, rhs).value;
}
function costMoments(res, ctx, sim) {
  if (!isSolvable(res)) return null;
  const s2 = res.startId;
  const m2Cost = secondMoment(ctx, res.value, ctx.cost);
  const vOps = ctx.ev.solve(ctx.csr, ctx.ops).value;
  const m2Ops = secondMoment(ctx, vOps, ctx.ops);
  return {
    cost: { exact: exactOf(res.value[s2], m2Cost[s2]), sampled: sim.cost },
    ops: { exact: exactOf(vOps[s2], m2Ops[s2]), sampled: sim.ops },
    runs: sim.runs,
    steps: sim.steps,
    head: sim.head
  };
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function spread(xs) {
  const s2 = Float64Array.from(xs).sort();
  const at = (q) => s2[Math.floor(q * (s2.length - 1))];
  let sum = 0;
  for (let i = 0; i < s2.length; i++) sum += s2[i];
  return { mean: sum / s2.length, p10: at(0.1), p50: at(0.5), p90: at(0.9) };
}
function rollout(res, ctx, opts = {}) {
  if (!isSolvable(res)) return null;
  const runs = opts.runs ?? 4e3;
  const rand = rng(opts.seed ?? 1);
  const { rowStart, col, prob } = ctx.csr;
  const costs = new Float64Array(runs);
  const opsArr = new Float64Array(runs);
  let steps = 0;
  for (let r = 0; r < runs; r++) {
    let id = res.startId;
    let c = 0;
    let o = 0;
    while (rowStart[id] < rowStart[id + 1]) {
      c += ctx.cost[id];
      o += ctx.ops[id];
      steps++;
      const end = rowStart[id + 1];
      let k = rowStart[id];
      let u = rand();
      while (k < end - 1 && u >= prob[k]) u -= prob[k++];
      id = col[k];
    }
    costs[r] = c;
    opsArr[r] = o;
  }
  const head = [];
  for (let r = 0; r < Math.min(20, runs); r++) head.push(costs[r]);
  return { runs, steps, cost: spread(costs), ops: spread(opsArr), head };
}

// desktop/src/shared/craft-solver/mdp2/candidates.ts
function maskOf(g, blocked, itemsOf, costOf) {
  g.restoreSubstitutions();
  const mask = new Uint8Array(g.actionCount);
  if (!blocked.length) return mask;
  const set = new Set(blocked);
  const actOf = /* @__PURE__ */ new Map();
  const actionOf = (code) => {
    let a = actOf.get(code);
    if (!a) {
      a = decodeActionCode(code, g.targets);
      actOf.set(code, a);
    }
    return a;
  };
  const byCode = /* @__PURE__ */ new Map();
  const isBlocked = (code) => {
    let m = byCode.get(code);
    if (m == null) {
      m = itemsOf(actionOf(code)).some((it) => set.has(it.currency)) ? 1 : 0;
      byCode.set(code, m);
    }
    return m;
  };
  const flatCost = /* @__PURE__ */ new Map();
  const costOfMember = (code, tries) => {
    const a = actionOf(code);
    if (!a.lock) {
      let c = flatCost.get(code);
      if (c == null) {
        c = costOf(a);
        flatCost.set(code, c);
      }
      return c;
    }
    a.lockTries = tries;
    return costOf(a);
  };
  const dom = g.dominated;
  let k = 0;
  for (let a = 0; a < g.actionCount; a++) {
    while (k < dom.count && dom.owner[k] < a) k++;
    if (!isBlocked(g.actCodeAt(a))) continue;
    let bestCost = Infinity;
    let bestCode = -1;
    let bestTries = 0;
    for (let t = k; t < dom.count && dom.owner[t] === a; t++) {
      const code = dom.codeAt(t);
      if (isBlocked(code)) continue;
      const tries = dom.triesAt(t);
      const c = costOfMember(code, tries);
      if (c < bestCost) {
        bestCost = c;
        bestCode = code;
        bestTries = tries;
      }
    }
    if (bestCode >= 0) g.substitute(a, bestCode, bestCost, bestTries);
    else mask[a] = 1;
  }
  return mask;
}
function qWith(g, vPrev, stateId, a) {
  const tpls = g.templates;
  const t = g.actTplAt(a);
  const b0 = tpls.start(t);
  const cnt = tpls.count(t);
  const p0 = g.packed[stateId];
  let selfP = 0;
  let q = g.actCostAt(a);
  for (let k = 0; k < cnt; k++) {
    const nx = g.states.find(p0 + g.diffDeltaOf[tpls.diffAt(b0 + k)]);
    const p = tpls.probAt(b0 + k);
    if (nx === stateId) selfP += p;
    else q += p * (nx < 0 ? Infinity : vPrev[nx]);
  }
  return selfP >= 1 - 1e-12 ? Infinity : q / (1 - selfP);
}
function warmPolicy(g, prev, mask, out) {
  const n = g.stateCount;
  const pol = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const a0 = g.actStart[i];
    const a1 = g.actStart[i + 1];
    if (a0 === a1) continue;
    const j = prev.policy[i];
    if (j >= 0 && mask[a0 + j] === 0) {
      out.kept++;
      pol[i] = j;
      continue;
    }
    out.picked++;
    let best = Infinity;
    let bestJ = -1;
    let cheap = Infinity;
    let cheapJ = -1;
    for (let a = a0; a < a1; a++) {
      if (mask[a]) continue;
      const c = g.actCostAt(a);
      if (c < cheap) {
        cheap = c;
        cheapJ = a - a0;
      }
      const q = qWith(g, prev.value, i, a);
      if (q < best) {
        best = q;
        bestJ = a - a0;
      }
    }
    pol[i] = bestJ >= 0 ? bestJ : cheapJ;
  }
  return pol;
}
var sameBill = (a, b) => a.bill.length === b.bill.length && a.bill.every((x) => {
  const y = b.bill.find((z) => z.currency === x.currency);
  return !!y && Math.abs(x.count - y.count) <= 1e-6 * Math.max(1, x.count);
});
function solveCandidates(input, opts = {}) {
  const { prices, homogenisingOk } = opts;
  const itemsOf = (a) => mdpCostItems(a, input.targets, input.pools, input.state.baseCode);
  const missing = /* @__PURE__ */ new Set();
  const costOf = prices ? (a) => itemsOf(a).reduce((s2, it) => {
    const p = prices[it.currency];
    if (p == null) {
      missing.add(it.currency);
      return Infinity;
    }
    return s2 + it.count * p;
  }, 0) : void 0;
  const candidates = [];
  const ev = new PolicyEvaluator();
  const g = buildGraph(input, { costOf, homogenisingOk, disabled: opts.disabled });
  let prev = null;
  const attempt = (without) => {
    const t0 = performance.now();
    const counts = { kept: 0, picked: 0 };
    const mask = maskOf(g, without, itemsOf, costOf ?? unitCostOf);
    const initPolicy = prev ? warmPolicy(g, prev, mask, counts) : void 0;
    const res = solveGraph(g, { actionMask: mask, initPolicy });
    const t1 = performance.now();
    if (!isSolvable(res)) return false;
    const ctx = policyContext(res, ev);
    const plan = extractPlan(res);
    const t2 = performance.now();
    const explain = extractExplain(res, itemsOf, ctx);
    const t3 = performance.now();
    const sim = rollout(res, ctx, { runs: opts.runs, seed: opts.seed });
    const t4 = performance.now();
    const moments = sim ? costMoments(res, ctx, sim) : null;
    const t5 = performance.now();
    if (!explain || !moments) return false;
    if (candidates.some((c2) => sameBill(c2.explain, explain))) return false;
    const c = {
      without,
      expectedCost: explain.expectedTotal,
      rounds: res.rounds,
      converged: res.converged,
      plan,
      explain,
      moments,
      stats: {
        buildMs: candidates.length === 0 ? g.stats.buildMs : 0,
        materializeMs: res.stats.materializeMs,
        evaluateMs: res.stats.evaluateMs,
        improveMs: res.stats.improveMs,
        solveMs: t1 - t0,
        planMs: t2 - t1,
        explainMs: t3 - t2,
        rolloutMs: t4 - t3,
        momentsMs: t5 - t4,
        totalMs: t5 - t0,
        warmKept: counts.kept,
        warmPicked: counts.picked
      }
    };
    candidates.push(c);
    opts.onCandidate?.(c);
    prev = { policy: res.policy, value: res.value };
    return true;
  };
  const required = /* @__PURE__ */ new Set();
  const mains = (c) => c.explain.bill.filter((it) => !it.currency.startsWith("Omen of ") && !c.without.includes(it.currency) && !required.has(it.currency)).map((it) => ({ currency: it.currency, cost: it.count * (prices?.[it.currency] ?? 1) })).sort((a, b) => b.cost - a.cost).map((x) => x.currency);
  if (!attempt([])) return { candidates, missingPrices: [...missing] };
  let last = candidates[0];
  let queue = mains(last);
  const max = opts.max ?? 3;
  while (candidates.length < max && queue.length && required.size < 2) {
    const cur = queue.shift();
    if (!attempt([...last.without, cur])) {
      required.add(cur);
      continue;
    }
    last = candidates[candidates.length - 1];
    queue = mains(last);
  }
  return { candidates, missingPrices: [...missing] };
}

// bench2-all.ts
var ROOT = "/private/tmp/claude-501/-Users-wangjie-workspace-pot/45d5b3a0-360a-4af1-86e5-469bc5f1e703/scratchpad/mdp-old";
var OUT = "/private/tmp/claude-501/-Users-wangjie-workspace-pot/45d5b3a0-360a-4af1-86e5-469bc5f1e703/scratchpad/craft-plan-proto/data";
(0, import_node_fs.mkdirSync)(OUT, { recursive: true });
var MB = (n) => (n / 1024 / 1024).toFixed(2);
var gc = () => {
  if (global.gc) {
    global.gc();
    global.gc();
  }
};
var live = () => {
  const m = process.memoryUsage();
  return m.heapUsed + m.arrayBuffers;
};
var REAL_PRICES = {
  "Orb of Transmutation": 0.01,
  "Orb of Augmentation": 0.05,
  "Regal Orb": 0.3,
  "Orb of Alchemy": 0.2,
  "Exalted Orb": 1,
  "Greater Exalted Orb": 15,
  "Perfect Exalted Orb": 300,
  "Chaos Orb": 0.5,
  "Greater Chaos Orb": 8,
  "Perfect Chaos Orb": 120,
  "Orb of Annulment": 3,
  "Fracturing Orb": 25,
  "Hinekora's Lock": 1500,
  "Serle's Triumph": 40,
  "Astrid's Creativity": 40,
  "Omen of Sinistral Exaltation": 20,
  "Omen of Dextral Exaltation": 20,
  "Omen of Greater Exaltation": 120,
  "Omen of Homogenising Exaltation": 200,
  "Omen of Sinistral Erasure": 10,
  "Omen of Dextral Erasure": 10,
  "Omen of Whittling": 60,
  "Omen of Sinistral Annulment": 15,
  "Omen of Dextral Annulment": 15,
  "Omen of Greater Annulment": 80,
  "Omen of Sinistral Coronation": 12,
  "Omen of Dextral Coronation": 12,
  "Omen of Homogenising Coronation": 150,
  "Omen of Sinistral Alchemy": 8,
  "Omen of Dextral Alchemy": 8,
  "Omen of Sinistral Necromancy": 30,
  "Omen of Dextral Necromancy": 30,
  "Omen of Abyssal Echoes": 90,
  "Omen of Sinistral Crystallisation": 25,
  "Omen of Dextral Crystallisation": 25,
  "Omen of the Sovereign": 200,
  "Omen of the Liege": 500,
  "Omen of the Blackblooded": 300
};
var realPriceFor = (name) => {
  if (name in REAL_PRICES) return REAL_PRICES[name];
  if (name.includes("Essence")) return 2;
  if (/(Jawbone|Rib|Collarbone|Cranium|Vertebrae|Finger)/.test(name)) return 0.5;
  return 1;
};
async function main() {
  const cpu0 = process.cpuUsage();
  const log = [];
  const say = (s2) => {
    console.log(s2);
    log.push(s2);
  };
  const wasmBinary = (0, import_node_fs.readFileSync)((0, import_node_path.resolve)(ROOT, "desktop/resources/sql-wasm.wasm"));
  const SQL = await (0, import_sql.default)({ wasmBinary });
  const db = new SQL.Database((0, import_node_fs.readFileSync)((0, import_node_path.resolve)(ROOT, "shared/data/game.db")));
  const data = loadGameData(db);
  db.close();
  const cls = data.craft.classes.find((c) => c.code === "Warstaff");
  const modRow = (m) => [m.family, m.name, m.tier, m.ilvl, m.weight, m.textEn, m.statId];
  const wsPrefix = cls.prefix.map(modRow);
  const wsSuffix = cls.suffix.map(modRow);
  const toMods = (rows2, gen) => rows2.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }));
  const pools = {
    normal: [...toMods(wsPrefix, "prefix"), ...toMods(wsSuffix, "suffix")],
    desecrated: [...toMods(cls.desecrated.prefix.map(modRow), "prefix"), ...toMods(cls.desecrated.suffix.map(modRow), "suffix")],
    essence: cls.essence.map((e) => ({ statId: e.statId, family: null, gen: e.gen, essenceName: e.essenceName, isPerfect: e.isPerfect, removes: e.removes })),
    socket: []
  };
  const t1Row = (family, gen, name) => {
    const row = (gen === "prefix" ? wsPrefix : wsSuffix).find((r) => r[0] === family && r[1] === name && r[2] === 1);
    if (!row) throw new Error(`missing Warstaff T1 row: ${gen} ${name} ${family}`);
    return row;
  };
  const targetFromRow = (row, gen) => ({
    targetId: `${gen}|${row[1]}|${row[0]}`,
    statId: row[6] ?? row[0],
    family: row[0],
    gen,
    label: `${row[1]}: ${row[5]}`,
    tier: { mode: "exact", tier: 1 },
    source: "any",
    required: true
  });
  const targets = [
    targetFromRow(t1Row("PhysicalDamage", "prefix", "Flaring"), "prefix"),
    targetFromRow(t1Row("LocalPhysicalDamagePercent", "prefix", "Merciless"), "prefix"),
    targetFromRow(t1Row("LocalIncreasedPhysicalDamagePercentAndAccuracyRating", "prefix", "Dictator's"), "prefix"),
    targetFromRow(t1Row("CriticalStrikeMultiplier", "suffix", "of Destruction"), "suffix"),
    targetFromRow(t1Row("CriticalStrikeChanceIncrease", "suffix", "of Unmaking"), "suffix"),
    targetFromRow(t1Row("IncreaseSocketedGemLevel", "suffix", "of War"), "suffix")
  ];
  const blankState = {
    baseCode: "Warstaff",
    itemLevel: 82,
    rarity: "normal",
    corrupted: false,
    prefix: [],
    suffix: [],
    sockets: [],
    craftedUsed: false,
    desecratedUsed: false
  };
  const prices = { ...REAL_PRICES };
  for (const name of BONE_VARIANTS.map((b) => b.name)) prices[name] = realPriceFor(name);
  for (const name of Object.values(MDP_CURRENCY)) prices[name] = realPriceFor(name);
  for (const e of pools.essence) prices[e.essenceName] = realPriceFor(e.essenceName);
  gc();
  const base = live();
  say(`[b2a] before solve heapUsed+ab=${MB(base)}MB`);
  const gcSample = !!process.env.MEM_GC;
  let peak = base;
  let rssPeak = process.memoryUsage().rss;
  const samples = [];
  const origLog = console.log;
  const sample = (line) => {
    if (gcSample) gc();
    const l = live();
    if (l > peak) peak = l;
    const r = process.memoryUsage().rss;
    if (r > rssPeak) rssPeak = r;
    samples.push({ line, liveBytes: l, rss: r });
  };
  console.log = (...args) => {
    const line = args.map(String).join(" ");
    if (line.startsWith("[mdp2]")) {
      sample(line);
      origLog(`${line} | live=${MB(samples[samples.length - 1].liveBytes)}MB`);
    } else origLog(...args);
  };
  const cpuAllStart = process.cpuUsage();
  const tAll = import_node_perf_hooks.performance.now();
  const perCandidate = [];
  let cpuMark = process.cpuUsage();
  let wallMark = import_node_perf_hooks.performance.now();
  const { candidates, missingPrices } = solveCandidates(
    { state: blankState, targets, pools },
    {
      prices,
      homogenisingOk: true,
      max: 3,
      seed: 1,
      onCandidate: () => {
        const c = process.cpuUsage(cpuMark);
        perCandidate.push({ cpuUserMs: c.user / 1e3, cpuSysMs: c.system / 1e3, wallMs: import_node_perf_hooks.performance.now() - wallMark });
        sample("[cand done]");
        cpuMark = process.cpuUsage();
        wallMark = import_node_perf_hooks.performance.now();
      }
    }
  );
  const wallAll = import_node_perf_hooks.performance.now() - tAll;
  const cpuAllSeg = process.cpuUsage(cpuAllStart);
  console.log = origLog;
  const after = live();
  if (after > peak) peak = after;
  const REF = 40680.7976;
  const REF_STEPS = "\u70B9\u91D1\u77F3 > \u5206\u88C2\u77F3 > \u5D07\u9AD8\u77F3 > \u9057\u9AA8\u4EB5\u6E0E\xB7\u53E4\u8001";
  say(`[b2a] \u5019\u9009\u6570=${candidates.length} \u7F3A\u4EF7\u901A\u8D27=${missingPrices.length ? missingPrices.join(",") : "\u65E0"}`);
  const dump = candidates.map((c, i) => {
    const cpu = perCandidate[i] ?? { cpuUserMs: NaN, cpuSysMs: NaN, wallMs: NaN };
    const rel = Math.abs(c.expectedCost - REF) / REF;
    say(`[b2a] \u5019\u9009${i + 1} without=[${c.without.join(",")}] V0=${c.expectedCost.toFixed(4)} \u8F6E\u6570=${c.rounds} \u6536\u655B=${c.converged}`);
    say(`[b2a]   CPU user=${cpu.cpuUserMs.toFixed(0)}ms sys=${cpu.cpuSysMs.toFixed(0)}ms wall=${cpu.wallMs.toFixed(0)}ms`);
    say(`[b2a]   \u5206\u6BB5 \u5EFA\u56FE=${c.stats.buildMs} \u7269\u5316=${c.stats.materializeMs.toFixed(0)} \u8BC4\u4F30=${c.stats.evaluateMs.toFixed(0)} \u6539\u8FDB=${c.stats.improveMs.toFixed(0)} solve\u5408\u8BA1=${c.stats.solveMs.toFixed(0)} plan=${c.stats.planMs.toFixed(0)} explain=${c.stats.explainMs.toFixed(0)} rollout=${c.stats.rolloutMs.toFixed(0)} moments=${c.stats.momentsMs.toFixed(0)}`);
    say(`[b2a]   \u70ED\u542F\u52A8 \u6CBF\u7528=${c.stats.warmKept} \u6539\u9009=${c.stats.warmPicked}`);
    say(`[b2a]   \u8BE6\u89E3 \u9636\u6BB5\u6570=${c.explain.stages.length} costSum=${c.explain.costSum.toFixed(4)} \u6052\u7B49\u5F0F\u76F8\u5BF9\u5DEE=${(Math.abs(c.explain.costSum - c.explain.expectedTotal) / c.explain.expectedTotal).toExponential(3)} \u8D26\u5355\u6761\u76EE=${c.explain.bill.length}`);
    const m = c.moments;
    const relMean = Math.abs(m.cost.sampled.mean - m.cost.exact.mean) / m.cost.exact.mean;
    const relMeanOps = Math.abs(m.ops.sampled.mean - m.ops.exact.mean) / m.ops.exact.mean;
    say(`[b2a]   \u6210\u672C \u7CBE\u786E mean=${m.cost.exact.mean.toFixed(2)} sd=${m.cost.exact.sd.toFixed(2)}`);
    say(`[b2a]   \u6210\u672C \u62BD\u6837(${m.runs}\u6B21, ${m.steps}\u6B65) mean=${m.cost.sampled.mean.toFixed(2)} P10=${m.cost.sampled.p10.toFixed(2)} P50=${m.cost.sampled.p50.toFixed(2)} P90=${m.cost.sampled.p90.toFixed(2)}`);
    say(`[b2a]   \u6B21\u6570 \u7CBE\u786E mean=${m.ops.exact.mean.toFixed(2)} sd=${m.ops.exact.sd.toFixed(2)}`);
    say(`[b2a]   \u6B21\u6570 \u62BD\u6837 mean=${m.ops.sampled.mean.toFixed(2)} P10=${m.ops.sampled.p10.toFixed(2)} P50=${m.ops.sampled.p50.toFixed(2)} P90=${m.ops.sampled.p90.toFixed(2)}`);
    say(`[b2a]   \u5747\u503C\u5BF9\u62CD \u6210\u672C=${(relMean * 100).toFixed(2)}% \u6B21\u6570=${(relMeanOps * 100).toFixed(2)}%`);
    if (i === 0) {
      say(`[b2a]   \u524D 20 \u6B21 rollout \u6210\u672C ${JSON.stringify(m.head.map((x) => +x.toFixed(4)))}`);
      const steps = c.plan.steps.slice(0, 4).map((st) => st.action.label).join(" > ");
      say(`[b2a]   \u9996\u6B65\u5E8F\u5217 ${steps}`);
      say(`[b2a]   \u53C2\u8003\u5E8F\u5217 ${REF_STEPS}`);
      say(`[b2a]   V0 \u76F8\u5BF9\u5DEE=${rel.toExponential(3)}\uFF08\u9A8C\u6536\u7EBF 1e-5\uFF0C\u53C2\u8003 ${REF}\uFF09`);
      say(`[b2a]   \u6B65\u8BE6\u60C5 ${JSON.stringify(c.plan.steps.slice(0, 6).map((st) => ({ label: st.action.label, V: +st.expectedTriesHere.toFixed(2), forwardProb: +st.forwardProb.toFixed(6) })))}`);
      say(`[b2a]   \u8D26\u5355\u524D 6 ${JSON.stringify(c.explain.bill.slice(0, 6).map((b) => ({ c: b.currency, n: +b.count.toFixed(3) })))}`);
    }
    return {
      index: i + 1,
      without: c.without,
      V0: c.expectedCost,
      relToRef: rel,
      rounds: c.rounds,
      converged: c.converged,
      cpu,
      stats: c.stats,
      stageCount: c.explain.stages.length,
      stages: c.explain.stages,
      costSum: c.explain.costSum,
      identityRel: Math.abs(c.explain.costSum - c.explain.expectedTotal) / c.explain.expectedTotal,
      moments: c.moments,
      rolloutMeanRel: relMean,
      rolloutOpsMeanRel: relMeanOps,
      firstSteps: c.plan.steps.slice(0, 6).map((st) => ({ label: st.action.label, v: st.expectedTriesHere, forwardProb: st.forwardProb })),
      bill: c.explain.bill
    };
  });
  const cpuAll = process.cpuUsage(cpu0);
  say(`[b2a] \u4E09\u5019\u9009\u5408\u8BA1 CPU user=${(cpuAllSeg.user / 1e3).toFixed(0)}ms sys=${(cpuAllSeg.system / 1e3).toFixed(0)}ms wall=${wallAll.toFixed(0)}ms\uFF08\u9A8C\u6536\u7EBF\uFF1A\u5019\u90091 \u22646000ms\u3001\u5408\u8BA1 \u226415000ms\uFF1B\u5171\u7528\u4E00\u5F20\u56FE\u540E\u76EE\u6807 \u22649000ms\uFF09`);
  say(`[b2a] \u5168\u7A0B\uFF08\u542B\u52A0\u8F7D game.db\uFF09CPU user=${(cpuAll.user / 1e3).toFixed(0)}ms sys=${(cpuAll.system / 1e3).toFixed(0)}ms`);
  say(`[b2a] \u5185\u5B58 heapUsed+ab \u57FA\u7EBF=${MB(base)}MB \u5CF0\u503C=${MB(peak)}MB \u589E\u91CF=${MB(peak - base)}MB \u7ED3\u675F=${MB(after)}MB\uFF08\u9A8C\u6536\u7EBF 60MB\uFF09`);
  say(`[b2a] RSS \u5CF0\u503C=${MB(rssPeak)}MB \u91C7\u6837\u53E3\u5F84=${gcSample ? "\u5F3A\u5236gc\u540E\u9A7B\u7559" : "\u77AC\u65F6"}`);
  (0, import_node_fs.writeFileSync)((0, import_node_path.resolve)(OUT, "plan-data.json"), JSON.stringify({
    ref: REF,
    refSteps: REF_STEPS,
    targets: targets.map((t) => ({ targetId: t.targetId, label: t.label, gen: t.gen, family: t.family })),
    prices,
    missingPrices,
    candidates: dump,
    totalCpuUserMs: cpuAllSeg.user / 1e3,
    totalCpuSysMs: cpuAllSeg.system / 1e3,
    totalWallMs: wallAll,
    allCpuUserMs: cpuAll.user / 1e3,
    memBaseBytes: base,
    memPeakBytes: peak,
    memAfterBytes: after,
    rssPeakBytes: rssPeak,
    gcSample,
    samples
  }, null, 2));
  (0, import_node_fs.writeFileSync)((0, import_node_path.resolve)(OUT, "plan-data-log.txt"), log.join("\n") + "\n");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
