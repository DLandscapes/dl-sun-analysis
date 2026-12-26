import { readGLB } from "./glb.js";

// DL Sun Analysis - reads OBJ, STL and GLB files as plain triangles: Float64Array, 9 numbers a triangle, in the file's own
// coordinates (map coordinates need the 64 bits) - and which part of the file each triangle belongs to: an OBJ file's
// objects and groups by name; a GLB file's objects, one part for each material; an STL file is one part. Materials, textures and colours are ignored.

export function readMesh(buf, name) {
  if (/\.glb$/i.test(name)) {
    const { raw, parts, names, extras } = readGLB(buf);
    if (!raw.length) throw new Error("no faces found in it");
    return { raw: Float64Array.from(raw), parts: Uint32Array.from(parts), names, extras };
  }
  const names = [], parts = [], tris = /\.obj$/i.test(name) ? readOBJ(new TextDecoder().decode(buf), names, parts) : readSTL(buf);
  if (!tris.length) throw new Error("no faces found in it");
  if (tris.some((v) => !Number.isFinite(v))) throw new Error("it holds coordinates that are not numbers");
  if (!names.length) { names.push(""); for (let i = 0; i < tris.length; i += 9) parts.push(0); }
  return { raw: Float64Array.from(tris), parts: Uint32Array.from(parts), names };
}

function readOBJ(text, names, parts) {
  const v = [], out = [];
  let name = "", part = -1;                                                 // a part is counted from its first face on
  for (const line of text.split("\n")) {
    const w = line.trim().split(/\s+/);
    if (w[0] === "v") v.push([+w[1], +w[2], +w[3]]);
    else if (w[0] === "o" || w[0] === "g") { name = w.slice(1).join(" "); part = -1; }
    else if (w[0] === "f") {
      if (part < 0) part = names.push(name) - 1;
      const ring = w.slice(1).map((s) => { const i = parseInt(s, 10); return v[i < 0 ? v.length + i : i - 1]; });
      if (ring.some((p) => !p)) throw new Error("a face names a point that is not in the file");
      for (const t of triangles(ring)) { out.push(...t[0], ...t[1], ...t[2]); parts.push(part); }
    }
  }
  return out;
}

function readSTL(buf) {
  const d = new DataView(buf), n = buf.byteLength >= 84 ? d.getUint32(80, true) : 0, out = [];
  if (n && buf.byteLength >= 84 + 50 * n) {
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) out.push(d.getFloat32(96 + 50 * i + 4 * k, true));
  } else for (const m of new TextDecoder().decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) out.push(+m[1], +m[2], +m[3]);
  return out;
}

/** A flat polygon as triangles, by cutting ears, so that L-shaped roofs come out right. */
export function triangles(ring) {
  if (ring.length < 4) return ring.length === 3 ? [ring] : [];
  const nrm = [0, 0, 0];                                                    // Newell's normal; its largest part says which way to look
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    for (let k = 0; k < 3; k++) { const u = (k + 1) % 3, w = (k + 2) % 3; nrm[k] += (a[u] - b[u]) * (a[w] + b[w] - 2 * ring[0][w]); }
  });
  const size = nrm.map(Math.abs), k = size.indexOf(Math.max(...size)), u = (k + 1) % 3, w = (k + 2) % 3, sign = Math.sign(nrm[k]) || 1;
  const turn = (a, b, c) => sign * ((b[u] - a[u]) * (c[w] - a[w]) - (b[w] - a[w]) * (c[u] - a[u]));
  const left = [...ring], out = [], is = (p, q) => p[u] === q[u] && p[w] === q[w];   // a cut to a hole passes the same corner twice
  while (left.length > 3) {
    let i = left.findIndex((b, j) => {
      const a = left.at(j - 1), c = left[(j + 1) % left.length];
      return turn(a, b, c) > 0 && !left.some((p) => !is(p, a) && !is(p, b) && !is(p, c) && turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0);
    });
    if (i < 0) i = 0;                                                       // a crossed or folded polygon: cut anywhere
    out.push([left.at(i - 1), left[i], left[(i + 1) % left.length]]);
    left.splice(i, 1);
  }
  return [...out, left];
}
