/**
 * Rutz — text size for a window: A− / A+ buttons (and Ctrl + wheel over the window) scale everything in it through a
 * CSS variable (--rutz-zoom, 1 = as styled), remembered per key in this browser. The same file ships in every Rutz
 * module that uses it; it names no module itself.
 *
 *   const z = textZoom(windowEl, "my-module.drawer", { into: headerEl, tips: { smaller: "…", bigger: "…" } });
 *   // CSS: .my-window { font-size: calc(13px * var(--rutz-zoom, 1)); }  (sizes in em follow)
 */
const STEPS = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];
const KEY = (key) => `rutz-zoom:${key}`;

function load(key) {
  try { const v = Number(localStorage.getItem(KEY(key))); return STEPS.includes(v) ? v : 1; } catch { return 1; }
}
function save(key, v) {
  try { localStorage.setItem(KEY(key), String(v)); } catch { /* not kept */ }
}

/** Puts the scale on el (and its buttons into `into`); returns { get, set, step(dir), destroy }. */
export function textZoom(el, key, { into = null, tips = {} } = {}) {
  let v = load(key);
  const apply = () => {
    el.style.setProperty("--rutz-zoom", String(v));
    if (minus) minus.disabled = v <= STEPS[0];
    if (plus) plus.disabled = v >= STEPS[STEPS.length - 1];
  };
  const set = (n) => { v = STEPS.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a), STEPS[0]); save(key, v); apply(); };
  const step = (dir) => { const i = STEPS.indexOf(v); set(STEPS[Math.max(0, Math.min(STEPS.length - 1, (i < 0 ? 2 : i) + dir))]); };
  let minus = null, plus = null;
  if (into) {
    const box = document.createElement("span");
    box.className = "rutz-zoom";
    box.innerHTML = `<button type="button" data-z="-1"><span>A</span>−</button><button type="button" data-z="1"><span>A</span>+</button>`;
    [minus, plus] = box.querySelectorAll("button");
    if (tips.smaller) { minus.dataset.tooltip = tips.smaller; minus.setAttribute("aria-label", tips.smaller); }
    if (tips.bigger) { plus.dataset.tooltip = tips.bigger; plus.setAttribute("aria-label", tips.bigger); }
    box.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b) step(Number(b.dataset.z)); });
    into.appendChild(box);
  }
  const wheel = (ev) => { if (!ev.ctrlKey) return; ev.preventDefault(); step(ev.deltaY < 0 ? 1 : -1); };
  el.addEventListener("wheel", wheel, { passive: false });
  apply();
  return { get: () => v, set, step, destroy: () => el.removeEventListener("wheel", wheel) };
}
