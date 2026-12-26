// DL Sun Analysis - what the ground of a place is made of, cell by cell: unnamed ground between dense houses (an aerial photo tells garden from yard), lawns and soil from the map, streets and paths,
// squares, car parks and water from the map, and on top what the person has drawn.

/** Whether a point lies inside an outline with holes. */
export const holds = (rings, [x, y]) => rings.reduce((inside, r) => r.reduce((c, [a, b], i) => { const [p, q] = r.at(i - 1); return (b > y) !== (q > y) && x < a + ((y - b) * (p - a)) / (q - b) ? !c : c; }, inside), false);
/** Sums over squares of cells: (i, reach) -> [sum, how many cells], over the square of 2 x reach + 1 cells around cell i. */
export function sums(v, cols, rows) {
  const s = new Float64Array((cols + 1) * (rows + 1)), at = (r, c) => s[r * (cols + 1) + c];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) s[(r + 1) * (cols + 1) + c + 1] = v[r * cols + c] + at(r, c + 1) + at(r + 1, c) - at(r, c);
  return (i, reach) => { const r = Math.floor(i / cols), c = i % cols, a = Math.max(0, r - reach), b = Math.min(rows, r + reach + 1), d = Math.max(0, c - reach), e = Math.min(cols, c + reach + 1); return [at(b, e) - at(a, e) - at(b, d) + at(a, d), (b - a) * (e - d)]; };
}
/** Plants in an aerial photo (rgba), over about 1.5 m: infrared photos show the near infrared as red and red as green, plant index (NIR - red) / (NIR + red) at
 *  least 0.08; colour photos (green - blue) / (green + blue) at least 0.07, which holds in the shade of winter too. Under tall things the photo shows a crown:
 *  there the low ground within 5 m decides. Limits chosen on three places, scored on six others: 107 of 124 points right, 18 of 31 gardens found. */
export function greenOf(rgba, cols, rows, cell, infrared, tall) {
  const [p, q] = (infrared ? [0, 1] : [1, 2]).map((k) => sums(Float32Array.from({ length: cols * rows }, (_, i) => rgba[4 * i + k]), cols, rows)), near = Math.max(0, Math.round(0.75 / cell - 0.5)), wide = Math.round(5 / cell);
  const plants = Uint8Array.from({ length: cols * rows }, (_, i) => { const a = p(i, near)[0], b = q(i, near)[0]; return a - b >= (infrared ? 0.08 : 0.07) * (a + b); });
  const high = plants.map((_, i) => (tall(Math.floor(i / cols), i % cols) ? 1 : 0)), low = sums(high.map((h) => 1 - h), cols, rows), green = sums(plants.map((g, i) => g & (1 - high[i])), cols, rows);
  return plants.map((g, i) => { if (!high[i]) return g; const n = low(i, wide)[0]; return n ? green(i, wide)[0] * 2 > n : g; });
}

/** Writes the kinds into `of` (a number a cell). areas: [{ kind, rings, map: true if it came from the map }]; town: { streets, dense } of getThings
 *  and `green` of getGreen, if there is a photo, or null;
 *  number(kind) -> its number. */
export function layGround({ rows, cols, cell }, areas, town, number, of) {
  const span = (v, more, most) => [Math.max(0, Math.floor((Math.min(...v) - more) / cell)), Math.min(most, Math.ceil((Math.max(...v) + more) / cell))];
  const box = (line, more, kind, is) => {
    const k = number(kind), [c0, c1] = span(line.map((q) => q[0]), more, cols), [r0, r1] = span(line.map((q) => q[1]), more, rows);
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) if (is((c + 0.5) * cell, (r + 0.5) * cell)) of[r * cols + c] = k;
  };
  const lay = (list) => { for (const { kind, rings } of list) box(rings[0], 0, kind, (x, z) => holds(rings, [x, z])); };
  const low = ({ kind, map }) => map && /^(soil|grass|turf)$/.test(kind);
  if (town) {
    const { cell: wide, cols: n, in: dense } = town.dense, k = number("asphalt"), lawn = number("grass"), g = town.green;
    for (let i = 0; i < of.length; i++) if (dense[Math.floor(((Math.floor(i / cols) + 0.5) * cell) / wide) * n + Math.floor((((i % cols) + 0.5) * cell) / wide)]) of[i] = g?.in[Math.floor(((Math.floor(i / cols) + 0.5) * cell) / g.cell) * g.cols + Math.floor((((i % cols) + 0.5) * cell) / g.cell)] ? lawn : k;
  }
  lay(areas.filter(low));
  for (const { kind, width, line } of town?.streets ?? []) for (let i = 1; i < line.length; i++) {
    const [[a, b], [p, q]] = [line[i - 1], line[i]], dx = p - a, dz = q - b, long = dx * dx + dz * dz || 1;
    box([line[i - 1], line[i]], width / 2, kind, (x, z) => { const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / long)); return Math.hypot(a + t * dx - x, b + t * dz - z) <= width / 2; });
  }
  lay(areas.filter((a) => a.map && !low(a)));
  lay(areas.filter((a) => !a.map));
}
