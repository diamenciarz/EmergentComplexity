# Changelog

Every version of Stutorials (called Emergent Complexity before 0.27.0), newest first. The app shows this file under **What's new**, and each GitHub release takes its notes from the matching section.

When a pull request bumps the version, add a section at the top:

```
## 1.2.0 · 2026-12-24 · Short title
- One plain-language line per change, written for someone using the app.
```

The version must match `package.json`, or the tests fail.

## 0.30.1 · 2026-12-21 · Faster blooms
- Swarm Pilot: a branch tip now blooms as soon as one dot of its plant's food colour touches it (in calm weather), instead of after a long feeding.

## 0.30.0 · 2026-12-03 · Networking and coding theory lessons
- New lesson: Layers, the OSI and TCP/IP models. Follow a web request down your laptop's stack, through a router and up the server's, watching headers get added and stripped; click through the OSI and TCP/IP layers to see what each does and which acronyms live there; and see how much of the wire is headers.
- New lesson: Noisy channels and capacity. Send a picture through a noisy channel, see why repeating yourself is a poor fix, how long blocks make noise predictable, and play with Shannon–Hartley to see why bandwidth matters more than power.
- New lesson: Error-correcting codes. Flip bits past a parity check, walk the 3-bit cube, and click errors into a Hamming(7,4) code to watch three circles find and fix them.
- All three are linked from their Learning map topics, and 25 new glossary terms explain the acronyms.

## 0.29.0 · 2026-12-03 · Easier index and filters
- The Subjects menu now lists every lesson (📖), simulation (▶) and curriculum topic, with topics folded under each sub-topic.
- Subject pages go one level at a time: Computer science shows its areas as tiles, and you drill into one. "Show everything on one page" brings back the full list.
- Search has filters: lessons, simulations or topics; ready to learn, known, locked or skipped; study year; simulation fit; and topics that already have a lesson. A subject page's "Filter these topics" opens them for just that subject.
- Click a concept on a topic to see every other topic that shares it, in the Learning map's side panel or on its own page.
- The dependency graph has an Expand button next to Fit to view, and the hover ⤢ button now sits in the visible corner of any picture wider than its box.
- Plot axes space their numbers by how wide they are, so long step counts no longer overlap.

## 0.28.0 · 2026-12-03 · Learning map
- New **Learning map** (in the side bar): everything a five-year Computer Science degree covers, split into 335 lesson-sized topics across 17 areas, each with its key concepts and prerequisites.
- Every area has its own colour-coded dependency graph: green for what you know, orange for what you are ready to learn next, grey for what is still locked. Hover a topic to trace what it needs and what it unlocks; use Fit to view or ⤢ for full screen.
- Mark topics as known, still to learn or skipped, from the graph or straight from the index. Every subject and topic in the index now counts how much of it you know.
- New index sections for operating systems, networks, databases, distributed systems, compilers, security, graphics, number theory, and numerical and iterative methods (power iteration, the QR algorithm, Krylov methods, conjugate gradient, multigrid and more).

## 0.27.0 · 2026-12-03 · Stutorials
- The app is now called Stutorials: explanations you can play with, across many subjects, not only simple programs.
- New index: seven subjects (Complex systems, AI and machine learning, Mathematics, Physics, Computer science, Computer hardware, Games), each with topics and sub-topics a few levels deep. Every subject and topic has its own page with its lessons and simulations side by side.
- Search box on the index finds lessons, simulations and topics as you type.
- The side menu is a collapsible tree that opens along wherever you are.
- All lessons are grouped by subject, and Next/Previous on a lesson follows that order.
- Planned lessons (gradient descent, attention, Fourier transform, logic gates and more) are shown as “coming later” so you can see where each subject is heading.
- Updating from Emergent Complexity replaces the old install and keeps your bookmarks and settings; Start menu and desktop shortcuts move to the new name.

## 0.26.0 · 2026-12-03 · Mold walls
- Swarm Pilot has mold: moss-green strands grown by a convolution automaton (the Slime mould rule) that creep across the map in calm weather and stop in storms. They are walls that don't burn; red dots wear them down and shots break them.
- Mold feeds on blue dots too and spurts where it fed. New mold is always stamped from a patch known to live, never from random noise.
- The slime hunter no longer starts from a noisy patch of trail, only from its agents.

## 0.25.0 · 2026-12-03 · The slime hunter
- Swarm Pilot has a predator: a slime mould made of thousands of tiny trail-following agents. It follows the scent of your cell and of the flyers and reaches out towards them.
- Its veins are walls. Dots bounce off them, flyers that touch one are eaten, and your cell can't pass them and burns while it touches one. Shoot a vein to burst it and break free.
- The slime absorbs blue dots and grows in a spurt where it fed. Red dots wear it down, storms make it spread and calm weather makes it recede. A slime that dies out seeds again later somewhere out of sight.

## 0.24.0 · 2026-12-03 · Hungry flocks
- Swarm Pilot flyers are alive: they eat green dots, red dots feed on them, they starve without food, and well-fed flyers lay eggs on plants that hatch into new flyers. The HUD shows how many flyers are alive.
- Fixed a bug where the first few branches of one plant were moved as if they were flyers.

## 0.23.0 · 2026-12-03 · Plant DNA
- Swarm Pilot plants now have DNA: four genes that each trade one strength for another (tough or fast-growing, dense shelter or tall reach, rich fruit or many blooms, deep roots or far-flying seeds), a food colour, and traits.
- Traits: thorns kill red dots but scratch you and keep flyers away, glowing blooms draw flyers and red, toxic branches burst into poison when they break, you can slip through hollow stems, and regrowing plants heal broken branches. Every trait slows growth.
- Seeds inherit from both parent plants with small mutations, so pollinating breeds new plants. Swim next to a plant to see its DNA.

## 0.22.0 · 2026-12-03 · Evolution tree
- Swarm Pilot: upgrades are now an evolution tree (press T). Spend nectar to mutate your cell in five directions: Motion, Feeding, Defence, Spores and Flock.
- New mutations: cilia for sharp turns and sideways moves, a bigger mouth, attractor bait (B), a repulsor membrane, camouflage (C), regrowing shield, chain shot, pheromone so flocks follow you, and an escort flock that pushes red away.

## 0.21.0 · 2026-12-03 · Nectar, upgrades and blasts
- Swarm Pilot: pollinating a plant grows a golden nectar berry. Touch it to collect it, then press 1–4 to buy upgrades: faster flagellum, tougher membrane, bigger spore bursts with more ammo, and a shield that regrows.
- Shots now burst on impact and destroy every red dot nearby, so one shot can clear a small cluster.
- Dots have a top speed just above your cell's, so big red swarms can no longer cross the map in an instant.

## 0.20.1 · 2026-12-03 · Swarm Pilot new map fix
- Swarm Pilot no longer freezes when you start a new map or restart during a game.

## 0.20.0 · 2026-12-02 · Life-like automata and flocking
- **Life-like automata**: Conway's Game of Life and 262,143 relatives (HighLife, Day & Night, Seeds, Brian's Brain…) on the GPU. Click the birth and survival counts or type a rule like B3/S23, start from random soups or classic patterns (glider gun, R-pentomino, replicator), draw cells, zoom and pan.
- Browse the named rules, or every Life-like rule sorted by what it does (dies out, freezes, repeats, sparse, chaotic, fills up). The GPU sorts all 262,144 in one go.
- **Flocking**: Reynolds' boids and the Vicsek model, up to 50,000 birds. Tune alignment, cohesion, separation, field of view and noise, add species, and hold the mouse to scare the flock. A gallery compares the rules side by side.
- New Learn pages: *Life-like automata*, *Gliders, guns and other creatures* and *Flocking*, with a step-by-hand Life grid and a measure-it-yourself plot of order against noise.

## 0.19.0 · 2026-12-02 · Version history
- **What's new**: after an update, a window shows what changed since the version you last used.
- **Version history** page (sidebar, under Library), listing every release with a link to its download page. Your installed version is marked.
- Release notes on GitHub, and in the in-app update banner, now come from this changelog.
- **Interesting only** filter, on by default: galleries and 🎲 buttons hide rules that die out, freeze, repeat or stop growing, and near-symmetric Particle Life matrices. New Learn page: *Hiding boring rules*.

## 0.18.0 · 2026-12-02 · Swarm Pilot: pollination
- Plants in Swarm Pilot now **bloom**. Flyers pick up pollen from blooms and carry it to other plants, and you can herd them to where you want it.
- Pollinated plants make **seeds** and **fruit**, so a garden can spread.
- Parts of a plant that lose all their branches break free and drift away as particles.
- Fixed food and ammo going negative after starting a new game.

## 0.16.0 · 2026-12-02 · Algorithms
- A new **Algorithms** section with interactive explanations of graphics and game techniques.
- **Nanite-style cluster LOD**: a mesh split into clusters that switch detail level with distance, without cracks between them.
- **Swept collisions (CCD)**: why fast objects tunnel through thin walls, and how sweeping their motion catches the hit.

## 0.14.0 · 2026-12-02 · Substitution and multiway systems
- **Substitution systems**: block rules with 2 or 3 colours, neighbour-dependent rules, 2D block rules and sequential (text-editor style) rules. Presets include Thue–Morse, Fibonacci, Cantor and a Sierpiński pattern.
- **Multiway systems**: every rule applied at every position, drawn as a layered graph of states, with an option to merge equal states and a plot of how many states there are.
- Galleries of every rule in each space, sortable by behaviour, plus Learn pages and four new glossary terms.

## 0.12.0 · 2026-12-02 · Turing machines, mobile automata, tag systems, register machines
- **Turing machines** from 1 state and 2 colours up to 3 states and 3 colours, numbered the same way as in *A New Kind of Science*, with a clickable rule icon, a compressed view and notable machines for each size.
- **Mobile automata**: 65,536 simple rules and 4.3 billion extended ones, with random-looking examples found by sampling.
- **Tag systems** (Post, NKS-style and cyclic) with a length plot, including Post's famous 00 / 1101 system.
- **Register machines** with an instruction editor and NKS-style pictures.
- Galleries for every rule space, with a jump box, random pages and sorting by behaviour. The largest Turing machine spaces are scanned on the GPU.
- New Learn pages for each system and 10 new glossary terms.

## 0.11.0 · 2026-12-02 · Expand any picture
- Hover any picture in the app (Learn figures, live demos, plots, labs, gallery thumbnails) and press **⤢**, or double-click it, to view it filling the window. **⛶ Full screen** inside uses the whole screen, and **Esc** closes it.
- Live demos keep running when expanded. Thumbnails are redrawn at full resolution instead of being stretched.

## 0.10.0 · 2026-12-02 · Swarm Pilot: solid branches
- Plant branches in Swarm Pilot are now solid. Particles, flyers, your cell and bullets bump into them instead of passing through.
- Red particles and bullets wear branches down until they break. Pieces cut off from their roots drift and later take root again.
- Flyers now feel particles weakly and bounce off branches.

## 0.9.0 · 2026-12-02 · Swarm Pilot: play as a cell
- You are now a cell, with a membrane that reddens with damage, a nucleus and a beating flagellum.
- **Swim controls**: WASD or the arrow keys move in screen directions. Switch between swimming and steering with **M**.
- Steering has traction, so turning changes direction instead of sliding. **Q/E** slide sideways.
- Green food heals more. Food eaten at full health builds a shield that absorbs bites first.

## 0.8.0 · 2026-12-02 · Swarm Pilot: plants and flyers
- **Plants** grown by hypergraph rewriting rules. They feed on one colour of particle, grow when fed, age, take root, and get pushed around by the particles.
- **Flyers**: flocks of boids that steer round plants and flee you. Particles feel them through the seasons.

## 0.7.0 · 2026-12-02 · Convolution automata and Lenia
- **Convolution automata**: every cell holds a value between 0 and 1 and is updated from a weighted 3×3 sum passed through a formula you type. Presets include worms, waves, mitosis, slime mould and the Game of Life. You can draw on the grid.
- **Lenia**: smooth "artificial life" with creatures such as Orbium, plus sliders for every parameter and a live gallery of creatures.

## 0.6.0 · 2026-12-02 · Swarm Pilot
- A first playable game, **Swarm Pilot**, set in a Particle Life world. Red particles bite, green ones are food, yellow is ammo.
- The world has seasons that switch between calm and storm, with a forecast. A seed fixes the whole map, and your best score is kept for each seed.

## 0.5.0 · 2026-12-02 · Focus mode
- Press **F**, or click **⛶ Focus**, in any explorer to fill the window with the simulation. A thin bar of controls stays along the edges.
- **S** slides the settings in from the side, and **Esc** leaves. **⛶ Full screen** takes over the whole screen.
- Particle Life repeats its wrap-around world to fill wide screens.

## 0.4.0 · 2026-12-02 · Particle Life
- **Particle Life**: coloured particles pulling and pushing each other according to a matrix you can edit. It runs on the GPU with up to 60,000 particles.
- Presets (cells with membranes, chasers, snakes, rock-paper-scissors), sliders for radius, friction and force, a motion readout, and a gallery of random matrices.
- Two Learn pages on how the matrix creates organism-like behaviour, with live demos and experiments to try.

## 0.3.0 · 2026-12-02 · Hyperedge arity explained
- A Learn page explaining hyperedge arity with pictures, including an edge lab that draws any edge list three ways.

## 0.2.0 · 2026-12-02 · Learn section and in-app updates
- **Learn**: nine pages with live widgets, such as a rule-number builder, a signature lab and a dimension plot, plus a searchable glossary. Underlined words link to the glossary.
- "What am I looking at?" boxes in every explorer, and a behaviour guess for each rule.
- Programs organised into families and sub-families.
- The desktop app updates itself from GitHub releases. This was the first published installer.

## 0.1.0 · 2026-12-02 · First version
- Explorers and galleries for elementary cellular automata (all 256 rules), three-colour totalistic automata and spatial hypergraphs, with GPU acceleration and a 3D hypergraph view.
- Bookmarks with previews, notes, export and replay. Every view can be shared as a link.
- Packaged as a Windows desktop app. This version was not published as a separate installer.
