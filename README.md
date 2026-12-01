# Emergent Complexity

A browser app for exploring **simple programs** and the complex behaviour they can produce, in the spirit of Stephen Wolfram's [*A New Kind of Science*](https://www.wolframscience.com/nks/) and the [Wolfram Physics Project](https://www.wolframphysics.org/).

The app is an index of program categories. For each one you can pick a rule and an initial condition, watch it evolve step by step, browse the whole rule space as a gallery of thumbnails, and bookmark anything worth coming back to.

## What's in it

| Category | Rule space | What you can do |
| --- | --- | --- |
| Elementary cellular automata | 256 rules (k=2, r=1) | Explore any rule from a single cell, a random row or a custom pattern; see the rule icon and its mirror/complement equivalents; gallery of all 256 rules, filterable to the 88 symmetry classes |
| Three-colour totalistic automata | 2,187 codes (k=3, r=1) | Same explorer and a lazily rendered gallery of every code |
| Spatial hypergraphs | Any Wolfram-model rule | Type a rewriting rule such as `{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}`, run it from self-loops or your own state, watch the hypergraph grow with a live force-directed layout; curated presets plus a gallery of reproducible random rules for a chosen signature (e.g. `2₂ → 3₂`) |

Turing machines, mobile automata, substitution systems, tag systems, multiway systems and register machines are listed as planned.

### Bookmarks and replay

- **★ Bookmark** saves the exact rule and initial condition (including the random seed), with a small preview.
- The **Bookmarks** page lets you rename, annotate, delete, export and import them (JSON). **▶ Replay** reopens a bookmark and animates it from step 0.
- Every view's state lives in the URL, so **Copy link** shares a reproducible run.

Bookmarks are stored in your browser's `localStorage`; use Export to back them up or move them to another browser.

### Keyboard

- `Space`: play / pause
- `[` and `]`: previous / next rule (cellular automata)

## Running it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # engine unit tests (vitest)
npm run build    # static site in dist/
```

The build is a plain static site (relative paths), so `dist/` can be served from any static host, including GitHub Pages (which needs a public repository or a paid plan).

## How it works

- `src/categories/ca1d/engine.ts`: general 1D cellular automata with `k` colours and range `r`, both general and totalistic numbering. The default *infinite* boundary tracks the colour of the surrounding background separately (it can flip each step for rules where `000 → 1`) and sizes the row so the picture is exact.
- `src/categories/hypergraph/model.ts`: rule parser, matcher and evolution. Each generation scans edges oldest-first and applies every non-overlapping match; variables that only appear on the right-hand side become new vertices. Unused edges keep their order and new edges are appended.
- `src/categories/hypergraph/layout.ts`: incremental Fruchterman–Reingold layout with a Barnes–Hut quadtree. Vertex positions persist across generations so replays look continuous.
- `src/categories/registry.ts`: the category index. Adding a category means writing a `mount(root, route)` function and registering it there.

The code is vanilla TypeScript with Vite, with no UI framework.

## Notes

This is an independent project. It uses the ideas and standard rule numberings from the literature but no text or images from the book.
