import { DioramaRenderer, DioramaView } from "../../rutz-diorama/scripts/core/diorama-core.js";

const viewStates = new WeakMap();
const rendererStates = new WeakMap();

/** Text from the language files (English fallback when a key is missing everywhere). */
function tr(key, fallback, data) {
  const i18n = game.i18n;
  if (i18n?.has?.(key)) return data ? i18n.format(key, data) : i18n.localize(key);
  return data ? fallback.replace(/\{(\w+)\}/g, (_, k) => data[k] ?? "") : fallback;
}

const CLAPPER_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 11l-1-4 15-4 1 4-15 4z"/><path d="M7.5 5.8l2.2 3.7M12.5 4.5l2.2 3.7"/></svg>`;

const FALLBACK_CHEST_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="10" y="24" width="44" height="28" rx="4" fill="#8b5a2b" stroke="#f0c96a" stroke-width="3"/><path d="M10 24c0-9 10-14 22-14s22 5 22 14z" fill="#a86d34" stroke="#f0c96a" stroke-width="3"/><rect x="27" y="22" width="10" height="12" rx="2" fill="#f0c96a"/></svg>`)}`;

const RARITY_STYLES = {
  common: { col: "#d2d6dc", glow: "rgba(210, 214, 220, 0.45)", labelKey: "Common", label: "Common" },
  uncommon: { col: "#5de07c", glow: "rgba(93, 224, 124, 0.52)", labelKey: "Uncommon", label: "Uncommon" },
  rare: { col: "#4eb8ff", glow: "rgba(78, 184, 255, 0.58)", labelKey: "Rare", label: "Rare" },
  veryRare: { col: "#c474ff", glow: "rgba(196, 116, 255, 0.62)", labelKey: "VeryRare", label: "Epic" },
  legendary: { col: "#ffba42", glow: "rgba(255, 186, 66, 0.72)", labelKey: "Legendary", label: "Legendary" }
};

const EASINGS = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inExpo: (t) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10)),
  outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t) => {
    if (t <= 0 || t >= 1) return t <= 0 ? 0 : 1;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
  pulse: (t) => Math.sin(Math.PI * Math.max(0, Math.min(1, t)))
};

/**
 * (20261216) Impact frames: for a few hundredths of a second the whole picture is redrawn as ink — black on white, or its
 * negative — at the moment a blow lands, then the scene is itself again. A step's `impact` is a list of frames played one
 * after another from the step's start: { ms, look } with look one of these, or none for a beat of the scene as it is.
 * Kept short and few on purpose (a preset uses at most two inked frames within a quarter second): a flicker, not a strobe.
 * (20261216 f) The look is a filter on the view's own canvases (a class on the view's root, styles/director.css), as the
 * view's colour looks are: the first way, a backdrop-filter layer over the view, drew nothing in a running game.
 */
export const IMPACT_LOOKS = {
  ink: "grayscale(1) contrast(3.4) brightness(1.2)",
  negative: "invert(1) grayscale(1) contrast(2.8)",
  mono: "grayscale(1) contrast(1.5)"
};
/** A step's impact frames as timed spans: [{ t0, t1, look }] (frames with no look leave a gap). */
export function impactSpans(list, start = 0) {
  const out = [];
  let at = Math.max(0, Number(start) || 0);
  for (const f of Array.isArray(list) ? list.slice(0, 8) : []) {
    const ms = clampNum(Number(f?.ms) || 0, 0, 400);
    const look = Object.hasOwn(IMPACT_LOOKS, f?.look) ? f.look : null;
    if (ms > 0 && look) out.push({ t0: at, t1: at + ms, look });
    at += ms;
  }
  return out;
}
function clampNum(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

const CAM_KEYS = ["x", "y", "z", "zoom", "yaw", "pitch"];
const TOKEN_KEYS = ["lift", "alpha", "scale", "scaleX", "scaleY", "dx", "dz"];
const POST_KEYS = ["tilt", "focus", "vig"];

function easeOf(name) {
  return typeof name === "function" ? name : EASINGS[name] || EASINGS.inOutCubic;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpVec3(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** 将相对或绝对步骤编译为按时间索引的确定性轨道。 */
function compileTimeline(cue, initialCam, cols, rows, postDefaults) {
  const steps = Array.isArray(cue?.steps) ? cue.steps : [];
  let cursor = 0;
  let lastCam = { ...initialCam };
  const lastPost = { ...postDefaults };
  const lastTokenState = new Map();

  const camTracks = [];
  const postTracks = [];
  const tokenTracks = [];
  const shakes = [];
  const flashes = [];
  const radials = [];
  const impacts = [];
  const events = [];
  let maxEnd = 0;

  for (const step of steps) {
    if (!step) continue;
    const start = Number.isFinite(step.at) ? Math.max(0, step.at) : cursor + Math.max(0, Number(step.delay) || 0);
    const dur = Math.max(0, Number(step.dur) || 0);
    const end = start + dur;
    if (!Number.isFinite(step.at) && step.advance !== false) cursor = end;
    maxEnd = Math.max(maxEnd, end);

    if (step.camera) {
      const from = { ...lastCam };
      const to = { ...lastCam };
      for (const k of CAM_KEYS) {
        if (Number.isFinite(step.camera[k])) to[k] = step.camera[k];
      }
      if (Number.isFinite(step.camera.yawDelta)) to.yaw = from.yaw + step.camera.yawDelta;
      to.x = clamp(to.x, 0, Math.max(1, cols));
      to.z = clamp(to.z, 0, Math.max(1, rows));
      to.zoom = clamp(to.zoom, 2, Math.max(cols, rows) * 1.4 + 8);
      to.pitch = clamp(to.pitch, 14, 89.5);
      camTracks.push({ t0: start, t1: end, from, to, ease: easeOf(step.camera.ease || step.ease) });
      lastCam = { ...to };
    }

    if (step.post) {
      const from = { ...lastPost };
      const to = { ...lastPost };
      for (const k of POST_KEYS) {
        if (Number.isFinite(step.post[k])) to[k] = step.post[k];
      }
      postTracks.push({ t0: start, t1: end, from, to, ease: easeOf(step.post.ease || step.ease) });
      Object.assign(lastPost, to);
    }

    if (Array.isArray(step.tokens)) {
      for (const ts of step.tokens) {
        const id = ts?.tokenId ? String(ts.tokenId) : null;
        if (!id) continue;
        const cur = lastTokenState.get(id) || {
          lift: 0, alpha: 1, scale: 1, scaleX: 1, scaleY: 1, dx: 0, dz: 0, tint: [1, 1, 1],
          sensed: undefined, fallen: undefined, fallWay: undefined, flip: false
        };
        const from = { ...cur, ...(ts.from || {}) };
        if (ts.from?.tint) from.tint = [...ts.from.tint];
        const to = { ...cur };
        for (const k of TOKEN_KEYS) {
          if (Number.isFinite(ts[k])) to[k] = ts[k];
        }
        to.tint = Array.isArray(ts.tint) ? [...ts.tint] : [...cur.tint];
        if ("sensed" in ts) to.sensed = ts.sensed;
        if ("fallen" in ts) to.fallen = ts.fallen;
        if ("fallWay" in ts) to.fallWay = ts.fallWay;
        if ("flip" in ts) to.flip = !!ts.flip;

        const oscX = ts.oscX || null;
        tokenTracks.push({ id, t0: start, t1: end, from, to, oscX, ease: easeOf(ts.ease || step.ease) });
        lastTokenState.set(id, to);
      }
    }

    if (step.shake) {
      const sDur = Math.max(60, Number(step.shake.dur) || dur || 450);
      maxEnd = Math.max(maxEnd, start + sDur);
      shakes.push({
        t0: start,
        t1: start + sDur,
        intensity: Number(step.shake.intensity) || 0.2,
        freq: Number(step.shake.freq) || 34,
        decay: Number(step.shake.decay) || 4.5
      });
    }

    if (step.flash) {
      const fDur = Math.max(60, Number(step.flash.dur) || dur || 320);
      maxEnd = Math.max(maxEnd, start + fDur);
      flashes.push({
        t0: start,
        t1: start + fDur,
        color: step.flash.color || "#ffffff",
        opacity: clamp(Number(step.flash.opacity) || 0.7, 0, 1)
      });
    }

    if (step.impact) {
      for (const span of impactSpans(step.impact, start)) {
        impacts.push(span);
        maxEnd = Math.max(maxEnd, span.t1);
      }
    }

    if (step.radial) {
      const rDur = Math.max(80, Number(step.radial.dur) || dur || 600);
      maxEnd = Math.max(maxEnd, start + rDur);
      radials.push({
        t0: start,
        t1: start + rDur,
        opacity: clamp(Number(step.radial.opacity) || 0.55, 0, 1)
      });
    }

    const hasEvents = step.banner || step.caption || step.ping || step.floatText
      || step.sound || step.fx || step.weather !== undefined || step.bubbles || step.loot;
    if (hasEvents) {
      events.push({ at: start, fired: false, step });
    }
  }

  return {
    totalMs: Math.max(Number(cue?.totalMs) || 0, maxEnd),
    camTracks,
    postTracks,
    tokenTracks,
    shakes,
    flashes,
    radials,
    impacts,
    events
  };
}

function evalSegment(tracks, tMs, baseVal, keys) {
  const out = { ...baseVal };
  for (const tr of tracks) {
    if (tMs < tr.t0) continue;
    const raw = tr.t1 <= tr.t0 ? 1 : clamp((tMs - tr.t0) / (tr.t1 - tr.t0), 0, 1);
    const u = tr.ease(raw);
    for (const k of keys) out[k] = lerp(tr.from[k], tr.to[k], u);
  }
  return out;
}

function computeReactionOverride(r, u) {
  const pulse = Math.sin(Math.PI * u);
  switch (r.kind) {
    case "hop":
      return { lift: 0.45 * pulse, scaleX: 1 + 0.1 * (1 - pulse) * (u < 0.25 ? 1 : 0), scaleY: 1 + 0.12 * pulse };
    case "rage":
      return { dx: Math.sin(u * Math.PI * 10) * 0.14 * (1 - u), tint: [lerp(1, 2.1, pulse), lerp(1, 0.72, pulse), lerp(1, 0.72, pulse)] };
    case "gloom":
      return { lift: -0.15 * pulse, tint: [lerp(1, 0.48, pulse), lerp(1, 0.52, pulse), lerp(1, 0.68, pulse)] };
    case "sparkle":
      return { lift: 0.34 * pulse, tint: [lerp(1, 1.9, pulse), lerp(1, 1.75, pulse), lerp(1, 1.15, pulse)] };
    case "shiver":
      return { dx: Math.sin(u * Math.PI * 14) * 0.16 * (1 - u), lift: 0.26 * pulse };
    case "tilt":
      return { dx: Math.sin(u * Math.PI * 3) * 0.08 * (1 - u) };
    default:
      return null;
  }
}

function anchorScreenPoint(R, tokenId) {
  const top = R.standeeTop?.(tokenId);
  if (top) {
    const p = R.project?.(top);
    if (p) return p;
  }
  const tok = R.tokens?.find((t) => String(t.id) === String(tokenId));
  if (tok) {
    const g = R.groundAt?.(tok.x, tok.z, tok.w || 1) ?? 0;
    const p = R.project?.([tok.x, g + 1.8, tok.z]);
    if (p) return p;
  }
  return null;
}

/** 创建挂载在单个 DioramaView 上的导演状态机。 */
function createDirectorState(view) {
  const stage = document.createElement("div");
  stage.className = "rd-stage";

  const shield = document.createElement("div");
  shield.className = "rd-shield";
  for (const ev of ["pointerdown", "pointermove", "pointerup", "wheel", "contextmenu", "dblclick"]) {
    shield.addEventListener(ev, (e) => {
      if (!state.active?.lockInput) return;
      e.preventDefault();
      e.stopPropagation();
    }, { passive: false });
  }

  const lbTop = document.createElement("div");
  lbTop.className = "rd-letterbox top";
  const lbBot = document.createElement("div");
  lbBot.className = "rd-letterbox bot";

  const flashEl = document.createElement("div");
  flashEl.className = "rd-flash";
  const radialEl = document.createElement("div");
  radialEl.className = "rd-radial";

  const bubblesLayer = document.createElement("div");
  bubblesLayer.className = "rd-bubbles";

  const bannerEl = document.createElement("div");
  bannerEl.className = "rd-banner";
  const bannerSub = document.createElement("div");
  bannerSub.className = "rd-banner-sub";
  const bannerTitle = document.createElement("div");
  bannerTitle.className = "rd-banner-title";
  bannerEl.append(bannerSub, bannerTitle);

  const captionEl = document.createElement("div");
  captionEl.className = "rd-caption";

  stage.append(lbTop, lbBot, flashEl, radialEl, bubblesLayer, bannerEl, captionEl, shield);
  view.root.appendChild(stage);

  // 拦截 view.weather.set，保证演出临时天气/滤镜不会被 30 帧一次的宿主轮询覆盖
  const weatherObj = view.weather;
  const origWeatherSet = weatherObj?.set ? weatherObj.set.bind(weatherObj) : null;
  if (weatherObj && origWeatherSet) {
    weatherObj.set = (list) => {
      state.lastHostWeather = list;
      if (state.weatherOverride !== null) return;
      return origWeatherSet(list);
    };
  }

  let bannerTimer = null;
  let captionTimer = null;
  // (20261216) impact frames: the view's canvases drawn as ink for a moment (a class on the view's root)
  let impactNow = null;
  const setImpact = (look) => {
    if (look === impactNow) return;
    if (impactNow) view.root.classList.remove(`rd-impact-${impactNow}`);
    impactNow = look || null;
    if (impactNow) view.root.classList.add(`rd-impact-${impactNow}`);
  };

  const state = {
    view,
    renderer: view.renderer,
    active: null,
    postOverride: null,
    currentAimY: null,
    focusTargetId: null,
    weatherOverride: null,
    lastHostWeather: null,
    tokenOverrides: new Map(),
    bubbles: [],
    loots: [],
    reactions: [],
    onChange: null,

    isActive() {
      return !!this.active;
    },

    hasOngoingFx() {
      return !!(this.active || this.bubbles.length || this.loots.length || this.reactions.length);
    },

    hasTokenOverrides() {
      return this.tokenOverrides.size > 0;
    },

    setWeatherOverride(list) {
      if (!origWeatherSet) return;
      if (!list) {
        this.weatherOverride = null;
        const restore = view.cfg?.weatherProvider?.() ?? this.lastHostWeather ?? [];
        origWeatherSet(restore);
      } else {
        this.weatherOverride = list;
        origWeatherSet(list);
      }
    },

    spawnBubble(spec) {
      const tokenId = spec?.tokenId ? String(spec.tokenId) : null;
      if (!tokenId) return false;

      // 同一角色连续触发时移除旧气泡避免堆叠遮挡
      for (let i = this.bubbles.length - 1; i >= 0; i--) {
        if (this.bubbles[i].tokenId === tokenId) {
          this.bubbles[i].el.remove();
          this.bubbles.splice(i, 1);
        }
      }

      const wrap = document.createElement("div");
      wrap.className = "rd-bubble";

      if (spec.imageSrc) {
        const card = document.createElement("div");
        card.className = "rd-bubble-meme";
        if (spec.accent) card.style.setProperty("--rd-bub-accent", spec.accent);
        const img = document.createElement("img");
        img.src = spec.imageSrc;
        img.alt = spec.text || "emote";
        img.onerror = () => { img.src = FALLBACK_CHEST_SVG; };
        card.appendChild(img);
        if (spec.text) {
          const cap = document.createElement("span");
          cap.textContent = spec.text;
          card.appendChild(cap);
        }
        wrap.appendChild(card);
      } else {
        const inner = document.createElement("div");
        inner.className = "rd-bubble-inner";
        if (spec.bg) inner.style.setProperty("--rd-bub-bg", spec.bg);
        if (spec.accent) inner.style.setProperty("--rd-bub-accent", spec.accent);
        if (spec.fg) inner.style.setProperty("--rd-bub-fg", spec.fg);
        if (spec.emoji) {
          const em = document.createElement("span");
          em.className = "rd-bubble-emoji";
          em.textContent = spec.emoji;
          inner.appendChild(em);
        }
        if (spec.text) {
          const tx = document.createElement("span");
          tx.className = "rd-bubble-text";
          tx.textContent = spec.text;
          inner.appendChild(tx);
        }
        wrap.appendChild(inner);
      }

      bubblesLayer.appendChild(wrap);
      const now = performance.now();
      this.bubbles.push({
        tokenId,
        el: wrap,
        t0: now,
        dur: clamp(Number(spec.dur) || 2400, 500, 6000),
        floatY: Number(spec.floatY) || 0,
        jitter: !!spec.jitter,
        scale: clamp(Number(spec.scale) || 1, 0.5, 1.8)
      });

      if (spec.motion) {
        const targets = Array.isArray(spec.reactionTokenIds) && spec.reactionTokenIds.length
          ? [...new Set(spec.reactionTokenIds.map(String))]
          : [tokenId];
        const motionDur = Math.max(260, Number(spec.motionDur) || 480);
        for (const rid of targets) {
          this.reactions.push({ tokenId: rid, kind: spec.motion, t0: now, dur: motionDur });
        }
      }
      view._wakeAt = now;
      return true;
    },

    spawnLoot(spec) {
      const tokenId = spec?.tokenId ? String(spec.tokenId) : null;
      const rarity = RARITY_STYLES[spec?.rarity] || RARITY_STYLES.legendary;

      const wrap = document.createElement("div");
      wrap.className = "rd-loot";
      wrap.style.setProperty("--rd-rarity-col", rarity.col);
      wrap.style.setProperty("--rd-rarity-glow", rarity.glow);

      const box = document.createElement("div");
      box.className = "rd-loot-stage";
      const rays = document.createElement("div");
      rays.className = "rd-loot-rays";
      const halo = document.createElement("div");
      halo.className = "rd-loot-halo";
      const frame = document.createElement("div");
      frame.className = "rd-loot-frame";
      const img = document.createElement("img");
      img.src = spec?.img || FALLBACK_CHEST_SVG;
      img.alt = spec?.name || "Item";
      img.onerror = () => { img.src = FALLBACK_CHEST_SVG; };
      frame.appendChild(img);
      box.append(rays, halo, frame);

      const tag = document.createElement("div");
      tag.className = "rd-loot-tag";
      tag.textContent = spec?.tag || tr("RutzDirector.Loot.Tag", "{rarity} item obtained", { rarity: tr(`RutzDirector.Rarity.${rarity.labelKey}`, rarity.label) });

      const nameEl = document.createElement("div");
      nameEl.className = "rd-loot-name";
      nameEl.textContent = spec?.name || tr("RutzDirector.Loot.Mystery", "Mysterious relic");

      wrap.append(box, tag, nameEl);
      if (spec?.subtitle) {
        const subEl = document.createElement("div");
        subEl.className = "rd-loot-sub";
        subEl.textContent = spec.subtitle;
        wrap.appendChild(subEl);
      }

      bubblesLayer.appendChild(wrap);
      const now = performance.now();
      this.loots.push({
        tokenId,
        el: wrap,
        t0: now,
        dur: Math.max(900, Number(spec?.dur) || 3200)
      });
      view._wakeAt = now;
      return true;
    },

    clearBubblesAndLoots() {
      for (const b of this.bubbles) b.el.remove();
      for (const l of this.loots) l.el.remove();
      this.bubbles.length = 0;
      this.loots.length = 0;
      this.reactions.length = 0;
    },

    showBanner(spec) {
      clearTimeout(bannerTimer);
      bannerEl.style.setProperty("--rd-accent", spec.accent || "#f0d38a");
      bannerSub.textContent = spec.subtitle || "";
      bannerSub.hidden = !spec.subtitle;
      bannerTitle.textContent = spec.title || "";
      bannerEl.classList.add("show");
      const dur = Math.max(400, Number(spec.dur) || 2200);
      bannerTimer = setTimeout(() => bannerEl.classList.remove("show"), dur);
    },

    showCaption(spec) {
      clearTimeout(captionTimer);
      captionEl.textContent = spec.text || "";
      captionEl.classList.add("show");
      const dur = Math.max(400, Number(spec.dur) || 2400);
      captionTimer = setTimeout(() => captionEl.classList.remove("show"), dur);
    },

    clearDom() {
      clearTimeout(bannerTimer);
      clearTimeout(captionTimer);
      lbTop.style.height = "0px";
      lbBot.style.height = "0px";
      stage.style.setProperty("--rd-lb", "0px");
      flashEl.style.opacity = "0";
      radialEl.style.opacity = "0";
      setImpact(null);
      bannerEl.classList.remove("show");
      captionEl.classList.remove("show");
      shield.classList.remove("active");
      view.root.classList.remove("rd-root-hidden-ui");
    },

    play(cue, hooks = {}) {
      this.stop({ restoreInstant: false, silent: true, keepBubbles: false });

      const R = this.renderer;
      R._intro = null;
      R._rise = 1;

      const savedCam = { ...R.cam, y: (R.maxH || 0) * 0.35 };
      const savedTarget = { ...R.camTarget };
      const savedFollow = view.follow;
      const postDefaults = {
        tilt: R.opts.tiltShift ?? 0.6,
        focus: 0.5,
        vig: 0.55
      };

      const timeline = compileTimeline(cue, savedCam, R.cols || 20, R.rows || 20, postDefaults);
      if (cue?.restoreCamera && timeline.camTracks.length) {
        const lastPose = timeline.camTracks[timeline.camTracks.length - 1].to;
        const restoreMs = Math.max(150, Number(cue.restoreMs) || 650);
        const start = timeline.totalMs;
        const yawDiff = ((((savedCam.yaw - lastPose.yaw) % 360) + 540) % 360) - 180;
        timeline.camTracks.push({
          t0: start,
          t1: start + restoreMs,
          from: { ...lastPose },
          to: { ...savedCam, yaw: lastPose.yaw + yawDiff },
          ease: EASINGS.inOutCubic
        });
        timeline.postTracks.push({
          t0: start,
          t1: start + restoreMs,
          from: timeline.postTracks.length ? { ...timeline.postTracks[timeline.postTracks.length - 1].to } : { ...postDefaults },
          to: { ...postDefaults },
          ease: EASINGS.inOutCubic
        });
        timeline.totalMs = start + restoreMs;
      }

      this.active = {
        cue,
        timeline,
        hooks,
        savedCam,
        savedTarget,
        savedFollow,
        postDefaults,
        startAt: performance.now(),
        lockCamera: cue?.lockCamera !== false,
        lockInput: cue?.lockInput !== false,
        currentCam: { ...savedCam },
        currentShake: { x: 0, z: 0 }
      };
      this.currentAimY = null;
      this.focusTargetId = cue?.focusTargetId ? String(cue.focusTargetId) : null;
      this._trackedFocusY = undefined;

      if (this.active.lockInput) shield.classList.add("active");
      if (cue?.hideUi !== false) view.root.classList.add("rd-root-hidden-ui");
      const lbPct = clamp(Number(cue?.letterbox) || 0, 0, 0.16);
      const px = lbPct > 0 ? `${Math.round(lbPct * 100)}vh` : "0px";
      lbTop.style.height = px;
      lbBot.style.height = px;
      stage.style.setProperty("--rd-lb", px);

      view._wakeAt = performance.now();
      this.onChange?.(this.active);
      return true;
    },

    stop({ restoreCamera = false, restoreInstant = false, silent = false, keepBubbles = false } = {}) {
      const prev = this.active;
      if (!keepBubbles) this.clearBubblesAndLoots();
      this.setWeatherOverride(null);

      if (!prev) {
        this.clearDom();
        return false;
      }

      this.active = null;
      this.postOverride = null;
      this.currentAimY = null;
      this.focusTargetId = null;
      this._trackedFocusY = undefined;
      this.tokenOverrides.clear();
      this.clearDom();

      view.follow = prev.savedFollow;
      view._userPanned = performance.now();
      this.renderer.version++;

      if (restoreCamera) {
        const cleanSaved = { x: prev.savedCam.x, z: prev.savedCam.z, zoom: prev.savedCam.zoom, yaw: prev.savedCam.yaw, pitch: prev.savedCam.pitch };
        Object.assign(this.renderer.camTarget, cleanSaved);
        if (restoreInstant) Object.assign(this.renderer.cam, cleanSaved);
      } else if (prev.lockCamera) {
        const restPose = {
          x: prev.currentCam.x,
          z: prev.currentCam.z,
          zoom: clamp(prev.currentCam.zoom, 2, Math.max(this.renderer.cols || 20, this.renderer.rows || 20) * 0.8 + 4),
          yaw: prev.currentCam.yaw,
          pitch: prev.currentCam.pitch
        };
        Object.assign(this.renderer.cam, restPose);
        Object.assign(this.renderer.camTarget, restPose);
      }

      if (!silent) {
        prev.hooks?.onStop?.(prev.cue);
        this.onChange?.(null);
      }
      return true;
    },

    _updateFloatingOverlays(now) {
      const R = this.renderer;

      for (let i = this.bubbles.length - 1; i >= 0; i--) {
        const b = this.bubbles[i];
        const ageMs = now - b.t0;
        if (ageMs >= b.dur) {
          b.el.remove();
          this.bubbles.splice(i, 1);
          continue;
        }
        const p = anchorScreenPoint(R, b.tokenId);
        if (!p) { b.el.hidden = true; continue; }
        b.el.hidden = false;

        const u = ageMs / b.dur;
        const pop = ageMs < 220 ? EASINGS.outBack(ageMs / 220) : 1;
        const fade = u > 0.82 ? 1 - (u - 0.82) / 0.18 : 1;
        const jx = b.jitter && ageMs < 900 ? Math.sin(ageMs * 0.06) * 4 * (1 - ageMs / 900) : 0;
        const bob = Math.sin(ageMs * 0.006) * 2.5 - b.floatY * u;

        b.el.style.opacity = clamp(fade, 0, 1).toFixed(3);
        b.el.style.transform = `translate(${Math.round(p.x + jx)}px, ${Math.round(p.y - 14 + bob)}px) translate(-50%, -100%) scale(${(pop * b.scale).toFixed(3)})`;
      }

      for (let i = this.loots.length - 1; i >= 0; i--) {
        const l = this.loots[i];
        const ageMs = now - l.t0;
        if (ageMs >= l.dur) {
          l.el.remove();
          this.loots.splice(i, 1);
          continue;
        }
        const p = l.tokenId ? anchorScreenPoint(R, l.tokenId) : { x: (R.canvas?.clientWidth || 800) / 2, y: (R.canvas?.clientHeight || 600) * 0.45 };
        if (!p) { l.el.hidden = true; continue; }
        l.el.hidden = false;

        const u = ageMs / l.dur;
        const pop = ageMs < 380 ? EASINGS.outBack(ageMs / 380) : 1;
        const fade = u > 0.85 ? 1 - (u - 0.85) / 0.15 : 1;
        const rise = ageMs < 380 ? lerp(18, -14, EASINGS.outCubic(ageMs / 380)) : -14 + Math.sin(ageMs * 0.005) * 4;

        l.el.style.opacity = clamp(fade, 0, 1).toFixed(3);
        l.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y + rise)}px) translate(-50%, -100%) scale(${pop.toFixed(3)})`;
      }
    },

    tick(now) {
      this._updateFloatingOverlays(now);

      // 计算并发轻动作反应，支持不播主过场时单独冒泡蹦跳
      const reactionMap = new Map();
      for (let i = this.reactions.length - 1; i >= 0; i--) {
        const r = this.reactions[i];
        const age = now - r.t0;
        if (age >= r.dur) { this.reactions.splice(i, 1); continue; }
        const ov = computeReactionOverride(r, clamp(age / r.dur, 0, 1));
        if (ov) reactionMap.set(r.tokenId, ov);
      }

      const A = this.active;
      if (!A) {
        this.tokenOverrides = reactionMap;
        if (this.hasOngoingFx()) view._wakeAt = now;
        return;
      }

      const tMs = now - A.startAt;
      const TL = A.timeline;

      view._wakeAt = now;
      if (A.lockCamera) {
        view.follow = false;
        view._userPanned = now;
      }

      // 1. 一次性事件
      for (const ev of TL.events) {
        if (!ev.fired && tMs >= ev.at) {
          ev.fired = true;
          this._triggerEvent(ev.step);
        }
      }

      // 2. 相机基线插值
      if (A.lockCamera) {
        A.currentCam = TL.camTracks.length
          ? evalSegment(TL.camTracks, tMs, A.savedCam, CAM_KEYS)
          : { ...A.savedCam };
      }

      // 3. 相机震动
      let sx = 0;
      let sz = 0;
      for (const sh of TL.shakes) {
        if (tMs < sh.t0 || tMs > sh.t1) continue;
        const sec = (tMs - sh.t0) / 1000;
        const env = Math.exp(-sh.decay * sec) * (1 - clamp((tMs - sh.t0) / (sh.t1 - sh.t0), 0, 1));
        const a = Math.sin(sec * sh.freq * Math.PI * 2) * sh.intensity * env;
        const b = Math.cos(sec * sh.freq * 1.37 * Math.PI * 2) * sh.intensity * env * 0.7;
        const yaw = (A.currentCam.yaw * Math.PI) / 180;
        sx += Math.cos(yaw) * a - Math.sin(yaw) * b;
        sz += -Math.sin(yaw) * a - Math.cos(yaw) * b;
      }
      A.currentShake = { x: sx, z: sz };

      // 4. 后处理参数覆写（仅在接管镜头时生效，自由视角不干扰玩家自己的景深/暗角）
      if (A.lockCamera) {
        const pVal = TL.postTracks.length
          ? evalSegment(TL.postTracks, tMs, A.postDefaults, POST_KEYS)
          : { ...A.postDefaults };
        if (this.focusTargetId && Number.isFinite(this._trackedFocusY)) {
          pVal.focus = this._trackedFocusY;
        }
        this.postOverride = pVal;
      } else {
        this.postOverride = null;
      }

      // 5. 立牌逐帧视觉覆写（主轨 + 并发轻动作）
      this.tokenOverrides.clear();
      for (const tr of TL.tokenTracks) {
        if (tMs < tr.t0) continue;
        const raw = tr.t1 <= tr.t0 ? 1 : clamp((tMs - tr.t0) / (tr.t1 - tr.t0), 0, 1);
        const u = tr.ease(raw);
        const ov = this.tokenOverrides.get(tr.id) || {};
        for (const k of TOKEN_KEYS) ov[k] = lerp(tr.from[k], tr.to[k], u);
        ov.tint = lerpVec3(tr.from.tint, tr.to.tint, u);
        if ("sensed" in tr.to) ov.sensed = tr.to.sensed;
        if ("fallen" in tr.to) ov.fallen = tr.to.fallen;
        if ("fallWay" in tr.to) ov.fallWay = tr.to.fallWay;
        if ("flip" in tr.to) ov.flip = tr.to.flip;
        if (tr.oscX && raw < 1) {
          const sec = (tMs - tr.t0) / 1000;
          ov.dx = (ov.dx || 0) + Math.sin(sec * tr.oscX.freq * Math.PI * 2) * tr.oscX.amp * (1 - raw);
        }
        this.tokenOverrides.set(tr.id, ov);
      }
      for (const [id, rOv] of reactionMap) {
        if (!this.tokenOverrides.has(id)) this.tokenOverrides.set(id, rOv);
      }

      // 6. 闪屏与速度线
      let maxFlashOp = 0;
      let flashCol = "#ffffff";
      for (const fl of TL.flashes) {
        if (tMs < fl.t0 || tMs > fl.t1) continue;
        const raw = (tMs - fl.t0) / (fl.t1 - fl.t0);
        const op = fl.opacity * (raw < 0.15 ? raw / 0.15 : Math.pow(1 - (raw - 0.15) / 0.85, 1.8));
        if (op > maxFlashOp) {
          maxFlashOp = op;
          flashCol = fl.color;
        }
      }
      flashEl.style.background = flashCol;
      flashEl.style.opacity = maxFlashOp > 0.005 ? maxFlashOp.toFixed(3) : "0";

      let maxRadialOp = 0;
      for (const rd of TL.radials) {
        if (tMs < rd.t0 || tMs > rd.t1) continue;
        const raw = (tMs - rd.t0) / (rd.t1 - rd.t0);
        const op = rd.opacity * Math.sin(Math.PI * raw);
        if (op > maxRadialOp) maxRadialOp = op;
      }
      radialEl.style.opacity = maxRadialOp > 0.005 ? maxRadialOp.toFixed(3) : "0";

      // 6b. impact frames (20261216): the frame of this moment, or none
      let impactLook = null;
      for (const im of TL.impacts || []) {
        if (tMs >= im.t0 && tMs < im.t1) { impactLook = im.look; break; }
      }
      setImpact(impactLook);

      // 7. 完成收尾（保留未到期的气泡/圣物，让其自然淡出）
      if (tMs >= TL.totalMs) {
        const finishedHooks = A.hooks;
        const finishedCue = A.cue;
        this.stop({ restoreCamera: false, silent: true, keepBubbles: true });
        finishedHooks?.onComplete?.(finishedCue);
        this.onChange?.(null);
      }
    },

    _triggerEvent(step) {
      const R = this.renderer;
      if (step.banner) this.showBanner(step.banner);
      if (step.caption) this.showCaption(step.caption);
      if ("weather" in step) this.setWeatherOverride(step.weather);

      if (Array.isArray(step.bubbles)) {
        for (const b of step.bubbles) this.spawnBubble(b);
      }
      if (step.loot) this.spawnLoot(step.loot);

      if (step.ping?.tokenId) {
        const tok = R.tokens?.find((t) => String(t.id) === String(step.ping.tokenId));
        if (tok) R.addPing?.(tok.x, tok.z, step.ping.color || [1, 0.82, 0.35]);
      }

      if (step.floatText?.tokenId && step.floatText?.text) {
        view.floatText?.(step.floatText.tokenId, step.floatText.text, step.floatText.color || "#ffd56a");
      }

      if (step.sound) {
        try {
          foundry.audio.AudioHelper.play({ src: step.sound, volume: step.soundVolume ?? 0.8, loop: false }, false);
        } catch (err) {
          console.warn("rutz-director | sound failed to play", err);
        }
      }

      if (step.fx && game.modules.get("sequencer")?.active && globalThis.Sequence) {
        try {
          const seq = new globalThis.Sequence().effect().file(step.fx.file || step.fx);
          const tok = step.fx.tokenId ? canvas?.tokens?.get(step.fx.tokenId) : null;
          if (tok) seq.atLocation(tok);
          if (step.fx.scale) seq.scale(step.fx.scale);
          seq.play();
        } catch (err) {
          console.warn("rutz-director | Sequencer effect failed", err);
        }
      }
    },

    applyCameraToRenderer() {
      const A = this.active;
      if (!A || !A.lockCamera) return;
      const R = this.renderer;
      const cols = Math.max(1, R.cols || 20);
      const rows = Math.max(1, R.rows || 20);
      const cx = clamp(A.currentCam.x + A.currentShake.x, 0, cols);
      const cz = clamp(A.currentCam.z + A.currentShake.z, 0, rows);
      const pose = {
        x: cx,
        z: cz,
        zoom: clamp(A.currentCam.zoom, 2, Math.max(cols, rows) * 1.4 + 8),
        yaw: A.currentCam.yaw,
        pitch: clamp(A.currentCam.pitch, 14, 89.5)
      };
      this.currentAimY = Number.isFinite(A.currentCam.y) ? A.currentCam.y : null;
      Object.assign(R.cam, pose);
      Object.assign(R.camTarget, pose);
    }
  };

  viewStates.set(view, state);
  rendererStates.set(view.renderer, state);
  return state;
}

export function getDirectorState(view) {
  return view ? viewStates.get(view) ?? null : null;
}

export function registerDirectorHooks({ shouldShowButton, onViewCreated } = {}) {
  if (!DioramaRenderer?.prototype?.render || !DioramaView?.prototype?._buildUi) return false;

  const vp = DioramaView.prototype;
  const rp = DioramaRenderer.prototype;
  const origBuildUi = vp._buildUi;
  const origLoop = vp._loop;
  const origDestroy = vp.destroy;
  const origSetTokens = rp.setTokens;
  const origStandeeLayout = rp._standeeLayout;
  const origCamera = rp._camera;
  const origCameraMoving = rp.cameraMoving;
  const origNeedsFrame = rp.needsFrame;
  const origRender = rp.render;

  vp._buildUi = function (...args) {
    const res = origBuildUi.apply(this, args);
    const state = createDirectorState(this);
    if (this.body) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rdio-ibtn rd-panel-toggle";
      btn.innerHTML = CLAPPER_SVG;
      const title = game.i18n?.localize?.("RutzDirector.Control.Open") || "Director";
      btn.setAttribute(this.tipAttr || "title", title);
      btn.hidden = shouldShowButton ? !shouldShowButton() : !game.user.isGM;
      btn.addEventListener("click", () => onViewCreated?.(state, { togglePanel: true }));
      this.body.appendChild(btn);
      this._rdPanelBtn = btn;
    }
    onViewCreated?.(state, { togglePanel: false });
    return res;
  };

  vp._loop = function (now, ...rest) {
    const state = viewStates.get(this);
    state?.tick(now ?? performance.now());
    return origLoop.call(this, now, ...rest);
  };

  vp.destroy = function (...args) {
    const state = viewStates.get(this);
    state?.stop({ restoreCamera: false, silent: true });
    return origDestroy.apply(this, args);
  };

  rp.setTokens = function (tokens, ...rest) {
    const state = rendererStates.get(this);
    if (!state?.hasTokenOverrides() || !Array.isArray(tokens)) {
      return origSetTokens.call(this, tokens, ...rest);
    }
    const next = tokens.map((t) => {
      const ov = state.tokenOverrides.get(String(t.id));
      if (!ov) return t;
      return {
        ...t,
        x: t.x + (ov.dx || 0),
        z: t.z + (ov.dz || 0),
        lift: (t.lift || 0) + (ov.lift || 0),
        alpha: clamp((t.alpha ?? 1) * (ov.alpha ?? 1), 0, 1),
        heightK: (t.heightK > 0 ? t.heightK : 1) * (ov.scale ?? 1),
        tint: ov.tint || t.tint,
        sensed: "sensed" in ov ? !!ov.sensed : t.sensed,
        fallen: ov.fallen !== undefined ? ov.fallen : t.fallen,
        fallWay: ov.fallWay !== undefined ? ov.fallWay : t.fallWay,
        flip: ov.flip ? !t.flip : t.flip
      };
    });
    return origSetTokens.call(this, next, ...rest);
  };

  rp._standeeLayout = function (cam, ...rest) {
    const out = origStandeeLayout.call(this, cam, ...rest);
    const state = rendererStates.get(this);
    if (!state?.hasOngoingFx() || !Array.isArray(out)) return out;

    for (const L of out) {
      const ov = state.tokenOverrides.get(String(L.t.id));
      if (!ov) continue;
      if (Number.isFinite(ov.scaleX) && ov.scaleX !== 1) L.w *= ov.scaleX;
      if (Number.isFinite(ov.scaleY) && ov.scaleY !== 1) {
        L.h *= ov.scaleY;
        L.hDraw = (L.hDraw ?? L.h) * ov.scaleY;
      }
    }

    if (state.focusTargetId) {
      const hit = out.find((L) => String(L.t.id) === state.focusTargetId);
      if (hit && cam?.vp && this.canvas?.clientHeight) {
        const mid = [hit.base[0], hit.base[1] + (hit.hDraw ?? hit.h) * 0.5, hit.base[2]];
        const prevCam = this._lastCam;
        this._lastCam = cam;
        const p = this.project(mid);
        this._lastCam = prevCam;
        if (p) {
          const focusY = clamp(1 - p.y / this.canvas.clientHeight, 0.12, 0.88);
          state._trackedFocusY = focusY;
          if (state.postOverride) state.postOverride.focus = focusY;
        }
      }
    }
    return out;
  };

  rp._camera = function (rtH, ...rest) {
    const state = rendererStates.get(this);
    if (!state?.isActive() || !state.active?.lockCamera || !Number.isFinite(state.currentAimY)) {
      return origCamera.call(this, rtH, ...rest);
    }
    const prevMaxH = this.maxH;
    this.maxH = state.currentAimY / 0.35;
    try {
      return origCamera.call(this, rtH, ...rest);
    } finally {
      this.maxH = prevMaxH;
    }
  };

  rp.cameraMoving = function (...args) {
    if (rendererStates.get(this)?.hasOngoingFx()) return true;
    return origCameraMoving.apply(this, args);
  };

  rp.needsFrame = function (...args) {
    if (rendererStates.get(this)?.hasOngoingFx()) return true;
    return origNeedsFrame.apply(this, args);
  };

  rp.render = function (dt, ...args) {
    const state = rendererStates.get(this);
    if (!state?.isActive()) return origRender.call(this, dt, ...args);

    state.applyCameraToRenderer();
    const post = state.postOverride;
    const u = this.pPost?.u;
    if (!post || !u) return origRender.call(this, dt, ...args);

    const gl = this.gl;
    const hasOwn = Object.hasOwn(gl, "uniform1f");
    const origUniform1f = gl.uniform1f;
    gl.uniform1f = (loc, val) => {
      if (loc === u.u_focus && Number.isFinite(post.focus)) val = post.focus;
      else if (loc === u.u_vig && Number.isFinite(post.vig)) val = post.vig;
      else if (loc === u.u_tilt && Number.isFinite(post.tilt) && !this.topDown) val = post.tilt;
      return origUniform1f.call(gl, loc, val);
    };
    try {
      return origRender.call(this, dt, ...args);
    } finally {
      if (hasOwn) gl.uniform1f = origUniform1f;
      else delete gl.uniform1f;
    }
  };

  return true;
}
