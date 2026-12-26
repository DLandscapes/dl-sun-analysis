// DL Sun Analysis - reads single tiles out of a PMTiles archive (version 3, https://github.com/protomaps/PMTiles) over the web, and
// the shapes in them (Mapbox vector tiles, version 2). Only the pieces that are needed are fetched. Plain JavaScript, no library.

const unzip = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

/** A reader of protocol-buffer numbers. */
function reader(b) {
  let i = 0;
  const varint = () => { let v = 0, m = 1, x; do { x = b[i++]; v += (x & 127) * m; m *= 128; } while (x > 127); return v; };
  return { varint, left: () => i < b.length, bytes: (n) => b.subarray(i, (i += n)), get at() { return i; }, view: (n) => new DataView(b.buffer, b.byteOffset + (i += n) - n, n) };
}

/** An archive: await openTiles(url) -> { maxZoom, tile(z, x, y) -> bytes or null }. */
export async function openTiles(url) {
  const get = async (from, size) => {
    const r = await fetch(url, { headers: { Range: `bytes=${from}-${from + size - 1}` }, referrerPolicy: "no-referrer" });
    if (r.status !== 206) throw new Error(`the map archive answered with ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const h = new DataView((await get(0, 127)).buffer), n = (o) => Number(h.getBigUint64(o, true));
  if (h.getUint32(0, true) !== 0x69544d50 || h.getUint8(7) !== 3) throw new Error("the map archive is of another kind");
  const inner = h.getUint8(97) === 2 ? unzip : (b) => b, outer = h.getUint8(98) === 2 ? unzip : (b) => b, seen = new Map();
  const directory = (from, size) => {
    if (!seen.has(from)) seen.set(from, (async () => {
      const r = reader(await inner(await get(from, size))), count = r.varint(), list = Array.from({ length: count }, () => ({}));
      let id = 0;
      for (const e of list) e.id = id += r.varint();
      for (const e of list) e.run = r.varint();
      for (const e of list) e.size = r.varint();
      list.forEach((e, i) => { const v = r.varint(); e.from = v ? v - 1 : list[i - 1].from + list[i - 1].size; });
      return list;
    })());
    return seen.get(from);
  };
  async function tile(z, x, y) {
    const id = number(z, x, y);
    let [from, size] = [n(8), n(16)];
    for (let depth = 0; depth < 4; depth++) {
      const e = (await directory(from, size)).findLast((v) => v.id <= id);
      if (!e || (e.run && id >= e.id + e.run)) return null;
      if (e.run) return outer(await get(n(56) + e.from, e.size));
      from = n(40) + e.from; size = e.size;
    }
    return null;
  }
  return { maxZoom: h.getUint8(101), tile };
}
/** A tile's place along the Hilbert curve, all lower zooms before it. */
function number(z, x, y) {
  let id = (4 ** z - 1) / 3;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = x & s ? 1 : 0, ry = y & s ? 1 : 0;
    id += s * s * ((3 * rx) ^ ry);
    if (!ry) { if (rx) { x = s - 1 - (x & (s - 1)); y = s - 1 - (y & (s - 1)); } [x, y] = [y, x]; }
  }
  return id;
}

/** The shapes of a vector tile: { layer: [{ type: 1 points, 2 lines, 3 areas; values; rings: [[[u, v], ...]] }] }, u and v from 0 to 1
 *  across the tile, a little beyond at its edges. */
export function readShapes(bytes) {
  const out = {}, r = reader(bytes);
  const fields = (b, take) => { const q = reader(b); while (q.left()) { const key = q.varint(), w = key & 7; take(key >> 3, w === 0 ? q.varint() : w === 2 ? q.bytes(q.varint()) : w === 5 ? q.view(4) : q.view(8)); } };
  const text = (b) => new TextDecoder().decode(b), zig = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);
  while (r.left()) {
    r.varint();
    const names = [], values = [], raw = [];
    let layer = "", extent = 4096;
    fields(r.bytes(r.varint()), (f, v) => {
      if (f === 1) layer = text(v); else if (f === 2) raw.push(v); else if (f === 3) names.push(text(v)); else if (f === 5) extent = v;
      else if (f === 4) fields(v, (k, x) => values.push(k === 1 ? text(x) : k === 2 ? x.getFloat32(0, true) : k === 3 ? x.getFloat64(0, true) : k === 6 ? zig(x) : k === 7 ? !!x : x));
    });
    out[layer] = raw.map((b) => {
      const shape = { type: 0, values: {}, rings: [] };
      fields(b, (f, v) => {
        if (f === 3) shape.type = v;
        if (f === 2) { const q = reader(v); while (q.left()) { const k = q.varint(); shape.values[names[k]] = values[q.varint()]; } }
        if (f === 4) {
          const q = reader(v); let x = 0, y = 0;
          while (q.left()) {
            const c = q.varint(), what = c & 7;
            if (what === 7) continue;
            for (let i = c >> 3; i > 0; i--) { x += zig(q.varint()); y += zig(q.varint()); if (what === 1) shape.rings.push([]); shape.rings.at(-1).push([x / extent, y / extent]); }
          }
        }
      });
      return shape;
    });
  }
  return out;
}
