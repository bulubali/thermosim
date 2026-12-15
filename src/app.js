'use strict';
/* ThermoSim — 2D heat diffusion lab.
 * Solves dT/dt = alpha * laplacian(T) on a 120x80 grid of 2 mm cells with an
 * explicit FTCS finite-difference scheme. Face diffusivity between two cells
 * is the arithmetic mean of the two cell diffusivities (flux continuity).
 * Fixed cells are Dirichlet boundaries; domain edges are zero-flux (Neumann).
 * dt is chosen automatically so r = alpha_max * dt / dx^2 <= 0.225 (< 0.25).
 */

const W = 120, H = 80, DX = 2; // mm per cell; plate is 240 x 160 mm
const AMBIENT = 20, HOT = 100, COLD = 0;
const MATERIALS = {
  copper:    { alpha: 111,   label: 'Copper' },
  aluminium: { alpha: 97,    label: 'Aluminium' },
  steel:     { alpha: 17,    label: 'Steel' },
  glass:     { alpha: 0.34,  label: 'Glass' },
  water:     { alpha: 0.143, label: 'Water' },
  insulator: { alpha: 0.02,  label: 'Insulator' },
};
const N = W * H;

let T = new Float32Array(N).fill(AMBIENT);
let Tn = new Float32Array(N);
let alpha = new Float32Array(N);
let fixed = new Int8Array(N);       // 0 = free, 1 = fixed temperature
let fixedVal = new Float32Array(N);
let matName = new Array(N).fill('steel');

let running = false;
let simTime = 0;
let totalSteps = 0;
let speed = 1;
let tool = 'steel';
let brush = 3;
let probes = []; // {x, y, color, history: [{t, v}]}
const PROBE_COLORS = ['#ff5252', '#40c4ff', '#ffd740'];

const plate = document.getElementById('plate');
const pctx = plate.getContext('2d');
const off = document.createElement('canvas');
off.width = W; off.height = H;
const octx = off.getContext('2d');
const img = octx.createImageData(W, H);
const chart = document.getElementById('chart');
const cctx = chart.getContext('2d');

function idx(x, y) { return y * W + x; }

function setMaterial(x, y, name) {
  const i = idx(x, y);
  matName[i] = name;
  alpha[i] = MATERIALS[name].alpha;
  fixed[i] = 0;
}
function setFixed(x, y, value) {
  const i = idx(x, y);
  fixed[i] = 1;
  fixedVal[i] = value;
  T[i] = value;
}
function fillMaterial(name) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) setMaterial(x, y, name);
  resetTemps();
}
function resetTemps() {
  T.fill(AMBIENT);
  for (let i = 0; i < N; i++) if (fixed[i]) T[i] = fixedVal[i];
  simTime = 0; totalSteps = 0;
  probes.forEach((p) => { p.history = []; });
  const status = document.getElementById('exportStatus');
  if (status) status.textContent = '';
}

function maxAlpha() {
  let m = 0;
  for (let i = 0; i < N; i++) if (!fixed[i] && alpha[i] > m) m = alpha[i];
  return m;
}
function computeDt() {
  const am = maxAlpha();
  if (am <= 0) return 0.01;
  return 0.9 * (DX * DX) / (4 * am); // r = 0.225 safety margin
}

function step(dt) {
  const c = dt / (DX * DX);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      if (fixed[i]) { Tn[i] = fixedVal[i]; continue; }
      const tc = T[i];
      let flux = 0;
      // zero-flux edges: a missing neighbour contributes alpha_face*(tc-tc)=0
      if (x > 0)     { const a = 0.5 * (alpha[i] + alpha[i - 1]); flux += a * (T[i - 1] - tc); }
      if (x < W - 1) { const a = 0.5 * (alpha[i] + alpha[i + 1]); flux += a * (T[i + 1] - tc); }
      if (y > 0)     { const a = 0.5 * (alpha[i] + alpha[i - W]); flux += a * (T[i - W] - tc); }
      if (y < H - 1) { const a = 0.5 * (alpha[i] + alpha[i + W]); flux += a * (T[i + W] - tc); }
      Tn[i] = tc + c * flux;
    }
  }
  const swap = T; T = Tn; Tn = swap;
  simTime += dt;
  totalSteps++;
}

function advance(simSeconds) {
  const dt = computeDt();
  let steps = Math.max(1, Math.round(simSeconds / dt));
  const CAP = 6000;
  if (steps > CAP) steps = CAP;
  for (let s = 0; s < steps; s++) step(dt);
  sampleProbes();
  return dt;
}

function sampleProbes() {
  probes.forEach((p) => {
    p.history.push({ t: simTime, v: T[idx(p.x, p.y)] });
    if (p.history.length > 4000) p.history.shift();
  });
}

function probeSampleCount() {
  return probes.reduce((n, p) => n + p.history.length, 0);
}

/* Build the probe-history CSV: one row per recorded sample time (union across
 * probes, so a probe added later simply has blanks before it existed), one
 * column per probe. Header carries each probe's cell position and material,
 * e.g. probe1_x30_y40_copper_C, so the file is self-describing in a report. */
function buildProbeCsv() {
  if (!probes.length) return null;
  const times = new Set();
  probes.forEach((p) => p.history.forEach((s) => times.add(s.t)));
  if (!times.size) return null;
  const sorted = [...times].sort((a, b) => a - b);
  const header = ['time_s', ...probes.map((p, k) =>
    `probe${k + 1}_x${p.x}_y${p.y}_${matName[idx(p.x, p.y)]}_C`)].join(',');
  const byTime = probes.map((p) => {
    const m = new Map();
    p.history.forEach((s) => m.set(s.t, s.v));
    return m;
  });
  const lines = [header];
  for (const t of sorted) {
    lines.push([t.toFixed(3), ...byTime.map((m) => (m.has(t) ? m.get(t).toFixed(2) : ''))].join(','));
  }
  return lines.join('\n') + '\n';
}

function exportProbeCsv() {
  const status = document.getElementById('exportStatus');
  const csv = buildProbeCsv();
  if (!csv) {
    if (status) status.textContent = 'Run the simulation first — no probe samples yet.';
    return null;
  }
  const rows = csv.trim().split('\n').length - 1;
  const filename = 'thermosim-probe-history.csv';
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (status) {
    status.textContent = `Exported ${filename} · ${rows} rows · ${probes.length} probe${probes.length > 1 ? 's' : ''} · t = 0–${simTime.toFixed(1)} s`;
  }
  return { filename, rows, probes: probes.length };
}

function stats() {
  let sum = 0, mx = -Infinity;
  for (let i = 0; i < N; i++) { sum += T[i]; if (T[i] > mx) mx = T[i]; }
  const dt = computeDt();
  return {
    time: simTime, mean: sum / N, max: mx, dt,
    r: maxAlpha() * dt / (DX * DX), steps: totalSteps,
  };
}

/* ---------- colour map: black -> purple -> red -> orange -> yellow -> white */
const STOPS = [
  [0.0, 0, 0, 0], [0.18, 38, 10, 84], [0.38, 140, 20, 60],
  [0.55, 215, 48, 39], [0.72, 244, 140, 40], [0.88, 253, 231, 120], [1.0, 255, 255, 255],
];
function colorFor(t01) {
  const v = Math.min(1, Math.max(0, t01));
  for (let s = 1; s < STOPS.length; s++) {
    if (v <= STOPS[s][0]) {
      const [v0, r0, g0, b0] = STOPS[s - 1];
      const [v1, r1, g1, b1] = STOPS[s];
      const f = (v - v0) / (v1 - v0 || 1);
      return [r0 + (r1 - r0) * f, g0 + (g1 - g0) * f, b0 + (b1 - b0) * f];
    }
  }
  return [255, 255, 255];
}

function render() {
  const d = img.data;
  for (let i = 0; i < N; i++) {
    const [r, g, b] = colorFor((T[i] - COLD) / (HOT - COLD));
    d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  pctx.imageSmoothingEnabled = true;
  pctx.clearRect(0, 0, plate.width, plate.height);
  pctx.drawImage(off, 0, 0, plate.width, plate.height);
  // material tint markers for fixed cells
  pctx.fillStyle = 'rgba(255,255,255,0.85)';
  // probes
  const sx = plate.width / W, sy = plate.height / H;
  probes.forEach((p, k) => {
    pctx.beginPath();
    pctx.arc((p.x + 0.5) * sx, (p.y + 0.5) * sy, 9, 0, Math.PI * 2);
    pctx.fillStyle = p.color;
    pctx.fill();
    pctx.lineWidth = 2.5; pctx.strokeStyle = '#111'; pctx.stroke();
    pctx.fillStyle = '#111';
    pctx.font = 'bold 12px sans-serif';
    pctx.fillText(String(k + 1), (p.x + 0.5) * sx - 3.5, (p.y + 0.5) * sy + 4);
  });
}

function drawChart() {
  const w = chart.width, h = chart.height;
  cctx.clearRect(0, 0, w, h);
  cctx.fillStyle = '#10131a';
  cctx.fillRect(0, 0, w, h);
  cctx.strokeStyle = '#2a2f3a';
  cctx.fillStyle = '#8b93a5';
  cctx.font = '11px sans-serif';
  for (let tv = 0; tv <= 100; tv += 25) {
    const y = h - 8 - (tv / 100) * (h - 22);
    cctx.beginPath(); cctx.moveTo(34, y); cctx.lineTo(w - 6, y); cctx.stroke();
    cctx.fillText(tv + '°', 6, y + 3);
  }
  const windowSec = 120;
  const t1 = Math.max(windowSec, simTime), t0 = t1 - windowSec;
  probes.forEach((p) => {
    cctx.beginPath();
    cctx.strokeStyle = p.color;
    cctx.lineWidth = 2;
    let started = false;
    for (const s of p.history) {
      if (s.t < t0) continue;
      const x = 34 + ((s.t - t0) / windowSec) * (w - 42);
      const y = h - 8 - (s.v / 100) * (h - 22);
      if (!started) { cctx.moveTo(x, y); started = true; } else cctx.lineTo(x, y);
    }
    cctx.stroke();
  });
  cctx.fillStyle = '#8b93a5';
  cctx.fillText('last ' + windowSec + ' s of simulated time', w - 190, 14);
}

function updatePanel() {
  const s = stats();
  document.getElementById('statTime').textContent = s.time.toFixed(1) + ' s';
  document.getElementById('statMean').textContent = s.mean.toFixed(1) + ' °C';
  document.getElementById('statMax').textContent = s.max.toFixed(1) + ' °C';
  document.getElementById('statDt').textContent = s.dt.toFixed(4) + ' s';
  document.getElementById('statR').textContent = s.r.toFixed(3) + ' (≤ 0.25 ✓)';
  document.getElementById('statSteps').textContent = String(s.steps);
  const btnExport = document.getElementById('btnExportCsv');
  if (btnExport) btnExport.disabled = probeSampleCount() === 0;
  const ro = document.getElementById('probeReadouts');
  if (!probes.length) {
    ro.innerHTML = '<em>No probes yet — pick the Probe tool and click the plate.</em>';
  } else {
    ro.innerHTML = probes.map((p, k) =>
      `<span class="probe-chip" style="border-color:${p.color}">Probe ${k + 1}: <strong>${T[idx(p.x, p.y)].toFixed(1)} °C</strong> · ${matName[idx(p.x, p.y)]}</span>`
    ).join('');
  }
}

/* ---------- presets ---------- */
function disc(cx, cy, r, fn) {
  for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) fn(x, y);
}
const PRESETS = {
  blank() { fillMaterial('steel'); probes = []; },
  junction() {
    fillMaterial('steel');
    for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) setMaterial(x, y, 'copper');
    for (let y = 0; y < H; y++) { setFixed(0, y, HOT); setFixed(W - 1, y, COLD); }
    resetTemps();
    probes = [
      { x: 30, y: 40, color: PROBE_COLORS[0], history: [] },
      { x: 90, y: 40, color: PROBE_COLORS[1], history: [] },
    ];
  },
  hotspot() {
    fillMaterial('aluminium');
    disc(60, 40, 5, (x, y) => setFixed(x, y, HOT));
    resetTemps();
    probes = [
      { x: 75, y: 40, color: PROBE_COLORS[0], history: [] },
      { x: 95, y: 40, color: PROBE_COLORS[1], history: [] },
    ];
  },
  pocket() {
    fillMaterial('steel');
    for (let y = 22; y < 58; y++) for (let x = 42; x < 78; x++)
      if (x < 46 || x > 73 || y < 26 || y > 53) setMaterial(x, y, 'insulator');
    disc(60, 40, 4, (x, y) => setFixed(x, y, HOT));
    disc(12, 40, 4, (x, y) => setFixed(x, y, HOT));
    resetTemps();
    probes = [
      { x: 60, y: 30, color: PROBE_COLORS[0], history: [] },
      { x: 20, y: 40, color: PROBE_COLORS[1], history: [] },
    ];
  },
};

/* ---------- interaction ---------- */
function cellFromEvent(e) {
  const r = plate.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * W);
  const y = Math.floor(((e.clientY - r.top) / r.height) * H);
  return { x: Math.min(W - 1, Math.max(0, x)), y: Math.min(H - 1, Math.max(0, y)) };
}
let painting = false;
function applyTool(x, y) {
  if (tool === 'probe') {
    if (probes.length >= 3) probes.shift();
    probes.push({ x, y, color: PROBE_COLORS[probes.length % 3], history: [] });
    sampleProbes();
    return;
  }
  const r = brush - 1;
  for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    if (tool === 'hot') setFixed(xx, yy, HOT);
    else if (tool === 'cold') setFixed(xx, yy, COLD);
    else if (tool === 'erase') { setMaterial(xx, yy, 'steel'); T[idx(xx, yy)] = AMBIENT; }
    else setMaterial(xx, yy, tool);
  }
}
plate.addEventListener('pointerdown', (e) => {
  const { x, y } = cellFromEvent(e);
  if (tool === 'probe') { applyTool(x, y); render(); updatePanel(); drawChart(); return; }
  painting = true;
  applyTool(x, y);
  render(); updatePanel();
});
plate.addEventListener('pointermove', (e) => {
  if (!painting) return;
  const { x, y } = cellFromEvent(e);
  applyTool(x, y);
  render(); updatePanel();
});
window.addEventListener('pointerup', () => { painting = false; });

document.getElementById('tools').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tool]');
  if (!b) return;
  tool = b.dataset.tool;
  document.querySelectorAll('#tools button').forEach((x) => x.classList.toggle('active', x === b));
});
document.querySelectorAll('button[data-preset]').forEach((b) => {
  b.addEventListener('click', () => {
    PRESETS[b.dataset.preset]();
    running = false;
    document.getElementById('btnPlay').textContent = '▶ Run';
    render(); updatePanel(); drawChart();
  });
});
const btnPlay = document.getElementById('btnPlay');
btnPlay.addEventListener('click', () => {
  running = !running;
  btnPlay.textContent = running ? '⏸ Pause' : '▶ Run';
});
document.getElementById('btnExportCsv').addEventListener('click', exportProbeCsv);
document.getElementById('btnStep').addEventListener('click', () => { advance(0.5); render(); updatePanel(); drawChart(); });
document.getElementById('btnReset').addEventListener('click', () => { resetTemps(); render(); updatePanel(); drawChart(); });
document.getElementById('speed').addEventListener('input', (e) => {
  speed = parseFloat(e.target.value);
  document.getElementById('speedVal').textContent = speed + '×';
});
document.getElementById('brush').addEventListener('input', (e) => {
  brush = parseInt(e.target.value, 10);
  document.getElementById('brushVal').textContent = brush;
});

/* ---------- main loop ---------- */
let lastTs = 0;
function loop(ts) {
  if (running) {
    const realDt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    advance(realDt * speed * 4); // 4 sim-seconds per real second at 1x, so change is visible
    render(); updatePanel(); drawChart();
  }
  lastTs = ts;
  requestAnimationFrame(loop);
}

/* ---------- init + test API ---------- */
PRESETS.junction();
render(); updatePanel(); drawChart();
requestAnimationFrame(loop);

window.__thermosim = {
  stats, advance, PRESETS,
  refresh() { render(); updatePanel(); drawChart(); },
  setRunning(v) { running = v; btnPlay.textContent = v ? '⏸ Pause' : '▶ Run'; },
  isRunning: () => running,
  probeTemps: () => probes.map((p) => T[idx(p.x, p.y)]),
  probeCount: () => probes.length,
  probeSampleCount,
  buildProbeCsv,
  exportProbeCsv,
  probeHistories: () => probes.map((p) => ({ x: p.x, y: p.y, material: matName[idx(p.x, p.y)], samples: p.history.length })),
  materialAt: (x, y) => matName[idx(x, y)],
  paint: (t, x, y) => { tool = t; applyTool(x, y); },
  tempAt: (x, y) => T[idx(x, y)],
};
