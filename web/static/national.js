// DL Sun Analysis - national map coordinates to latitude and longitude, near enough for the sun and the weather (some metres, not
// for surveying). UTM on the European and world datums is in utm.js.
// Swiss: swisstopo's approximate formulas. Dutch: the series of Schreutelkamp and Strang van Hees. Austrian: Snyder's series for
// the transverse Mercator and Lambert's conic on Bessel's ellipsoid, then the seven numbers
// of EPSG's transformation 1618 to the world datum.

const RAD = Math.PI / 180, A = 6377397.155, E2 = 0.006674372230614;         // Bessel 1841

/** Old Austrian datum -> world datum, degrees in and out: turned, scaled and moved as a point in space. */
function toWorld(lat, lon) {
  const f = lat * RAD, l = lon * RAD, n = A / Math.sqrt(1 - E2 * Math.sin(f) ** 2), [x, y, z] = [n * Math.cos(f) * Math.cos(l), n * Math.cos(f) * Math.sin(l), n * (1 - E2) * Math.sin(f)];
  const [a, b, c] = [5.137, 1.474, 5.297].map((v) => (v / 3600) * RAD), k = 1 + 2.4232e-6;
  const X = 577.326 + k * (x - c * y + b * z), Y = 90.129 + k * (c * x + y - a * z), Z = 463.919 + k * (-b * x + a * y + z), p = Math.hypot(X, Y), e2 = 0.00669437999014;
  let g = Math.atan2(Z, p * (1 - e2));
  for (let i = 0; i < 4; i++) g = Math.atan2(Z + (e2 * 6378137 * Math.sin(g)) / Math.sqrt(1 - e2 * Math.sin(g) ** 2), p);
  return [g / RAD, Math.atan2(Y, X) / RAD];
}

function swiss(east, north) {
  const y = east / 1e6, x = north / 1e6;
  return [((16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x ** 3) * 100) / 36,
          ((2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3) * 100) / 36];
}
function dutch(east, north) {
  const x = (east - 155000) / 1e5, y = (north - 463000) / 1e5, sum = (terms) => terms.reduce((s, [p, q, c]) => s + c * x ** p * y ** q, 0) / 3600;
  return [52.15517440 + sum([[0, 1, 3235.65389], [2, 0, -32.58297], [0, 2, -0.24750], [2, 1, -0.84978], [0, 3, -0.06550], [2, 2, -0.01709], [1, 0, -0.00738], [4, 0, 0.00530], [2, 3, -0.00039], [4, 1, 0.00033], [1, 1, -0.00012]]),
          5.38720621 + sum([[1, 0, 5260.52916], [1, 1, 105.94684], [1, 2, 2.45656], [3, 0, -0.81885], [1, 3, 0.05594], [3, 1, -0.05607], [0, 1, 0.01199], [3, 2, -0.00256], [1, 4, 0.00128], [0, 2, 0.00022], [2, 0, -0.00022], [5, 0, 0.00026]])];
}
function mercator(meridian, x, north) {                                     // Austria's strips: x from the middle meridian, north from the equator
  const m = north / (A * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256)), q = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const f = m + ((3 * q) / 2 - (27 * q ** 3) / 32) * Math.sin(2 * m) + ((21 * q * q) / 16) * Math.sin(4 * m) + ((151 * q ** 3) / 96) * Math.sin(6 * m);
  const s = Math.sin(f) ** 2, t = Math.tan(f) ** 2, e = E2 / (1 - E2), c = e * Math.cos(f) ** 2, n = A / Math.sqrt(1 - E2 * s), r = (n * (1 - E2)) / (1 - E2 * s), d = x / n;
  return toWorld((f - ((n * Math.tan(f)) / r) * (d * d / 2 - ((5 + 3 * t + 10 * c - 4 * c * c - 9 * e) * d ** 4) / 24)) / RAD,
          meridian + (d - ((1 + 2 * t + c) * d ** 3) / 6 + ((5 - 2 * c + 28 * t) * d ** 5) / 120) / Math.cos(f) / RAD);
}
function lambert(east, north) {                                             // all of Austria: parallels 46 and 49, origin 47.5 N 13.3333 E
  const ecc = Math.sqrt(E2), part = (f) => Math.tan(Math.PI / 4 - f / 2) / ((1 - ecc * Math.sin(f)) / (1 + ecc * Math.sin(f))) ** (ecc / 2), m = (f) => Math.cos(f) / Math.sqrt(1 - E2 * Math.sin(f) ** 2);
  const [f1, f2, f0] = [46, 49, 47.5].map((v) => v * RAD), n = Math.log(m(f1) / m(f2)) / Math.log(part(f1) / part(f2)), k = (A * m(f1)) / (n * part(f1) ** n), r0 = k * part(f0) ** n;
  const x = east - 400000, y = r0 - (north - 400000), t = (Math.hypot(x, y) / k) ** (1 / n);
  let f = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 6; i++) f = Math.PI / 2 - 2 * Math.atan(t * ((1 - ecc * Math.sin(f)) / (1 + ecc * Math.sin(f))) ** (ecc / 2));
  return toWorld(f / RAD, 13 + 1 / 3 + Math.atan2(x, y) / n / RAD);
}

const SYSTEMS = {
  2056: (e, n) => swiss(e - 2600000, n - 1200000), 21781: (e, n) => swiss(e - 600000, n - 200000), 28992: dutch, 31287: lambert,
  ...Object.fromEntries([[10 + 1 / 3, 150000], [13 + 1 / 3, 450000], [16 + 1 / 3, 750000]].flatMap(([meridian, east], i) =>
    [[31254 + i, (e, n) => mercator(meridian, e, n + 5e6)], [31257 + i, (e, n) => mercator(meridian, e - east, n + 5e6)]])),
};
const code = (crs) => +(/^EPSG:(\d+)$/i.exec(crs?.trim() ?? "")?.[1] ?? 0);

/** { lat, lon } in degrees, or null for a system that is not known here. */
export function fromNational(crs, east, north) {
  const at = SYSTEMS[code(crs)]?.(east, north);
  return at ? { lat: at[0], lon: at[1] } : null;
}
/** The UTM zone of the North American (NAD83) and South American (SIRGAS 2000) datums, which differ from the world's by a metre or two. */
export function americanZone(crs) {
  const c = code(crs);
  return c >= 26901 && c <= 26923 ? { zone: c - 26900, south: false } : c >= 31965 && c <= 31976 ? { zone: c - 31954, south: false } : c >= 31977 && c <= 31985 ? { zone: c - 31960, south: true } : null;
}
