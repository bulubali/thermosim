# ThermoSim — 2D Heat Diffusion Lab

An interactive physics laboratory that solves the **2D heat equation** live in the browser. Paint a plate out of real materials, place heat sources and cold sinks, drop in temperature probes, and watch heat diffuse — every pixel is the actual numerical solution, not an animation.

**Track:** Mathematics & Physics (computational modeling & simulation) · also relevant to Engineering & Infrastructure (thermal design / insulation).

## Run it (one command)

```bash
./start.sh          # serves the app at http://127.0.0.1:8770/
```

No build step, no dependencies, no network needed. Or simply open `src/index.html` in any modern browser.

## What it does

- **Real solver, real units.** Explicit FTCS finite-difference solution of `∂T/∂t = α∇²T` on a 120 × 80 grid of 2 mm cells (a 240 × 160 mm plate), using published thermal diffusivities: copper 111, aluminium 97, steel 17, glass 0.34, water 0.143 mm²/s, plus a near-zero-α insulator.
- **Heterogeneous materials.** At a material interface the face diffusivity is the average of the two neighbouring cells, so heat flux is continuous across e.g. a copper–steel junction.
- **Boundary conditions you can paint.** Heat sources (100 °C) and cold sinks (0 °C) are Dirichlet cells; the plate edges are insulated (zero-flux Neumann).
- **Guaranteed stability.** The time step is chosen automatically from the fastest material present so that `r = α·dt/dx² = 0.225 ≤ 0.25`, with the live value shown on the stats panel. The explicit scheme cannot blow up.
- **Probes, charting & CSV export.** Place up to 3 probes; their temperature histories are plotted live over a scrolling 120 s window, and the **Export probe CSV** button downloads every recorded sample (time + one column per probe, position and material in the header) for lab reports and spreadsheets.
- **Three presets** that each teach one idea: copper|steel junction (diffusivity contrast), hot spot on aluminium (radial diffusion & symmetry), insulated pocket (how insulation traps heat).
- **Full paint toolbox:** six materials, sources, sinks, probes, eraser, adjustable brush and simulation speed.

## Verify it

```bash
npm run test:smoke   # 34 automated checks in headless Chromium + screenshot capture
bash tools/make_video.sh   # rebuild demo.mp4 from the captured frames
```

The test suite checks physics, not just UI: radial symmetry of the hot-spot solution (< 0.3 °C asymmetry), a monotonically decreasing hot→cold profile after a 60 s run, the stability bound, probe behaviour, and all controls. Latest results: `test-results.json`, narrative record in `verification.md`.

## Files

| Path | Contents |
|---|---|
| `src/index.html`, `src/styles.css`, `src/app.js` | The application (vanilla HTML/CSS/JS, zero libraries) |
| `start.sh` | One-command local server |
| `tools/capture_and_test.mjs` | Automated physics/UI test + screenshot capture (Chrome DevTools Protocol) |
| `tools/make_video.sh` | Assembles `demo.mp4` from screenshots + captions |
| `captions.srt`, `script.md` | Demo-video captions and narration script |
| `submission.md` | Devpost submission text (description, technical implementation, acknowledgments) |
| `checklist.md` | Rule-by-rule compliance check + submission checklist |
| `verification.md` | Test evidence and observed values |

## License

MIT. Built for STEM for Tomorrow 2026. AI assistance disclosure is in `submission.md` (Acknowledgments), as the official rules require.
