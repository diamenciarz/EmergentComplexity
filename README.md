# Stutorials

Explanations you can play with. **Stutorials** (formerly *Emergent Complexity*) is a desktop and browser app of short lessons with live, interactive simulations, in the spirit of Brilliant but without the quizzes: mathematics, physics, computer science, computer hardware, AI and machine learning, and the world of **simple programs** from Stephen Wolfram's [*A New Kind of Science*](https://www.wolframscience.com/nks/) and the [Wolfram Physics Project](https://www.wolframphysics.org/).

The index is a tree of subjects, topics and sub-topics (`TREE` in `src/categories/registry.ts`). Each node lists its lessons (Learn topics) and simulations, and the home page searches all of them. For simple programs you can pick a rule and an initial condition, watch it evolve step by step, browse the whole rule space as a gallery of thumbnails, and bookmark anything worth coming back to.

## What's in it

| Category | Rule space | What you can do |
| --- | --- | --- |
| Elementary cellular automata | 256 rules (k=2, r=1) | Explore any rule from a single cell, a random row or a custom pattern; see the rule icon and its mirror/complement equivalents; gallery of all 256 rules, filterable to the 88 symmetry classes |
| Three-colour totalistic automata | 2,187 codes (k=3, r=1) | Same explorer and a lazily rendered gallery of every code |
| Spatial hypergraphs | Any Wolfram-model rule | Type a rewriting rule such as `{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}`, run it from self-loops or your own state, and watch the hypergraph grow with a live force-directed layout in 2D or 3D, plus a running estimate of its dimension. Curated presets and a gallery of reproducible random rules for a chosen signature (e.g. `2₂ → 3₂`) |
| Particle Life | Any k×k attraction matrix, up to 8 colours | Coloured particles that pull and push each other according to an editable, possibly asymmetric matrix. Drag matrix cells to change them, randomize (optionally symmetric), transpose, pick presets (cells with membranes, chasers, snakes, rock-paper-scissors, a symmetric world that settles), tune radius, friction, force and the repulsion core, and watch a live motion readout. A gallery of reproducible random matrices labels each one as settling, jiggling or moving |
| Swarm Pilot (game) | One map per seed | Fly a small ship (WASD/arrows, Space to shoot) through a 14,000-particle Particle Life world on the GPU. Red bites, green is food, yellow is ammo you pick up and fire back out; blue and purple are harmless wildlife. The ship and bullets take part in the simulation as extra particles. Seasons blend each map between a calm and a stormy matrix, with a forecast in the HUD. Eaten or shot particles respawn out of sight, so counts stay constant. A seed fixes the whole map, including the season schedule. Plants are hypergraphs grown by a Wolfram-model rule (e.g. 2₂ → 4₂) whose coloured vertices act as particles: they grow where particles of their food colour touch them (counted on the GPU), slow down with age, take root, and get pushed about by particles and the ship. Plant branches are solid walls (swept collisions for particles, the ship and bullets), so plants are a shelter; red impacts and bullets wear branches down until they break, and cut-off pieces drift and re-root. A vertex left with no edges becomes a free particle. In calm weather, well-fed tips bloom. Flyers pick up pollen there, which tints them and draws red to them, and they carry it to plants of the same species. That gives growth bursts, fruit and seeds; unpollinated plants stall. You can herd flocks with your cell. Pink flyers are GPU boids that particles feel, that feel the particles weakly, and that bounce off branches. Press \` for developer stats with per-stage GPU timings |
| Convolution automata | Any 3×3 kernel × any activation formula | Continuous 2D automata in the style of Neural Patterns: every cell is a brightness from 0 to 1, updated by a weighted sum of its 3×3 neighbourhood passed through an activation function you type as a formula (`1 - 2^(-0.6*x^2)`, `abs(1.2*x)`, `(x == 3) + (x == 11) + (x == 12)`…). Presets for worms, waves, mitosis, slime mould, pathways and Game of Life; drag kernel weights, draw on the grid, and browse a gallery of random kernels |
| Lenia | Kernel radius, rings, μ, σ, T | Chan's continuous Life: a ring-shaped kernel, a Gaussian growth function and small time steps. Seven catalogued creatures (Orbium, Gyrorbium, Scutium, Hydrogeminium…), multiple copies, random soups, click to drop creatures, live kernel and growth plots |
| Life-like automata | 262,144 B/S rules (Moore), 1,024 (von Neumann), Generations rules | Conway's Game of Life and its relatives on the GPU, up to 2048 × 2048: a clickable birth/survival table or a typed rule (`B3/S23`, `B2/S/C3`), 28 named rules, soups and classic patterns (glider gun, R-pentomino, replicator), drawing, stamping, zoom and pan, cells coloured by age with fading trails. Galleries of the named rules and of every rule, sorted by behaviour (dies out / freezes / repeats / sparse / chaotic / fills up) by a GPU scan of the whole space |
| Flocking | Rule weights, field of view, noise, species | Reynolds' boids (separation, alignment, cohesion) and the Vicsek model, up to 50,000 birds on the GPU, with an order-parameter readout, several species and a mouse that scares birds. A gallery compares alignment against cohesion and Vicsek runs at rising noise |
| Turing machines | (2sk)^(sk) for s states, k colours: 4,096 (2,2), 2,985,984 (2,3 and 3,2), up to 3,3 | Numbered exactly as Wolfram's `TuringMachine` (machine 596440 is the universal 2,3 machine). Explorer with a clickable NKS-style rule icon, blank/random/pattern tapes and a compressed view (only steps that reach new cells). Paged gallery of any size; spaces up to 3 million can be sorted by behaviour (stays in a region / moves steadily / uneven growth), scanned on the GPU |
| Mobile automata | 65,536 simple, 4.3 billion extended | One active cell updated per step; extended rules rewrite the whole neighbourhood, which is where random-looking behaviour appears. Same explorer and gallery features |
| Tag systems | Post (225 per deletion number), NKS 2-tag (50,625), cyclic | Remove from the front, append a block chosen by what was removed. Row picture plus a length plot; presets include Post's unsolved 00 / 1101 system and Cook's cyclic tag example; galleries sortable into dies out / repeats / grows / irregular |
| Register machines | (2+2L)^L programs of length L | Two registers, increment and decrement-jump instructions. NKS-style picture of the active instruction and register bars, plots, an instruction editor, and galleries up to 8 instructions (sortable up to 5) |
| Substitution systems | 196 two-colour and 1,728 three-colour block rules, 1,296 neighbour-dependent rules, 256 2D rules, any sequential rule | Replace every element by a block at each step (Thue–Morse, Fibonacci, Cantor), let the replacement depend on the right neighbour (where randomness appears), grow 2D nested patterns, or apply string rules one at a time like a text editor. Proportional band pictures and galleries sortable into regular / irregular |
| Multiway systems | Any string rules over A and B; galleries of all 1- and 2-rule systems | Apply every rule at every place and keep all results as a graph of states. Equal states can merge (all at once or per generation); count plots show finite, slow or exponential growth |


### GPU acceleration (WebGPU)

- **Cellular automata** evolve in a WebGPU compute shader. Each workgroup owns one rule and steps through time with a barrier between rows, so a whole rule gallery (all 256 or all 2,187 rules) is a single dispatch.
- **Hypergraph layout and drawing** run on the GPU: all-pairs repulsion through workgroup tiles plus springs along a CSR neighbour list, rendered straight from the position buffer as instanced lines, arrows, filled hyperedges and points. This is what makes the 3D view possible.
- **Particle Life** runs entirely on the GPU: each step counts particles into a grid of cells one interaction radius wide, prefix-sums the counts, scatters particles into cell order and then sums forces from the 3×3 nearby cells, so cost grows with n rather than n². 8,000 particles by default, up to 60,000. The CPU fallback uses the same grid (up to 4,000 particles), and the two agree to float precision.
- **Convolution automata and Lenia** run as one compute dispatch per step over two ping-pong storage buffers. The activation formula is parsed by a small expression language (`src/categories/conv/expr.ts`) and compiled both to a JavaScript closure and into the WGSL shader, so both backends compute the same function; the GPU and CPU agree to float precision. The CPU fallback convolves large Lenia kernels with an FFT.
- **Life-like automata** step every cell in one compute dispatch and colour cells straight from the buffer. Sorting all 262,144 rules by behaviour runs one workgroup per rule, each simulating a 60 × 60 soup in workgroup memory; its answers match the CPU classifier exactly.
- **Flocking** reuses Particle Life's grid binning; one steering pass per step follows the CPU code line by line, with the same per-bird random numbers.
- **Turing machine rule spaces** (up to about 3 million machines) are sorted by behaviour in one compute pass, one invocation per machine with its tape packed 16 cells per word in private memory. The result matches the CPU scan exactly.
- Without WebGPU everything falls back to the CPU (the 3D hypergraph view needs WebGPU). The **GPU** page (bottom of the sidebar) shows which backend is active, lets you switch WebGPU off, and runs a GPU-vs-CPU check that compares every cell of every rule.

### Is a hypergraph 2D or 3D?

Neither, intrinsically: it is just relations between points, and any picture is a layout. Its *effective* dimension shows in how many vertices lie within graph distance r of a point. If that grows like r^d, the structure behaves d-dimensionally. The explorer estimates d live from the slope of log V(r) against log r, averaged over 40 sampled centres, before finite-size saturation.

### Learn

The **Learn** section explains every concept the app uses, in plain language with live examples: a clickable rule builder for rule numbers, a totalistic code builder, behaviour classes with examples, a step-by-step view of hypergraph rewriting, a signature lab, and a log–log plot of ball growth for the dimension estimate. A searchable glossary backs it up, and underlined terms throughout the app link into it. Each explorer has a *What am I looking at?* box with experiments to try.

Programs are organised as a tree of families and sub-families in `src/categories/registry.ts` (`TREE`); adding a new kind of program means adding a `Category` and placing its id in the tree.

### Bookmarks and replay

- **★ Bookmark** saves the exact rule and initial condition (including the random seed), with a small preview.
- The **Bookmarks** page lets you rename, annotate, delete, export and import them (JSON). **▶ Replay** reopens a bookmark and animates it from step 0.
- Every view's state lives in the URL, so **Copy link** shares a reproducible run.

Bookmarks are stored in your browser's `localStorage`; use Export to back them up or move them to another browser.

### Expanding any picture

Hover any visualization (a figure, plot, gallery thumbnail, lab or live demo) and a **⤢** button appears in its corner; it opens the picture in a window-filling viewer (double-click works too, and **⛶ Full screen** inside takes over the whole screen). This is automatic for every `<canvas>` and `<svg>` on a page. Live demos and SVGs keep running and stay sharp; pixel pictures stay crisp. A canvas drawn once at a small fixed size should register a full-resolution renderer with `setExpander(canvas, (w, h) => element)` from `src/ui/expand.ts`. Add `data-no-expand` to opt an element out (explorer stages are skipped automatically because they have focus mode).

### Version history and releasing

[`CHANGELOG.md`](CHANGELOG.md) lists every version in plain language. The app shows it under **✦ What's new** in the sidebar, and after an update it opens a window listing what changed since the version you last ran.

To ship a change: bump `version` in `package.json` (and `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`) above the latest release, add a `## <version> · <date> · <title>` section with `- ` lines at the top of `CHANGELOG.md` (a test fails without it), and merge to `main`. The Desktop app workflow publishes the release, with that section as the release notes and the in-app update banner text.


- `F`: focus mode (the simulation fills the window; the controls shrink to a bar at the top and the playback bar at the bottom). In it, `S` opens the settings drawer, `Esc` closes the drawer and then leaves, and **Full screen** takes over the whole screen (the desktop app's window or the browser)
- `Space`: play / pause
- `[` and `]`: previous / next rule (cellular automata)

## Running it

```bash
npm install
npm run dev        # browser: http://localhost:5173 (use a WebGPU browser: Chrome, Edge, recent Safari/Firefox)
npm test           # engine unit tests (vitest)
npm run build      # static site in dist/
```

### Desktop app (Windows)

The app is wrapped with [Tauri 2](https://tauri.app/), which uses the system WebView2 on Windows (WebGPU included).

- **Download:** the latest installer is on the [Releases page](https://github.com/diamenciarz/EmergentComplexity/releases/latest). Run the `.exe` (or the `.msi`).
- **Updates:** the app checks the latest release on start-up (and from *Check for updates* in the sidebar), verifies the update's signature, installs it and restarts.
- **Shipping an update:** bump `"version"` in `package.json` and merge to `main`. The *Desktop app* workflow notices that version has no release yet and publishes one with signed installers and `latest.json`. It needs the `TAURI_SIGNING_PRIVATE_KEY` repository secret; the matching public key is in `src-tauri/tauri.conf.json`.
- Pull requests that touch `src-tauri/` build installers as a workflow artifact without publishing. Other pull requests only run the cheap Linux *CI* check (tests + web build), so merge once *CI* is green.
- Windows minutes are the costly part of Actions, so installers are built only when a new version needs releasing. To batch several merges into one release, bump the version only in the last of them; the *Desktop app* workflow can also be started by hand from the Actions tab.
- **Build locally:** install [Rust](https://rustup.rs/) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/), then:

```bash
npm run app:dev     # desktop window with hot reload
npm run app:build   # installers in src-tauri/target/release/bundle/
```

The web build is still a plain static site (relative paths), so `dist/` can also be served from any static host.

## How it works

- `src/categories/ca1d/engine.ts`: general 1D cellular automata with `k` colours and range `r`, both general and totalistic numbering. The default *infinite* boundary tracks the colour of the surrounding background separately (it can flip each step for rules where `000 → 1`) and sizes the row so the picture is exact.
- `src/categories/hypergraph/model.ts`: rule parser, matcher and evolution. Each generation scans edges oldest-first and applies every non-overlapping match; variables that only appear on the right-hand side become new vertices. Unused edges keep their order and new edges are appended.
- `src/categories/hypergraph/layout.ts`: CPU fallback layout, an incremental Fruchterman–Reingold layout with a Barnes–Hut quadtree. Vertex positions persist across generations so replays look continuous.
- `src/gpu/device.ts`: shared WebGPU device with the on/off preference; `src/categories/ca1d/gpu.ts` holds the CA compute shader and `src/categories/hypergraph/gpuGraph.ts` the layout and render shaders.
- `src/categories/hypergraph/dimension.ts`: ball-growth dimension estimate.
- `src/categories/registry.ts`: the category index. Adding a category means writing a `mount(root, route)` function and registering it there.

The code is vanilla TypeScript with Vite and WGSL shaders, with no UI framework.

## Notes

This is an independent project. It uses the ideas and standard rule numberings from the literature but no text or images from the book.
