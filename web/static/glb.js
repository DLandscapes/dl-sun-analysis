// DL Sun Analysis - reads and writes GLB (glTF 2.0 in one file), the form in which scenes travel to Blender and back.
// glTF counts x to the right, y up, z towards the viewer: here x = east, y = height, z = south, from the scene's own corner.

const SIZES = { 5121: [Uint8Array, 1], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };

/** { raw: 9 numbers a triangle, parts, names, extras: { name: values written on an object } }. A part is an object, or the piece of it
 *  that has one material, if it has several: "tree_0007 measured" with crown and trunk gives "tree_0007 measured crown" and "... trunk". */
export function readGLB(buf) {
  const d = new DataView(buf);
  if (buf.byteLength < 20 || d.getUint32(0, true) !== 0x46546c67) throw new Error("it is not a GLB file");
  const length = d.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, length))), bin = 28 + length, out = { raw: [], parts: [], names: [], extras: {} };
  const wrong = (j.extensionsRequired ?? []).filter((x) => !/^KHR_(materials|texture|lights)/.test(x));
  if (wrong.length) throw new Error(`it is packed in a way this tool does not read (${wrong.join(", ")}); export it without compression`);
  const list = (i, n) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], [Type, size] = SIZES[a.componentType] ?? [], step = v?.byteStride ?? n * size, from = bin + (v?.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (!v || !Type || a.sparse) throw new Error("it holds numbers in a form this tool does not read");
    const get = { 1: "getUint8", 2: "getUint16", 4: Type === Float32Array ? "getFloat32" : "getUint32" }[size], r = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++) for (let m = 0; m < n; m++) r[k * n + m] = d[get](from + k * step + m * size, true);
    return r;
  };
  const visit = (i, parent) => {
    const n = j.nodes[i], name = n.name ?? `object ${i + 1}`, m = multiplied(parent, n.matrix ?? placed(n.translation, n.rotation, n.scale));
    if (n.extras) out.extras[name] = n.extras;
    const pieces = (n.mesh === undefined ? [] : j.meshes[n.mesh].primitives).filter((p) => (p.mode ?? 4) === 4);
    for (const p of pieces) {
      const v = list(p.attributes.POSITION, 3), index = p.indices === undefined ? Float64Array.from({ length: v.length / 3 }, (_, k) => k) : list(p.indices, 1), material = j.materials?.[p.material]?.name;
      const part = out.names.push(pieces.length > 1 && material ? `${name} ${material}` : name) - 1;
      for (let k = 0; k < index.length; k++) {
        const [x, y, z] = v.subarray(3 * index[k], 3 * index[k] + 3);
        out.raw.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
        if (k % 3 === 2) out.parts.push(part);
      }
    }
    for (const c of n.children ?? []) visit(c, m);
  };
  const scene = j.scenes?.[j.scene ?? 0];
  if (scene?.extras) out.extras[""] = scene.extras;
  for (const i of scene?.nodes ?? []) visit(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return out;
}
function placed([x, y, z] = [0, 0, 0], [a, b, c, w] = [0, 0, 0, 1], [p, q, r] = [1, 1, 1]) {
  return [(1 - 2 * (b * b + c * c)) * p, 2 * (a * b + c * w) * p, 2 * (a * c - b * w) * p, 0, 2 * (a * b - c * w) * q, (1 - 2 * (a * a + c * c)) * q, 2 * (b * c + a * w) * q, 0,
          2 * (a * c + b * w) * r, 2 * (b * c - a * w) * r, (1 - 2 * (a * a + b * b)) * r, 0, x, y, z, 1];
}
function multiplied(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[4 * c + r] += a[4 * k + r] * b[4 * c + k]; return o; }

/** objects: [{ name, extras, pieces: [{ material, tris: 9 numbers a triangle }] }], or a piece as { material, v: corners, index }; colours: material -> [r, g, b] from 0 to 1; about: values for the
 *  scene. Corners that meet are joined, so that bodies can be edited. Each object stands at the middle of its foot. */
export function writeGLB(objects, colours, about) {
  const j = { asset: { version: "2.0", generator: "DL Sun Analysis" }, scene: 0, scenes: [{ name: "DL Sun Analysis", nodes: [], extras: about }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{}] }, chunks = [];
  let at = 0;
  const add = (data, type, target, more) => { j.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: data.byteLength, target }); chunks.push(data); at += data.byteLength; return j.accessors.push({ bufferView: j.bufferViews.length - 1, componentType: data instanceof Float32Array ? 5126 : 5125, count: data.length / (type === "VEC3" ? 3 : 1), type, ...more }) - 1; };
  const material = (name) => { const i = j.materials.findIndex((m) => m.name === name); return i >= 0 ? i : j.materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [...(colours[name] ?? [0.7, 0.7, 0.7]), 1], metallicFactor: 0, roughnessFactor: 0.9 } }) - 1; };
  for (const { name, extras, pieces } of objects) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const { v, tris = v } of pieces) for (let i = 0; i < tris.length; i++) { const k = i % 3; if (tris[i] < lo[k]) lo[k] = tris[i]; if (tris[i] > hi[k]) hi[k] = tris[i]; }
    const foot = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2], primitives = [];
    for (const { material: m, tris, v: ready, index = new Uint32Array(tris.length / 3) } of pieces) {
      const seen = new Map(), v = [];
      if (!ready) for (let i = 0; i < index.length; i++) {
        const p = [0, 1, 2].map((k) => tris[3 * i + k] - foot[k]), key = p.map((x) => Math.round(x * 1000)).join();
        let k = seen.get(key);
        if (k === undefined) { k = v.length / 3; seen.set(key, k); v.push(...p); }
        index[i] = k;
      }
      const f = ready ? ready.map((x, i) => x - foot[i % 3]) : Float32Array.from(v), [a, b] = [Infinity, -Infinity].map((s) => [s, s, s]);
      f.forEach((x, i) => { a[i % 3] = Math.min(a[i % 3], x); b[i % 3] = Math.max(b[i % 3], x); });
      primitives.push({ attributes: { POSITION: add(f, "VEC3", 34962, { min: a, max: b }) }, indices: add(index, "SCALAR", 34963), material: material(m) });
    }
    j.scenes[0].nodes.push(j.nodes.push({ name, mesh: j.meshes.push({ name, primitives }) - 1, translation: foot, ...(extras && { extras }) }) - 1);
  }
  j.buffers[0].byteLength = at;
  const text = new TextEncoder().encode(JSON.stringify(j)), pad = (4 - (text.length % 4)) % 4, head = new DataView(new ArrayBuffer(20)), mid = new DataView(new ArrayBuffer(8));
  [0x46546c67, 2, 28 + text.length + pad + at, text.length + pad, 0x4e4f534a].forEach((x, i) => head.setUint32(4 * i, x, true));
  mid.setUint32(0, at, true); mid.setUint32(4, 0x004e4942, true);
  return new Blob([head.buffer, text, " ".repeat(pad), mid.buffer, ...chunks], { type: "model/gltf-binary" });
}
