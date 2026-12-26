// DL Sun Analysis - moving air through a box of cells, on the graphics card (plain WebGL 2, no library).
// A lattice Boltzmann method: 19 directions a cell, regularised collision (Latt and Chopard 2006), turbulence by Prandtl's
// mixing length, rough walls by the logarithmic law. Reproduces ../python/dlwind.py. Lattice units: cell = 1, step = 1.
//
// The box is nx (along the wind) x ny (up) x nz. `medium` holds 4 numbers a cell, [(j * nz + k) * nx + i]:
//   0: the mixing length squared, or SOLID, or FAR (the undisturbed wind outside), or OUT (the air leaves)
//   1: for a cell that touches a solid, ln(half a cell / the surface's roughness); else 0
//   2: what leaves and branches take: drag coefficient x leaf area per volume x cell size
//   3: the undisturbed wind there; it is also where the calculation starts
// Cells on the box's faces must not be ordinary air (only the lowest layer may be, above no ground: it is never asked for).

import { breath } from "./breath.js";

export const SOLID = -1, FAR = -2, OUT = -3;
export const C = [[0, 0, 0]];                                              // directions, each followed by its opposite
for (const c of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, -1, 0], [1, 0, 1], [1, 0, -1], [0, 1, 1], [0, 1, -1]]) C.push(c, c.map((v) => -v || 0));
const W = C.map((c) => [1 / 3, 1 / 18, 1 / 36][c[0] ** 2 + c[1] ** 2 + c[2] ** 2]);

const num = (v) => { const s = String(v); return /[.e]/.test(s) ? s : s + ".0"; };
const each = (f) => C.map((c, i) => f(i, c, W[i])).join("\n  ");
const dot = (c, v) => c.map((x, a) => (x ? `${x < 0 ? "-" : "+"}${v}.${"xyz"[a]}` : "")).join("") || "0.0";
const at = (i, name = "o") => `${name}${i >> 2}.${"xyzw"[i & 3]}`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D s0, s1, s2, s3, s4, medium; uniform ivec3 n; uniform int across;
ivec2 px(ivec3 c) { return ivec2((c.y % across) * n.x + c.x, (c.y / across) * n.z + c.z); }
float eq(float w, float cu, float r, float uu) { return w * (r + (1.0 + r) * (3.0 * cu + 4.5 * cu * cu - 1.5 * uu)); }
vec3 sum(vec4 p0, vec4 p1, vec4 p2, vec4 p3, vec4 p4) { return vec3(${[0, 1, 2].map((a) => C.map((c, i) => (c[a] ? `${c[a] < 0 ? "-" : "+"} ${at(i, "p")}` : "")).join(" ")).join(", ")}) / (1.0 + ${C.map((_, i) => at(i, "p")).join(" + ")}); }`;   // less w: keeps digits

const STEP = `${HEAD}
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2; layout(location = 3) out vec4 o3; layout(location = 4) out vec4 o4;
uniform bool begin;
void flood(float v) { o0 = o1 = o2 = o3 = o4 = vec4(v); }
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy); ivec3 c = ivec3(q.x % n.x, (q.y / n.z) * across + q.x / n.x, q.y % n.z);
  if (c.y >= n.y) { flood(0.0); return; }
  vec4 m = texelFetch(medium, q, 0);
  if (m.x == ${num(SOLID)}) { flood(9.0); return; }                          // 9 marks a solid to its neighbours
  if (begin || m.x == ${num(FAR)}) {
    vec3 u = vec3(m.w, 0.0, 0.0); float uu = dot(u, u);
    ${each((i, c, w) => `${at(i)} = eq(${num(w)}, ${dot(c, "u")}, 0.0, uu);`)}
    o4.w = 0.0; return;
  }
  bool leaves = m.x == ${num(OUT)}; if (leaves) q.x -= 1;
  vec4 p0 = texelFetch(s0, q, 0), p1 = texelFetch(s1, q, 0), p2 = texelFetch(s2, q, 0), p3 = texelFetch(s3, q, 0), p4 = texelFetch(s4, q, 0);
  if (leaves) {                                                            // as the cell before it, at the pressure outside
    float r = ${C.map((_, i) => at(i, "p")).join(" + ")}; vec3 u = sum(p0, p1, p2, p3, p4); float uu = dot(u, u);
    o0 = p0; o1 = p1; o2 = p2; o3 = p3; o4 = p4;
    ${each((i, c, w) => `${at(i)} += eq(${num(w)}, ${dot(c, "u")}, 0.0, uu) - eq(${num(w)}, ${dot(c, "u")}, r, uu);`)}
    return;
  }
  float f0 = p0.x, r, v; vec3 u; bool ${C.slice(1).map((_, i) => `hit${i + 1} = false`).join(", ")};
  ${each((i, c) => (i ? `float f${i} = texelFetch(s${i >> 2}, px(c - ivec3(${c})), 0).${"xyzw"[i & 3]}; if (f${i} > 8.0) { f${i} = ${at(i % 2 ? i + 1 : i - 1, "p")}; hit${i} = true; }` : ""))}
  if (m.y > 0.0) {                                                         // the air slides along a wall as the logarithmic law asks
    u = (1.0 - 1.0 / max(m.y, 1.0)) * sum(p0, p1, p2, p3, p4);
    if (hit1 || hit2) u.x = 0.0; if (hit3 || hit4) u.y = 0.0; if (hit5 || hit6) u.z = 0.0;
    ${each((i, c, w) => (i ? `if (hit${i}) { v = ${num(6 * w)} * (${dot(c, "u")}); f${i} += v; f0 -= v; }` : ""))}
  }
  r = ${C.map((_, i) => `f${i}`).join(" + ")};
  u = vec3(${[0, 1, 2].map((a) => C.map((c, i) => (c[a] ? `${c[a] < 0 ? "-" : "+"} f${i}` : "")).join(" ")).join(", ")}) / (1.0 + r);
  float uu = dot(u, u), speed = sqrt(uu); vec3 d = vec3(0.0), e = vec3(0.0);   // d, e: the stresses xx yy zz, xy xz yz
  ${each((i, c, w) => { const s = [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]].map(([a, b]) => c[a] * c[b]); return i ? `v = f${i} - eq(${num(w)}, ${dot(c, "u")}, r, uu); d += v * vec3(${s.slice(0, 3).map(num)}); e += v * vec3(${s.slice(3).map(num)});` : ""; })}
  d -= (d.x + d.y + d.z) / 3.0;                                           // sound dies at once: only shear is kept
  float A = 1.5 * sqrt(2.0 * (dot(d, d) + 2.0 * dot(e, e)));               // A / tau = the rate of shear
  float tau = 0.5 * (0.5 + sqrt(0.25 + 12.0 * m.x * A));
  if (m.y > 0.0) tau = max(tau, 0.5 + 0.24 * speed / max(m.y, 1.0));       // at a wall: the same in a steady wind, more in a pocket that rattles
  float keep = 1.0 - 1.0 / max(tau, 0.5005);
  u /= 1.0 + m.z * speed; uu = dot(u, u);
  ${each((i, c, w) => { const q = [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]].map(([a, b]) => c[a] * c[b]); return `${at(i)} = eq(${num(w)}, ${dot(c, "u")}, r, uu) + keep * ${num(4.5 * w)} * (dot(d, vec3(${q.slice(0, 3).map(num)})) + 2.0 * dot(e, vec3(${q.slice(3).map(num)})));`; })}
  o4.w = 0.0;
}`;

// the air's velocity at places [i, j (with a fraction), k, factor]: between the two layers around j
const LOOK = `${HEAD}
uniform sampler2D places; out vec4 o;
vec3 velocity(ivec3 c) {
  ivec2 q = px(c); vec4 p0 = texelFetch(s0, q, 0), p1 = texelFetch(s1, q, 0), p2 = texelFetch(s2, q, 0), p3 = texelFetch(s3, q, 0), p4 = texelFetch(s4, q, 0);
  if (p0.x > 8.0) return vec3(0.0);
  return sum(p0, p1, p2, p3, p4);
}
void main() {
  vec4 p = texelFetch(places, ivec2(gl_FragCoord.xy), 0); int j = int(floor(p.y));
  o = vec4(p.w * mix(velocity(ivec3(int(p.x), j, int(p.z))), velocity(ivec3(int(p.x), j + 1, int(p.z))), p.y - float(j)), 0.0);
}`;

/** A wind tunnel on the graphics card, or null where the browser cannot (WebGL 2 with drawing to 32-bit numbers). */
export function createFlow() {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2", { antialias: false, powerPreference: "high-performance" });
  if (!gl || !gl.getExtension("EXT_color_buffer_float") || gl.getParameter(gl.MAX_DRAW_BUFFERS) < 5) return null;
  const build = (fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }"], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join("") || gl.getProgramInfoLog(p));
    gl.useProgram(p);
    ["s0", "s1", "s2", "s3", "s4", "medium", "places"].forEach((name, i) => gl.uniform1i(gl.getUniformLocation(p, name), i));
    return { p, set: (name, kind, ...v) => { gl.useProgram(p); gl[`uniform${kind}`](gl.getUniformLocation(p, name), ...v); } };
  };
  const step = build(STEP), look = build(LOOK), most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let own = [], size, state, frames, medium, now;
  const texture = (w, h, data = null) => {
    const t = gl.createTexture(); own.push(t);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h);
    if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  };
  const frame = (list) => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    list.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(list.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return f;
  };
  const bind = (list) => list.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
  const draw = (prog, target, w, h) => { gl.useProgram(prog.p); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const advance = () => { bind([...state[now], medium]); now ^= 1; draw(step, frames[now], size.w, size.h); };

  /** Fill the box: [nx, ny, nz] and its medium. Everything starts with the undisturbed wind. */
  function set([nx, ny, nz], data) {
    clear();
    const across = Math.max(1, Math.min(Math.floor(most / nx), Math.round(Math.sqrt((ny * nz) / nx)))), w = across * nx, h = Math.ceil(ny / across) * nz;
    if (h > most) throw new Error("the box has too many cells for this graphics card");
    const sheet = new Float32Array(4 * w * h);
    for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++)
      sheet.set(data.subarray(4 * (j * nz + k) * nx, 4 * ((j * nz + k) * nx + nx)), 4 * ((Math.floor(j / across) * nz + k) * w + (j % across) * nx));
    size = { w, h }; medium = texture(w, h, sheet);
    state = [0, 1].map(() => [0, 1, 2, 3, 4].map(() => texture(w, h))); frames = state.map(frame); now = 0;
    for (const p of [step, look]) { p.set("n", "3i", nx, ny, nz); p.set("across", "1i", across); }
    step.set("begin", "1i", 1); advance(); step.set("begin", "1i", 0);
    if (gl.getError()) throw new Error("the graphics card has not enough memory for the box");
  }
  /** `count` steps, in portions short enough to leave the page responsive. Stops early when go() turns false. */
  async function run(count, go = () => true) {
    let portion = 4;
    for (let done = 0; done < count && go();) {
      const t0 = performance.now(), n = Math.min(portion, count - done);
      for (let i = 0; i < n; i++) advance();
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      do await breath(); while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED);
      gl.deleteSync(fence);
      const ms = performance.now() - t0;
      portion = Math.max(2, Math.min(400, Math.round((portion * 40) / Math.max(ms, 2)), portion * 2)); done += n;
    }
  }
  /** Velocities [x, y, z, 0, ...] at w x h places, [i, j, k, factor, ...]. */
  function at(places, w, h) {
    const p = texture(w, h, places), t = texture(w, h), f = frame([t]), out = new Float32Array(4 * w * h);
    bind([...state[now], medium, p]); draw(look, f, w, h);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
    gl.deleteFramebuffer(f); for (const x of own.splice(-2)) gl.deleteTexture(x);
    return out;
  }
  function clear() { for (const t of own) gl.deleteTexture(t); for (const f of frames ?? []) gl.deleteFramebuffer(f); own = []; frames = null; }
  return { set, run, at, clear };
}
