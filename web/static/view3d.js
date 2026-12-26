// DL Sun Analysis - the 3D view: the terrain as a surface with the plan view's picture draped on it.
// Plain WebGL 2, no library. East is +x, up is +y, south is +z.
// Navigation as in the other DL tools (DL-TerrainDiversity's view.js, DL-TerrainSlicer's orbit controls):
// left or middle drag turns, right drag or Shift + drag pans, the wheel zooms towards the cursor,
// a click picks the place, a double-click recentres the turning point on the ground clicked.

const VS = `#version 300 es
in vec3 p; in vec2 uv; in vec3 c; uniform mat4 m; out vec2 v; out vec3 k;
void main() { v = uv; k = c; gl_Position = m * vec4(p, 1.0); }`;
const FS = `#version 300 es
precision mediump float;
in vec2 v; in vec3 k; uniform sampler2D t; uniform vec4 col; out vec4 o;
void main() { o = col.a > 0.0 ? col : col.a < 0.0 ? vec4(k, 1.0) : texture(t, v); }`;
const MAX_VERTS = 600000, FOV = 0.6;

/** @param {(hit: {point: number[], cell?: number, n?: number[]}) => void} onPick called with the place clicked: a terrain
 *  cell, or a point on an object with its normal n. meetObject(eye, direction): the object there, { t, n }, or null.
 *  @returns {{setTerrain: Function, setObjects: Function, draw: Function, fit: Function, zoom: Function} | null} null without WebGL 2 */
export function create3D(canvas, onPick, meetObject) {
  const gl = canvas.getContext("webgl2", { antialias: true });
  if (!gl) return null;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.bindAttribLocation(prog, 0, "p"); gl.bindAttribLocation(prog, 1, "uv"); gl.bindAttribLocation(prog, 2, "c");
  gl.linkProgram(prog); gl.useProgram(prog);
  const uM = gl.getUniformLocation(prog, "m"), uCol = gl.getUniformLocation(prog, "col");
  const ground = gl.createVertexArray(), marks = gl.createVertexArray(), markBuf = gl.createBuffer(), tex = gl.createTexture();
  gl.bindVertexArray(marks); gl.bindBuffer(gl.ARRAY_BUFFER, markBuf);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  const things = gl.createVertexArray(), thingBuf = gl.createBuffer(), colBuf = gl.createBuffer();
  let corners = 0;                                                          // of the objects' faces
  gl.bindVertexArray(things);
  gl.bindBuffer(gl.ARRAY_BUFFER, thingBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, true, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

  let count = 0, size = 1, centre = [0, 0, 0], lines = [], T = null;
  const cam = { turn: -0.7, tilt: 0.6, dist: 1, at: [0, 0, 0] };

  function setTerrain(terrain) {
    T = terrain;
    const { z, rows, cols, cell } = terrain;
    const step = Math.ceil(Math.sqrt((rows * cols) / MAX_VERTS)), R = Math.ceil(rows / step), C = Math.ceil(cols / step);
    const v = new Float32Array(R * C * 5), ix = new Uint32Array((R - 1) * (C - 1) * 6);
    let low = Infinity, high = -Infinity;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const rr = Math.min(r * step, rows - 1), cc = Math.min(c * step, cols - 1), h = z[rr * cols + cc], o = (r * C + c) * 5;
      v[o] = (cc + 0.5) * cell; v[o + 1] = h; v[o + 2] = (rr + 0.5) * cell; v[o + 3] = (cc + 0.5) / cols; v[o + 4] = (rr + 0.5) / rows;
      if (h < low) low = h; if (h > high) high = h;
    }
    let k = 0;
    for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
      const a = r * C + c;
      ix[k++] = a; ix[k++] = a + C; ix[k++] = a + 1; ix[k++] = a + 1; ix[k++] = a + C; ix[k++] = a + C + 1;
    }
    gl.bindVertexArray(ground);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    count = ix.length; size = Math.max(cols, rows) * cell;
    centre = [(cols * cell) / 2, (low + high) / 2, (rows * cell) / 2];
    fit(false);
  }

  function setObjects(tris) {
    corners = tris.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, thingBuf); gl.bufferData(gl.ARRAY_BUFFER, tris, gl.STATIC_DRAW);
  }

  function fit(repaint = true) {                                            // the whole terrain, from the south-west
    Object.assign(cam, { turn: -0.7, tilt: 0.6, dist: size * 1.9, at: [...centre] });
    if (repaint) paint();
  }

  /** picture: the ground's image; place: [x, y, z] of the chosen place; sun: {elevation, azimuth}; colours: of the
   *  objects' faces, 3 bytes a corner */
  function draw(picture, place, sun, colours) {
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.bufferData(gl.ARRAY_BUFFER, colours, gl.DYNAMIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    const [x, y, z] = place, pin = size * 0.04;
    lines = [{ col: [0.15, 0.14, 0.12, 1], pts: [x, y, z, x, y + pin, z] }];
    if (sun.elevation > 0) {                                                // a line from the place towards the sun
      const e = (sun.elevation * Math.PI) / 180, a = (sun.azimuth * Math.PI) / 180, L = size * 0.3;
      lines.push({ col: [0.88, 0.13, 0.54, 1], pts: [x, y + pin, z, x + L * Math.sin(a) * Math.cos(e), y + pin + L * Math.sin(e), z - L * Math.cos(a) * Math.cos(e)] });
    }
    paint();
  }

  const eye = () => [cam.at[0] + cam.dist * Math.cos(cam.tilt) * Math.sin(cam.turn), cam.at[1] + cam.dist * Math.sin(cam.tilt),
                     cam.at[2] + cam.dist * Math.cos(cam.tilt) * Math.cos(cam.turn)];

  function paint() {
    const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || !count) return;
    canvas.width = w * dpr; canvas.height = h * dpr;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.uniformMatrix4fv(uM, false, multiply(perspective(FOV, w / h, size * 0.005, size * 30), lookAt(eye(), cam.at)));
    gl.uniform4f(uCol, 0, 0, 0, 0);
    gl.bindVertexArray(ground); gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    if (corners) { gl.uniform4f(uCol, 0, 0, 0, -1); gl.bindVertexArray(things); gl.drawArrays(gl.TRIANGLES, 0, corners); }
    gl.bindVertexArray(marks); gl.bindBuffer(gl.ARRAY_BUFFER, markBuf);
    for (const l of lines) {
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(l.pts), gl.DYNAMIC_DRAW);
      gl.uniform4f(uCol, ...l.col); gl.drawArrays(gl.LINES, 0, 2);
    }
  }

  // ---- what is under the cursor
  function basis() {
    const e = eye(), f = unit([cam.at[0] - e[0], cam.at[1] - e[1], cam.at[2] - e[2]]), s = unit([-f[2], 0, f[0]]);
    return { e, f, s, u: [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]] };
  }
  function ray(clientX, clientY) {
    const r = canvas.getBoundingClientRect(), t = Math.tan(FOV / 2), { e, f, s, u } = basis();
    const nx = (((clientX - r.left) / r.width) * 2 - 1) * t * (r.width / r.height), ny = (1 - ((clientY - r.top) / r.height) * 2) * t;
    return { e, d: unit([f[0] + s[0] * nx + u[0] * ny, f[1] + s[1] * nx + u[1] * ny, f[2] + s[2] * nx + u[2] * ny]) };
  }
  /** What is under the cursor: { point, cell } of the ground, { point, n } of an object, or null. A march along the ray in half-cell steps. */
  function pick(clientX, clientY) {
    if (!T) return null;
    const { e, d } = ray(clientX, clientY), { z, rows, cols, cell } = T, step = cell / 2, thing = meetObject(e, d);
    for (let t = 0; t < cam.dist * 4 + size; t += step) {
      if (thing && t >= thing.t) return { point: e.map((v, i) => v + d[i] * thing.t), n: thing.n };
      const x = e[0] + d[0] * t, y = e[1] + d[1] * t, zz = e[2] + d[2] * t, c = Math.floor(x / cell), r = Math.floor(zz / cell);
      if (c >= 0 && r >= 0 && c < cols && r < rows && y <= z[r * cols + c]) return { point: [x, z[r * cols + c], zz], cell: r * cols + c };
    }
    return null;
  }

  function zoom(k, clientX, clientY) {                                      // towards what is under the cursor
    const d = Math.min(size * 8, Math.max(size * 0.03, cam.dist * k)), ratio = d / cam.dist;
    const hit = clientX === undefined ? null : pick(clientX, clientY);
    if (hit) cam.at = cam.at.map((v, i) => hit.point[i] + (v - hit.point[i]) * ratio);
    cam.dist = d;
    paint();
  }

  // ---- the pointer
  let down = null;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); });   // no browser autoscroll
  canvas.addEventListener("pointerdown", (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    down = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, button: e.button };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!down || !e.buttons) return;
    if (down.pan) {
      const { s, u } = basis(), k = (2 * cam.dist * Math.tan(FOV / 2)) / canvas.clientHeight;
      cam.at = cam.at.map((v, i) => v - s[i] * e.movementX * k + u[i] * e.movementY * k);
    } else {
      cam.turn -= e.movementX * 0.006;
      cam.tilt = Math.min(1.55, Math.max(0.05, cam.tilt + e.movementY * 0.006));
    }
    paint();
  });
  canvas.addEventListener("pointerup", (e) => {
    const click = down && down.button === 0 && !down.pan && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6;
    down = null;
    const hit = click && pick(e.clientX, e.clientY);
    if (hit) onPick(hit);
  });
  canvas.addEventListener("dblclick", (e) => {
    const hit = pick(e.clientX, e.clientY);
    if (hit) { cam.at = hit.point; paint(); }
  });
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
  return { setTerrain, setObjects, draw, fit, zoom };
}

const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
// column-major 4 x 4 matrices
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), d = near - far;
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / d, -1, 0, 0, (2 * far * near) / d, 0];
}
function lookAt(eye, at) {
  const f = unit([at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]]), s = unit([-f[2], 0, f[0]]);   // s = f x up, up = +y
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
  const dot = (a) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, dot(s), dot(u), -dot(f), 1];
}
function multiply(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
