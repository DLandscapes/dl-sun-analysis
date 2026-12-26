// DL Sun Analysis - a plain web map to choose a place on: drag moves it, the wheel zooms, a frame is drawn with the pointer.
// Map pictures and names: OpenStreetMap (tile.openstreetmap.org, nominatim.openstreetmap.org), asked for only while the map is open.

import { mercator, unmercator } from "./sources.js";

const TILE = 256, MOST = 3000, LEAST = 60;                                  // metres: the frame's longest and shortest side
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** box: the element the map fills; tell(frame or null, text) hears of the frame { lat, lon, width, height } and what to say about it;
 *  picked(lat, lon) hears of a click while picking a space. */
export function createMap(box, tell, picked) {
  const tiles = document.createElement("div"), mark = document.createElement("div"), shown = new Map(), line = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  mark.className = "frame"; mark.hidden = true; line.classList.add("space"); box.append(tiles, mark, line);
  let zoom = 4, middle = mercator(60, 14), frame = null, hold = null, drawing = false, picking = false, outline = [];
  const scale = () => TILE * 2 ** zoom, size = () => [box.clientWidth, box.clientHeight];
  const toMap = (e) => { const r = box.getBoundingClientRect(), [w, h] = size(); return [middle[0] + (e.clientX - r.left - w / 2) / scale(), middle[1] + (e.clientY - r.top - h / 2) / scale()]; };
  const metres = (v) => 40075016.7 * Math.cos((unmercator(0, v).lat * Math.PI) / 180);

  function show() {
    const [w, h] = size(), z = Math.round(zoom), n = 2 ** z, s = scale() / n, left = middle[0] * scale() - w / 2, top = middle[1] * scale() - h / 2, wanted = new Set();
    for (let x = Math.floor(left / s); x * s < left + w; x++) for (let y = Math.max(0, Math.floor(top / s)); y < n && y * s < top + h; y++) {
      const key = `${z}/${x}/${y}`; wanted.add(key);
      let t = shown.get(key);
      if (!t) { t = new Image(); t.draggable = false; t.alt = ""; t.src = `https://tile.openstreetmap.org/${z}/${((x % n) + n) % n}/${y}.png`; shown.set(key, t); tiles.append(t); }
      t.style.cssText = `left:${Math.round(x * s - left)}px;top:${Math.round(y * s - top)}px;width:${Math.ceil(s) + 1}px;height:${Math.ceil(s) + 1}px`;
    }
    for (const [key, t] of shown) if (!wanted.has(key)) { t.remove(); shown.delete(key); }
    mark.hidden = !frame;
    if (frame) mark.style.cssText = `left:${frame[0] * scale() - left}px;top:${frame[1] * scale() - top}px;width:${(frame[2] - frame[0]) * scale()}px;height:${(frame[3] - frame[1]) * scale()}px`;
    line.innerHTML = outline.map(({ points, closed }) => `<${closed ? "polygon" : "polyline"} points="${points.map(([u, v]) => `${u * scale() - left},${v * scale() - top}`).join(" ")}"/>`).join("");
  }
  function told() {
    if (!frame) return tell(null, "");
    const [a, b, c, d] = frame, v = (b + d) / 2, m = metres(v), width = (c - a) * m, height = (d - b) * m, p = unmercator((a + c) / 2, v), text = `${Math.round(width)} x ${Math.round(height)} m`;
    const bad = Math.max(width, height) > MOST ? `too large: at most ${MOST} m a side` : Math.min(width, height) < LEAST ? `too small: at least ${LEAST} m a side` : "";
    tell(bad ? null : { ...p, width: Math.round(width), height: Math.round(height) }, text + (bad ? `, ${bad}` : ""));
  }
  box.addEventListener("wheel", (e) => {
    e.preventDefault();
    const at = toMap(e), was = scale(); zoom = clamp(zoom - e.deltaY * 0.003, 2, 19);
    const f = was / scale(); middle = [at[0] - (at[0] - middle[0]) * f, clamp(at[1] - (at[1] - middle[1]) * f, 0, 1)];
    show();
  }, { passive: false });
  box.addEventListener("pointerdown", (e) => {
    try { box.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    hold = { at: toMap(e), middle, x: e.clientX, y: e.clientY };
    if (drawing) { frame = [...hold.at, ...hold.at]; show(); }
  });
  box.addEventListener("pointermove", (e) => {
    if (!hold || !e.buttons) return;
    const p = toMap(e);
    if (drawing) { const q = hold.at; frame = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; told(); } else middle = [middle[0] - p[0] + hold.at[0], clamp(middle[1] - p[1] + hold.at[1], 0, 1)];
    show();
  });
  box.addEventListener("pointerup", (e) => {
    if (hold && drawing) { draw(false); told(); }
    if (hold && picking && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) < 4) { const p = unmercator(...hold.at); picked(p.lat, p.lon); }
    hold = null;
  });
  function draw(on) { drawing = on; picking = false; box.classList.toggle("drawing", on); if (on) { frame = null; outline = []; told(); show(); } }
  function pick(on) { picking = on; drawing = false; box.classList.toggle("drawing", on); }
  /** Shows a space found by a click and its frame: rings and lines as [lat, lon]; frame as the tell() frame, or null. */
  function space(rings, lines, given) {
    outline = [...rings.map((r) => ({ points: r.map((p) => mercator(...p)), closed: true })), ...lines.map((l) => ({ points: l.map((p) => mercator(...p)), closed: false }))];
    if (given) { const [u, v] = mercator(given.lat, given.lon), m = metres(v); frame = [u - given.width / 2 / m, v - given.height / 2 / m, u + given.width / 2 / m, v + given.height / 2 / m]; } else frame = null;
    told(); show();
  }
  function go(lat, lon, z = zoom) { middle = mercator(lat, lon); zoom = z; show(); }
  /** The first place of that name: OpenStreetMap's search is asked once a press, never while typing. */
  async function search(name) {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(name)}`);
    const [hit] = r.ok ? await r.json() : [];
    if (!hit) return false;
    const [s, n, w, e] = hit.boundingbox.map(Number), [width] = size();
    go(+hit.lat, +hit.lon, clamp(Math.log2(width / TILE / Math.max((e - w) / 360, (n - s) / 360, 1e-6)) - 0.5, 3, 17));
    return true;
  }
  return { show, draw, pick, space, go, search, zoomBy: (d) => { zoom = clamp(zoom + d, 2, 19); show(); }, get drawing() { return drawing; }, get picking() { return picking; } };
}
