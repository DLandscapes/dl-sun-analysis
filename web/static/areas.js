// DL Sun Analysis - the drawn ground areas as a file: GeoJSON in the terrain's own map coordinates, as QGIS writes and reads it.
// An area is { kind, rings }: its outline, then any holes, each a list of [metres east, metres south] from the terrain's north-west corner.

/** names: kind -> the name people read. crs: "EPSG:25833" or the like, if the terrain says it.
 *  open: the kind of all the other ground, which other programs pass over. */
export function toGeoJSON(areas, { originX, originY, crs }, names, open) {
  const round = (v) => +v.toFixed(3), code = /^EPSG:(\d+)$/i.exec(crs ?? "")?.[1];
  return JSON.stringify({
    type: "FeatureCollection", openGround: open, ...(code && { crs: { type: "name", properties: { name: `urn:ogc:def:crs:EPSG::${code}` } } }),
    features: areas.map(({ kind, rings }) => ({ type: "Feature", properties: { material: kind, name: names(kind) },
      geometry: { type: "Polygon", coordinates: rings.map((ring) => [...ring, ring[0]].map(([x, z]) => [round(originX + x), round(originY - z)])) } })),
  }, null, 1);
}

/** The areas of a GeoJSON text that touch the terrain. kindOf: a feature's values -> a kind or undefined; those without one
 *  become `other`. Returns { areas, outside, unnamed, open }: numbers of areas left out or unnamed, and the open ground if it is told. */
export function fromGeoJSON(text, { originX, originY, rows, cols, cell }, kindOf, other) {
  let features, openGround;
  try { ({ features, openGround } = JSON.parse(text)); } catch { /* not JSON at all */ }
  if (!Array.isArray(features)) throw new Error("it is not a GeoJSON file with a list of areas");
  const out = { areas: [], outside: 0, unnamed: 0, open: openGround };
  for (const { geometry: g, properties } of features) {
    for (const polygon of g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []) {
      const rings = polygon.map((ring) => ring.slice(0, -1).map(([x, y]) => [x - originX, originY - y])).filter((ring) => ring.length > 2), [x, z] = [0, 1].map((k) => rings[0]?.map((p) => p[k]) ?? []);
      if (![...x, ...z].every(Number.isFinite)) throw new Error("some of its corners are not numbers");
      if (!rings.length || Math.max(...x) < 0 || Math.max(...z) < 0 || Math.min(...x) > cols * cell || Math.min(...z) > rows * cell) { out.outside++; continue; }
      const kind = kindOf(properties ?? {});
      if (!kind) out.unnamed++;
      out.areas.push({ kind: kind ?? other, rings });
    }
  }
  return out;
}
