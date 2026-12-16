# Open Questions — Solve-Me World Builder

**Purpose:** track unresolved design and engineering questions for the modular world/level construction system.  
**Audience:** designer, programmers, technical artists, QA and AI agents.  
**Status:** none of the questions below should be treated as an approved implementation decision.

## How to use this document

Solve-Me needs a builder that combines manually placed pieces with procedural adaptation. The system should recognize spatial relationships, produce coherent transitions where appropriate, preserve intentional gaps and islands where appropriate, and respect the designer's locked choices.

The questions are grouped by problem area. They should be answered gradually through examples, reference study and test scenarios—not all at once. When a question is answered, move the decision and its rationale into the vision document and record the change in a checkpoint.

## A. Spatial representation and scale

**Why this matters:** The builder must know where pieces are, what space they occupy and how they relate. A regular grid may be useful for some operations, but the designer has not approved a voxel or square-grid architecture. The game also needs irregular terrain, curves and pieces of different sizes.

- [ ] What spatial representation should the system use: regular grid, occupancy grid, free coordinates, geometric regions or a hybrid?
- [ ] If a grid is used internally, must the visible construction follow that grid?
- [ ] How are pieces with different dimensions and footprints represented?
- [ ] Are there distinct levels of representation for large-scale layout and small surface details?
- [ ] How are height, slope, volume, thickness, curvature and overhang represented?
- [ ] Which spatial relationships matter: contact, proximity, alignment, overlap, containment, visibility or shared boundary?
- [ ] How are tolerances and near-misses handled?

## B. Asset identity and local metadata

**Why this matters:** The designer wants a central coordinator, but does not want assets to be anonymous meshes. Each piece should expose lightweight information about what it is and how it can participate in a composition.

- [ ] What is the minimum information every asset must expose?
- [ ] Which properties are family-specific?
- [ ] How are connectors, boundaries, ports, sockets and transition zones described?
- [ ] How are variants and their conditions represented?
- [ ] How are visual mesh/material data separated from construction metadata?
- [ ] Which local behaviors are cheap enough to evaluate at runtime?
- [ ] How can the system avoid duplicating global reasoning inside every asset?

## C. Connectors, roads and junctions

**Why this matters:** The designer specifically raised the case of two roads meeting perpendicularly, and asked how the system should decide whether to connect them, create a curve or junction, adapt a larger piece, and generate corners or vertices. This is a major design topic, not a detail already solved.

- [ ] What exactly counts as a road connection: touching geometry, matching connector data, shared navigation continuity or a combination?
- [ ] What should happen when two roads meet at 90 degrees?
- [ ] What are the intended behaviors for straight continuation, corner, T-junction, four-way crossing, branch and dead end?
- [ ] Can a road meet another road at angles other than 90 degrees?
- [ ] How should a narrow road connect to a much wider platform or terrain piece?
- [ ] When should the system select a transition asset versus adapt geometry?
- [ ] How are corner shapes, vertices and intersection surfaces generated?
- [ ] How are seams, overlaps, gaps, abrupt walls and texture discontinuities prevented?
- [ ] Are visual connection and gameplay/navigation connection separate properties?

## D. Proximity, regions and empty spaces

**Why this matters:** The designer wants the system to recognize spatial arrangements even when pieces do not physically touch. Four grass pieces at the corners of an area are the example already discussed. The system must not assume that nearby means connected, nor that non-touching means unrelated.

- [ ] What makes separate pieces part of the same composition?
- [ ] Is proximity measured by distance, geometric influence, region membership, designer grouping or a combination?
- [ ] How does the system decide whether to preserve an empty region, partially connect pieces or fill the gap?
- [ ] How can it recognize L-shaped, S-shaped, ring-like, island and cut-out arrangements?
- [ ] How can it avoid creating an unwanted bridge or connection?
- [ ] Can the designer explicitly request a fill, preserve a void or keep pieces independent?

## E. Terrain layers and material transitions

**Why this matters:** The designer described a grass terrain composition that may include a grass surface, soil beneath it and rocky substrate below. The concern is not merely placing a green cube; it is creating a convincing, well-finished composition with coherent borders and transitions.

- [ ] Are layers represented as separate meshes, generated geometry, material regions, modules, volumes or another structure?
- [ ] Which layers are structural and which are visual?
- [ ] How do grass, soil and rock meet across neighboring pieces?
- [ ] How are outer edges, cliffs, banks, overhangs and changes in height handled?
- [ ] How can layered terrain remain coherent without making every asset unnecessarily heavy?
- [ ] How do the rules differ for natural terrain and deliberately fantastical platforms?

## F. WFC and alternative techniques

**Why this matters:** WFC is being studied because it can select compatible patterns under constraints. But Solve-Me also needs interactive editing, spatial reasoning, geometric transitions, designer authority and gameplay validation. It is not yet known which of these concerns WFC should handle, or whether it should be used at all in some areas.

- [ ] Which specific problems are well suited to WFC?
- [ ] Which problems require geometry, graph, region, proximity or rule-based methods instead?
- [ ] Is a hierarchical solver useful, or would separate specialized systems be clearer?
- [ ] How should probabilities influence variation without undermining hard constraints?
- [ ] How can a solver preserve choices that the designer has already accepted?
- [ ] How should contradictions be detected, explained and recovered from?
- [ ] How can special recipes be represented transparently?
- [ ] What evidence would justify choosing WFC over a simpler deterministic rule system?

## G. Designer control and editing workflow

**Why this matters:** The builder must be an assistant, not an authority that overwrites the designer. The designer explicitly wants to replace proposed configurations, lock pieces/regions and redraw manually.

- [ ] What can be locked: an entire piece, a property, a layer, a connector, a region or a combination?
- [ ] How does the designer choose among alternative configurations?
- [ ] How does a manual geometry edit update the construction rules and metadata?
- [ ] Should the system preview a proposed adaptation before applying it?
- [ ] How are undo, redo and restoration handled?
- [ ] How are conflicts and alternative solutions displayed?
- [ ] How can the designer distinguish automatic, suggested and manually authored elements?

## H. Incremental updates and conflict handling

**Why this matters:** The agreed behavior is to re-evaluate the neighborhood first and expand to larger regions only when necessary. The system should preserve valid existing work and attempt automatic resolution before asking the designer.

- [ ] How is the initial affected neighborhood identified?
- [ ] What condition causes the analysis region to expand?
- [ ] How is expansion bounded to avoid expensive whole-level recomputation?
- [ ] How are unaffected and already-valid elements preserved?
- [ ] How does the system prioritize alternatives when several solutions are possible?
- [ ] What diagnostic information is needed when no solution exists?
- [ ] Can the system propose a small set of meaningful alternatives rather than a single opaque failure?

## I. Runtime, editor, performance and gameplay validation

**Why this matters:** The builder must eventually work within the game's performance budget and produce levels that are not only visually coherent but also playable. The project has previously identified modest target hardware, including an Intel UHD 620-class integrated GPU and 12 GB RAM; actual budgets must be measured rather than guessed.

- [ ] Which operations belong in the editor and which, if any, must run during gameplay?
- [ ] What events or update steps trigger recomputation?
- [ ] How are CPU, memory, GPU, draw calls and generated geometry measured?
- [ ] How are platform-gameplay requirements validated: collision, reachable surfaces, gaps, jumps and routes?
- [ ] How is visual adaptation checked independently from gameplay connectivity?
- [ ] What performance is required for small edits and large regions?
- [ ] What happens when a proposed adaptation exceeds a time or resource budget?

## J. Implementation independence and project reboots

**Why this matters:** The designer explicitly stated that Solve-Me may undergo multiple reboots, remakes, deletions and restarts until the project is on the right path. Existing code must not be defended merely because it exists.

- [ ] What objective evidence shows that an existing subsystem meets or fails the approved requirements?
- [ ] What should be reused, refactored, replaced or discarded?
- [ ] What dependencies and data must be preserved before a reboot?
- [ ] What acceptance tests must a replacement pass?
- [ ] How do we avoid both extremes: preserving weak code out of attachment, and deleting useful work without analysis?

## K. Process and deliverables

- [ ] Create a catalogue of asset families and their intended roles.
- [ ] Create a connector and junction glossary with diagrams and examples.
- [ ] Build a library of visual, spatial and gameplay test cases.
- [ ] Define a transparent rule/recipe format.
- [ ] Define acceptance criteria for each subsystem.
- [ ] Keep decisions, hypotheses, rejected approaches and evidence traceable.
- [ ] Only then approve architecture and implementation steps.

## Priority rule

Work on one question or closely related group at a time. Prefer concrete examples and visual references. Do not ask the designer to answer questions already resolved in the decision record. If new evidence requires revisiting a previous decision, explain what changed and why.

## L. Potential structural relationships before physical contact

**Why this matters:** The designer explicitly confirmed that the builder must recognize and construct relationships that do not yet physically exist between assets. Position, orientation, dimensions, geometry and context can provide evidence. This does not mean every nearby element must be connected.

- [ ] What evidence establishes a potential relationship between two pieces or regions?
- [ ] How should distance, orientation, scale, shape similarity and material identity contribute?
- [ ] How are candidate relationships represented before a physical connector or bridge exists?
- [ ] How does the system distinguish a meaningful potential connection from accidental proximity?
- [ ] How does it preserve intentional separation, gaps, holes and independent floating islands?
- [ ] If one candidate piece moves, which inferred relationships must be invalidated or recalculated?
- [ ] Can the system propose a relationship without immediately generating geometry?

## M. Adaptive terrain shape, borders and floating structures

**Why this matters:** The designer described starting with a flat grass area assembled from blocks, then expecting the builder to recognize the larger surface and construct appropriate outer borders, drops and irregularities. Additional placements and manual adjustments should cause the composition to adapt. Floating terrain is another important case and may require a coherent underside and layered volume.

- [ ] How is a larger terrain surface inferred from individually placed pieces?
- [ ] What conditions determine the initial border, drop, cliff or underside profile?
- [ ] How can the designer pull, sculpt or irregularize an automatically generated border?
- [ ] How do manual edits become protected geometry, constraints or source shapes?
- [ ] How is a floating landform distinguished from terrain resting on or embedded in a larger landmass?
- [ ] When is a tapered or triangular underside appropriate, and what other profiles are valid?
- [ ] How are overhangs, thickness, cavities and irregular silhouettes represented?
- [ ] How can the same construction capabilities operate over a large pre-existing terrain foundation?
- [ ] How are generated terrain meshes optimized without losing the required composition quality?

## N. Layered materials and transition rules

**Why this matters:** Grass, soil and rock should form coherent layers and context-sensitive transitions. The designer wants transitions that express a meaningful progression, not arbitrary texture noise or a universal blend.

- [ ] Which material and terrain families exist, and what are their possible vertical and lateral relationships?
- [ ] Which transitions are mandatory, preferred or optional?
- [ ] Can a grass-to-rock transition require intermediate stony grass or stony soil?
- [ ] How does the rule differ when rock is placed on top of grass versus beside a grass terrain edge?
- [ ] How are gradual material transitions coordinated with actual geometry and thickness?
- [ ] Are transitions represented by assets, generated meshes, material masks, graph rewrites, WFC patterns or combinations?
- [ ] How can transition rules support deliberate exceptions authored by the designer?
- [ ] How are visual continuity and structural support validated separately?

## O. WFC, Graph Grammar and procedural geometry working together

**Why this matters:** The designer wants WFC to remain a principal research reference, while Graph Grammar/graph rewriting and procedural geometry are investigated as complementary methods. The goal is not to force one algorithm to solve every problem.

- [ ] Which decisions belong to WFC domains and compatibility propagation?
- [ ] What structures and relationships should be represented in graphs?
- [ ] What should graph nodes, edges, labels and boundaries mean in Solve-Me?
- [ ] Which graph rewrite rules preserve a valid structural interface?
- [ ] How can graph rewriting recognize, expand, replace or branch structures?
- [ ] Should rules be authored, learned from examples, or both?
- [ ] How can WFC and graph rewriting exchange constraints without duplicating or contradicting them?
- [ ] Which operations should bypass both methods and use direct geometry or deterministic rules?
- [ ] How are rewrite cascades and constraint propagation bounded during interactive edits?
- [ ] How are geometric intersections, invalid volumes and gameplay failures detected after a structurally valid rewrite?

## P. Frequencies, branching and asset-independent combinations

**Why this matters:** The designer wants to explore weighted combinations, structural branching and the ability to form combinations without requiring every result to be a pre-authored external asset. These capabilities must remain controllable and valid.

- [ ] Where should frequencies or weights live: WFC patterns, graph rules, recipes, asset variants or a separate preference model?
- [ ] Are frequencies learned from examples, authored by the designer, or both?
- [ ] How do weights influence selection without overriding hard constraints or designer locks?
- [ ] What does a branch mean structurally and geometrically?
- [ ] How are branches created, merged, terminated and prevented from proliferating uncontrollably?
- [ ] How can generated combinations be realized without a unique pre-made mesh for every result?
- [ ] What reusable geometry operations and material rules are needed to support those combinations?
- [ ] How are generated results cached, identified and edited later?


## Q. Irregular topology, flexible footprints and visual overhang

**Why this matters:** The designer has now confirmed that the World Builder should use irregular/adaptive spatial organization and that assets/components must adapt to region shape and available space. Their visible geometry does not need to match the logical region exactly and may extend beyond it for aesthetic quality, continuity, fusion and transitions. The behavior is confirmed; the technical representation is not.

- [ ] Which irregular topology best balances editing, region queries, shared boundaries, 3D extension and incremental updates?
- [ ] Should regions be polygonal, triangular/quadrilateral, volumetric, hierarchical or represented by a hybrid?
- [ ] How are region vertices, edges, faces and shared boundaries owned and updated?
- [ ] How are irregular regions created, subdivided, merged, relaxed and serialized?
- [ ] How does the system distinguish logical attachment/ownership from visual mesh bounds?
- [ ] How are permitted overhang distances/shapes described per asset family without imposing one universal limit?
- [ ] How are visual overhang, shared/fused boundaries, intentional intersections and forbidden collisions distinguished?
- [ ] How can two surfaces merge without seams, duplicated internal faces, z-fighting or invalid normals?
- [ ] How are material/UV continuity and collision generated across shared boundaries?
- [ ] How are gameplay surfaces and navigation kept valid when visual geometry extends beyond logical regions?
- [ ] How do connectors and transitions work along curved, irregular or non-planar boundaries?
- [ ] How can local edits update shared geometry without rebuilding unaffected regions?
- [ ] Which existing regular-grid utilities remain useful as secondary indices or compatibility tools?
- [ ] What minimal vertical slice can prove the separation between topology, logical occupancy, visual geometry and collision?

Do not answer these by choosing an algorithm based on familiarity. Compare concrete alternatives, build a small prototype and measure behavior.
