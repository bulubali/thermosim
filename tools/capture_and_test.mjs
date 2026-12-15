import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src');
const framesDir = path.join(root, 'video_frames');
const debugPort = 9223 + Math.floor(Math.random() * 500);
const chromePath = process.env.CHROME_BIN || '/opt/meta-chromium/chrome';
// NOTE: this hardened Chromium build blocks page-initiated navigation to
// 127.0.0.1 (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS), so the automated
// run loads the app over file:// instead. The HTTP start path (start.sh)
// is verified separately with curl; the app itself is identical either way.
const baseUrl = `file://${srcDir}/index.html`;

await mkdir(framesDir, { recursive: true });

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function waitFor(fn, label, timeout = 20000) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) { lastError = error; }
    await wait(250);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.eventWaiters = new Map();
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method && this.eventWaiters.has(msg.method)) {
        const waiters = this.eventWaiters.get(msg.method);
        this.eventWaiters.delete(msg.method);
        waiters.forEach((resolve) => resolve(msg.params));
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method) {
    return new Promise((resolve) => {
      const waiters = this.eventWaiters.get(method) || [];
      waiters.push(resolve);
      this.eventWaiters.set(method, waiters);
    });
  }
  close() { this.ws.close(); }
}

const children = [];
function launch(command, args, options = {}) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
  children.push(child);
  child.stderr.on('data', (chunk) => process.stderr.write(chunk));
  return child;
}

async function main() {
  if (!existsSync(chromePath)) throw new Error(`Chrome not found at ${chromePath}`);

  // This Chromium build requires a Hatch WebGL domain-policy file + its SHA-256 at startup.
  const policyPath = '/tmp/thermosim-webgl-policy.txt';
  const policyContent = 'hatch-webgl-allowed-domains-v1\nexample.com\n';
  await writeFile(policyPath, policyContent);
  const policySha = createHash('sha256').update(policyContent).digest('hex');

  const userDataDir = `/tmp/thermosim-cdp-${Date.now()}`;
  launch(chromePath, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--hatch-webgl-allowed-domains-file=${policyPath}`,
    `--hatch-webgl-allowed-domains-sha256=${policySha}`,
    '--hide-scrollbars',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1280,720',
    baseUrl
  ]);

  const target = await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    if (!response.ok) return null;
    const targets = await response.json();
    return targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || null;
  }, 'Chrome DevTools target');

  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false
  });

  const evaluate = async (expression) => {
    const result = await cdp.send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Runtime evaluation failed');
    }
    return result.result.value;
  };

  const screenshot = async (name) => {
    await wait(400);
    const result = await cdp.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: false
    });
    await writeFile(path.join(framesDir, name), Buffer.from(result.data, 'base64'));
  };

  const scrollTo = async (selector) => {
    await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 8);
      window.scrollTo({ top, behavior: 'instant' });
      return top;
    })()`);
    await wait(450);
  };

  // Advance the simulation in small chunks so probe history gets many samples.
  // advance() only computes; refresh() repaints canvas, stats and chart.
  const runChunks = async (totalSeconds, chunk = 0.5) => {
    await evaluate(`(() => {
      const T = window.__thermosim;
      const n = Math.round(${totalSeconds} / ${chunk});
      for (let i = 0; i < n; i++) T.advance(${chunk});
      T.refresh();
      return T.stats().time;
    })()`);
  };
  const applyPreset = async (name) => {
    await evaluate(`window.__thermosim.PRESETS[${JSON.stringify(name)}](); window.__thermosim.refresh(); true`);
  };

  await waitFor(async () => await evaluate('document.readyState') === 'complete', 'page load');
  await waitFor(async () => await evaluate('Boolean(window.__thermosim)'), 'thermosim API');

  const results = [];
  const check = (name, condition, details = '') => {
    results.push({ name, passed: Boolean(condition), details: String(details) });
    if (!condition) throw new Error(`Check failed: ${name} ${details}`);
  };

  /* ---- 1. Load & default preset ---- */
  check('Page title is ThermoSim', await evaluate('document.title.includes("ThermoSim")'), await evaluate('document.title'));
  const initState = await evaluate(`({
    copper: window.__thermosim.materialAt(10, 40),
    steel: window.__thermosim.materialAt(100, 40),
    probes: window.__thermosim.probeCount(),
    time: window.__thermosim.stats().time
  })`);
  check('Default preset is the copper|steel junction', initState.copper === 'copper' && initState.steel === 'steel', JSON.stringify(initState));
  check('Default preset places 2 probes', initState.probes === 2, JSON.stringify(initState));
  await screenshot('01-home.png');

  /* ---- 2. Stability & solver stats ---- */
  const s0 = await evaluate('window.__thermosim.stats()');
  check('Stability parameter r <= 0.25', s0.r <= 0.25 && s0.r > 0, `r=${s0.r}`);
  check('dt is positive and finite', s0.dt > 0 && Number.isFinite(s0.dt), `dt=${s0.dt}`);

  /* ---- 3. Run the junction: copper side must warm faster ---- */
  await runChunks(10);
  const s1 = await evaluate('window.__thermosim.stats()');
  const probes1 = await evaluate('window.__thermosim.probeTemps()');
  check('Sim time advanced to ~10 s', Math.abs(s1.time - 10) < 0.6, `time=${s1.time}`);
  check('Copper probe warmer than steel probe', probes1[0] > probes1[1] + 10, JSON.stringify(probes1));
  // Diffusion length in copper after 10 s is sqrt(111*10) ~ 33 mm; the probe sits
  // 60 mm from the hot edge, so a rise to the mid-30s (vs 20 C ambient) is the
  // physically expected magnitude, while the steel-side probe should be ~ambient.
  check('Copper probe has warmed well above ambient', probes1[0] > 30, JSON.stringify(probes1));
  check('Steel probe still near ambient after 10 s', probes1[1] < 22, JSON.stringify(probes1));
  check('Max temperature never exceeds the 100 C source', s1.max <= 100.001, `max=${s1.max}`);
  await scrollTo('.canvas-wrap');
  await screenshot('02-junction-running.png');

  /* ---- 4. Probe chart state ---- */
  await runChunks(10);
  const probes2 = await evaluate('window.__thermosim.probeTemps()');
  // Copper probe must keep rising; the steel probe may drift slightly DOWN because
  // the 0 C cold sink on the right edge pulls on it through the steel - that small
  // drift is itself the physics working. Assert rise on copper, near-stillness on steel.
  check('Copper probe keeps rising, steel probe barely moves', probes2[0] > probes1[0] + 5 && Math.abs(probes2[1] - probes1[1]) < 2, JSON.stringify({ probes1, probes2 }));
  await scrollTo('.probes');
  await screenshot('03-probes.png');

  /* ---- 5. Play / pause through the real button ---- */
  await applyPreset('junction');
  await evaluate('document.querySelector("#btnPlay").click(); true');
  await wait(1300);
  const tRun = await evaluate('window.__thermosim.stats().time');
  check('Run button starts the live loop', tRun > 0.5, `time=${tRun}`);
  await evaluate('document.querySelector("#btnPlay").click(); true');
  const tPause1 = await evaluate('window.__thermosim.stats().time');
  await wait(700);
  const tPause2 = await evaluate('window.__thermosim.stats().time');
  check('Pause button freezes sim time', Math.abs(tPause2 - tPause1) < 1e-9, `${tPause1} -> ${tPause2}`);
  const stepBefore = await evaluate('window.__thermosim.stats().time');
  await evaluate('document.querySelector("#btnStep").click(); true');
  const stepAfter = await evaluate('window.__thermosim.stats().time');
  check('Step button advances ~0.5 s', Math.abs((stepAfter - stepBefore) - 0.5) < 0.15, `${stepBefore} -> ${stepAfter}`);

  /* ---- 6. Hot spot symmetry (physics sanity) ---- */
  await applyPreset('hotspot');
  await runChunks(4);
  const sym = await evaluate(`({
    left: window.__thermosim.tempAt(45, 40),
    right: window.__thermosim.tempAt(75, 40),
    up: window.__thermosim.tempAt(60, 25),
    down: window.__thermosim.tempAt(60, 55),
    centre: window.__thermosim.tempAt(60, 40)
  })`);
  check('Hot spot centre is the 100 C source', Math.abs(sym.centre - 100) < 0.01, JSON.stringify(sym));
  check('Radial spread is symmetric left/right', Math.abs(sym.left - sym.right) < 0.6, JSON.stringify(sym));
  check('Radial spread is symmetric up/down', Math.abs(sym.up - sym.down) < 0.6, JSON.stringify(sym));
  check('Heat has spread beyond the source disc', sym.left > 30, JSON.stringify(sym));
  await scrollTo('.canvas-wrap');
  await screenshot('04-hotspot.png');

  /* ---- 7. Insulated pocket traps heat ---- */
  await applyPreset('pocket');
  await runChunks(20);
  const pocket = await evaluate(`({
    inside: window.__thermosim.tempAt(60, 30),
    outsideNear: window.__thermosim.tempAt(20, 40),
    farCorner: window.__thermosim.tempAt(115, 5)
  })`);
  check('Inside the insulated pocket is hot', pocket.inside > 60, JSON.stringify(pocket));
  check('Far corner is still near ambient', pocket.farCorner < 30, JSON.stringify(pocket));
  await scrollTo('.canvas-wrap');
  await screenshot('05-pocket.png');

  /* ---- 8. Paint tools change the model ---- */
  await applyPreset('blank');
  await evaluate(`window.__thermosim.paint('insulator', 60, 10); window.__thermosim.paint('copper', 20, 60); window.__thermosim.refresh(); true`);
  const painted = await evaluate(`({
    ins: window.__thermosim.materialAt(60, 10),
    cop: window.__thermosim.materialAt(20, 60)
  })`);
  check('Paint tool applies insulator', painted.ins === 'insulator', JSON.stringify(painted));
  check('Paint tool applies copper', painted.cop === 'copper', JSON.stringify(painted));
  await evaluate(`window.__thermosim.paint('hot', 30, 40); window.__thermosim.refresh(); true`);
  const hotCell = await evaluate('window.__thermosim.tempAt(30, 40)');
  check('Painted heat source is fixed at 100 C', Math.abs(hotCell - 100) < 0.01, `temp=${hotCell}`);
  await runChunks(8);
  await scrollTo('.canvas-wrap');
  await screenshot('06-painted.png');

  /* ---- 9. Long run: monotone profile across the junction ---- */
  await applyPreset('junction');
  await runChunks(60, 1.0);
  const profile = await evaluate(`[10, 35, 59, 61, 85, 110].map(x => window.__thermosim.tempAt(x, 40))`);
  const monotone = profile.every((v, i) => i === 0 || v <= profile[i - 1] + 0.5);
  check('Long-run temperature profile decreases monotonically hot->cold', monotone, JSON.stringify(profile));
  const sLong = await evaluate('window.__thermosim.stats()');
  check('Stability still holds after long run', sLong.r <= 0.25, `r=${sLong.r}`);
  await scrollTo('.stats');
  await screenshot('07-stats.png');

  /* ---- 10. Science section present ---- */
  const explainText = await evaluate('document.querySelector(".explain").innerText');
  check('Explanation covers the heat equation and FTCS', explainText.includes('FTCS') && explainText.includes('thermal diffusivity'), explainText.slice(0, 120));
  await scrollTo('.explain');
  await screenshot('08-science.png');

  /* ---- 11. Probe-history CSV export ---- */
  await applyPreset('junction');
  await runChunks(10); // 20 chunks of 0.5 s -> 20 samples per probe
  const csvInfo = await evaluate(`(() => {
    const btn = document.querySelector('#btnExportCsv');
    const csv = window.__thermosim.buildProbeCsv();
    const lines = csv.trim().split('\\n');
    const rows = lines.slice(1).map((l) => l.split(',').map(Number));
    const times = rows.map((r) => r[0]);
    return {
      btnExists: Boolean(btn),
      btnEnabled: Boolean(btn) && !btn.disabled,
      header: lines[0],
      rowCount: rows.length,
      monotoneTime: times.every((v, i) => i === 0 || v > times[i - 1]),
      first: rows[0],
      last: rows[rows.length - 1],
      temps: window.__thermosim.probeTemps(),
      sampleCount: window.__thermosim.probeSampleCount(),
    };
  })()`);
  check('CSV export button exists and is enabled with probe data', csvInfo.btnExists && csvInfo.btnEnabled, JSON.stringify(csvInfo));
  check('CSV header names time and both probes with position/material', csvInfo.header === 'time_s,probe1_x30_y40_copper_C,probe2_x90_y40_steel_C', csvInfo.header);
  check('CSV has one row per recorded sample time (20)', csvInfo.rowCount === 20 && csvInfo.sampleCount === 40, JSON.stringify(csvInfo));
  check('CSV time column strictly increases', csvInfo.monotoneTime, JSON.stringify(csvInfo.first) + ' -> ' + JSON.stringify(csvInfo.last));
  check('CSV last row matches live probe temperatures', Math.abs(csvInfo.last[1] - csvInfo.temps[0]) < 0.01 && Math.abs(csvInfo.last[2] - csvInfo.temps[1]) < 0.01, JSON.stringify(csvInfo));
  check('CSV records copper probe warming over the run', csvInfo.last[1] > csvInfo.first[1] + 5, JSON.stringify(csvInfo));
  const csvText = await evaluate('window.__thermosim.buildProbeCsv()');
  await writeFile(path.join(root, 'probe-history-sample.csv'), csvText);
  await evaluate('document.querySelector("#btnExportCsv").click(); true');
  const exportStatus = await evaluate('document.querySelector("#exportStatus").textContent');
  check('Export click reports filename and row count', exportStatus.includes('thermosim-probe-history.csv') && exportStatus.includes('20 rows'), exportStatus);
  await scrollTo('.probes');
  await screenshot('09-csv-export.png');
  await applyPreset('blank');
  const csvEmpty = await evaluate(`({
    disabled: document.querySelector('#btnExportCsv').disabled,
    csv: window.__thermosim.buildProbeCsv()
  })`);
  check('CSV export disabled with no probe samples', csvEmpty.disabled === true && csvEmpty.csv === null, JSON.stringify(csvEmpty));

  const output = {
    testedAt: new Date().toISOString(),
    url: baseUrl,
    browser: chromePath,
    allPassed: results.every((item) => item.passed),
    checks: results,
    observedStates: { initState, s0, s1, probes1, probes2, sym, pocket, painted, profile, sLong, csvInfo, exportStatus, csvEmpty }
  };
  await writeFile(path.join(root, 'test-results.json'), JSON.stringify(output, null, 2));
  console.log(JSON.stringify(output, null, 2));
  cdp.close();
}

try {
  await main();
} finally {
  children.forEach((child) => { try { child.kill('SIGTERM'); } catch {} });
}
