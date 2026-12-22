import { getDirectorState, registerDirectorHooks } from "./director-engine.js";
import { textZoom } from "./text-zoom.mjs";
// (20261216) the emote wheel: hold its key (B unless rebound), move toward an emote, let go
import { wheelHintText } from "./emote-wheel.mjs";
import {
  applyRideableEnvelope,
  DEFAULT_TUNING,
  EMOTE_DEFINITIONS,
  expandCueForRideable,
  getRideableFamily,
  getSceneGridDims,
  getViewportAspect,
  PRESET_DEFINITIONS,
  tokenToCells
} from "./director-presets.js";

const MOD = "rutz-director";
/** Off without the Tactics View. */
const directorOff = () => !game.modules.get("rutz-diorama")?.active;
const SOCKET_CHANNEL = `module.${MOD}`;

let dockEl = null;
let dockState = {
  activeTab: "cinematics",
  syncPlayers: true,
  takeoverCamera: true,
  restoreCamera: true,
  autoOpen: true,
  linkMount: true,
  customTitle: "",
  customSub: "",
  emoteInput: "",
  emoteImage: "",
  loot: {
    name: "",
    img: "icons/weapons/swords/sword-gold-holy.webp",
    rarity: "legendary",
    subtitle: ""
  },
  tuning: { ...DEFAULT_TUNING },
  lastMacro: `await game.rutzDirector.playPreset("boss-entrance", { sync: true, restoreCamera: true });`
};

// a key missing in this language: Foundry itself falls back to English (no other fallback here)

function loc(key, fallback = key) {
  const s = game.i18n?.localize?.(key);
  if (s && s !== key) return s;
  return fallback;
}

function getRutzApi() {
  return game.modules.get("rutz-diorama")?.api ?? null;
}

function canUseDirectorPanel() {
  if (game.user?.isGM) return true;
  try {
    return !!game.settings.get(MOD, "allowPlayerEmotes");
  } catch {
    return true;
  }
}

function canUserEmoteToken(user, tokenDoc) {
  if (!user || !tokenDoc) return false;
  if (user.isGM) return true;
  return !!(tokenDoc.testUserPermission?.(user, "OWNER") || tokenDoc.actor?.testUserPermission?.(user, "OWNER"));
}

function pickImageWithFoundry(current = "") {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  if (!FP) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const fp = new FP({
      type: "image",
      current,
      callback: (path) => {
        done = true;
        resolve(path || null);
      }
    });
    fp.render(true);
    Hooks.once("closeFilePicker", () => {
      if (!done) resolve(null);
    });
  });
}

async function ensureViewReady() {
  const api = getRutzApi();
  if (!api) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnRutzMissing"));
    return null;
  }
  if (!api.isOpen) await api.open();
  const deadline = performance.now() + 3500;
  while (performance.now() < deadline) {
    const view = api.view;
    const state = getDirectorState(view);
    if (view && state && view.renderer?.cols > 1) {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { view, state };
    }
    await new Promise((r) => requestAnimationFrame(r));
  }
  const view = api.view;
  const state = getDirectorState(view);
  return view && state ? { view, state } : null;
}

function resolveRawTokens(options = {}) {
  const tokens = canvas?.tokens;
  if (!tokens) return { primary: null, secondary: null };

  const explicitPrimary = options.tokenId
    ? tokens.get(options.tokenId)
    : options.token?.document ? options.token : null;

  if (game.user?.isGM) {
    const controlled = tokens.controlled?.[0] ?? null;
    const targeted = [...(game.user.targets ?? [])][0] ?? null;
    const primary = explicitPrimary || controlled || targeted || null;
    const explicitSecondary = options.targetTokenId ? tokens.get(options.targetTokenId) : null;
    const secondary = explicitSecondary || (targeted && primary !== targeted ? targeted : null);
    return { primary, secondary };
  }

  // 非 GM 玩家只能对拥有所有权的 Token 冒泡；未选中时自动匹配玩家本人角色
  const isOwned = (t) => !!t?.isOwner;
  const explicit = explicitPrimary && isOwned(explicitPrimary) ? explicitPrimary : null;
  const controlled = tokens.controlled?.find(isOwned) ?? null;
  const charId = game.user?.character?.id;
  const assigned = charId ? tokens.placeables.find((t) => isOwned(t) && t.actor?.id === charId) : null;
  const fallback = assigned || tokens.placeables.find(isOwned) || null;
  return {
    primary: explicit || controlled || fallback,
    secondary: null
  };
}

function isRideableActive() {
  return !!game.modules.get("Rideable")?.active;
}

function resolveRideableTokenInfo(token, renderer = null, linkMount = dockState.linkMount) {
  const info = tokenToCells(token, renderer);
  if (!token || !info || !linkMount || !isRideableActive()) return info;
  const fam = getRideableFamily(token);
  if (fam.members.length <= 1) return info;
  const memberInfos = fam.members.map((m) => tokenToCells(m, renderer)).filter(Boolean);
  return applyRideableEnvelope(info, memberInfos);
}

function buildSceneRideableMap(renderer, linkMount = dockState.linkMount) {
  const map = new Map();
  if (!linkMount || !isRideableActive()) return map;
  const infoCache = new Map();
  const getInfo = (tok) => {
    if (!tok) return null;
    if (!infoCache.has(tok.id)) infoCache.set(tok.id, tokenToCells(tok, renderer));
    return infoCache.get(tok.id);
  };
  for (const tok of canvas?.tokens?.placeables ?? []) {
    if (map.has(tok.id)) continue;
    const fam = getRideableFamily(tok);
    if (fam.members.length <= 1) continue;
    const memberInfos = fam.members.map(getInfo).filter(Boolean);
    if (memberInfos.length <= 1) continue;
    const rootBaseY = Math.min(...memberInfos.map((m) => m.baseY));
    const entry = { rootBaseY, members: memberInfos };
    for (const m of memberInfos) map.set(m.id, entry);
  }
  return map;
}

function resolveActorTokens(options = {}, renderer = null) {
  const { primary, secondary } = resolveRawTokens(options);
  const linkMount = options.linkMount ?? dockState.linkMount;
  return {
    primary: resolveRideableTokenInfo(primary, renderer, linkMount),
    secondary: resolveRideableTokenInfo(secondary, renderer, linkMount)
  };
}

async function playCueLocal(cue, hooks = {}) {
  const ready = await ensureViewReady();
  if (!ready) return false;
  const { state } = ready;
  state.onChange = () => refreshDockUi();
  const ok = state.play(cue, hooks);
  refreshDockUi();
  return ok;
}

function stopLocal({ restoreCamera = false, restoreInstant = false } = {}) {
  const view = getRutzApi()?.view;
  const state = getDirectorState(view);
  const ok = state ? state.stop({ restoreCamera, restoreInstant }) : false;
  refreshDockUi();
  return ok;
}

/** This screen's own choice (a client setting): may a cue from someone else open the Tactics View while this screen is on the 2D canvas? */
function openHere() {
  try { return game.settings.get(MOD, "openFromCue") === true; } catch { return false; }
}

async function handleSocket(msg) {
  if (!msg || msg.sender === game.user.id) return;
  if (msg.sceneId && canvas?.scene?.id !== msg.sceneId) return;

  const senderUser = game.users?.get(msg.sender) ?? null;

  if (msg.op === "stop") {
    if (!senderUser?.isGM) return;
    stopLocal({ restoreCamera: !!msg.restoreCamera });
    return;
  }

  if (msg.op === "emote" && msg.bubble) {
    const bubble = { ...msg.bubble };
    if (!senderUser?.isGM) {
      if (!canUseDirectorPanel()) return;
      const primaryTok = canvas?.tokens?.get(bubble.tokenId);
      if (!canUserEmoteToken(senderUser, primaryTok?.document)) return;
      if (Array.isArray(bubble.reactionTokenIds)) {
        const famIds = new Set([bubble.tokenId]);
        if (isRideableActive() && primaryTok) {
          for (const m of getRideableFamily(primaryTok).members) famIds.add(m.id);
        }
        const verified = bubble.reactionTokenIds.filter((id) => {
          if (typeof id !== "string" || !canvas?.tokens?.get(id)) return false;
          return famIds.has(id) || canUserEmoteToken(senderUser, canvas.tokens.get(id)?.document);
        });
        bubble.reactionTokenIds = verified.length ? verified : [bubble.tokenId];
      }
    }

    const api = getRutzApi();
    if (!api) return;
    if (!api.isOpen) {
      if (!msg.autoOpen || !openHere()) return;
      await ensureViewReady();
    }
    getDirectorState(api.view)?.spawnBubble(bubble);
    return;
  }

  if (msg.op === "play" && msg.cue) {
    if (!senderUser?.isGM) return;
    const api = getRutzApi();
    if (!api) return;
    if (!api.isOpen) {
      const allowAutoOpen = msg.autoOpen ?? game.settings.get(MOD, "autoOpenOnSync");
      if (!allowAutoOpen || !openHere()) return;
    }
    await playCueLocal(msg.cue);
  }
}

async function play(cue, { sync = false, autoOpen = null } = {}) {
  if (!game.user?.isGM) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnGmOnly"));
    return false;
  }
  if (!canvas?.ready) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnNoScene"));
    return false;
  }
  const ok = await playCueLocal(cue);
  if (ok && sync) {
    game.socket.emit(SOCKET_CHANNEL, {
      op: "play",
      sender: game.user.id,
      sceneId: canvas.scene.id,
      autoOpen: autoOpen ?? dockState.autoOpen,
      cue
    });
  }
  return ok;
}

async function emote(kindOrText, options = {}) {
  if (!canUseDirectorPanel()) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnPlayerEmoteDisabled"));
    return false;
  }
  if (!canvas?.ready) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnNoScene"));
    return false;
  }

  const { primary } = resolveRawTokens(options);
  if (!primary) {
    ui.notifications?.warn?.(loc(game.user?.isGM ? "RutzDirector.UI.WarnNeedToken" : "RutzDirector.UI.WarnNoOwnedToken"));
    return false;
  }

  const preset = EMOTE_DEFINITIONS.find((e) => e.id === kindOrText);
  const imageSrc = options.imageSrc ?? "";
  const text = options.text ?? (preset ? "" : (typeof kindOrText === "string" ? kindOrText : ""));
  if (!preset && !text && !imageSrc) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnNeedEmoteContent"));
    return false;
  }

  const ready = await ensureViewReady();
  if (!ready) return false;

  const linkMount = options.linkMount ?? dockState.linkMount;
  const reactionTokenIds = linkMount && isRideableActive()
    ? getRideableFamily(primary).members.map((m) => m.id)
    : [primary.id];

  const bubble = {
    tokenId: primary.id,
    reactionTokenIds: reactionTokenIds.length ? reactionTokenIds : [primary.id],
    emoji: preset?.emoji ?? options.emoji ?? "",
    text,
    imageSrc,
    bg: options.bg ?? preset?.bg,
    accent: options.accent ?? preset?.accent,
    fg: options.fg ?? preset?.fg,
    floatY: options.floatY ?? preset?.floatY ?? 0,
    jitter: options.jitter ?? preset?.jitter ?? false,
    motion: options.motion ?? preset?.motion ?? "hop",
    dur: options.dur ?? preset?.dur ?? 2400
  };

  ready.state.spawnBubble(bubble);

  const sync = options.sync ?? dockState.syncPlayers;
  if (sync) {
    game.socket.emit(SOCKET_CHANNEL, {
      op: "emote",
      sender: game.user.id,
      sceneId: canvas.scene.id,
      autoOpen: !!options.autoOpen,
      bubble
    });
  }

  const macroArg = preset ? `"${preset.id}"` : JSON.stringify(text || "");
  const macroOpts = {
    ...(imageSrc ? { imageSrc } : {}),
    ...(text && preset ? { text } : {}),
    ...(!linkMount ? { linkMount: false } : {}),
    sync: !!sync
  };
  dockState.lastMacro = `await game.rutzDirector.emote(${macroArg}, ${JSON.stringify(macroOpts)});`;
  return true;
}

async function playPreset(presetId, options = {}) {
  if (!game.user?.isGM) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnGmOnly"));
    return false;
  }
  const def = PRESET_DEFINITIONS.find((p) => p.id === presetId);
  if (!def) {
    ui.notifications?.warn?.(game.i18n.format("RutzDirector.UI.WarnNoPreset", { id: presetId }));
    return false;
  }
  if (!canvas?.ready) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnNoScene"));
    return false;
  }

  const preCheck = resolveActorTokens(options);
  if (def.needsToken && !preCheck.primary) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnNeedToken"));
    return false;
  }

  const ready = await ensureViewReady();
  if (!ready) return false;
  const renderer = ready.view.renderer;

  const { primary, secondary } = resolveActorTokens(options, renderer);
  if (def.needsToken && !primary) {
    ui.notifications?.warn?.(loc("RutzDirector.UI.WarnNeedToken"));
    return false;
  }

  const { cols, rows } = getSceneGridDims();
  const linkMount = options.linkMount ?? dockState.linkMount;
  const takeoverCamera = options.takeoverCamera ?? options.lockCamera ?? dockState.takeoverCamera;
  const restoreCamera = takeoverCamera && (options.restoreCamera ?? dockState.restoreCamera);
  const customTitle = (options.title ?? dockState.customTitle ?? "").trim();
  const customSub = (options.subtitle ?? dockState.customSub ?? "").trim();
  const tuning = {
    zoomScale: options.zoomScale ?? dockState.tuning.zoomScale,
    pitchOffset: options.pitchOffset ?? dockState.tuning.pitchOffset,
    letterboxPct: options.letterboxPct ?? dockState.tuning.letterboxPct
  };
  const lootSpec = options.loot || (presetId === "item-get" ? { ...dockState.loot } : null);

  const cue = def.build({
    primary,
    secondary,
    cols,
    rows,
    renderer,
    aspect: getViewportAspect(renderer),
    sceneName: canvas.scene?.name || "",
    customTitle,
    customSub,
    restoreCamera,
    tuning,
    lootSpec
  });

  if (linkMount && isRideableActive()) {
    expandCueForRideable(cue, buildSceneRideableMap(renderer, linkMount));
  }

  // 不接管镜头时保留动作、发宝展示、气泡与天气特效，不拉走或锁定任何人视角
  if (!takeoverCamera) {
    cue.lockCamera = false;
    cue.lockInput = false;
    cue.hideUi = false;
    cue.restoreCamera = false;
    cue.letterbox = 0;
    cue.focusTargetId = null;
  }

  const sync = options.sync ?? dockState.syncPlayers;
  const macroArgs = {
    ...(options.tokenId ? { tokenId: options.tokenId } : {}),
    ...(customTitle ? { title: customTitle } : {}),
    ...(customSub ? { subtitle: customSub } : {}),
    ...(presetId === "item-get" && lootSpec ? { loot: lootSpec } : {}),
    ...(tuning.zoomScale !== DEFAULT_TUNING.zoomScale ? { zoomScale: tuning.zoomScale } : {}),
    ...(tuning.pitchOffset !== DEFAULT_TUNING.pitchOffset ? { pitchOffset: tuning.pitchOffset } : {}),
    ...(tuning.letterboxPct !== DEFAULT_TUNING.letterboxPct ? { letterboxPct: tuning.letterboxPct } : {}),
    ...(!linkMount ? { linkMount: false } : {}),
    ...(!takeoverCamera ? { takeoverCamera: false } : {}),
    sync: !!sync,
    ...(takeoverCamera ? { restoreCamera: !!restoreCamera } : {})
  };
  dockState.lastMacro = `await game.rutzDirector.playPreset("${presetId}", ${JSON.stringify(macroArgs)});`;

  return play(cue, { sync, autoOpen: options.autoOpen ?? dockState.autoOpen });
}

async function lootReveal(options = {}) {
  return playPreset("item-get", {
    ...options,
    loot: {
      name: options.name ?? dockState.loot.name,
      img: options.img ?? dockState.loot.img,
      rarity: options.rarity ?? dockState.loot.rarity,
      subtitle: options.subtitle ?? dockState.loot.subtitle
    }
  });
}

function stop({ sync = true, restoreCamera = false } = {}) {
  if (!game.user?.isGM) return false;
  const ok = stopLocal({ restoreCamera });
  if (sync && canvas?.scene?.id) {
    game.socket.emit(SOCKET_CHANNEL, {
      op: "stop",
      sender: game.user.id,
      sceneId: canvas.scene.id,
      restoreCamera
    });
  }
  return ok;
}

function targetSummaryText() {
  const { primary, secondary } = resolveRawTokens();
  if (!primary) {
    return {
      empty: true,
      text: loc(game.user?.isGM ? "RutzDirector.UI.NoToken" : "RutzDirector.UI.NoOwnedToken")
    };
  }
  const mountSuffix = dockState.linkMount && isRideableActive()
    ? getRideableFamily(primary).summarySuffix
    : "";
  const primaryLabel = `${primary.name}${mountSuffix}`;
  const text = secondary ? `${primaryLabel} → ${secondary.name}` : primaryLabel;
  return { empty: false, text };
}

function mapActorItemRarity(item) {
  const r = String(item?.system?.traits?.rarity || item?.system?.rarity || "").toLowerCase();
  if (r === "legendary" || r === "artifact") return "legendary";
  if (r === "veryrare" || r === "very rare" || r === "unique") return "veryRare";
  if (r === "rare") return "rare";
  if (r === "uncommon") return "uncommon";
  return "common";
}

function refreshActorItemsDropdown() {
  if (!dockEl) return;
  const sel = dockEl.querySelector(".rd-loot-picker");
  if (!sel) return;

  const { primary } = resolveRawTokens();
  const all = primary?.actor?.items?.contents ?? [];
  const held = all.filter((it) => it.system && "quantity" in it.system);
  const items = (held.length ? held : all).slice()
    .sort((a, b) => (b._stats?.createdTime ?? 0) - (a._stats?.createdTime ?? 0));
  sel.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = loc("RutzDirector.UI.LootFromActorPlaceholder");
  sel.appendChild(placeholder);

  for (const it of items.slice(0, 120)) {
    const opt = document.createElement("option");
    opt.value = it.id;
    opt.textContent = `[${it.type}] ${it.name}`;
    sel.appendChild(opt);
  }
  sel.disabled = items.length === 0;
}

function refreshDockUi() {
  if (!dockEl) return;
  const pill = dockEl.querySelector(".rd-target-pill");
  const targetB = pill?.querySelector("b");
  const info = targetSummaryText();
  if (pill && targetB) {
    pill.classList.toggle("empty", info.empty);
    targetB.textContent = info.text;
  }

  const activeId = getDirectorState(getRutzApi()?.view)?.active?.cue?.id ?? null;
  for (const btn of dockEl.querySelectorAll(".rd-preset-btn")) {
    btn.classList.toggle("active", btn.dataset.preset === activeId);
  }

  const restoreWrap = dockEl.querySelector(".rd-check-restore");
  const restoreInput = restoreWrap?.querySelector("input");
  if (restoreWrap && restoreInput) {
    restoreInput.disabled = !dockState.takeoverCamera;
    restoreWrap.style.opacity = dockState.takeoverCamera ? "1" : "0.45";
  }

  refreshActorItemsDropdown();
}

/* ---- automatic cinematics: a share of the crits Cinematic Stage sees plays one (the GM's screen, for everyone) ---- */

const AUTO_PRESETS = ["heavy-strike", "timestop-slash", "dragon-roar", "shadow-blink", "holy-ascension", "cataclysm-storm", "hero-orbit", "summon-rise", "dramatic-zoom", "comic-fall",
  // (20261216) the frame, the stop and the ramp (the dodge and the focus are not for a crit)
  "impact-frame", "hit-stop", "speed-ramp"];
// these look at the one hit (secondary), the attacker being primary; the others look at primary
const VICTIM_PRESETS = new Set(["heavy-strike", "timestop-slash", "dramatic-zoom", "impact-frame", "hit-stop", "speed-ramp"]);
// 1 in N (0: off)
const AUTO_CHANCES = [0, 2, 3, 4, 5, 10];
const AUTO_DEFAULT = {
  on: false,
  nat20: { chance: 5, attacksOnly: true, npc: false, presets: ["hero-orbit", "timestop-slash", "holy-ascension"] },
  critHit: { chance: 4, presets: ["heavy-strike"] }
};
// one at a time: none for this long after one starts
const AUTO_GAP_MS = 12000;
let autoLast = -Infinity;

function autoConfig() {
  let raw = null;
  try { raw = game.settings.get(MOD, "auto"); } catch { raw = null; }
  const ev = (k) => {
    const d = AUTO_DEFAULT[k], r = raw?.[k] ?? {};
    return {
      chance: AUTO_CHANCES.includes(Number(r.chance)) ? Number(r.chance) : d.chance,
      attacksOnly: typeof r.attacksOnly === "boolean" ? r.attacksOnly : d.attacksOnly !== false,
      npc: typeof r.npc === "boolean" ? r.npc : !!d.npc,
      presets: Array.isArray(r.presets) ? r.presets.filter((id) => AUTO_PRESETS.includes(id)) : [...d.presets]
    };
  };
  return { on: raw?.on === true, nat20: ev("nat20"), critHit: ev("critHit") };
}

async function saveAuto(cfg) {
  try { await game.settings.set(MOD, "auto", cfg); }
  catch (err) { console.warn(`${MOD} | could not save the automatic cinematics`, err); }
}

const stageActive = () => ["rutz-crit-cutin", "rutz-crit-cutin-plus", "rutz-crit-cutin-trial"].some((id) => game.modules.get(id)?.active);
// one GM's screen answers (the first active one)
const isActiveGM = () => (game.users?.activeGM ? game.users.activeGM.isSelf === true || game.users.activeGM.id === game.user?.id : !!game.user?.isGM);

/** The token (document) of a roll on the scene being shown: the speaker's, else the actor's first there. */
function tokenHere(tokenDoc, actor) {
  const scene = canvas?.scene;
  if (!scene) return null;
  if (tokenDoc?.parent?.id === scene.id && canvas.tokens?.get(tokenDoc.id)) return tokenDoc;
  let docs = [];
  try { docs = actor?.getActiveTokens?.(false, true) ?? []; } catch { docs = []; }
  return docs.find((d) => d?.parent?.id === scene.id) ?? null;
}

/** Who a roll was aimed at, on this scene: PF2e's target, dnd5e's targets, else the roller's own targets. */
function targetsOf(message, roller = null) {
  const scene = canvas?.scene;
  if (!scene) return [];
  const out = new Map();
  const add = (doc) => { if (doc?.documentName === "Token" && doc.parent?.id === scene.id && doc.id !== roller?.id) out.set(doc.id, doc); };
  const byUuid = (uuid) => {
    if (typeof uuid !== "string") return;
    const m = /Scene\.([^.]+)\.Token\.([^.]+)/.exec(uuid);
    if (m) { if (m[1] === scene.id) add(scene.tokens.get(m[2])); return; }
    const id = /^Actor\.([^.]+)$/.exec(uuid)?.[1];
    let docs = [];
    try { docs = (id && game.actors?.get(id)?.getActiveTokens?.(false, true)) || []; } catch { docs = []; }
    docs.forEach(add);
  };
  byUuid(message?.flags?.pf2e?.context?.target?.token);
  for (const t of message?.flags?.dnd5e?.targets ?? []) byUuid(t?.uuid);
  if (!out.size) {
    const user = message?.author ?? game.users?.get(message?.user);
    for (const t of user?.targets ?? []) add(t?.document);
  }
  return [...out.values()];
}

/** Dice So Nice's dice of this message landed (at once without it). */
function diceLanded(message) {
  if (!game.modules.get("dice-so-nice")?.active || !message?.rolls?.length) return Promise.resolve();
  if (typeof game.dice3d?.isEnabled === "function" && !game.dice3d.isEnabled()) return Promise.resolve();
  return new Promise((resolve) => {
    let id = null;
    const end = () => { Hooks.off("diceSoNiceRollComplete", id); clearTimeout(timer); resolve(); };
    const timer = setTimeout(end, 9000);
    id = Hooks.on("diceSoNiceRollComplete", (mid) => { if (mid === message.id) end(); });
  });
}

/** The cinematic a crit plays, by the GM's rules and a roll of chance, or null. `rand`: for tests. */
function autoPlan({ message, actor, token, result } = {}, cfg = autoConfig(), rand = Math.random) {
  if (!cfg.on || result?.kind !== "crit") return null;
  // secret rolls stay secret
  if (message?.blind || (message?.whisper?.length ?? 0) > 0) return null;
  const roller = tokenHere(token, actor);
  const attack = result.group === "attack";
  const one = (list) => list[Math.floor(rand() * list.length)] ?? list[0];
  const N = cfg.nat20;
  if (result.nat20 && roller && N.chance && N.presets.length && (attack || !N.attacksOnly) && (actor?.hasPlayerOwner || N.npc) && rand() < 1 / N.chance) {
    const victim = targetsOf(message, roller)[0];
    return { event: "nat20", id: one(N.presets), tokenId: roller.id, targetTokenId: victim?.id ?? null };
  }
  // a critical hit: PF2e's degree of success; elsewhere the roll's own critical (or a natural 20)
  const C = cfg.critHit;
  const critHit = attack && (result.crit === true || (!message?.flags?.pf2e?.context && result.nat20 === true));
  if (critHit && C.chance && C.presets.length) {
    const victim = targetsOf(message, roller)[0];
    if (victim && rand() < 1 / C.chance) {
      const id = one(C.presets);
      return VICTIM_PRESETS.has(id) && roller
        ? { event: "critHit", id, tokenId: roller.id, targetTokenId: victim.id }
        : { event: "critHit", id, tokenId: victim.id, targetTokenId: null };
    }
  }
  return null;
}

function onCritRolled(data = {}) {
  if (!game.user?.isGM || !isActiveGM() || !canvas?.ready || !getRutzApi()?.isOpen) return;
  if (performance.now() - autoLast < AUTO_GAP_MS) return;
  const plan = autoPlan(data);
  if (!plan) return;
  autoLast = performance.now();
  const sceneId = canvas.scene?.id;
  // after the dice land and this screen's cut-in is over
  Promise.all([Promise.resolve(data.done), diceLanded(data.message)])
    .then(() => new Promise((r) => setTimeout(r, 300)))
    .then(() => {
      if (!getRutzApi()?.isOpen || canvas?.scene?.id !== sceneId || !canvas.tokens?.get(plan.tokenId)) return false;
      return playPreset(plan.id, { tokenId: plan.tokenId, ...(plan.targetTokenId ? { targetTokenId: plan.targetTokenId } : {}), title: "", subtitle: "", sync: true });
    })
    .catch((err) => console.warn(`${MOD} | automatic cinematic`, err));
}

/** The automatic tab: on/off, and for a natural 20 and a critical hit a chance and the cinematics to pick from. */
function renderAutoPane(pane) {
  const cfg = autoConfig();
  const save = async (fn) => { const next = foundry.utils.deepClone(cfg); fn(next); await saveAuto(next); renderAutoPane(pane); };
  pane.replaceChildren();

  const master = document.createElement("label");
  master.className = "rd-check rd-auto-on";
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = cfg.on;
  cb.addEventListener("change", () => save((c) => { c.on = cb.checked; }));
  const sp = document.createElement("span");
  sp.textContent = loc("RutzDirector.UI.AutoOn");
  master.append(cb, sp);
  pane.append(master);
  if (!stageActive()) {
    const warn = document.createElement("div");
    warn.className = "rd-auto-warn";
    warn.textContent = loc("RutzDirector.UI.AutoNeedsStage");
    pane.append(warn);
  }

  const seg = (items, isOn, onPick) => {
    const box = document.createElement("div");
    box.className = "rd-seg";
    for (const [value, label] of items) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.classList.toggle("on", isOn(value));
      b.addEventListener("click", () => onPick(value));
      box.append(b);
    }
    return box;
  };

  for (const [key, titleKey] of [["nat20", "RutzDirector.UI.AutoNat20"], ["critHit", "RutzDirector.UI.AutoCritHit"]]) {
    const ev = cfg[key];
    const card = document.createElement("div");
    card.className = "rd-card-box rd-auto-card";
    card.classList.toggle("off", !cfg.on || !ev.chance);
    const head = document.createElement("div");
    head.className = "rd-auto-head";
    head.textContent = loc(titleKey);
    card.append(head);

    const chanceRow = document.createElement("div");
    chanceRow.className = "rd-auto-row";
    const cl = document.createElement("span");
    cl.textContent = loc("RutzDirector.UI.AutoChance");
    chanceRow.append(cl, seg(AUTO_CHANCES.map((n) => [n, n ? `1/${n}` : loc("RutzDirector.UI.AutoOff")]), (n) => n === ev.chance, (n) => save((c) => { c[key].chance = n; })));
    card.append(chanceRow);

    if (key === "nat20") {
      const whichRow = document.createElement("div");
      whichRow.className = "rd-auto-row";
      whichRow.append(seg([[true, loc("RutzDirector.UI.AutoAttacks")], [false, loc("RutzDirector.UI.AutoAllRolls")]], (v) => v === ev.attacksOnly, (v) => save((c) => { c.nat20.attacksOnly = v; })));
      const npc = document.createElement("label");
      npc.className = "rd-check";
      const ncb = document.createElement("input");
      ncb.type = "checkbox";
      ncb.checked = ev.npc;
      ncb.addEventListener("change", () => save((c) => { c.nat20.npc = ncb.checked; }));
      const ns = document.createElement("span");
      ns.textContent = loc("RutzDirector.UI.AutoNpc");
      npc.append(ncb, ns);
      whichRow.append(npc);
      card.append(whichRow);
    }

    const poolHead = document.createElement("div");
    poolHead.className = "rd-section-label";
    poolHead.textContent = loc("RutzDirector.UI.AutoPool");
    const chips = document.createElement("div");
    chips.className = "rd-chips";
    for (const id of AUTO_PRESETS) {
      const def = PRESET_DEFINITIONS.find((p) => p.id === id);
      if (!def) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "rd-chip";
      b.dataset.preset = id;
      b.classList.toggle("on", ev.presets.includes(id));
      // (20261216 i) the same picture and name as on its card (the icon if the picture is missing)
      b.innerHTML = `<i class="${def.icon}"></i><img class="rd-chip-thumb" src="modules/${MOD}/assets/presets/${def.id}.webp" alt="" loading="lazy"><span>${loc(def.nameKey)}</span>`;
      b.querySelector("img")?.addEventListener("error", (e) => e.currentTarget.remove());
      b.addEventListener("click", () => save((c) => {
        const list = c[key].presets;
        c[key].presets = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
      }));
      chips.append(b);
    }
    card.append(poolHead, chips);
    pane.append(card);
  }

  const hint = document.createElement("div");
  hint.className = "rd-auto-hint";
  hint.textContent = loc("RutzDirector.UI.AutoHint");
  pane.append(hint);
}

function buildDock() {
  if (dockEl) return dockEl;

  const isGM = !!game.user?.isGM;
  const dock = document.createElement("section");
  dock.className = "rd-dock";
  dock.hidden = true;

  const head = document.createElement("header");
  head.className = "rd-dock-head";
  const titleWrap = document.createElement("div");
  titleWrap.className = "rd-dock-title";
  titleWrap.innerHTML = `<i class="fa-solid fa-clapperboard"></i><span>${loc(isGM ? "RutzDirector.UI.Title" : "RutzDirector.UI.PlayerTitle")}</span>`;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "rd-dock-close";
  closeBtn.innerHTML = `<i class="fa-solid fa-xmark"></i>`;
  closeBtn.addEventListener("click", () => closePanel());
  // text size (A− / A+, Ctrl + wheel), kept in this browser
  const tools = document.createElement("div");
  tools.className = "rd-dock-tools";
  textZoom(dock, "rutz-director.dock", { into: tools, tips: { smaller: loc("RutzDirector.UI.TextSmaller"), bigger: loc("RutzDirector.UI.TextBigger") } });
  tools.append(closeBtn);
  head.append(titleWrap, tools);

  let drag = null;
  head.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const rect = dock.getBoundingClientRect();
    drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const x = Math.max(8, Math.min(window.innerWidth - dock.offsetWidth - 8, e.clientX - drag.dx));
    const y = Math.max(8, Math.min(window.innerHeight - dock.offsetHeight - 8, e.clientY - drag.dy));
    dock.style.left = `${x}px`;
    dock.style.top = `${y}px`;
    dock.style.right = "auto";
  });
  head.addEventListener("pointerup", () => { drag = null; });

  const topBar = document.createElement("div");
  topBar.className = "rd-dock-top";

  const pill = document.createElement("div");
  pill.className = "rd-target-pill empty";
  pill.innerHTML = `<span>${loc(isGM ? "RutzDirector.UI.TargetLabel" : "RutzDirector.UI.PlayerTargetLabel")}</span><b></b>`;

  const opts = document.createElement("div");
  opts.className = "rd-opts";
  const addCheck = (labelKey, prop, cls = "") => {
    const label = document.createElement("label");
    label.className = cls ? `rd-check ${cls}` : "rd-check";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !!dockState[prop];
    cb.addEventListener("change", () => {
      dockState[prop] = cb.checked;
      refreshDockUi();
    });
    const span = document.createElement("span");
    span.textContent = loc(labelKey);
    label.append(cb, span);
    opts.append(label);
  };
  addCheck(isGM ? "RutzDirector.UI.SyncPlayers" : "RutzDirector.UI.SyncAll", "syncPlayers");
  if (isRideableActive()) {
    addCheck("RutzDirector.UI.LinkMount", "linkMount", "rd-check-link-mount");
  }
  if (isGM) {
    addCheck("RutzDirector.UI.TakeoverCam", "takeoverCamera");
    addCheck("RutzDirector.UI.RestoreCam", "restoreCamera", "rd-check-restore");
    addCheck("RutzDirector.UI.AutoOpen", "autoOpen");
  }
  // (20261216 i) the first screen is pictures and names: the GM's switches live in the settings tab (a player keeps the one
  // they have here), and the banner's own words stay folded until asked for
  let bannerBox = null;
  const bannerBtn = document.createElement("button");
  bannerBtn.type = "button";
  bannerBtn.className = "rd-banner-btn";
  bannerBtn.innerHTML = `<i class="fa-solid fa-pen"></i> ${loc("RutzDirector.UI.BannerToggle")}`;
  bannerBtn.addEventListener("click", () => {
    dockState.showBanner = !dockState.showBanner;
    if (bannerBox) bannerBox.hidden = !dockState.showBanner;
    bannerBtn.classList.toggle("on", !!dockState.showBanner);
  });
  const who = document.createElement("div");
  who.className = "rd-who";
  who.append(pill);
  if (isGM) who.append(bannerBtn);
  topBar.append(who);
  if (!isGM) topBar.append(opts);

  const tabsBar = document.createElement("div");
  tabsBar.className = "rd-tabs";
  tabsBar.hidden = !isGM;
  const tabBtns = new Map();
  const tabPanes = new Map();

  const switchTab = (tabId) => {
    dockState.activeTab = tabId;
    for (const [k, b] of tabBtns) b.classList.toggle("active", k === tabId);
    for (const [k, p] of tabPanes) p.hidden = k !== tabId;
  };

  for (const [id, icon, key] of [
    ["cinematics", "fa-solid fa-film", "RutzDirector.UI.TabCinematics"],
    ["social", "fa-solid fa-face-laugh-beam", "RutzDirector.UI.TabSocial"],
    ["auto", "fa-solid fa-dice-d20", "RutzDirector.UI.TabAuto"],
    // (20261216 i) what sat over the list (the switches, the framing sliders, the macro): a tab of its own, a gear
    ["settings", "fa-solid fa-gear", "RutzDirector.UI.TabSettings"]
  ]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = id === "settings" ? "rd-tab-btn rd-tab-gear" : "rd-tab-btn";
    if (id === "settings") b.dataset.tooltip = loc(key);
    b.innerHTML = `<i class="${icon}"></i><span>${loc(key)}</span>`;
    b.addEventListener("click", () => switchTab(id));
    tabsBar.append(b);
    tabBtns.set(id, b);
  }

  const scroll = document.createElement("div");
  scroll.className = "rd-dock-scroll";

  const makeInput = (placeholderKey, onInput, initVal = "") => {
    const inp = document.createElement("input");
    inp.className = "rd-input";
    inp.type = "text";
    inp.value = initVal;
    inp.placeholder = loc(placeholderKey);
    inp.addEventListener("input", () => onInput(inp.value));
    inp.addEventListener("keydown", (e) => e.stopPropagation());
    inp.addEventListener("pointerdown", (e) => e.stopPropagation());
    return inp;
  };

  // (20261216 i) the settings tab (GM)
  const settingsPane = document.createElement("div");
  settingsPane.className = "rd-tab-pane rd-settings";
  tabPanes.set("settings", settingsPane);
  const setHead = (key) => {
    const h = document.createElement("div");
    h.className = "rd-section-label rd-set-head";
    h.textContent = loc(key);
    return h;
  };

  // --- 页签 1：镜头大片（仅 GM） ---
  const cinePane = document.createElement("div");
  cinePane.className = "rd-tab-pane";
  tabPanes.set("cinematics", cinePane);

  if (isGM) {
    const inputs = document.createElement("div");
    inputs.className = "rd-inputs";
    inputs.append(
      makeInput("RutzDirector.UI.CustomTitlePlaceholder", (v) => { dockState.customTitle = v; }),
      makeInput("RutzDirector.UI.CustomSubPlaceholder", (v) => { dockState.customSub = v; })
    );

    const tuneBox = document.createElement("div");
    tuneBox.className = "rd-card-box";
    const tuneHead = document.createElement("div");
    tuneHead.className = "rd-tune-head";
    const tuneTitle = document.createElement("span");
    tuneTitle.textContent = loc("RutzDirector.UI.TuningHeading");
    const tuneReset = document.createElement("button");
    tuneReset.type = "button";
    tuneReset.className = "rd-tune-reset";
    tuneReset.textContent = loc("RutzDirector.UI.TuningReset");
    tuneHead.append(tuneTitle, tuneReset);
    tuneBox.append(tuneHead);

    const sliderUpdaters = [];
    const addSlider = (labelKey, prop, { min, max, step, fmt }) => {
      const row = document.createElement("label");
      row.className = "rd-tune-row";
      const span = document.createElement("span");
      span.textContent = loc(labelKey);
      const input = document.createElement("input");
      input.type = "range";
      Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(dockState.tuning[prop]) });
      const valEl = document.createElement("b");
      const show = () => {
        input.value = String(dockState.tuning[prop]);
        valEl.textContent = fmt(dockState.tuning[prop]);
      };
      input.addEventListener("input", () => {
        dockState.tuning[prop] = Number(input.value);
        valEl.textContent = fmt(dockState.tuning[prop]);
      });
      input.addEventListener("pointerup", () => input.blur());
      show();
      sliderUpdaters.push(show);
      row.append(span, input, valEl);
      tuneBox.append(row);
    };
    addSlider("RutzDirector.UI.TuneZoom", "zoomScale", { min: 0.65, max: 1.8, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` });
    addSlider("RutzDirector.UI.TunePitch", "pitchOffset", { min: -10, max: 24, step: 1, fmt: (v) => `${v >= 0 ? "+" : ""}${v}°` });
    addSlider("RutzDirector.UI.TuneLetterbox", "letterboxPct", { min: 0, max: 12, step: 1, fmt: (v) => `${v}%` });
    tuneReset.addEventListener("click", () => {
      dockState.tuning = { ...DEFAULT_TUNING };
      sliderUpdaters.forEach((fn) => fn());
    });

    // (20261216 i) the banner's words: shown when asked for (the pen by the target), or once something is typed
    inputs.hidden = !(dockState.showBanner || dockState.customTitle || dockState.customSub);
    bannerBox = inputs;
    bannerBtn.classList.toggle("on", !inputs.hidden);
    cinePane.append(inputs);
    settingsPane.append(setHead("RutzDirector.UI.SetPlay"), opts, tuneBox);

    for (const [groupId, titleKey] of [
      ["featured", "RutzDirector.UI.GroupFeatured"],
      ["combat", "RutzDirector.UI.GroupCombat"],
      ["feel", "RutzDirector.UI.GroupFeel"],
      ["tour", "RutzDirector.UI.GroupTour"]
    ]) {
      const secLabel = document.createElement("div");
      secLabel.className = "rd-section-label";
      secLabel.textContent = loc(titleKey);
      const grid = document.createElement("div");
      grid.className = "rd-preset-grid";
      for (const def of PRESET_DEFINITIONS.filter((p) => p.group === groupId)) {
        const btn = document.createElement("button");
        btn.type = "button";
        // (20261216 i) a card: the effect's picture over its name; the line that describes it shows on hover.
        // (its icon stands in while the picture loads, or if it is missing)
        btn.className = "rd-preset-btn rd-preset-card";
        btn.dataset.preset = def.id;
        btn.dataset.tooltip = loc(def.descKey);
        btn.innerHTML = `<span class="rd-preset-thumb"><i class="${def.icon}"></i><img src="modules/${MOD}/assets/presets/${def.id}.webp" alt="" loading="lazy"></span><span class="rd-preset-name">${loc(def.nameKey)}</span>`;
        btn.querySelector("img")?.addEventListener("error", (e) => e.currentTarget.remove());
        btn.addEventListener("click", () => { playPreset(def.id); });
        grid.append(btn);
      }
      cinePane.append(secLabel, grid);
    }
  }

  // --- 页签 2：头顶表情包 & 获得物品（玩家仅可见头顶表情包区） ---
  const socialPane = document.createElement("div");
  socialPane.className = "rd-tab-pane";
  tabPanes.set("social", socialPane);

  const emoteBox = document.createElement("div");
  emoteBox.className = "rd-card-box";
  const emoteHead = document.createElement("div");
  emoteHead.className = "rd-section-label";
  emoteHead.textContent = loc("RutzDirector.UI.EmotesHeading");

  const emoteGrid = document.createElement("div");
  emoteGrid.className = "rd-emote-grid";
  for (const em of EMOTE_DEFINITIONS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "rd-emote-btn";
    b.innerHTML = `<span class="rd-emote-icon">${em.emoji}</span><span class="rd-emote-lbl">${loc(em.labelKey)}</span>`;
    b.addEventListener("click", () => {
      emote(em.id, { text: dockState.emoteInput.trim() || undefined, sync: dockState.syncPlayers });
    });
    emoteGrid.append(b);
  }
  // (20261216) the wheel's key, while one is bound
  const wheelHint = document.createElement("div");
  wheelHint.className = "rd-wheel-hint";
  wheelHint.textContent = wheelHintText();
  wheelHint.hidden = !wheelHint.textContent;

  const emoteTextIn = makeInput("RutzDirector.UI.EmoteTextPlaceholder", (v) => { dockState.emoteInput = v; });
  const imgRow = document.createElement("div");
  imgRow.className = "rd-input-row";
  const emoteImgIn = makeInput("RutzDirector.UI.EmoteImgPlaceholder", (v) => { dockState.emoteImage = v; });
  const canBrowse = isGM || !!game.user?.can?.("FILES_BROWSE");
  imgRow.append(emoteImgIn);
  if (canBrowse) {
    const pickEmoteBtn = document.createElement("button");
    pickEmoteBtn.type = "button";
    pickEmoteBtn.className = "rd-mini-btn";
    pickEmoteBtn.innerHTML = `<i class="fa-regular fa-folder-open"></i>${loc("RutzDirector.UI.PickImage")}`;
    pickEmoteBtn.addEventListener("click", async () => {
      const p = await pickImageWithFoundry(emoteImgIn.value);
      if (p) { emoteImgIn.value = dockState.emoteImage = p; }
    });
    imgRow.append(pickEmoteBtn);
  }

  const sendEmoteBtn = document.createElement("button");
  sendEmoteBtn.type = "button";
  sendEmoteBtn.className = "rd-primary-btn";
  sendEmoteBtn.innerHTML = `<i class="fa-regular fa-comment-dots"></i>${loc("RutzDirector.UI.SendEmote")}`;
  sendEmoteBtn.addEventListener("click", () => {
    emote(dockState.emoteInput.trim(), {
      imageSrc: dockState.emoteImage.trim() || undefined,
      text: dockState.emoteInput.trim(),
      sync: dockState.syncPlayers
    });
  });

  emoteBox.append(emoteHead, emoteGrid, wheelHint, emoteTextIn, imgRow, sendEmoteBtn);
  socialPane.append(emoteBox);

  if (isGM) {
    const lootBox = document.createElement("div");
    lootBox.className = "rd-card-box";
    const lootHead = document.createElement("div");
    lootHead.className = "rd-section-label";
    lootHead.textContent = loc("RutzDirector.UI.LootHeading");

    const lootPicker = document.createElement("select");
    lootPicker.className = "rd-select rd-loot-picker";
    lootPicker.addEventListener("pointerdown", (e) => e.stopPropagation());

    const lootNameIn = makeInput("RutzDirector.UI.LootNamePlaceholder", (v) => { dockState.loot.name = v; }, dockState.loot.name);
    const lootSubIn = makeInput("RutzDirector.UI.LootSubPlaceholder", (v) => { dockState.loot.subtitle = v; }, dockState.loot.subtitle);

    const raritySelect = document.createElement("select");
    raritySelect.className = "rd-select";
    raritySelect.addEventListener("pointerdown", (e) => e.stopPropagation());
    for (const [val, label] of [
      ["common", loc("RutzDirector.UI.RarityCommon")],
      ["uncommon", loc("RutzDirector.UI.RarityUncommon")],
      ["rare", loc("RutzDirector.UI.RarityRare")],
      ["veryRare", loc("RutzDirector.UI.RarityVeryRare")],
      ["legendary", loc("RutzDirector.UI.RarityLegendary")]
    ]) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = label;
      if (val === dockState.loot.rarity) opt.selected = true;
      raritySelect.appendChild(opt);
    }
    raritySelect.addEventListener("change", () => { dockState.loot.rarity = raritySelect.value; });

    const lootImgRow = document.createElement("div");
    lootImgRow.className = "rd-input-row";
    const lootImgIn = makeInput("RutzDirector.UI.LootImgPlaceholder", (v) => { dockState.loot.img = v; }, dockState.loot.img);
    const pickLootBtn = document.createElement("button");
    pickLootBtn.type = "button";
    pickLootBtn.className = "rd-mini-btn";
    pickLootBtn.innerHTML = `<i class="fa-regular fa-folder-open"></i>${loc("RutzDirector.UI.PickImage")}`;
    pickLootBtn.addEventListener("click", async () => {
      const p = await pickImageWithFoundry(lootImgIn.value);
      if (p) { lootImgIn.value = dockState.loot.img = p; }
    });
    lootImgRow.append(lootImgIn, pickLootBtn);

    lootPicker.addEventListener("change", () => {
      const { primary } = resolveRawTokens();
      const item = primary?.actor?.items?.get(lootPicker.value);
      if (!item) return;
      dockState.loot.name = lootNameIn.value = item.name;
      dockState.loot.img = lootImgIn.value = item.img || dockState.loot.img;
      dockState.loot.rarity = raritySelect.value = mapActorItemRarity(item);
      const typeLabel = CONFIG?.Item?.typeLabels?.[item.type] ? loc(CONFIG.Item.typeLabels[item.type], item.type) : item.type;
      dockState.loot.subtitle = lootSubIn.value = game.i18n.format("RutzDirector.Loot.Obtained", { type: typeLabel });
    });

    const playLootBtn = document.createElement("button");
    playLootBtn.type = "button";
    playLootBtn.className = "rd-primary-btn";
    playLootBtn.innerHTML = `<i class="fa-solid fa-gift"></i>${loc("RutzDirector.UI.PlayLoot")}`;
    playLootBtn.addEventListener("click", () => {
      lootReveal({ ...dockState.loot, sync: dockState.syncPlayers, restoreCamera: dockState.restoreCamera });
    });

    lootBox.append(lootHead, lootPicker, lootNameIn, lootSubIn, raritySelect, lootImgRow, playLootBtn);
    socialPane.append(lootBox);
  }

  // --- tab 3: automatic cinematics on the crits Cinematic Stage sees (GM) ---
  const autoPane = document.createElement("div");
  autoPane.className = "rd-tab-pane rd-auto";
  tabPanes.set("auto", autoPane);
  if (isGM) renderAutoPane(autoPane);

  scroll.append(cinePane, socialPane, autoPane, settingsPane);

  const foot = document.createElement("div");
  foot.className = "rd-foot";

  if (isGM) {
    const stopBtn = document.createElement("button");
    stopBtn.type = "button";
    stopBtn.className = "rd-action-btn danger";
    stopBtn.innerHTML = `<i class="fa-solid fa-stop"></i>${loc("RutzDirector.UI.Stop")}`;
    stopBtn.addEventListener("click", () => stop({ sync: dockState.syncPlayers, restoreCamera: true }));
    foot.append(stopBtn);
  }

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "rd-action-btn";
  copyBtn.innerHTML = `<i class="fa-regular fa-copy"></i>${loc("RutzDirector.UI.CopyMacro")}`;
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(dockState.lastMacro);
      ui.notifications?.info?.(loc("RutzDirector.UI.MacroCopied"));
    } catch {
      ui.notifications?.info?.(dockState.lastMacro);
    }
  });
  // (20261216 i) the GM's copy button is in the settings tab; under the list only Stop stays
  if (isGM) settingsPane.append(setHead("RutzDirector.UI.SetMisc"), copyBtn);
  else foot.append(copyBtn);

  dock.append(head, topBar, tabsBar, scroll, foot);
  document.body.appendChild(dock);
  dockEl = dock;
  switchTab(isGM ? dockState.activeTab : "social");
  refreshDockUi();
  return dock;
}

function syncPanelButtonActive(isOpen) {
  const btn = getRutzApi()?.view?._rdPanelBtn;
  btn?.classList?.toggle("on", !!isOpen);
}

function openPanel() {
  if (!canUseDirectorPanel()) return false;
  const dock = buildDock();
  dock.hidden = false;
  // in front of everything (the view's panel, the sidebar, windows): Rutz's Tactics View lifts it into the browser's top layer
  try { getRutzApi()?.toTop?.(dock); } catch { /* where it was */ }
  refreshDockUi();
  syncPanelButtonActive(true);
  return true;
}

function closePanel() {
  if (dockEl) dockEl.hidden = true;
  syncPanelButtonActive(false);
  return true;
}

function togglePanel() {
  if (!canUseDirectorPanel()) return false;
  if (!dockEl || dockEl.hidden) return openPanel();
  return closePanel();
}

Hooks.once("init", () => {
  if (directorOff()) return;

  game.settings.register(MOD, "allowPlayerEmotes", {
    name: "RutzDirector.Settings.AllowPlayerEmotes.Name",
    hint: "RutzDirector.Settings.AllowPlayerEmotes.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => {
      const allowed = canUseDirectorPanel();
      const btn = getRutzApi()?.view?._rdPanelBtn;
      if (btn) btn.hidden = !allowed;
      if (!allowed && !game.user?.isGM) closePanel();
      try {
        ui.controls?.render?.({ force: true });
      } catch {
        ui.controls?.render?.();
      }
    }
  });

  game.settings.register(MOD, "autoOpenOnSync", {
    name: "RutzDirector.Settings.AutoOpenOnSync.Name",
    hint: "RutzDirector.Settings.AutoOpenOnSync.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  // each screen's own, off by default: a screen on the 2D canvas stays there when a cue arrives (on: the GM's "open for players" pulls it in)
  game.settings.register(MOD, "openFromCue", {
    name: "RutzDirector.Settings.OpenFromCue.Name",
    hint: "RutzDirector.Settings.OpenFromCue.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: false
  });

  game.settings.register(MOD, "auto", {
    scope: "world",
    config: false,
    type: Object,
    default: AUTO_DEFAULT,
    onChange: () => { const pane = dockEl?.querySelector(".rd-auto"); if (pane && game.user?.isGM) renderAutoPane(pane); }
  });

  game.settings.register(MOD, "defaultRestore", {
    name: "RutzDirector.Settings.DefaultRestore.Name",
    hint: "RutzDirector.Settings.DefaultRestore.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });

  registerDirectorHooks({
    shouldShowButton: () => canUseDirectorPanel(),
    onViewCreated: (state, { togglePanel: shouldToggle } = {}) => {
      state.onChange = () => refreshDockUi();
      const btn = state.view?._rdPanelBtn;
      if (btn) btn.hidden = !canUseDirectorPanel();
      if (shouldToggle) togglePanel();
      else syncPanelButtonActive(dockEl && !dockEl.hidden);
    }
  });
});

Hooks.once("ready", () => {
  if (directorOff()) return;

  dockState.restoreCamera = !!game.settings.get(MOD, "defaultRestore");
  // the sample loot shown in the panel, in the table's language (texts load after this file)
  dockState.loot.name ||= loc("RutzDirector.Loot.DefaultName");
  dockState.loot.subtitle ||= loc("RutzDirector.Loot.DefaultSubtitle");
  if (!game.user?.isGM) {
    dockState.activeTab = "social";
    dockState.lastMacro = `await game.rutzDirector.emote("alert", { sync: true });`;
  }
  game.socket.on(SOCKET_CHANNEL, handleSocket);

  game.rutzDirector = {
    version: game.modules.get(MOD)?.version ?? "0.5.0",
    presets: PRESET_DEFINITIONS.map((p) => ({
      id: p.id,
      group: p.group,
      needsToken: p.needsToken,
      name: loc(p.nameKey)
    })),
    emotes: EMOTE_DEFINITIONS.map((e) => ({ id: e.id, emoji: e.emoji, name: loc(e.labelKey) })),
    openPanel,
    closePanel,
    togglePanel,
    play,
    playPreset,
    emote,
    lootReveal,
    stop
  };

  for (const hook of ["controlToken", "targetToken", "canvasReady", "createItem", "deleteItem", "updateToken"]) {
    Hooks.on(hook, () => refreshDockUi());
  }
  // Cinematic Stage tells every screen of each crit it counts; the GM's screen may answer with a cinematic
  Hooks.on("rutzCritRolled", onCritRolled);
});

// No button of its own in the scene controls: the Director only works with Rutz's Tactics View open, so its one
// button is the one on the view's panel (registerDirectorHooks → onViewCreated).

