// DL Sun Analysis - the rays of objects.js and the horizon of terrain.js on the graphics card (plain WebGL 2, no library):
// the same method, for millions of cells. tests/caster.html holds both to the same numbers.
//
// Receivers are the ground's cells and the faces of the objects, each set a sheet of places with a horizon in nDir
// directions. The tree of boxes is walked without a stack: a box that is missed, or a leaf that is done, points to the next one.

import { distances } from "./terrain.js";
import { toward } from "./objects.js";
import { NET, STEP, CURVE } from "./far.js";
import { breath } from "./breath.js";

const WIDE = 4096, DIRS = 16, METS = 8, STEPS = 128;                         // METS: crowns told apart along one ray

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
uniform sampler2D places, normals, heights, boxes, tris; uniform sampler2DArray horizon, beyond;
uniform ivec2 size; uniform float cell;                                    // of the terrain: columns, rows
ivec2 at(int i) { return ivec2(i & ${WIDE - 1}, i >> 12); }`;

// the far land's shadow height at the places of the net (far.js, shadowAt), one direction: x, y metres from the middle
const AROUND = `${HEAD}
uniform sampler2DArray land; uniform vec4 level[6]; uniform int levels; uniform float lift, el, az; out float o;
float height(int k, vec2 q) {
  vec2 f = q / level[k].y + level[k].x * 0.5 - 0.5; ivec3 i = ivec3(floor(f), k); f = fract(f);
  return mix(mix(texelFetch(land, i, 0).x, texelFetch(land, i + ivec3(1, 0, 0), 0).x, f.x), mix(texelFetch(land, i + ivec3(0, 1, 0), 0).x, texelFetch(land, i + ivec3(1, 1, 0), 0).x, f.x), f.y);
}
void main() {
  vec2 w = vec2(size) * cell * 0.5, x = floor(gl_FragCoord.xy) * 2.0 * w / ${NET - 1}.0 - w, d = vec2(sin(az), -cos(az)), dd = vec2(d.x == 0.0 ? 1.0 : d.x, d.y == 0.0 ? 1.0 : d.y);
  float rise = tan(el), best = -1e30;
  #define LEAVE(a) max(0.0, min(d.x == 0.0 ? 1e30 : (sign(d.x) * a.x - x.x) / dd.x, d.y == 0.0 ? 1e30 : (sign(d.y) * a.y - x.y) / dd.y))
  float s = LEAVE(w) + level[0].y;
  for (int k = 0; k < levels; k++) {
    float r = (level[k].x * 0.5 - 1.0) * level[k].y, end = LEAVE(vec2(r));
    if (s >= end) continue;
    for (; s < end && level[k].z + lift - s * rise > best; s = max(s * ${STEP}, s + level[k].y * 0.5))
      best = max(best, height(k, x + s * d) + lift - s * rise - s * s * ${CURVE});
    s = end;
  }
  o = best;
}`;

// the highest angle to the terrain from each place in one direction, as a tangent turned to degrees; 90 under the ground
const HORIZON = `${HEAD}
uniform ivec2 hop[${STEPS}]; uniform float far[${STEPS}]; uniform int hops; uniform float high; out float o;
void main() {
  vec3 p = texelFetch(places, ivec2(gl_FragCoord.xy), 0).xyz; ivec2 c = ivec2(floor(p.xz / cell)); float best = 0.0;
  if (all(greaterThanEqual(c, ivec2(0))) && all(lessThan(c, size)) && p.y < texelFetch(heights, c, 0).x) { o = 90.0; return; }
  for (int j = 0; j < hops; j++) {
    if ((high - p.y) / far[j] <= best) break;
    ivec2 q = c + hop[j];
    if (all(greaterThanEqual(q, ivec2(0))) && all(lessThan(q, size))) best = max(best, (texelFetch(heights, q, 0).x - p.y) / far[j]);
  }
  o = degrees(atan(best));
}`;

const SKY = (n) => `${HEAD}
out float o;
void main() { float s = 0.0; for (int k = 0; k < ${n}; k++) { float v = sin(radians(texelFetch(horizon, ivec3(gl_FragCoord.xy, k), 0).x)); s += v * v; } o = 1.0 - s / ${n}.0; }`;

const RAYS = `${HEAD}
uniform vec4 dir[${DIRS}], hor[${DIRS}];                                   // towards the light, weight; two horizons, between them, height
uniform int count, boxCount, season, shape; uniform bool cosine, mountains; uniform vec3 near;   // shape: 0 level, 1 one-sided, 2 both sides
out vec2 o;
float through(vec3 a, vec3 d) {
  vec3 inv = 1.0 / d; float left = 1.0; int met[${METS}], mets = 0;
  for (int id = 0; id < boxCount;) {
    vec4 lo = texelFetch(boxes, at(2 * id), 0), hi = texelFetch(boxes, at(2 * id + 1), 0);
    vec3 s = (lo.xyz - a) * inv, t = (hi.xyz - a) * inv, u = min(s, t), v = max(s, t);
    float leave = min(v.x, min(v.y, v.z));
    if (leave < 0.0 || max(u.x, max(u.y, u.z)) > leave) { id = int(lo.w); continue; }
    if (hi.w < 0.0) { id++; continue; }
    for (int i = int(hi.w) >> 3, end = i + (int(hi.w) & 7); i < end; i++) {   // Moeller and Trumbore's ray-triangle test
      vec4 A = texelFetch(tris, at(3 * i), 0), B = texelFetch(tris, at(3 * i + 1), 0), C = texelFetch(tris, at(3 * i + 2), 0);
      vec3 p = cross(d, C.xyz), r = a - A.xyz; float det = dot(B.xyz, p);
      if (abs(det) < 1e-12) continue;
      float x = dot(r, p) / det; if (x < -1e-6 || x > 1.000001) continue;
      vec3 q = cross(r, B.xyz); float y = dot(d, q) / det;
      if (y < -1e-6 || x + y > 1.000001 || !(dot(C.xyz, q) / det > 0.0)) continue;
      float pass = season == 0 ? B.w : C.w; int part = int(A.w); bool had = false;
      if (pass == 0.0) return 0.0;
      for (int k = 0; k < mets; k++) had = had || met[k] == part;
      if (had) continue;
      if (mets == ${METS}) return 0.0;
      met[mets++] = part; left *= pass;
    }
    id = int(lo.w);
  }
  return left;
}
float shadow(vec2 at, int k) {                                             // the far land's shadow height, between four places of the net
  vec2 f = clamp(at / (vec2(size) * cell), 0.0, 0.99999) * ${NET - 1}.0; ivec2 i = ivec2(f); f -= vec2(i);
  return mix(mix(texelFetch(beyond, ivec3(i, k), 0).x, texelFetch(beyond, ivec3(i + ivec2(1, 0), k), 0).x, f.x), mix(texelFetch(beyond, ivec3(i + ivec2(0, 1), k), 0).x, texelFetch(beyond, ivec3(i + 1, k), 0).x, f.x), f.y);
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 p = texelFetch(places, c, 0); o = vec2(0.0);
  if (p.w == 0.0 || (near.z > 0.0 && distance(p.xz, near.xy) >= near.z)) return;
  vec3 n = shape == 0 ? vec3(0.0, 1.0, 0.0) : texelFetch(normals, c, 0).xyz;
  for (int i = 0; i < count; i++) {
    if (!(hor[i].w > mix(texelFetch(horizon, ivec3(c, int(hor[i].x)), 0).x, texelFetch(horizon, ivec3(c, int(hor[i].y)), 0).x, hor[i].z)) || (mountains && p.y < shadow(p.xz, i))) continue;
    vec3 d = dir[i].xyz; float face = dot(n, d);
    if (abs(face) <= 1e-6 || (shape == 1 && face < 0.0)) continue;
    float gain = dir[i].w * (cosine ? abs(face) : 1.0), q = boxCount == 0 ? 1.0 : through(p.xyz + (face < 0.0 ? -0.01 : 0.01) * n, d);
    o += gain * vec2(q, 1.0 - q);
  }
}`;

/** The graphics card as a caster of rays, or null where the browser cannot. nDir: directions of the horizon. */
export function createCaster(nDir) {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2", { antialias: false, powerPreference: "high-performance" });
  if (!gl || !gl.getExtension("EXT_color_buffer_float") || !gl.getExtension("EXT_float_blend")) return null;
  const build = (fs) => {
    const p = gl.createProgram(), spot = {};
    for (const [type, src] of [[gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }"], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join("") || gl.getProgramInfoLog(p));
    gl.useProgram(p);
    ["places", "normals", "heights", "boxes", "tris", "horizon", "beyond", "land"].forEach((name, i) => gl.uniform1i(gl.getUniformLocation(p, name), i));
    return { p, set: (name, kind, ...v) => gl[`uniform${kind}`]((spot[name] ??= gl.getUniformLocation(p, name)), ...v) };
  };
  const around = build(AROUND), lines = build(HORIZON), sky = build(SKY(nDir)), rays = build(RAYS), target = gl.createFramebuffer();
  const sheet = (w, h, inner, format, data, layers = 0) => {
    const t = gl.createTexture(), kind = layers ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(kind, t);
    if (layers) gl.texStorage3D(kind, 1, inner, w, h, layers); else gl.texStorage2D(kind, 1, inner, w, h);
    if (data) gl.texSubImage2D(kind, 0, 0, 0, w, h, format, gl.FLOAT, data);
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  };
  const list = (data) => { const h = Math.max(1, Math.ceil(data.length / 4 / WIDE)), full = new Float32Array(4 * WIDE * h); full.set(data); return sheet(WIDE, h, gl.RGBA32F, gl.RGBA, full); };
  const bind = (i, t, kind = gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(kind, t); };
  const idle = async () => {                                                // until the card has done what was asked
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    do await breath(); while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED);
    gl.deleteSync(fence);
  };
  let ground = null, faces = null, T = null, heights, boxes, tris, beyond = sheet(NET, NET, gl.R32F, 0, null, DIRS), boxCount = 0, turn = 0, ready = null, land = null, landOf = null;
  const drop = (...textures) => { for (const t of textures) if (t) gl.deleteTexture(t); };
  const forget = (set) => set && drop(set.places, set.normals, set.horizon, set.sum);

  /** A set of m places (x, y, z, 1) and normals on a sheet w wide, with its horizon worked out. */
  async function receivers(places, normals, m, w) {
    const h = Math.max(1, Math.ceil(m / w)), set = { m, w, h, places: sheet(w, h, gl.RGBA32F, gl.RGBA, places), normals: sheet(w, h, gl.RGBA32F, gl.RGBA, normals), horizon: sheet(w, h, 4 * w * h * nDir < 8e8 ? gl.R32F : gl.R16F, 0, null, nDir), sum: sheet(w, h, gl.RG32F, 0, null) };
    let high = -Infinity;
    for (const v of T.z) if (v > high) high = v;
    const d = distances(T.rows, T.cols);
    for (let k = 0; k < nDir; k++) {
      const a = (k * 2 * Math.PI) / nDir;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, set.horizon, 0, k);
      gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.useProgram(lines.p);
      bind(0, set.places); bind(2, heights); bind(5, null, gl.TEXTURE_2D_ARRAY);
      lines.set("hop", "2iv", Int32Array.from(d.flatMap((v) => [Math.floor(v * Math.sin(a) + 0.5), -Math.floor(v * Math.cos(a) + 0.5)])));
      lines.set("far", "1fv", Float32Array.from(d, (v) => v * T.cell)); lines.set("hops", "1i", d.length); lines.set("high", "1f", high); lines.set("cell", "1f", T.cell); lines.set("size", "2i", T.cols, T.rows);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (k % 8 === 7) await idle();
    }
    if (gl.getError()) throw new Error("the graphics card has not enough memory for this terrain");
    return set;
  }
  function read(set, channels) {
    const all = new Float32Array(4 * set.w * set.h);
    gl.readPixels(0, 0, set.w, set.h, gl.RGBA, gl.FLOAT, all);
    return channels.map((c) => { const out = new Float32Array(set.m); for (let i = 0; i < set.m; i++) out[i] = all[4 * i + c]; return out; });
  }

  /** Take a terrain, with its normals from slopes(). Returns the share of the sky each cell sees, objects not counted. */
  async function terrain(next, normals) {
    turn++; forget(ground); forget(faces); drop(heights); ground = faces = null; T = next;
    const { z, rows, cols, cell } = T, m = rows * cols, p = new Float32Array(4 * m), n = new Float32Array(4 * m);
    if (Math.max(rows, cols) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error("the terrain is too long for this graphics card");
    for (let i = 0; i < m; i++) {
      p[4 * i] = ((i % cols) + 0.5) * cell; p[4 * i + 1] = z[i]; p[4 * i + 2] = (Math.floor(i / cols) + 0.5) * cell; p[4 * i + 3] = 1;
      for (let k = 0; k < 3; k++) n[4 * i + k] = normals[3 * i + k];
    }
    heights = sheet(cols, rows, gl.R32F, gl.RED, z);
    ground = await receivers(p, n, m, cols);
    const out = sheet(cols, rows, gl.R32F, 0, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
    gl.viewport(0, 0, cols, rows); gl.useProgram(sky.p); bind(5, ground.horizon, gl.TEXTURE_2D_ARRAY); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const [share] = read(ground, [0]);
    drop(out);
    return share;
  }

  /** Take the objects: the tree of boxes from buildTree (or null) and the faces { p, n } that receive. `run` waits for it. */
  function objects(tree, list) { turn++; ready = (ready ?? Promise.resolve()).then(() => take(tree, list)); }
  async function take(tree, { p, n }) {
    drop(boxes, tris); forget(faces); faces = null; boxes = tris = null; boxCount = 0;
    if (tree) {
      const { box, link, tris: t, part, pass } = tree, b = new Float32Array((box.length / 6) * 8), q = new Float32Array(part.length * 12);
      boxCount = box.length / 6;
      const after = new Float64Array(boxCount); after[0] = boxCount;        // the box to go on with when this one is done
      for (let i = 0; i < boxCount; i++) {
        const leaf = link[2 * i + 1];
        if (!leaf) { after[i + 1] = link[2 * i]; after[link[2 * i]] = after[i]; }
        b.set([box[6 * i], box[6 * i + 1], box[6 * i + 2], after[i], box[6 * i + 3], box[6 * i + 4], box[6 * i + 5], leaf ? link[2 * i] * 8 + leaf : -1], 8 * i);
      }
      for (let i = 0; i < part.length; i++) {
        const o = 9 * i, w = 12 * i;
        for (let k = 0; k < 3; k++) { q[w + k] = t[o + k]; q[w + 4 + k] = t[o + 3 + k] - t[o + k]; q[w + 8 + k] = t[o + 6 + k] - t[o + k]; }
        q[w + 3] = part[i]; q[w + 7] = pass[0][part[i]]; q[w + 11] = pass[1][part[i]];
      }
      boxes = list(b); tris = list(q);
    }
    const m = p.length / 3;
    if (!m) return;
    const w = Math.min(m, 2048), h = Math.ceil(m / w), four = (v, last) => { const out = new Float32Array(4 * w * h); for (let i = 0; i < m; i++) { out[4 * i] = v[3 * i]; out[4 * i + 1] = v[3 * i + 1]; out[4 * i + 2] = v[3 * i + 2]; out[4 * i + 3] = last; } return out; };
    faces = await receivers(four(p, 1), four(n, 0), m, w);
  }

  /** The far land's shadow heights for each direction of dirs, into the layers of `beyond`. */
  function nets(dirs, count) {
    const { levels, lift } = T.far;
    if (landOf !== T.far) {                                                 // the land around, once for each terrain and place
      const n = Math.max(...levels.map((l) => l.n));
      drop(land); land = sheet(n, n, gl.R32F, 0, null, levels.length); landOf = T.far;
      levels.forEach((l, k) => { l.high ??= l.z.reduce((m, v) => Math.max(m, v), -Infinity); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, l.n, l.n, 1, gl.RED, gl.FLOAT, l.z); });
    }
    gl.useProgram(around.p); bind(7, land, gl.TEXTURE_2D_ARRAY); gl.disable(gl.BLEND); gl.viewport(0, 0, NET, NET);
    around.set("level", "4fv", Float32Array.from(levels.flatMap((l) => [l.n, l.cell, l.high, 0]))); around.set("levels", "1i", levels.length); around.set("lift", "1f", lift);
    around.set("size", "2i", T.cols, T.rows); around.set("cell", "1f", T.cell);
    for (let j = 0; j < count; j++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, beyond, 0, j);
      around.set("el", "1f", dirs[3 * j] * Math.PI / 180); around.set("az", "1f", dirs[3 * j + 1] * Math.PI / 180);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  let work = 1e6;                                                           // places x directions asked for at a time, fitted to the card
  /** Sums over directions, as `gather` in objects.js. lists: [{ dirs, season }]. kind: { cosine, energy: the ground by its slope,
   *  near: [x, z, radius], only the ground there }. Returns { gain, ground } = what reaches the ground and what objects take from
   *  it, { lit, lost } the same for the faces - or null if a later call took over. */
  async function run(lists, { cosine, energy, near }, progress = () => {}) {
    const me = ++turn;
    await ready;
    if (me !== turn) return null;
    const sets = near || !faces ? [ground] : [ground, faces], parts = lists.flatMap(({ dirs, season }) => Array.from({ length: Math.ceil(dirs.length / 3 / DIRS) }, (_, i) => ({ season, dirs: dirs.slice(48 * i, 48 * i + 48) }))), whole = parts.length * sets.reduce((s, x) => s + x.h, 0);
    let done = 0;
    work = Math.min(work, 1e6);
    const out = { gain: null, ground: null, lit: new Float32Array(faces?.m ?? 0), lost: new Float32Array(faces?.m ?? 0) };
    for (const set of sets) {
      const aim = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, set.sum, 0); gl.viewport(0, 0, set.w, set.h); };
      aim(); gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      for (const part of parts) {
        const { dirs, season } = part;
        const count = dirs.length / 3, d = new Float32Array(4 * DIRS), h = new Float32Array(4 * DIRS);
        for (let j = 0; j < count; j++) {
          const f = ((((dirs[3 * j + 1] % 360) + 360) % 360) / 360) * nDir, a = Math.floor(f) % nDir;
          d.set([...toward(dirs[3 * j], dirs[3 * j + 1]), dirs[3 * j + 2]], 4 * j); h.set([a, (a + 1) % nDir, f - Math.floor(f), dirs[3 * j]], 4 * j);
        }
        if (T.far) nets(dirs, count);
        for (let y = 0; y < set.h;) {
          const t0 = performance.now(), n = Math.min(Math.max(1, Math.round(work / set.w / count)), set.h - y);
          gl.useProgram(rays.p); aim(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y, set.w, n);
          bind(0, set.places); bind(1, set.normals); bind(3, boxes); bind(4, tris); bind(5, set.horizon, gl.TEXTURE_2D_ARRAY); bind(6, beyond, gl.TEXTURE_2D_ARRAY);
          rays.set("mountains", "1i", +!!T.far); rays.set("size", "2i", T.cols, T.rows); rays.set("cell", "1f", T.cell);
          rays.set("dir", "4fv", d); rays.set("hor", "4fv", h); rays.set("count", "1i", count); rays.set("boxCount", "1i", boxCount); rays.set("season", "1i", season);
          rays.set("cosine", "1i", +!!cosine); rays.set("shape", "1i", set === faces ? 2 : energy ? 1 : 0); rays.set("near", "3f", ...(near ?? [0, 0, 0]));
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
          await idle();
          if (me !== turn) return null;
          y += n; done += n;
          if (2 * n * set.w * count > work) work = Math.max(1e4, Math.min((n * set.w * count * 30) / Math.max(performance.now() - t0, 2), work * 2, 6e6));   // never more: after easy directions may come hard ones
          progress(done / whole);
        }
      }
      aim();
      const [lit, lost] = read(set, [0, 1]);
      if (set === faces) { out.lit = lit; out.lost = lost; } else { out.gain = lit; out.ground = lost; }
    }
    return out;
  }
  return { terrain, objects, run, stop: () => { turn++; } };
}
