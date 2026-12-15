# Devpost submission — STEM for Tomorrow 2026

> Copy-paste source for the Devpost form. Fields follow the official "What to Submit" list on https://stem-for-tomorrow.devpost.com/ (re-verified 2026-12-08).

## Project Title

**ThermoSim — 2D Heat Diffusion Lab**

## Project Description

**The problem.** Heat conduction is one of the first PDEs engineering students meet — and one of the hardest to develop intuition for. Textbooks show the heat equation `∂T/∂t = α∇²T` and a few static contour plots, but students rarely *see* why a copper pan heats evenly while a steel one develops hot spots, or why a thin layer of insulation can hold back so much heat. The variable that controls everything, thermal diffusivity α, stays an abstract number in a table.

**The solution.** ThermoSim is an interactive laboratory that solves the heat equation numerically, live, in the browser. You paint a 240 × 160 mm plate out of real materials — copper, aluminium, steel, glass, water, insulator — place 100 °C heat sources and 0 °C cold sinks anywhere, drop in up to three temperature probes, and watch the temperature field evolve as the true numerical solution. Three presets isolate the key ideas: a copper|steel junction (same equation, same boundaries — only α differs, and the heat front visibly races through copper while the steel side is still cold), a hot spot on aluminium (radially symmetric diffusion), and an insulated pocket (two identical sources, one trapped inside an insulation ring — the working principle of building and spacecraft insulation, made visible).

**Intended impact.** ThermoSim turns a formula into an experiment. It is aimed at high-school and undergraduate physics/engineering teaching and at anyone who designs things that get hot — heatsinks, cookware, battery packs, building envelopes. It runs anywhere a browser runs, with no install, no account and no cost, which matches the hackathon's goal of making innovation accessible regardless of background or location.

## Technical Implementation

- **Physics.** Fourier heat conduction in 2D. Each material carries its published thermal diffusivity (copper 111, aluminium 97, steel 17, glass 0.34, water 0.143 mm²/s; the insulator uses α ≈ 0.02). Painted heat sources / cold sinks are fixed-temperature (Dirichlet) cells; the outer boundary is insulated (zero-flux Neumann).
- **Numerics.** Explicit FTCS finite differences on a 120 × 80 grid of 2 mm cells. For heterogeneous media the diffusivity at each cell face is the arithmetic mean of the two adjacent cells, keeping heat flux continuous across material interfaces.
- **Stability, enforced and displayed.** Explicit schemes are unstable unless `r = α·dt/dx² ≤ 0.25`. ThermoSim scans the plate for the largest α and sets `dt` automatically with a 10 % safety margin (r = 0.225); the live stats panel shows sim time, mean/max temperature, dt, r and step count, so the numerics are transparent to the user.
- **Rendering & interaction.** The temperature field is rendered cell-by-cell through an offscreen canvas with an iron-style colour map; probes sample the field and their histories are drawn on a scrolling strip chart. Pointer painting supports six materials, sources, sinks, probes and an eraser, with adjustable brush size and simulation speed.
- **Stack.** Vanilla HTML, CSS and JavaScript — no frameworks, no libraries, no build step. One command (`./start.sh`) serves it locally; it also runs straight from the file system.
- **Testing.** A 34-case automated suite (Node + Chrome DevTools Protocol) drives the real page and asserts physics properties — radial symmetry of the hot-spot solution to < 0.3 °C, a monotonically decreasing hot→cold temperature profile after a 60 s run, the stability bound, energy bounds (temperature never exceeds the source) — plus every UI control, including the probe CSV export (header, row count, monotone time, last row vs live probe values). 34/34 pass; evidence in `verification.md` and `test-results.json`.

## Inspiration

The project started from a classroom frustration: students can recite that copper's thermal diffusivity is about 6.5× steel's, but almost none can sketch what that means after ten seconds. Existing PDE demos are usually pre-rendered animations or heavyweight tools that need installation and a licence. ThermoSim was built to be the opposite: a real solver, honest about its own numerics (the stability number is on screen, not hidden), that anyone can open and experiment with in seconds.

## What it does (feature summary for the form's "features" field, if present)

Live FTCS heat-equation solver · 6 real materials with published diffusivities · paintable Dirichlet sources/sinks · insulated boundaries · automatic stability-limited time stepping with live r readout · 3 teaching presets · up to 3 probes with live temperature charts · probe-history CSV export for lab reports · speed and brush controls · zero-dependency, runs offline.

## Challenges

- **Stability vs. speed.** Copper's high diffusivity forces a tiny explicit time step (≈ 0.008 s). Making the simulation feel alive without violating the stability bound required sub-stepping many solver steps per animation frame and capping the work per frame.
- **Interfaces.** A naive per-cell α produces wrong fluxes at a copper–steel boundary; switching to face-averaged diffusivity fixed the junction behaviour.
- **Trust.** A simulation nobody can check is just a cartoon. The project therefore ships with an automated test suite that asserts physical properties (symmetry, monotonicity, bounds) rather than only checking that buttons exist.

## What was learned

How much of "materials intuition" is really just one number — α — and how visible that becomes once boundary conditions are held equal. Also that exposing the solver's own stability criterion in the UI turns a limitation of explicit schemes into a teaching moment.

## What's next

- A 1D mode with a live overlay of the analytical error-function solution, so students can watch the numerical solution converge to theory.
- More materials and temperature-dependent diffusivity.
- A "challenge mode" with prediction quizzes (predict the probe reading before you run).
- (Done in v1.1.0: CSV export of probe histories for lab reports — Export probe CSV button in the probes panel.)

## Built with

HTML · CSS · JavaScript (vanilla, no libraries) · Canvas 2D · Node.js + Chrome DevTools Protocol (testing) · FFmpeg (demo video assembly)

## Acknowledgments (required disclosure)

- **Artificial intelligence tools:** This project was designed and implemented with the assistance of an AI coding assistant (Muse, by Meta). The AI assistant helped write the solver/UI code, the automated test suite, the documentation and the demo-video captions under human direction. All physics choices (governing equation, material diffusivities, boundary conditions, stability criterion) are standard textbook material and were verified by the automated tests described above. In line with the official rules, AI-assisted development is disclosed here, and the submitted work — project concept, solver design, presets and verification approach — was produced during the hackathon period.
- **External resources:** No third-party code, libraries, frameworks, APIs, images or assets were used; the application is original code written for this hackathon. Thermal diffusivity values are standard published physical constants (textbook values for copper, aluminium, steel, glass and water). Fonts are system fonts. The demo video consists of screenshots of the running application assembled with FFmpeg (open-source), with burned-in captions.
- **Pre-existing code:** None. The project was created from scratch during the official hackathon period (event window Nov 30 – Dec 19, 2026).

## Links (to fill in at submission time)

- **GitHub repository:** <to be added by the participant after pushing this folder>
- **Demo video:** upload `demo.mp4` (3:28) to the Devpost video field / linked video host
- **Project website (optional):** <optional — the app can be hosted as a static site from `src/`>
