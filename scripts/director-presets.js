import { gridFrame } from "../../rutz-diorama/scripts/foundry/frame.js";

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/** Text from the language files (English fallback when a key is missing everywhere). */
function tr(key, fallback, data) {
  const i18n = game.i18n;
  if (i18n?.has?.(key)) return data ? i18n.format(key, data) : i18n.localize(key);
  return data ? fallback.replace(/\{(\w+)\}/g, (_, k) => data[k] ?? "") : fallback;
}

export const DEFAULT_TUNING = {
  zoomScale: 1.0,
  pitchOffset: 0,
  letterboxPct: 6
};

export const EMOTE_DEFINITIONS = [
  { id: "alert", emoji: "❗", labelKey: "RutzDirector.Emote.Alert", bg: "#fff8eb", accent: "#d94336", motion: "hop", dur: 2000 },
  { id: "question", emoji: "❓", labelKey: "RutzDirector.Emote.Question", bg: "#f4f8ff", accent: "#4e8ef7", motion: "tilt", dur: 2200 },
  { id: "anger", emoji: "💢", labelKey: "RutzDirector.Emote.Anger", bg: "#fff0ef", accent: "#d82c20", motion: "rage", jitter: true, dur: 2100 },
  { id: "love", emoji: "❤️", labelKey: "RutzDirector.Emote.Love", bg: "#fff2f6", accent: "#eb5e8c", motion: "hop", floatY: 14, dur: 2400 },
  { id: "doom", emoji: "💀", labelKey: "RutzDirector.Emote.Doom", bg: "#1b1d26", accent: "#a89dc9", fg: "#efe9ff", motion: "gloom", floatY: 10, dur: 2400 },
  { id: "sparkle", emoji: "✨", labelKey: "RutzDirector.Emote.Sparkle", bg: "#fffbe8", accent: "#e0aa2b", motion: "sparkle", dur: 2200 },
  { id: "sleep", emoji: "💤", labelKey: "RutzDirector.Emote.Sleep", bg: "#eef4ff", accent: "#6d8cd6", motion: "tilt", floatY: 16, dur: 2600 },
  { id: "shock", emoji: "😱", labelKey: "RutzDirector.Emote.Shock", bg: "#fff6ed", accent: "#e87e24", motion: "shiver", jitter: true, dur: 2200 }
];

export function getSceneGridDims() {
  const d = gridFrame(canvas?.dimensions);
  const size = d?.size || 100;
  return {
    d,
    size,
    cols: Math.max(1, Math.ceil((d?.sceneWidth || 1000) / size)),
    rows: Math.max(1, Math.ceil((d?.sceneHeight || 1000) / size))
  };
}

export function tokenToCells(token, renderer = null) {
  if (!token?.document) return null;
  const { d, size } = getSceneGridDims();
  const doc = token.document;
  const x = token.position?.x ?? doc.x;
  const y = token.position?.y ?? doc.y;
  const cx = (x - (d?.sceneX || 0)) / size + (doc.width || 1) / 2;
  const cz = (y - (d?.sceneY || 0)) / size + (doc.height || 1) / 2;
  const w = Math.max(doc.width || 1, doc.height || 1);

  const layout = renderer?._layoutOf?.(doc.id);
  const standeeScale = renderer?.opts?.standeeScale ?? 1.2;
  const fk = w <= 0.5 ? 0.5 : w <= 1 ? 1 : 0.75 * w + 0.25;
  const stretch = renderer?.standeeStretch?.() || 1.18;
  const rawStandH = layout ? (layout.hDraw ?? layout.h) / stretch : 1.2 * standeeScale * fk;
  const standW = layout?.w ?? w * 1.15;

  let baseY;
  if (layout?.base) {
    baseY = layout.base[1];
  } else {
    const ground = renderer?.groundAt?.(cx, cz, w) ?? 0;
    const elevFt = Number(doc.elevation) || 0;
    const dist = canvas?.scene?.grid?.distance || d?.distance || 5;
    const step = renderer?.opts?.heightStep || 1;
    baseY = ground + (elevFt / dist) * step;
  }

  return {
    id: doc.id,
    name: doc.name || tr("RutzDirector.Text.Unnamed", "Unnamed"),
    x: cx,
    z: cz,
    w,
    baseY,
    rawStandH,
    standW,
    aimY: baseY + rawStandH * 0.52,
    headTopY: baseY + rawStandH,
    disposition: doc.disposition ?? 0,
    isPlayer: !!token.actor?.hasPlayerOwner
  };
}

/** 读取 Rideable 的 RidersFlag 双向图，找出指定 Token 所属的完整坐骑-骑手组。 */
export function getRideableFamily(token) {
  if (!token?.document) return { rootMount: null, members: [], riders: [], summarySuffix: "" };
  const placeables = canvas?.tokens?.placeables || [];
  const byId = new Map(placeables.map((t) => [t.id, t]));
  const adj = new Map();
  const hasMount = new Set();

  const link = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  };

  for (const t of placeables) {
    // (20261217) read straight from the flags: getFlag throws for a module that is off ("Flag scope "Rideable" is not valid or
    // not currently active"), which stopped Party Roll-Call and Scene Flyover in every world without Rideable
    const riders = t.document?.flags?.Rideable?.RidersFlag;
    if (!Array.isArray(riders)) continue;
    for (const rid of riders) {
      if (!byId.has(rid)) continue;
      hasMount.add(rid);
      link(t.id, rid);
    }
  }

  const visited = new Set([token.id]);
  const queue = [token.id];
  while (queue.length) {
    const cur = queue.shift();
    for (const next of adj.get(cur) || []) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push(next);
    }
  }

  const members = [...visited].map((id) => byId.get(id)).filter(Boolean);
  if (members.length <= 1) {
    return { rootMount: token, members: [token], riders: [], summarySuffix: "" };
  }

  const rootMount = members.find((m) => !hasMount.has(m.id))
    || [...members].sort((a, b) => (a.document.elevation ?? 0) - (b.document.elevation ?? 0))[0]
    || token;
  const riders = members.filter((m) => m.id !== rootMount.id);

  const summarySuffix = token.id === rootMount.id
    ? ` [${tr("RutzDirector.Text.Carrying", "carrying: {names}", { names: riders.map((r) => r.name).join(", ") })}]`
    : ` [${tr("RutzDirector.Text.Riding", "riding: {name}", { name: rootMount.name })}]`;

  return { rootMount, members, riders, summarySuffix };
}

/** 将坐骑+骑手整组包络合并到目标构图参数中，保留选中 id 用于头顶气泡与发宝定位。 */
export function applyRideableEnvelope(primaryInfo, memberInfos) {
  if (!primaryInfo || !Array.isArray(memberInfos) || memberInfos.length <= 1) {
    return primaryInfo ? { ...primaryInfo, familyIds: [primaryInfo.id] } : null;
  }
  const minBaseY = Math.min(...memberInfos.map((m) => m.baseY));
  const maxTopY = Math.max(...memberInfos.map((m) => m.baseY + m.rawStandH));
  const spanH = Math.max(primaryInfo.rawStandH, maxTopY - minBaseY);
  const root = [...memberInfos].sort((a, b) => a.baseY - b.baseY)[0];
  return {
    ...primaryInfo,
    x: root.x,
    z: root.z,
    w: Math.max(...memberInfos.map((m) => m.w)),
    baseY: minBaseY,
    rawStandH: spanH,
    standW: Math.max(...memberInfos.map((m) => m.standW)),
    aimY: (minBaseY + maxTopY) * 0.5,
    headTopY: maxTopY,
    familyIds: memberInfos.map((m) => m.id)
  };
}

/** 将所有单 Token 轨道扩展至整个 Rideable 组，并对相对高度做挤压位移补偿。 */
export function expandCueForRideable(cue, familyMap) {
  if (!cue?.steps || !familyMap?.size) return cue;

  const lastLiftBySource = new Map();
  const adjustedBefore = new Set();

  for (const step of cue.steps) {
    if (!Array.isArray(step?.tokens) || !step.tokens.length) continue;
    const expanded = [];
    const seen = new Set();

    for (const ts of step.tokens) {
      const id = ts?.tokenId ? String(ts.tokenId) : null;
      if (!id) continue;
      const baseLift = Number.isFinite(ts.lift) ? ts.lift : (lastLiftBySource.get(id) ?? 0);
      lastLiftBySource.set(id, baseLift);

      const group = familyMap.get(id);
      if (!group || group.members.length <= 1) {
        if (!seen.has(id)) { seen.add(id); expanded.push(ts); }
        continue;
      }

      const scaleY = Number.isFinite(ts.scaleY) ? ts.scaleY : (Number.isFinite(ts.scale) ? ts.scale : null);
      const fromScaleY = Number.isFinite(ts.from?.scaleY) ? ts.from.scaleY : (Number.isFinite(ts.from?.scale) ? ts.from.scale : null);

      for (const m of group.members) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);

        const dy = m.baseY - group.rootBaseY;
        const cloned = { ...ts, tokenId: m.id };
        if (dy > 0.05 && (scaleY !== null || adjustedBefore.has(m.id))) {
          const sy = scaleY ?? 1;
          cloned.lift = baseLift + dy * (sy - 1) * 0.65;
          if (Math.abs(sy - 1) > 0.01) adjustedBefore.add(m.id);
          else adjustedBefore.delete(m.id);
        }
        if (ts.from) {
          cloned.from = { ...ts.from };
          if (dy > 0.05 && fromScaleY !== null) {
            const fromBaseLift = Number.isFinite(ts.from.lift) ? ts.from.lift : baseLift;
            cloned.from.lift = fromBaseLift + dy * (fromScaleY - 1) * 0.65;
          }
        }
        expanded.push(cloned);
      }
    }
    step.tokens = expanded;
  }
  return cue;
}

export function getViewportAspect(renderer) {
  const w = renderer?.canvas?.clientWidth || window.innerWidth || 1280;
  const h = renderer?.canvas?.clientHeight || window.innerHeight || 720;
  return Math.max(0.5, w / Math.max(1, h));
}

function tunePitch(basePitch, tuning) {
  return clamp(basePitch + (Number(tuning?.pitchOffset) || 0), 18, 82);
}

function tuneLetterbox(tuning, multiplier = 1) {
  const pct = Number.isFinite(tuning?.letterboxPct) ? tuning.letterboxPct : DEFAULT_TUNING.letterboxPct;
  return clamp((pct / 100) * multiplier, 0, 0.14);
}

function computePortraitZoom(tok, pitchDeg, lb, aspect, tuning, fillFraction = 0.42) {
  const rad = (pitchDeg * Math.PI) / 180;
  const usable = Math.max(0.56, 1 - 2 * lb);
  const visualH = tok.rawStandH + tok.w * 0.45 * Math.sin(rad) + 1.25;
  const zoomH = visualH / (2 * fillFraction * usable);
  const zoomW = (tok.standW * 1.6) / (2 * aspect);
  const scale = clamp(Number(tuning?.zoomScale) || 1, 0.5, 2.2);
  return Math.max(4.6, zoomH, zoomW) * scale;
}

function computeFullMapZoom(cols, rows, yawDeg, pitchDeg, aspect, maxH, lb, pad = 1.08) {
  const y = (yawDeg * Math.PI) / 180;
  const p = (pitchDeg * Math.PI) / 180;
  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cp = Math.cos(p);
  const sp = Math.sin(p);

  const halfSpanX = 0.5 * (cols * Math.abs(cy) + rows * Math.abs(sy));
  const halfSpanY = 0.5 * (cols * Math.abs(sp * sy) + rows * Math.abs(sp * cy) + (maxH || 2) * Math.abs(cp));
  const usable = Math.max(0.56, 1 - 2 * lb);
  return Math.max(6, halfSpanY / usable, halfSpanX / aspect) * pad;
}

function visibleSceneTokens(renderer) {
  return (canvas?.tokens?.placeables || [])
    .filter((t) => !t.document?.hidden || game.user.isGM)
    .map((t) => tokenToCells(t, renderer))
    .filter(Boolean);
}

function buildBossEntrance({ primary, aspect, customTitle, customSub, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 1.1);
  const pStart = tunePitch(32, tuning);
  const pLand = tunePitch(29, tuning);
  const pOrbit = tunePitch(31, tuning);
  const zoomBase = computePortraitZoom(primary, pLand, lb, aspect, tuning, 0.40);
  const peakLift = clamp(2.0 + primary.rawStandH * 0.55, 2.2, 3.6);
  const airAimY = primary.aimY + peakLift * 0.55;

  return {
    id: "boss-entrance",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 700,
    letterbox: lb,
    focusTargetId: primary.id,
    steps: [
      { at: 0, dur: 0, tokens: [{ tokenId: primary.id, lift: peakLift, alpha: 0, scaleX: 0.9, scaleY: 1.12, tint: [0.06, 0.06, 0.1] }] },
      {
        at: 0,
        dur: 650,
        camera: { x: primary.x, y: airAimY, z: primary.z, zoom: zoomBase * 1.15, pitch: pStart, yawDelta: -22, ease: "outExpo" },
        post: { tilt: 0.85, vig: 0.84, ease: "outCubic" },
        tokens: [{ tokenId: primary.id, lift: peakLift, alpha: 0.95, scaleX: 0.92, scaleY: 1.1, tint: [0.06, 0.06, 0.1], ease: "outQuad" }]
      },
      {
        at: 650,
        dur: 420,
        camera: { y: primary.aimY, zoom: zoomBase * 1.02, pitch: pLand, ease: "inQuad" },
        tokens: [{ tokenId: primary.id, lift: 0, alpha: 1, scaleX: 0.94, scaleY: 1.12, tint: [0.08, 0.08, 0.14], ease: "inCubic" }]
      },
      {
        at: 1070,
        dur: 140,
        shake: { intensity: 0.30, dur: 520, freq: 38, decay: 4.6 },
        radial: { opacity: 0.62, dur: 450 },
        flash: { color: "#ffe7c4", opacity: 0.62, dur: 280 },
        banner: { title: customTitle || primary.name, subtitle: customSub || tr("RutzDirector.Banner.BossEntrance", "DREAD DESCENDS"), accent: "#f0c96a", dur: 2300 },
        tokens: [{ tokenId: primary.id, lift: 0, scaleX: 1.28, scaleY: 0.72, tint: [2.3, 1.95, 1.65], ease: "outQuad" }]
      },
      { at: 1210, dur: 340, tokens: [{ tokenId: primary.id, scaleX: 1, scaleY: 1, tint: [1, 1, 1], ease: "outBack" }] },
      { at: 1070, dur: 2250, camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomBase * 0.96, pitch: pOrbit, yawDelta: 38, ease: "outCubic" } }
    ]
  };
}

function buildItemGet({ primary, aspect, lootSpec, customTitle, customSub, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 0.9);
  const pitch = tunePitch(32, tuning);
  // 留出头顶圣物卡片的空间，兼顾骑乘组合顶部的头顶坐标
  const headTop = primary.headTopY ?? (primary.baseY + primary.rawStandH);
  const aimY = Math.max(primary.aimY, headTop - 0.15);
  const zoomBase = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.32);
  const item = {
    tokenId: primary.id,
    name: lootSpec?.name || customTitle || tr("RutzDirector.Loot.DefaultName", "Astral Holy Sword"),
    img: lootSpec?.img || "icons/weapons/swords/sword-gold-holy.webp",
    rarity: lootSpec?.rarity || "legendary",
    subtitle: lootSpec?.subtitle || customSub || tr("RutzDirector.Banner.ItemGet", "Chest opened · Added to the pack"),
    dur: 3000
  };

  return {
    id: "item-get",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 700,
    letterbox: lb,
    focusTargetId: primary.id,
    steps: [
      {
        at: 0,
        dur: 420,
        weather: [{ kind: "stars", density: 1.5, speed: 0.7 }, { kind: "look", tint: "#ffd980", tintA: 0.12 }],
        camera: { x: primary.x, y: aimY, z: primary.z, zoom: zoomBase * 1.06, pitch, ease: "outCubic" },
        post: { tilt: 0.75, vig: 0.68, ease: "outQuad" },
        ping: { tokenId: primary.id, color: [1.0, 0.84, 0.32] }
      },
      {
        at: 340,
        dur: 260,
        flash: { color: "#fff2bd", opacity: 0.56, dur: 320 },
        loot: item,
        tokens: [{ tokenId: primary.id, lift: 0.52, scaleX: 0.92, scaleY: 1.14, tint: [1.85, 1.65, 1.15], ease: "outCubic" }]
      },
      {
        at: 600,
        dur: 260,
        tokens: [{ tokenId: primary.id, lift: 0, scaleX: 1.14, scaleY: 0.88, tint: [1.3, 1.22, 1.05], ease: "inQuad" }]
      },
      {
        at: 860,
        dur: 240,
        tokens: [{ tokenId: primary.id, scaleX: 1, scaleY: 1, tint: [1, 1, 1], ease: "outBack" }]
      },
      {
        at: 420,
        dur: 2600,
        camera: { x: primary.x, y: aimY, z: primary.z, zoom: zoomBase * 0.96, yawDelta: 26, ease: "inOutSine" }
      }
    ]
  };
}

function buildHeroOrbit({ primary, aspect, customTitle, customSub, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 0.95);
  const pitch = tunePitch(33, tuning);
  const zoomBase = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.42);

  return {
    id: "hero-orbit",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 700,
    letterbox: lb,
    focusTargetId: primary.id,
    steps: [
      {
        at: 0,
        dur: 850,
        camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomBase * 1.05, pitch, ease: "outCubic" },
        post: { tilt: 0.9, vig: 0.7, ease: "outCubic" },
        tokens: [{ tokenId: primary.id, scale: 1.08, ease: "outBack" }],
        banner: { title: customTitle || primary.name, subtitle: customSub || tr("RutzDirector.Banner.HeroOrbit", "SPOTLIGHT"), accent: "#7ed0ff", dur: 2400 }
      },
      {
        at: 850,
        dur: 2500,
        camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomBase, pitch: clamp(pitch - 2, 20, 82), yawDelta: 160, ease: "inOutSine" },
        tokens: [{ tokenId: primary.id, scale: 1, ease: "outQuad" }]
      }
    ]
  };
}

function buildSummonRise({ primary, aspect, customTitle, customSub, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 0.9);
  const pitch = tunePitch(34, tuning);
  const zoomBase = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.42);

  return {
    id: "summon-rise",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 650,
    letterbox: lb,
    focusTargetId: primary.id,
    steps: [
      { at: 0, dur: 0, tokens: [{ tokenId: primary.id, lift: -1.8, alpha: 0, scaleX: 0.84, scaleY: 0.28, tint: [1.5, 2.0, 2.8] }] },
      {
        at: 0,
        dur: 420,
        camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomBase * 1.1, pitch, yawDelta: 16, ease: "outCubic" },
        post: { tilt: 0.8, vig: 0.76, ease: "outCubic" },
        ping: { tokenId: primary.id, color: [0.45, 0.82, 1.0] }
      },
      {
        at: 420,
        dur: 1080,
        shake: { intensity: 0.09, dur: 1080, freq: 28, decay: 1.2 },
        camera: { y: primary.aimY + 0.3, zoom: zoomBase, pitch: clamp(pitch - 3, 20, 82), yawDelta: 16, ease: "outQuad" },
        tokens: [{ tokenId: primary.id, lift: 0.45, alpha: 1, scaleX: 0.92, scaleY: 1.16, tint: [1.4, 1.85, 2.5], ease: "outCubic" }]
      },
      {
        at: 1500,
        dur: 280,
        camera: { y: primary.aimY, ease: "outQuad" },
        flash: { color: "#b6e6ff", opacity: 0.46, dur: 320 },
        tokens: [{ tokenId: primary.id, lift: 0, scaleX: 1.2, scaleY: 0.8, tint: [2.0, 2.2, 2.5], ease: "inQuad" }],
        caption: customTitle ? { text: `${customTitle}${customSub ? ` —— ${customSub}` : ""}`, dur: 2000 } : null
      },
      { at: 1780, dur: 420, tokens: [{ tokenId: primary.id, lift: 0, scaleX: 1, scaleY: 1, tint: [1, 1, 1], ease: "outBack" }] }
    ]
  };
}

function buildHeavyStrike({ primary, secondary, aspect, customTitle, restoreCamera, tuning }) {
  const victim = secondary || primary;
  const lb = tuneLetterbox(tuning, 0.85);
  const pitch = tunePitch(32, tuning);
  const zoomBase = computePortraitZoom(victim, pitch, lb, aspect, tuning, 0.44);

  return {
    id: "heavy-strike",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 520,
    letterbox: lb,
    focusTargetId: victim.id,
    steps: [
      { at: 0, dur: 220, camera: { x: victim.x, y: victim.aimY, z: victim.z, zoom: zoomBase * 0.96, pitch, ease: "outExpo" }, post: { tilt: 0.85, vig: 0.8, ease: "outQuad" } },
      {
        at: 220,
        dur: 200,
        shake: { intensity: 0.34, dur: 460, freq: 44, decay: 6.2 },
        flash: { color: "#ffd8d2", opacity: 0.72, dur: 260 },
        radial: { opacity: 0.7, dur: 340 },
        floatText: { tokenId: victim.id, text: customTitle || "CRIT!!", color: "#ff6b57" },
        tokens: [{ tokenId: victim.id, scaleX: 1.24, scaleY: 0.8, tint: [3.0, 0.68, 0.68], oscX: { amp: 0.22, freq: 28 }, ease: "outQuad" }]
      },
      { at: 420, dur: 340, tokens: [{ tokenId: victim.id, scaleX: 1, scaleY: 1, tint: [1, 1, 1], ease: "outBack" }] },
      { at: 760, dur: 450, camera: { x: victim.x, y: victim.aimY, z: victim.z, zoom: zoomBase * 1.08, ease: "outSine" } }
    ]
  };
}

function buildDragonRoar({ primary, renderer, aspect, customTitle, customSub, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 1.0);
  const pitch = tunePitch(36, tuning);
  const zoomClose = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.42);
  const ownIds = new Set(primary.familyIds || [primary.id]);
  const others = visibleSceneTokens(renderer).filter((t) => !ownIds.has(t.id));
  // 若其他旁观者也处于骑乘状态，同一坐骑组只在一个头上冒惊恐气泡，但所有成员一起惊跳
  const seenRoots = new Set();
  const bubbleTargets = [];
  for (const t of others) {
    const raw = canvas?.tokens?.get(t.id);
    const fam = raw ? getRideableFamily(raw) : null;
    const rootId = fam?.rootMount?.id || t.id;
    if (!seenRoots.has(rootId)) {
      seenRoots.add(rootId);
      bubbleTargets.push(t);
      if (bubbleTargets.length >= 12) break;
    }
  }
  const shockedBubbles = bubbleTargets.map((t, i) => ({
    tokenId: t.id,
    emoji: i % 2 === 0 ? "❗" : "😱",
    bg: "#fff6ed",
    accent: "#d94336",
    motion: "shiver",
    jitter: true,
    dur: 1700
  }));
  const shockedList = others.slice(0, 18);
  const shockedTokens = shockedList.map((t) => ({
    tokenId: t.id,
    lift: 0.48,
    oscX: { amp: 0.16, freq: 26 },
    ease: "outQuad"
  }));
  const settledOthers = shockedList.map((t) => ({ tokenId: t.id, lift: 0, ease: "outBack" }));

  return {
    id: "dragon-roar",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 700,
    letterbox: lb,
    focusTargetId: primary.id,
    steps: [
      {
        at: 0,
        dur: 420,
        camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomClose, pitch, ease: "outCubic" },
        tokens: [{ tokenId: primary.id, lift: 0.25, scaleX: 0.9, scaleY: 1.15, tint: [1.3, 1.05, 0.95], ease: "outQuad" }]
      },
      {
        at: 420,
        dur: 900,
        weather: [{ kind: "fog", density: 1.4, speed: 1.6, alpha: 0.55 }],
        camera: { zoom: zoomClose * 1.42, pitch: clamp(pitch + 5, 22, 82), ease: "outExpo" },
        shake: { intensity: 0.42, dur: 1100, freq: 34, decay: 2.2 },
        radial: { opacity: 0.72, dur: 650 },
        flash: { color: "#ffcf9c", opacity: 0.42, dur: 300 },
        banner: { title: customTitle || tr("RutzDirector.Banner.RoarTitle", "{name} · Terrifying Roar", { name: primary.name }), subtitle: customSub || "MIGHTY ROAR", accent: "#ff7e47", dur: 2000 },
        bubbles: [{ tokenId: primary.id, emoji: "💢", bg: "#fff0ef", accent: "#d82c20", jitter: true, dur: 1400 }, ...shockedBubbles],
        tokens: [{ tokenId: primary.id, lift: 0.55, scaleX: 1.24, scaleY: 1.18, tint: [2.2, 1.2, 0.9], ease: "outBack" }, ...shockedTokens]
      },
      {
        at: 1320,
        dur: 650,
        tokens: [{ tokenId: primary.id, lift: 0, scaleX: 1, scaleY: 1, tint: [1, 1, 1], ease: "outBack" }, ...settledOthers]
      }
    ]
  };
}

function buildShadowBlink({ primary, aspect, customTitle, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 0.95);
  const pitch = tunePitch(33, tuning);
  const zoomBase = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.42);

  return {
    id: "shadow-blink",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 650,
    letterbox: lb,
    focusTargetId: primary.id,
    steps: [
      {
        at: 0,
        dur: 320,
        weather: [{ kind: "look", saturate: 0.45, contrast: 1.18, brightness: 0.78, tint: "#161d3a", tintA: 0.25 }],
        camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomBase, pitch, ease: "outCubic" },
        bubbles: [{ tokenId: primary.id, emoji: "👻", bg: "#14192b", accent: "#7cc8ff", fg: "#e2f2ff", dur: 1600 }]
      },
      {
        at: 320,
        dur: 240,
        tokens: [{ tokenId: primary.id, sensed: true, dx: -0.65, flip: true, alpha: 0.9, ease: "outExpo" }]
      },
      {
        at: 560,
        dur: 240,
        tokens: [{ tokenId: primary.id, sensed: true, dx: 0.65, flip: false, alpha: 0.95, ease: "outExpo" }]
      },
      {
        at: 800,
        dur: 220,
        tokens: [{ tokenId: primary.id, sensed: true, dx: -0.25, flip: true, ease: "outExpo" }]
      },
      {
        at: 1020,
        dur: 320,
        flash: { color: "#b0e4ff", opacity: 0.58, dur: 280 },
        ping: { tokenId: primary.id, color: [0.5, 0.88, 1.0] },
        caption: customTitle ? { text: customTitle, dur: 1600 } : null,
        tokens: [{ tokenId: primary.id, sensed: false, dx: 0, flip: false, scaleX: 1.16, scaleY: 0.86, tint: [1.8, 2.2, 2.6], ease: "outBack" }]
      },
      {
        at: 1340,
        dur: 420,
        tokens: [{ tokenId: primary.id, scaleX: 1, scaleY: 1, tint: [1, 1, 1], ease: "outQuad" }]
      }
    ]
  };
}

function buildTimestopSlash({ primary, secondary, aspect, customTitle, customSub, restoreCamera, tuning }) {
  const victim = secondary || primary;
  const lb = Math.max(0.10, tuneLetterbox(tuning, 1.35));
  const pitch = tunePitch(31, tuning);
  const zoomBase = computePortraitZoom(victim, pitch, lb, aspect, tuning, 0.43);

  return {
    id: "timestop-slash",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 650,
    letterbox: lb,
    focusTargetId: victim.id,
    steps: [
      {
        at: 0,
        dur: 500,
        weather: [{ kind: "look", saturate: 0.04, contrast: 1.48, brightness: 0.92 }],
        camera: { x: victim.x, y: victim.aimY, z: victim.z, zoom: zoomBase * 1.05, pitch, yawDelta: -14, ease: "outExpo" },
        post: { tilt: 0.95, vig: 0.9, ease: "outCubic" },
        caption: { text: customTitle || tr("RutzDirector.Banner.TimestopCaption", "{name} — Time-stop Slash", { name: primary.name }), dur: 1300 }
      },
      {
        at: 680,
        dur: 180,
        camera: { zoom: zoomBase * 0.92, yawDelta: 22, ease: "outExpo" },
        flash: { color: "#ffffff", opacity: 0.92, dur: 220 },
        radial: { opacity: 0.85, dur: 320 }
      },
      {
        at: 960,
        dur: 320,
        weather: null,
        shake: { intensity: 0.36, dur: 480, freq: 44, decay: 5.8 },
        flash: { color: "#ff7266", opacity: 0.45, dur: 240 },
        floatText: { tokenId: victim.id, text: customSub || "SLASH!!", color: "#ff5c4d" },
        tokens: [{ tokenId: victim.id, scaleX: 1.26, scaleY: 0.78, tint: [3.0, 0.58, 0.58], oscX: { amp: 0.25, freq: 30 }, ease: "outQuad" }]
      },
      {
        at: 1280,
        dur: 460,
        tokens: [{ tokenId: victim.id, scaleX: 1, scaleY: 1, tint: [1, 1, 1], ease: "outBack" }]
      }
    ]
  };
}

function buildHolyAscension({ primary, aspect, customTitle, customSub, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 1.0);
  const pitch = tunePitch(32, tuning);
  const zoomBase = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.36);
  const peakLift = 2.3;

  return {
    id: "holy-ascension",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 750,
    letterbox: lb,
    focusTargetId: primary.id,
    steps: [
      {
        at: 0,
        dur: 500,
        weather: [{ kind: "stars", density: 1.8, speed: 0.9 }, { kind: "look", brightness: 1.08, tint: "#ffe082", tintA: 0.16 }],
        camera: { x: primary.x, y: primary.aimY + 0.6, z: primary.z, zoom: zoomBase, pitch, ease: "outCubic" },
        ping: { tokenId: primary.id, color: [1.0, 0.88, 0.42] }
      },
      {
        at: 400,
        dur: 1300,
        camera: { y: primary.aimY + peakLift * 0.75, zoom: zoomBase * 1.08, yawDelta: 36, ease: "inOutSine" },
        bubbles: [{ tokenId: primary.id, emoji: "✨", bg: "#fffbe8", accent: "#e0aa2b", dur: 2200 }],
        banner: { title: customTitle || primary.name, subtitle: customSub || tr("RutzDirector.Banner.HolyAscension", "HOLY AWAKENING"), accent: "#ffe082", dur: 2200 },
        tokens: [{ tokenId: primary.id, lift: peakLift, scaleX: 1.05, scaleY: 1.08, tint: [2.1, 1.9, 1.25], ease: "inOutSine" }]
      },
      {
        at: 1700,
        dur: 320,
        flash: { color: "#fff7cc", opacity: 0.68, dur: 380 },
        camera: { y: primary.aimY, zoom: zoomBase * 0.98, yawDelta: 18, ease: "outCubic" },
        tokens: [{ tokenId: primary.id, lift: 0, scaleX: 1, scaleY: 1, tint: [1, 1, 1], ease: "outCubic" }]
      }
    ]
  };
}

function buildCataclysmStorm({ primary, renderer, cols, rows, aspect, customTitle, customSub, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 1.05);
  const pitch = tunePitch(38, tuning);
  const focus = primary || { x: cols * 0.5, z: rows * 0.5, aimY: (renderer?.maxH || 2) * 0.35, rawStandH: 1.8, w: 1, standW: 1.2 };
  const zoomBase = primary
    ? computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.36)
    : computeFullMapZoom(cols, rows, 45, pitch, aspect, renderer?.maxH || 4, lb, 0.95);

  return {
    id: "cataclysm-storm",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 800,
    letterbox: lb,
    steps: [
      {
        at: 0,
        dur: 700,
        weather: [
          { kind: "embers", density: 2.0, speed: 1.4 },
          { kind: "lightning", period: 580, duration: 240, brightness: 1.75 },
          { kind: "look", brightness: 0.72, contrast: 1.26, saturate: 1.15, tint: "#4a1022", tintA: 0.24 }
        ],
        camera: { x: focus.x, y: focus.aimY, z: focus.z, zoom: zoomBase * 1.15, pitch, yawDelta: -20, ease: "outCubic" },
        post: { tilt: 0.65, vig: 0.88, ease: "outCubic" }
      },
      {
        at: 650,
        dur: 1600,
        shake: { intensity: 0.26, dur: 1500, freq: 30, decay: 1.4 },
        flash: { color: "#d8e6ff", opacity: 0.52, dur: 220 },
        camera: { zoom: zoomBase, pitch: clamp(pitch - 5, 22, 82), yawDelta: 42, ease: "inOutSine" },
        banner: { title: customTitle || (primary ? tr("RutzDirector.Banner.CataclysmTitle", "{name} · Cataclysm", { name: primary.name }) : tr("RutzDirector.Banner.Cataclysm", "Cataclysm Storm")), subtitle: customSub || "CATACLYSM", accent: "#ff6b6b", dur: 2400 }
      },
      {
        at: 2250,
        dur: 600,
        camera: { zoom: zoomBase * 1.06, yawDelta: 14, ease: "outQuad" }
      }
    ]
  };
}

function buildComicFall({ primary, renderer, aspect, customTitle, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 0.85);
  const pitch = tunePitch(34, tuning);
  const zoomBase = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.42);
  const ownIds = new Set(primary.familyIds || [primary.id]);
  const onlooker = visibleSceneTokens(renderer).find((t) => !ownIds.has(t.id)) || null;

  return {
    id: "comic-fall",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 600,
    letterbox: lb,
    focusTargetId: primary.id,
    steps: [
      {
        at: 0,
        dur: 320,
        camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomBase, pitch, ease: "outCubic" },
        bubbles: [{ tokenId: primary.id, emoji: "💀", bg: "#1b1d26", accent: "#a89dc9", fg: "#efe9ff", floatY: 8, dur: 1900 }],
        tokens: [{ tokenId: primary.id, lift: 0.35, ease: "outQuad" }]
      },
      {
        at: 320,
        dur: 560,
        shake: { intensity: 0.16, dur: 280, freq: 38, decay: 6.0 },
        floatText: { tokenId: primary.id, text: customTitle || tr("RutzDirector.Banner.ComicFall", "Oof!!"), color: "#d0bfff" },
        bubbles: onlooker ? [{ tokenId: onlooker.id, emoji: "❓", bg: "#f4f8ff", accent: "#4e8ef7", motion: "tilt", dur: 1600 }] : null,
        tokens: [{ tokenId: primary.id, lift: 0, fallen: "down", fallWay: "side", ease: "outQuad" }]
      },
      {
        at: 1050,
        dur: 320,
        tokens: [{ tokenId: primary.id, fallen: "down", fallWay: "side", oscX: { amp: 0.12, freq: 24 }, ease: "linear" }]
      },
      {
        at: 1550,
        dur: 480,
        tokens: [{ tokenId: primary.id, fallen: null, lift: 0.25, scaleX: 0.94, scaleY: 1.1, ease: "outBack" }]
      },
      {
        at: 2030,
        dur: 280,
        tokens: [{ tokenId: primary.id, lift: 0, scaleX: 1, scaleY: 1, ease: "outQuad" }]
      }
    ]
  };
}

function buildPartyRollcall({ primary, cols, rows, renderer, aspect, customTitle, restoreCamera, tuning }) {
  const all = visibleSceneTokens(renderer);
  const friendlies = all.filter((t) => t.isPlayer || t.disposition === 1);
  const rawSquad = friendlies.length >= 2 ? friendlies : all;
  const seenRoots = new Set();
  const squad = [];
  for (const t of rawSquad) {
    const raw = canvas?.tokens?.get(t.id);
    const fam = raw ? getRideableFamily(raw) : null;
    const rootId = fam?.rootMount?.id || t.id;
    if (seenRoots.has(rootId)) continue;
    seenRoots.add(rootId);
    const infos = (fam?.members || []).map((m) => tokenToCells(m, renderer)).filter(Boolean);
    squad.push(infos.length > 1 ? applyRideableEnvelope(t, infos) : t);
    if (squad.length >= 5) break;
  }

  if (squad.length < 2) {
    return buildHeroOrbit({ primary: primary || squad[0] || { id: "", name: tr("RutzDirector.Text.Party", "Party"), x: cols / 2, z: rows / 2, w: 1, baseY: 0, rawStandH: 1.6, standW: 1.2, aimY: 0.8 }, aspect, customTitle, customSub: tr("RutzDirector.Banner.RollCall", "Roll call"), restoreCamera, tuning });
  }

  const lb = tuneLetterbox(tuning, 0.95);
  const pitch = tunePitch(35, tuning);
  const steps = [];
  let cursor = 0;

  squad.forEach((hero, idx) => {
    const zHero = computePortraitZoom(hero, pitch, lb, aspect, tuning, 0.40);
    const flyMs = idx === 0 ? 550 : 620;
    steps.push({
      at: cursor,
      dur: flyMs,
      camera: { x: hero.x, y: hero.aimY, z: hero.z, zoom: zHero, pitch, yawDelta: idx % 2 === 0 ? 12 : -10, ease: "inOutCubic" }
    });
    cursor += flyMs;
    steps.push({
      at: cursor,
      dur: 520,
      bubbles: [{ tokenId: hero.id, emoji: idx === 0 ? "✨" : "❗", text: hero.name, bg: "#181a24", accent: "#f0d38a", fg: "#fff5da", motion: "hop", dur: 1100 }],
      tokens: [{ tokenId: hero.id, lift: 0.35, scale: 1.08, ease: "outBack" }]
    });
    cursor += 420;
    steps.push({
      at: cursor,
      dur: 220,
      tokens: [{ tokenId: hero.id, lift: 0, scale: 1, ease: "outQuad" }]
    });
  });

  const cx = squad.reduce((s, t) => s + t.x, 0) / squad.length;
  const cy = squad.reduce((s, t) => s + t.aimY, 0) / squad.length;
  const cz = squad.reduce((s, t) => s + t.z, 0) / squad.length;
  const fullZoom = computeFullMapZoom(cols, rows, 45, tunePitch(44, tuning), aspect, renderer?.maxH || 4, lb, 0.88);
  steps.push({
    at: cursor + 150,
    dur: 950,
    camera: { x: cx, y: cy, z: cz, zoom: clamp(fullZoom * 0.72, 6.5, fullZoom), pitch: tunePitch(42, tuning), yawDelta: 15, ease: "outCubic" },
    banner: { title: customTitle || tr("RutzDirector.Banner.PartyReady", "Party assembled"), subtitle: "PARTY READY", accent: "#7ed0ff", dur: 1800 }
  });

  return {
    id: "party-rollcall",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 750,
    letterbox: lb,
    steps
  };
}

function buildSceneFlyover({ primary, cols, rows, renderer, aspect, sceneName, customTitle, customSub, restoreCamera, tuning }) {
  const placed = visibleSceneTokens(renderer);
  const lb = tuneLetterbox(tuning, 0.9);
  const scale = clamp(Number(tuning?.zoomScale) || 1, 0.5, 2.2);
  const yaw0 = renderer?.cam?.yaw ?? 45;
  const maxH = renderer?.maxH || 4;
  const startPitch = tunePitch(54, tuning);
  const midPitch = tunePitch(40, tuning);
  const endPitch = tunePitch(35, tuning);

  const fullZoom = computeFullMapZoom(cols, rows, yaw0 - 15, startPitch, aspect, maxH, lb, 1.08) * scale;
  const midZoom = clamp(fullZoom * 0.65, 6.5, fullZoom * 0.85);
  const endTarget = primary || { x: cols * 0.5, z: rows * 0.5, aimY: maxH * 0.35, rawStandH: 1.5, w: 1, standW: 1.2 };
  const endZoom = primary
    ? Math.max(computePortraitZoom(primary, endPitch, lb, aspect, tuning, 0.36), fullZoom * 0.42)
    : clamp(fullZoom * 0.72, 6.5, fullZoom);

  const focusMid = placed.length >= 2
    ? placed[Math.floor(placed.length / 2)]
    : { x: cols * 0.58, z: rows * 0.54, aimY: maxH * 0.35 };

  return {
    id: "scene-flyover",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 750,
    letterbox: lb,
    steps: [
      {
        at: 0,
        dur: 1100,
        camera: { x: cols * 0.5, y: maxH * 0.35, z: rows * 0.5, zoom: fullZoom, pitch: startPitch, yawDelta: -15, ease: "outCubic" },
        post: { tilt: 0.45, vig: 0.62, ease: "outQuad" },
        banner: { title: customTitle || sceneName || tr("RutzDirector.Banner.SceneOverview", "Battlefield"), subtitle: customSub || "SCENE OVERVIEW", accent: "#e3c06b", dur: 2800 }
      },
      { at: 1100, dur: 2000, camera: { x: focusMid.x, y: focusMid.aimY ?? maxH * 0.35, z: focusMid.z, zoom: midZoom, pitch: midPitch, yawDelta: 28, ease: "inOutSine" } },
      { at: 3100, dur: 1700, camera: { x: endTarget.x, y: endTarget.aimY ?? maxH * 0.35, z: endTarget.z, zoom: endZoom, pitch: endPitch, yawDelta: 15, ease: "outCubic" } }
    ]
  };
}

function buildDramaticZoom({ primary, secondary, aspect, customTitle, customSub, restoreCamera, tuning }) {
  const lb = tuneLetterbox(tuning, 1.05);
  const pitch = tunePitch(32, tuning);

  if (!secondary || secondary.id === primary.id) {
    const zoomBase = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.43);
    return {
      id: "dramatic-zoom",
      lockInput: true,
      lockCamera: true,
      hideUi: true,
      restoreCamera,
      restoreMs: 650,
      letterbox: lb,
      focusTargetId: primary.id,
      steps: [
        { at: 0, dur: 320, camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomBase * 1.2, pitch: clamp(pitch + 3, 20, 82), ease: "outExpo" }, post: { tilt: 0.9, vig: 0.84, ease: "outQuad" } },
        {
          at: 320,
          dur: 240,
          camera: { y: primary.aimY, zoom: zoomBase * 0.94, pitch, yawDelta: -16, ease: "outExpo" },
          radial: { opacity: 0.58, dur: 450 },
          flash: { color: "#ffffff", opacity: 0.4, dur: 220 },
          banner: { title: customTitle || primary.name, subtitle: customSub || tr("RutzDirector.Banner.Focus", "LOCKED ON"), accent: "#f0d38a", dur: 1800 }
        },
        { at: 560, dur: 1400, camera: { y: primary.aimY, zoom: zoomBase, yawDelta: 20, ease: "outSine" } }
      ]
    };
  }

  const zoomA = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.42);
  const zoomB = computePortraitZoom(secondary, pitch, lb, aspect, tuning, 0.42);
  const dist = Math.hypot(secondary.x - primary.x, secondary.z - primary.z);
  const midX = (primary.x + secondary.x) / 2;
  const midY = (primary.aimY + secondary.aimY) / 2;
  const midZ = (primary.z + secondary.z) / 2;
  const scale = clamp(Number(tuning?.zoomScale) || 1, 0.5, 2.2);
  const pairZoom = Math.max(zoomA, zoomB, (dist * 0.72 + 2.8) * scale);

  return {
    id: "dramatic-zoom",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 700,
    letterbox: lb,
    focusTargetId: null,
    steps: [
      {
        at: 0,
        dur: 600,
        camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zoomA, pitch, yawDelta: -14, ease: "outExpo" },
        post: { tilt: 0.88, vig: 0.82, ease: "outCubic" },
        caption: { text: `${primary.name}  VS  ${secondary.name}`, dur: 2600 },
        tokens: [{ tokenId: primary.id, scale: 1.08, ease: "outBack" }]
      },
      {
        at: 680,
        dur: 460,
        camera: { x: secondary.x, y: secondary.aimY, z: secondary.z, zoom: zoomB, pitch, yawDelta: 26, ease: "inOutExpo" },
        radial: { opacity: 0.5, dur: 420 },
        flash: { color: "#ffd8c4", opacity: 0.4, dur: 240 },
        ping: { tokenId: secondary.id, color: [1, 0.38, 0.25] },
        tokens: [{ tokenId: primary.id, scale: 1, ease: "outQuad" }, { tokenId: secondary.id, scale: 1.1, tint: [1.5, 0.95, 0.95], ease: "outBack" }]
      },
      {
        at: 1300,
        dur: 1200,
        camera: { x: midX, y: midY, z: midZ, zoom: pairZoom, pitch: tunePitch(35, tuning), yawDelta: -8, ease: "outCubic" },
        banner: customTitle ? { title: customTitle, subtitle: customSub || tr("RutzDirector.Banner.Standoff", "FATED DUEL"), accent: "#f28b6b", dur: 1500 } : null,
        tokens: [{ tokenId: secondary.id, scale: 1, tint: [1, 1, 1], ease: "outQuad" }]
      }
    ]
  };
}

/* ------------------------------------------------------------------------------------------------------------------------
 * (20261216) Five more, of another kind than the ones above: not a flash and a shake, but what the camera and the clock do —
 * the frame (the hit redrawn as ink), the stop (the world held for a fifth of a second), the focus (soft to sharp, no
 * noise at all), the ramp (slow, then all at once, then slow) and the dodge (slow motion round a blow that missed).
 * With one token they play on it alone; with a target, the selected token strikes (or looks, or dodges) and the target
 * is struck (or looked at, or the one who missed).
 * ---------------------------------------------------------------------------------------------------------------------- */

/** Who strikes whom: { victim, hitter (null with one token), gap (squares between them), dir (unit, striker → struck) }. */
export function pairOf(primary, secondary) {
  const two = !!secondary && String(secondary.id) !== String(primary.id);
  const victim = two ? secondary : primary, hitter = two ? primary : null;
  const dx = hitter ? victim.x - hitter.x : 1, dz = hitter ? victim.z - hitter.z : 0;
  const l = Math.hypot(dx, dz);
  return { victim, hitter, gap: hitter ? l : 0, dir: l > 1e-3 ? { x: dx / l, z: dz / l } : { x: 1, z: 0 } };
}

/** The frame: a fast push in, the blow as two inked frames (negative, then black on white), then the scene again. */
function buildImpactFrame({ primary, secondary, aspect, customTitle, restoreCamera, tuning }) {
  const { victim, dir } = pairOf(primary, secondary);
  const lb = tuneLetterbox(tuning, 1.1);
  const pitch = tunePitch(30, tuning);
  const zoom = computePortraitZoom(victim, pitch, lb, aspect, tuning, 0.46);

  return {
    id: "impact-frame",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 560,
    letterbox: lb,
    focusTargetId: victim.id,
    steps: [
      { at: 0, dur: 240, camera: { x: victim.x, y: victim.aimY, z: victim.z, zoom: zoom * 1.12, pitch, yawDelta: -8, ease: "outExpo" }, post: { tilt: 0.9, vig: 0.75, ease: "outQuad" } },
      // the frames: the struck one pressed flat, the picture ink for two beats with the scene itself between them
      // (20261217: held longer — 130 and 230 ms; at 70 and 80 they were over before they could be seen)
      {
        at: 260,
        dur: 420,
        impact: [{ ms: 130, look: "negative" }, { ms: 60 }, { ms: 230, look: "ink" }],
        camera: { zoom: zoom * 0.9, ease: "outExpo" },
        tokens: [{ tokenId: victim.id, scaleX: 1.3, scaleY: 0.74, dx: dir.x * 0.18, dz: dir.z * 0.18, ease: "outExpo" }]
      },
      // the world comes back and the blow carries through
      {
        at: 680,
        dur: 260,
        shake: { intensity: 0.3, dur: 420, freq: 40, decay: 6 },
        radial: { opacity: 0.55, dur: 300 },
        floatText: { tokenId: victim.id, text: customTitle || "!!", color: "#ffffff" },
        tokens: [{ tokenId: victim.id, scaleX: 0.94, scaleY: 1.08, dx: dir.x * 0.34, dz: dir.z * 0.34, tint: [1.9, 1.9, 1.9], ease: "outQuad" }]
      },
      { at: 940, dur: 380, camera: { zoom: zoom * 1.04, ease: "outCubic" }, tokens: [{ tokenId: victim.id, scaleX: 1, scaleY: 1, dx: 0, dz: 0, tint: [1, 1, 1], ease: "outBack" }] },
      { at: 1320, dur: 260, post: { tilt: 0.6, vig: 0.55, ease: "outQuad" } }
    ]
  };
}

/** The stop: the striker draws back and lunges; at the touch nothing moves for a fifth of a second; then it all lets go. */
function buildHitStop({ primary, secondary, aspect, customTitle, restoreCamera, tuning }) {
  const { victim, hitter, gap, dir } = pairOf(primary, secondary);
  const lb = tuneLetterbox(tuning, 0.6);
  const pitch = tunePitch(34, tuning);
  const scale = clamp(Number(tuning?.zoomScale) || 1, 0.5, 2.2);
  const solo = computePortraitZoom(victim, pitch, lb, aspect, tuning, 0.4);
  // both in the frame: wide enough for the gap between them
  const zoom = hitter ? Math.max(solo, ((gap / 2 + 1.6) / aspect) * 1.15 * scale) : solo;
  const cx = hitter ? (hitter.x + victim.x) / 2 : victim.x;
  const cy = hitter ? (hitter.aimY + victim.aimY) / 2 : victim.aimY;
  const cz = hitter ? (hitter.z + victim.z) / 2 : victim.z;
  // how far the striker lunges: up to the struck one, never into it
  const reach = hitter ? clamp(gap - 0.9, 0.12, 0.8) : 0;
  const H = (o) => (hitter ? [{ tokenId: hitter.id, ...o }] : []);

  return {
    id: "hit-stop",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 520,
    letterbox: lb,
    focusTargetId: victim.id,
    steps: [
      // the wind-up
      {
        at: 0,
        dur: 320,
        camera: { x: cx, y: cy, z: cz, zoom, pitch, ease: "outCubic" },
        post: { tilt: 0.8, vig: 0.7, ease: "outQuad" },
        tokens: H({ dx: -dir.x * 0.22, dz: -dir.z * 0.22, scaleX: 0.9, scaleY: 1.1, ease: "outQuad" })
      },
      // the lunge
      { at: 320, dur: 80, tokens: H({ dx: dir.x * reach, dz: dir.z * reach, scaleX: 1.22, scaleY: 0.9, ease: "outExpo" }) },
      // the stop (400-600): the camera kicks in and holds, the struck one burns white, pressed; no shake, no flash
      {
        at: 400,
        dur: 70,
        camera: { x: victim.x * 0.6 + cx * 0.4, y: victim.aimY * 0.6 + cy * 0.4, z: victim.z * 0.6 + cz * 0.4, zoom: zoom * 0.84, ease: "outExpo" },
        post: { vig: 0.9, ease: "outQuad" },
        tokens: [{ tokenId: victim.id, scaleX: 1.2, scaleY: 0.8, dx: dir.x * 0.06, dz: dir.z * 0.06, tint: [2.7, 2.7, 2.7], ease: "outExpo" }]
      },
      // the release
      {
        at: 600,
        dur: 130,
        shake: { intensity: 0.4, dur: 520, freq: 46, decay: 5.5 },
        floatText: { tokenId: victim.id, text: customTitle || "HIT!!", color: "#ffe27a" },
        camera: { zoom: zoom * 0.96, ease: "outBack" },
        tokens: [
          { tokenId: victim.id, scaleX: 0.92, scaleY: 1.1, dx: dir.x * 0.5, dz: dir.z * 0.5, tint: [1.6, 1.2, 1.2], oscX: { amp: 0.12, freq: 30 }, ease: "outExpo" },
          ...H({ scaleX: 1, scaleY: 1, ease: "outQuad" })
        ]
      },
      {
        at: 730,
        dur: 420,
        tokens: [{ tokenId: victim.id, scaleX: 1, scaleY: 1, dx: 0, dz: 0, tint: [1, 1, 1], ease: "outBack" }, ...H({ dx: 0, dz: 0, ease: "outCubic" })]
      },
      { at: 1150, dur: 320, camera: { x: cx, y: cy, z: cz, zoom, ease: "outCubic" }, post: { tilt: 0.6, vig: 0.55, ease: "outQuad" } }
    ]
  };
}

/** The focus: quiet. One token: out of a deep blur into focus. With a target: sharp on the one who looks, soft through the turn, sharp on what was noticed. */
function buildFocusPull({ primary, secondary, aspect, customTitle, restoreCamera, tuning }) {
  const two = !!secondary && String(secondary.id) !== String(primary.id);
  const lb = tuneLetterbox(tuning, 1.0);
  const pitch = tunePitch(30, tuning);
  const zA = computePortraitZoom(primary, pitch, lb, aspect, tuning, 0.44);
  const base = { id: "focus-pull", lockInput: true, lockCamera: true, hideUi: true, restoreCamera, restoreMs: 700, letterbox: lb };

  if (!two) {
    return {
      ...base,
      focusTargetId: primary.id,
      steps: [
        { at: 0, dur: 500, camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zA * 1.45, pitch, ease: "outCubic" }, post: { tilt: 1.25, vig: 0.6, ease: "outQuad" } },
        {
          at: 700,
          dur: 520,
          camera: { zoom: zA * 0.98, ease: "inOutCubic" },
          post: { tilt: 0.85, vig: 0.85, ease: "inOutCubic" },
          ping: { tokenId: primary.id, color: [1, 0.95, 0.8] },
          caption: customTitle ? { text: customTitle, dur: 1800 } : null
        },
        { at: 1220, dur: 1100, camera: { zoom: zA * 0.92, ease: "linear" } }
      ]
    };
  }

  const zB = computePortraitZoom(secondary, pitch, lb, aspect, tuning, 0.44);
  return {
    ...base,
    focusTargetId: null,
    steps: [
      // on the one who looks
      { at: 0, dur: 480, camera: { x: primary.x, y: primary.aimY, z: primary.z, zoom: zA * 1.04, pitch, ease: "outCubic" }, post: { tilt: 1.0, focus: 0.5, vig: 0.7, ease: "outQuad" } },
      // the turn: the picture goes soft and stays soft until the camera has arrived…
      { at: 760, dur: 520, camera: { x: secondary.x, y: secondary.aimY, z: secondary.z, zoom: zB * 1.12, yawDelta: 9, ease: "inOutCubic" } },
      { at: 760, dur: 300, post: { tilt: 1.3, ease: "inQuad" } },
      // …then comes sharp on what was noticed
      {
        at: 1280,
        dur: 300,
        camera: { zoom: zB * 0.96, ease: "outBack" },
        post: { tilt: 0.85, vig: 0.88, ease: "outCubic" },
        ping: { tokenId: secondary.id, color: [1, 0.95, 0.8] },
        caption: { text: customTitle || secondary.name, dur: 1900 }
      },
      { at: 1580, dur: 1200, camera: { zoom: zB * 0.9, ease: "linear" } }
    ]
  };
}

/** The ramp: slow on the striker as it gathers, a tenth of a second across the gap (a smear, speed lines), slow again after the blow. */
function buildSpeedRamp({ primary, secondary, aspect, customTitle, restoreCamera, tuning }) {
  const { victim, hitter, gap, dir } = pairOf(primary, secondary);
  const lb = tuneLetterbox(tuning, 1.15);
  const pitch = tunePitch(31, tuning);
  const zV = computePortraitZoom(victim, pitch, lb, aspect, tuning, 0.44);
  const from = hitter || victim;
  const zF = computePortraitZoom(from, pitch, lb, aspect, tuning, 0.44);
  const reach = hitter ? clamp(gap - 0.9, 0.12, 1.4) : 0;
  const H = (o) => (hitter ? [{ tokenId: hitter.id, ...o }] : []);

  return {
    id: "speed-ramp",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 650,
    letterbox: lb,
    focusTargetId: null,
    steps: [
      // slow: the camera creeps in on the one who strikes, the colour drains a little
      {
        at: 0,
        dur: 260,
        weather: [{ kind: "look", saturate: 0.62, contrast: 1.1, brightness: 0.94 }],
        camera: { x: from.x, y: from.aimY, z: from.z, zoom: zF * 1.12, pitch, yawDelta: -10, ease: "outCubic" },
        post: { tilt: 0.95, vig: 0.8, ease: "outQuad" }
      },
      {
        at: 260,
        dur: 640,
        camera: { zoom: zF * 0.98, ease: "linear" },
        tokens: H({ dx: -dir.x * 0.2, dz: -dir.z * 0.2, scaleX: 0.92, scaleY: 1.08, ease: "inOutSine" })
      },
      // fast: a tenth of a second across the gap
      {
        at: 900,
        dur: 120,
        weather: null,
        camera: { x: victim.x, y: victim.aimY, z: victim.z, zoom: zV * 0.94, yawDelta: 14, ease: "inCubic" },
        radial: { opacity: 0.75, dur: 260 },
        tokens: H({ dx: dir.x * reach, dz: dir.z * reach, scaleX: 1.38, scaleY: 0.86, alpha: 0.72, ease: "inCubic" })
      },
      // the blow
      {
        at: 1020,
        dur: 160,
        shake: { intensity: 0.24, dur: 300, freq: 42, decay: 7 },
        floatText: { tokenId: victim.id, text: customTitle || "!!", color: "#ffd56a" },
        tokens: [
          { tokenId: victim.id, scaleX: 1.22, scaleY: 0.8, dx: dir.x * 0.22, dz: dir.z * 0.22, tint: [2.2, 1.5, 1.2], ease: "outExpo" },
          ...H({ scaleX: 1, scaleY: 1, alpha: 1, ease: "outQuad" })
        ]
      },
      // slow again: everything settles as if through water
      {
        at: 1180,
        dur: 760,
        weather: [{ kind: "look", saturate: 0.75, contrast: 1.06, brightness: 0.97 }],
        camera: { zoom: zV * 1.06, yawDelta: 6, ease: "outCubic" },
        tokens: [{ tokenId: victim.id, scaleX: 1, scaleY: 1, dx: 0, dz: 0, tint: [1, 1, 1], ease: "inOutSine" }, ...H({ dx: 0, dz: 0, ease: "inOutSine" })]
      },
      { at: 1940, dur: 240, weather: null, post: { tilt: 0.6, vig: 0.55, ease: "outQuad" } }
    ]
  };
}

/**
 * The dodge: a blow that missed, in slow motion. (20261216 f, more of a moment) The one who missed comes in; at the instant
 * the blow would land everything stops for half a second — the dodger leaning out of its line, pale, the picture drained to
 * black and white for a beat, the camera pressing in — then the camera drifts round the stopped scene, and time snaps back:
 * the blow goes past, the dodger springs upright.
 */
function buildBulletDodge({ primary, secondary, aspect, customTitle, restoreCamera, tuning }) {
  // here the selected token is the one who dodges; a target is the one who missed
  const two = !!secondary && String(secondary.id) !== String(primary.id);
  const dodger = primary, foe = two ? secondary : null;
  const ax = two ? dodger.x - foe.x : 1, az = two ? dodger.z - foe.z : 0, al = Math.hypot(ax, az) || 1;
  // the blow's line (from the one who missed to the dodger), and the step out of it to its side
  const line = { x: ax / al, z: az / al }, side = { x: -line.z, z: line.x };
  const lb = Math.max(0.09, tuneLetterbox(tuning, 1.3));
  const pitch = tunePitch(27, tuning);
  const zoom = computePortraitZoom(dodger, pitch, lb, aspect, tuning, 0.43);
  // how far the one who missed comes: up to the dodger, never into it; then on past where the dodger stood
  const reach = two ? clamp(al - 0.9, 0.1, 1.1) : 0;
  const F = (o) => (foe ? [{ tokenId: foe.id, ...o }] : []);
  const lean = { dx: side.x * 0.42, dz: side.z * 0.42, scaleX: 0.82, scaleY: 1.06 };

  return {
    id: "bullet-dodge",
    lockInput: true,
    lockCamera: true,
    hideUi: true,
    restoreCamera,
    restoreMs: 600,
    letterbox: lb,
    focusTargetId: dodger.id,
    steps: [
      // the blow comes: the picture goes cold, the camera closes on the one it is meant for
      {
        at: 0,
        dur: 300,
        weather: [{ kind: "look", saturate: 0.4, contrast: 1.16, brightness: 0.88, tint: "#0f2238", tintA: 0.22 }],
        camera: { x: dodger.x, y: dodger.aimY, z: dodger.z, zoom: zoom * 1.1, pitch, ease: "outCubic" },
        post: { tilt: 1.0, vig: 0.9, ease: "outQuad" },
        tokens: F({ dx: -line.x * 0.2, dz: -line.z * 0.2, scaleX: 0.92, scaleY: 1.08, ease: "outQuad" })
      },
      { at: 300, dur: 260, tokens: [...F({ dx: line.x * reach, dz: line.z * reach, scaleX: 1.2, scaleY: 0.92, ease: "inCubic" }), { tokenId: dodger.id, ...lean, ease: "inCubic" }] },
      // the instant (560-1100): nothing moves. One beat of black and white, the dodger pale, the camera pressed in.
      {
        at: 560,
        dur: 120,
        impact: [{ ms: 90, look: "mono" }],
        camera: { zoom: zoom * 0.86, ease: "outExpo" },
        post: { vig: 1.0, ease: "outQuad" },
        radial: { opacity: 0.5, dur: 540 },
        floatText: { tokenId: dodger.id, text: customTitle || "MISS", color: "#bfe6ff" },
        tokens: [{ tokenId: dodger.id, ...lean, tint: [1.7, 2.0, 2.4], alpha: 0.82, ease: "outExpo" }]
      },
      // still stopped, the camera drifts round it (1100-1900)
      { at: 1100, dur: 800, camera: { zoom: zoom * 0.92, yawDelta: 34, ease: "inOutSine" } },
      // time snaps back: the blow carries on past, the dodger springs upright
      {
        at: 1900,
        dur: 160,
        weather: null,
        shake: { intensity: 0.16, dur: 260, freq: 38, decay: 7 },
        camera: { zoom: zoom * 1.04, ease: "outBack" },
        post: { tilt: 0.6, vig: 0.55, ease: "outQuad" },
        tokens: [...F({ dx: line.x * (reach + 0.5), dz: line.z * (reach + 0.5), scaleX: 1.3, scaleY: 0.88, alpha: 0.8, ease: "outExpo" }), { tokenId: dodger.id, dx: 0, dz: 0, scaleX: 1, scaleY: 1, tint: [1, 1, 1], alpha: 1, ease: "outBack" }]
      },
      { at: 2060, dur: 420, tokens: F({ dx: 0, dz: 0, scaleX: 1, scaleY: 1, alpha: 1, ease: "inOutSine" }) }
    ]
  };
}

export const PRESET_DEFINITIONS = [
  { id: "boss-entrance", group: "featured", icon: "fa-solid fa-crown", needsToken: true, nameKey: "RutzDirector.Preset.BossEntrance.Name", descKey: "RutzDirector.Preset.BossEntrance.Desc", build: buildBossEntrance },
  { id: "item-get", group: "featured", icon: "fa-solid fa-gift", needsToken: true, nameKey: "RutzDirector.Preset.ItemGet.Name", descKey: "RutzDirector.Preset.ItemGet.Desc", build: buildItemGet },
  { id: "hero-orbit", group: "featured", icon: "fa-solid fa-rotate", needsToken: true, nameKey: "RutzDirector.Preset.HeroOrbit.Name", descKey: "RutzDirector.Preset.HeroOrbit.Desc", build: buildHeroOrbit },
  { id: "summon-rise", group: "featured", icon: "fa-solid fa-wand-magic-sparkles", needsToken: true, nameKey: "RutzDirector.Preset.SummonRise.Name", descKey: "RutzDirector.Preset.SummonRise.Desc", build: buildSummonRise },

  { id: "heavy-strike", group: "combat", icon: "fa-solid fa-burst", needsToken: true, nameKey: "RutzDirector.Preset.HeavyStrike.Name", descKey: "RutzDirector.Preset.HeavyStrike.Desc", build: buildHeavyStrike },
  { id: "dragon-roar", group: "combat", icon: "fa-solid fa-dragon", needsToken: true, nameKey: "RutzDirector.Preset.DragonRoar.Name", descKey: "RutzDirector.Preset.DragonRoar.Desc", build: buildDragonRoar },
  { id: "timestop-slash", group: "combat", icon: "fa-solid fa-bolt", needsToken: true, nameKey: "RutzDirector.Preset.TimestopSlash.Name", descKey: "RutzDirector.Preset.TimestopSlash.Desc", build: buildTimestopSlash },
  { id: "shadow-blink", group: "combat", icon: "fa-solid fa-ghost", needsToken: true, nameKey: "RutzDirector.Preset.ShadowBlink.Name", descKey: "RutzDirector.Preset.ShadowBlink.Desc", build: buildShadowBlink },
  { id: "holy-ascension", group: "combat", icon: "fa-solid fa-sun", needsToken: true, nameKey: "RutzDirector.Preset.HolyAscension.Name", descKey: "RutzDirector.Preset.HolyAscension.Desc", build: buildHolyAscension },
  { id: "cataclysm-storm", group: "combat", icon: "fa-solid fa-cloud-bolt", needsToken: false, nameKey: "RutzDirector.Preset.CataclysmStorm.Name", descKey: "RutzDirector.Preset.CataclysmStorm.Desc", build: buildCataclysmStorm },

  { id: "scene-flyover", group: "tour", icon: "fa-solid fa-dove", needsToken: false, nameKey: "RutzDirector.Preset.SceneFlyover.Name", descKey: "RutzDirector.Preset.SceneFlyover.Desc", build: buildSceneFlyover },
  { id: "party-rollcall", group: "tour", icon: "fa-solid fa-people-group", needsToken: false, nameKey: "RutzDirector.Preset.PartyRollcall.Name", descKey: "RutzDirector.Preset.PartyRollcall.Desc", build: buildPartyRollcall },
  { id: "dramatic-zoom", group: "tour", icon: "fa-solid fa-crosshairs", needsToken: true, nameKey: "RutzDirector.Preset.DramaticZoom.Name", descKey: "RutzDirector.Preset.DramaticZoom.Desc", build: buildDramaticZoom },
  { id: "comic-fall", group: "tour", icon: "fa-solid fa-face-dizzy", needsToken: true, nameKey: "RutzDirector.Preset.ComicFall.Name", descKey: "RutzDirector.Preset.ComicFall.Desc", build: buildComicFall },

  // (20261216) what the camera and the clock do
  { id: "impact-frame", group: "feel", icon: "fa-solid fa-circle-half-stroke", needsToken: true, nameKey: "RutzDirector.Preset.ImpactFrame.Name", descKey: "RutzDirector.Preset.ImpactFrame.Desc", build: buildImpactFrame },
  { id: "hit-stop", group: "feel", icon: "fa-solid fa-pause", needsToken: true, nameKey: "RutzDirector.Preset.HitStop.Name", descKey: "RutzDirector.Preset.HitStop.Desc", build: buildHitStop },
  { id: "speed-ramp", group: "feel", icon: "fa-solid fa-forward-fast", needsToken: true, nameKey: "RutzDirector.Preset.SpeedRamp.Name", descKey: "RutzDirector.Preset.SpeedRamp.Desc", build: buildSpeedRamp },
  { id: "bullet-dodge", group: "feel", icon: "fa-solid fa-wind", needsToken: true, nameKey: "RutzDirector.Preset.BulletDodge.Name", descKey: "RutzDirector.Preset.BulletDodge.Desc", build: buildBulletDodge },
  { id: "focus-pull", group: "feel", icon: "fa-solid fa-bullseye", needsToken: true, nameKey: "RutzDirector.Preset.FocusPull.Name", descKey: "RutzDirector.Preset.FocusPull.Desc", build: buildFocusPull }
];
