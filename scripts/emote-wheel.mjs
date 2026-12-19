/**
 * (20261216, Rutz) The emote wheel: hold a key and the Director's emotes stand in a ring round the pointer — round your
 * token, when the pointer is on it. Move toward one and let go, and that token says it. Let go in the middle and nothing
 * is sent.
 *
 * It stands by itself: the emotes and the sending are the module's own (game.rutzDirector), so the dock's "show to
 * everyone" choice and the GM's "players may emote" setting apply here as they do there.
 */
const MOD = "rutz-director";

/** px: how far from the middle the slots stand, the middle that picks nothing, a slot's size, how far the pointer moves before it picks. */
export const WHEEL = { radius: 88, dead: 30, slot: 50, arm: 8 };

/** Which of n slots an offset from the middle picks: 0 at the top, then clockwise; -1 in the middle. */
export function wheelPick(dx, dy, n = 8, dead = WHEEL.dead) {
  if (!(n > 0) || !(Math.hypot(dx, dy) >= dead)) return -1;
  const step = (2 * Math.PI) / n;
  return ((Math.round(Math.atan2(dx, -dy) / step) % n) + n) % n;
}

/** Where slot i stands, from the middle. */
export function wheelSpot(i, n = 8, r = WHEEL.radius) {
  const a = (i * 2 * Math.PI) / n;
  return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
}

/** The middle, moved in from the window's edges so that no slot (nor the name under the ring) is cut off. */
export function wheelCentre(x, y, vw, vh, pad = WHEEL.radius + WHEEL.slot / 2 + 8) {
  const fit = (v, lo, hi) => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
  return { x: fit(x, pad, vw - pad), y: fit(y, pad, vh - pad - 30) };
}

/** May this user send emotes (the module's own rule: the GM always, players unless the GM turned it off)? */
function allowed() {
  if (game.user?.isGM) return true;
  try { return !!game.settings.get(MOD, "allowPlayerEmotes"); } catch { return true; }
}
const mine = (t) => !!t && (game.user?.isGM || t.isOwner);

/** The token whose standee the pointer is on in the Tactics View (one this user may speak for), or null. */
function tokenUnderPointer(x, y) {
  const R = game.modules.get("rutz-diorama")?.api?.view?.renderer, cv = R?.canvas;
  if (!cv?.getBoundingClientRect || typeof R.standeeCenter !== "function") return null;
  const box = cv.getBoundingClientRect();
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
  let best = null, bestD = Infinity;
  for (const t of canvas?.tokens?.placeables ?? []) {
    if (!mine(t)) continue;
    let p = null, w = null;
    try { p = R.standeeCenter(t.id); w = R.footprintPx?.(t.id); } catch { p = null; }
    if (!p) continue;
    const dx = x - box.left - p.x, dy = y - box.top - p.y, half = Math.max(18, (w || 48) * 0.55);
    if (Math.abs(dx) > half || Math.abs(dy) > half * 1.5) continue;
    const d = Math.hypot(dx, dy);
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}

/** Who speaks with the pointer on no token (as the dock's emote buttons choose): the selected one, else your own character's. */
function defaultToken() {
  const tokens = canvas?.tokens;
  if (!tokens) return null;
  if (game.user?.isGM) return tokens.controlled?.[0] ?? [...(game.user.targets ?? [])][0] ?? null;
  const charId = game.user?.character?.id;
  return tokens.controlled?.find(mine) ?? (charId ? tokens.placeables?.find((t) => mine(t) && t.actor?.id === charId) : null) ?? tokens.placeables?.find(mine) ?? null;
}

const last = { x: 0, y: 0, seen: false };
let el = null, st = null, swallowUntil = 0;

function build(emotes) {
  const root = document.createElement("div");
  root.className = "rd-wheel";
  const ring = document.createElement("div");
  ring.className = "rd-wheel-ring";
  root.append(ring);
  emotes.forEach((e, i) => {
    const p = wheelSpot(i, emotes.length), s = document.createElement("div");
    s.className = "rd-wheel-slot";
    s.dataset.i = String(i);
    s.style.left = `${p.x.toFixed(1)}px`;
    s.style.top = `${p.y.toFixed(1)}px`;
    s.textContent = e.emoji ?? "";
    root.append(s);
  });
  const name = document.createElement("div");
  name.className = "rd-wheel-name";
  root.append(name);
  return root;
}

function paint() {
  if (!el || !st) return;
  for (const s of el.querySelectorAll(".rd-wheel-slot")) s.classList.toggle("on", Number(s.dataset.i) === st.pick);
  const name = el.querySelector(".rd-wheel-name"), e = st.emotes[st.pick];
  name.textContent = e ? e.name || e.emoji || "" : st.who;
  name.classList.toggle("who", !e);
  name.hidden = !name.textContent;
}

function onMove(ev) {
  last.x = ev.clientX; last.y = ev.clientY; last.seen = true;
  if (!st) return;
  if (!st.armed && Math.hypot(last.x - st.sx, last.y - st.sy) >= WHEEL.arm) st.armed = true;
  const pick = st.armed ? wheelPick(last.x - st.cx, last.y - st.cy, st.emotes.length) : -1;
  if (pick !== st.pick) { st.pick = pick; paint(); }
}
const stop = (ev) => { ev.preventDefault(); ev.stopImmediatePropagation(); };
/** A click while the wheel is up: the left button sends the slot under it, any other closes; the map never sees it. */
function onPress(ev) {
  if (!st) return;
  stop(ev);
  swallowUntil = performance.now() + 500;
  if (ev.button === 0) st.pick = wheelPick(ev.clientX - st.cx, ev.clientY - st.cy, st.emotes.length);
  closeWheel(ev.button === 0);
}
function onKey(ev) {
  if (!st) return;
  if (ev.type === "keydown" && ev.code === "Escape") { stop(ev); closeWheel(false); }
  // let go with or without its modifiers (Foundry's own key-up only answers the exact combination)
  else if (ev.type === "keyup" && st.code && ev.code === st.code) closeWheel(true);
}
const onBlur = () => closeWheel(false);
/** What follows a click on the wheel (its mouse event, the button coming up, the click, a context menu) is kept from the map too. */
function onAfter(ev) { if (performance.now() < swallowUntil) stop(ev); }

/** The key goes down. true: the wheel took the key. */
export function openWheel(ctx) {
  if (st) return true;
  const api = game.rutzDirector;
  if (typeof api?.emote !== "function" || !canvas?.ready || !allowed()) return false;
  const emotes = (api.emotes ?? []).filter((e) => e?.id).slice(0, 12);
  if (!emotes.length) return false;
  const x = last.seen ? last.x : window.innerWidth / 2, y = last.seen ? last.y : window.innerHeight / 2;
  const tok = tokenUnderPointer(x, y) ?? defaultToken();
  if (!tok) {
    ui.notifications?.warn?.(game.i18n.localize(game.user?.isGM ? "RutzDirector.UI.WarnNeedToken" : "RutzDirector.UI.WarnNoOwnedToken"));
    return true;
  }
  const c = wheelCentre(x, y, window.innerWidth, window.innerHeight);
  st = { cx: c.x, cy: c.y, sx: x, sy: y, armed: false, pick: -1, tokenId: tok.id, who: tok.document?.name ?? tok.name ?? "", emotes, code: ctx?.event?.code ?? ctx?.key ?? null };
  el = build(emotes);
  el.style.left = `${Math.round(c.x)}px`;
  el.style.top = `${Math.round(c.y)}px`;
  document.body.append(el);
  paint();
  window.addEventListener("pointerdown", onPress, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
  window.addEventListener("blur", onBlur);
  return true;
}

/** The key comes up (send: true) or the wheel is called off. true: there was a wheel. */
export function closeWheel(send) {
  if (!st) return false;
  const { pick, emotes, tokenId } = st;
  el?.remove();
  el = null; st = null;
  window.removeEventListener("pointerdown", onPress, true);
  window.removeEventListener("keydown", onKey, true);
  window.removeEventListener("keyup", onKey, true);
  window.removeEventListener("blur", onBlur);
  const e = send ? emotes[pick] : null;
  if (e) Promise.resolve().then(() => game.rutzDirector?.emote?.(e.id, { tokenId })).catch((err) => console.warn(`${MOD} | emote wheel`, err));
  return true;
}

/** The wheel's key as text ("B", "Alt+B"); "" with none bound. */
export function wheelKeyLabel() {
  try {
    const b = game.keybindings.get(MOD, "emoteWheel")?.[0];
    if (!b?.key) return "";
    const short = (k) => String(k).replace(/^(Key|Digit)/, "").replace(/^Control$/, "Ctrl");
    return [...(b.modifiers ?? []), b.key].map(short).join("+");
  } catch { return ""; }
}
/** One line for the dock, under the emote buttons; "" with no key bound. */
export function wheelHintText() {
  const key = wheelKeyLabel();
  return key ? game.i18n.format("RutzDirector.UI.WheelHint", { key }) : "";
}

Hooks.once("init", () => {
  if (!game.modules.get("rutz-diorama")?.active) return;
  game.keybindings.register(MOD, "emoteWheel", {
    name: "RutzDirector.Keybind.EmoteWheel.Name",
    hint: "RutzDirector.Keybind.EmoteWheel.Hint",
    editable: [{ key: "KeyB" }],
    onDown: (ctx) => openWheel(ctx),
    onUp: () => closeWheel(true),
    repeat: false,
    precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL
  });
  window.addEventListener("pointermove", onMove, { capture: true, passive: true });
  for (const type of ["mousedown", "pointerup", "mouseup", "click", "contextmenu"]) window.addEventListener(type, onAfter, true);
});
