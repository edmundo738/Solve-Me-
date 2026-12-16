# Studies and References — Solve-Me World Builder

**Audience:** designers, developers, technical artists, QA and AI agents who need to understand why these references are being studied.  
**Status:** initial research notes based on transcripts and explanations supplied by the designer. This is not a complete technical review of the referenced projects.

## 1. Why these references matter

Solve-Me needs a construction system that can combine reusable 3D pieces into coherent platform/adventure environments. The designer wants pieces to connect or remain separate according to context, wants edits to trigger intelligent local adaptation, and wants the designer to retain control over automatic changes.

The references below are being examined for different aspects of that problem. They are not interchangeable and are not being copied as complete solutions:

- WFC introduces a way to select patterns under compatibility constraints.
- Bad North is being studied for 3D tile connectivity and constraints between larger pieces.
- Townscaper is being studied for reactive construction and topology-dependent compositions.
- Minecraft is being studied for understandable local element behavior and connector rules.

For every reference, distinguish:
1. **What the supplied material says or shows.**
2. **What we infer might be useful.**
3. **What Solve-Me has actually decided to adopt.**

A useful idea from another project is not automatically the right solution for Solve-Me.

## 2. Wave Function Collapse (WFC) — pattern generation through constraints

### Context

The supplied introductory tutorial describes WFC in the context of procedural game content. Its central idea is to learn or define a collection of local patterns and then arrange them so neighboring choices remain compatible.

### What the supplied transcript describes

- An input image is divided into patterns of a predetermined size.
- Each output cell begins with a set, or superposition, of possible patterns.
- The algorithm observes a cell, often choosing one with the lowest entropy (fewest or most constrained remaining possibilities).
- It selects/collapses that cell to one pattern.
- It propagates compatibility restrictions to neighboring cells.
- The observe, collapse and propagate cycle repeats until the output is resolved or a contradiction occurs.
- Patterns can have identifiers, frequencies and compatibility information for each direction.
- Duplicate patterns may be removed. Rotations and reflections may be included as additional variants.
- Pattern frequencies influence how often different patterns are selected, approximately preserving the input's distribution.
- Bitsets or masks can represent which patterns remain possible and which are compatible.
- WFC can operate on tiles or other discrete patterns, not only image pixels.
- Game-specific constraints can be added, such as forbidding incompatible neighbors or requiring certain content in a region.
- The tutorial describes placing 3D decoration after the pattern arrangement is generated.

### Interpretation for Solve-Me

WFC is relevant as a possible mechanism for choosing compatible modules. It may help answer questions such as: “Given the neighboring modules and the allowed rules, which piece variants remain possible here?”

However, the desired Solve-Me builder must also understand designer locks, edits to an existing construction, spatial relationships that may extend beyond direct adjacency, variable-size pieces, geometric transitions and gameplay requirements. The introductory transcript does not establish that WFC alone handles those problems.

### Important limits

WFC is not, by itself:
- a physics simulation;
- a mesh or terrain deformation system;
- a general spatial understanding engine;
- a complete editor interaction model;
- a guarantee that generated content is playable or artistically good.

Those capabilities would require other systems, rules or validation steps.

### Questions to investigate

- How would compatibility be represented for 3D pieces and directions?
- How can manually locked choices be treated as constraints?
- How should an incremental edit affect an already resolved region?
- How should contradictions be reported and recovered from?
- How can repetition be controlled?
- How can pieces with different footprints be represented?
- Where is WFC useful, and where would a different method be simpler or more reliable?

## 3. Bad North — 3D tile connectivity and gameplay constraints

### Why it is relevant

The designer is interested in how a modular environment can be assembled from 3D pieces whose borders and spatial relationships determine which neighboring pieces are valid. Bad North was discussed as an example of a custom 3D tile system inspired by WFC and Model Synthesis.

### What the supplied transcript reports

- The system is described as a custom 3D WFC-like method, also inspired by Model Synthesis by Paul Merrell (2007).
- The developers created more than 300 3D tiles, including rocks, stairs, beaches and cliffs.
- Tile edges are analyzed to determine which pieces can connect along the X, Y and Z axes.
- A coastal corner tile may continue a coastline, turn toward the island interior or meet water, depending on surrounding constraints.
- Water below and sky above are used as initial boundary conditions.
- Coastlines, beaches, cliffs and map limits constrain possible arrangements.
- Additional rules reduce overly repetitive patterns, such as identical or mirrored tiles next to one another.
- Some tiles occupy multiple grid cells, helping reduce the appearance of a uniformly small grid.
- Placing a house affects the possibilities around it, including the need for surrounding terrain and access toward lower or coastal areas.
- Gameplay constraints include navigable routes between beaches and houses.
- The transcript notes that navigation is checked separately and does not assume every part inside an individual tile is navigable.

### Interpretation for Solve-Me

Potential topics to investigate:
- describing piece compatibility through directional boundaries or connectors;
- supporting larger pieces that occupy multiple spatial cells;
- combining local tile compatibility with broader map constraints;
- separating visual assembly rules from traversal or navigation validation;
- controlling repetition without sacrificing variation.

### What the transcript does not establish

It does not provide the complete implementation, exact data structures, editor workflow, runtime performance, or a general solution for arbitrary interactive editing. Those details must not be invented or attributed to Bad North.

## 4. Townscaper — reactive construction and special recipes

### Why it is relevant

Solve-Me's designer wants the construction system to respond when a piece is placed, removed or changed. Townscaper was introduced as a reference for how an existing structure may be re-evaluated after a local edit.

### What the supplied transcript reports

- When a block is placed or removed, the surrounding connected structure re-evaluates possible configurations.
- The system may add or update modules and decorative elements.
- The cost can increase with the size of the connected structure and the amount of propagation.
- The transcript mentions cases where impossible connections may fail silently, such as unsupported steel elements.
- Decorative results can depend on the topology of the structure.
- Special “recipes” can represent particular multi-part segments and may receive higher priority than ordinary patterns.

### Interpretation for Solve-Me

Potential topics to investigate:
- treating edits as events that trigger re-evaluation;
- limiting work to the affected construction where possible;
- allowing a composition's topology to determine its decoration;
- using explicit recipes for special arrangements that are awkward to express as independent pieces.

### Risks to avoid

- silent failure that leaves the designer unable to understand why a piece did not appear;
- uncontrolled propagation across a large construction;
- hidden recipe behavior that is difficult to edit or debug;
- automatic changes that disregard designer locks.

Townscaper is a source of questions and mechanisms to study, not proof that Solve-Me should use the same architecture.

## 5. Minecraft — local block behavior and connectors

### Why the designer mentioned it

The designer is interested in how Minecraft gives different block and connector types recognizable local behavior. Examples include redstone connections, rail tracks that continue and curve, and fences that connect to neighboring elements.

The useful research question is how a piece can have a clear identity and predictable connection rules while participating in a larger system.

### Topics to study

- how element type affects placement and behavior;
- neighborhood checks and update steps/ticks;
- how connectors detect neighboring compatible elements;
- how a continuous system such as rails handles straight segments, turns and junctions;
- how fence-like structures adapt their visible shape to nearby pieces;
- how local rules combine to create a larger connected arrangement.

### Limits

Solve-Me is not being specified as a Minecraft clone. The designer explicitly does not want to copy the square voxel aesthetic or simply inherit Minecraft's grid logic. The reference is about understandable rules and connectors; Solve-Me must develop its own geometry, visual identity and composition behavior.

## 6. Cross-reference questions for Solve-Me

These are research prompts, not approved technical decisions:

- Can a connector be described independently of the visible mesh?
- Should compatibility be based on exact edge shapes, named connector types, ports, geometry, or a combination?
- How can a piece with a larger footprint participate in local constraint solving?
- How should an edit trigger a bounded update?
- How can a system preserve already accepted arrangements?
- How should special recipes interact with general rules?
- How do we separate visual continuity from structural or gameplay connectivity?
- How should the builder handle nearby pieces that do not physically touch?
- How can it create a road junction, corner or transition without forcing every road to use a fixed square tile?

## 7. Source record template

For each new video, article, game or technical reference, record:

- **Reference and origin:** title, creator/project and URL if available.
- **Material supplied:** transcript, screenshot, observed behavior or article.
- **Problem addressed by the reference:** what the original system is trying to solve.
- **Reported mechanism:** only what the source actually says or shows.
- **Interpretation for Solve-Me:** possible transferable idea.
- **Limitations and unknowns:** what the source does not establish.
- **Candidate rule or experiment:** what could be tested in Solve-Me.
- **Designer decision:** accepted, rejected, revised or still open.

## 8. Research integrity

Do not turn an inference into a fact about the reference. Do not turn a fact about another game into an automatic requirement for Solve-Me. If a transcript is incomplete or a technical detail is unknown, say so. Prefer a small, accurate statement over a confident but unsupported explanation.

## 9. Graph Grammar and graph rewriting — structural rules beyond fixed tile adjacency

### Why it is relevant

The designer supplied a full transcript of a research presentation about Graph Grammar for procedural shape generation. The presentation is being studied because Solve-Me needs to reason about structural relationships, substitutions and branching that may not be naturally represented as a fixed set of neighboring tiles. This is a candidate source of ideas, not an approved implementation blueprint.

### What the supplied presentation reports

The presenter connects the work to earlier Model Synthesis research (2007), which the presenter says inspired WFC and shares closely related algorithmic ideas. The presentation identifies a limitation of tile-based approaches: generated shapes tend to be constrained by geometries that fit a grid. Attempts to relax the grid do not necessarily remove all of its limitations.

The presented approach uses graphs (vertices and edges) and graph grammars (rules that rewrite one graph structure into another). The grammar is learned automatically from an example shape rather than requiring every rewrite rule to be manually authored. The presentation describes the following pipeline:

1. Start with an input shape made from faces, vertices and edges.
2. Split the shape into smaller units called primitives.
3. consider possible ways of joining those primitives.
4. Organize the combinations into a hierarchy.
5. Derive graph rewrite rules from that hierarchy.
6. Generate new graphs that are locally similar to parts of the example, without requiring the complete output to reproduce the same global shape.
7. Assign positions and geometry to graph vertices and edges.
8. Add geometric detail and decorations, such as turning selected edges into towers.

The presentation describes a Graph Boundary representation. Faces can have labels or colors; edges are labeled using their angle and the colors on their left and right sides. Edges can be split into half-edges and joined. A complete graph has no dangling half-edges. Boundary traversal also records turns; the presenter explains how positive and negative turns contribute to recognizing closed cycles and a full 360-degree turn. Structures with matching Graph Boundaries can be substituted while preserving the required interface, with geometric adjustments described as parallel morphs.

The grammar construction process builds combinations of primitives in generations. A candidate graph may be simplified using an existing rule; if it can be reduced, the graph and descendants can be removed from the hierarchy and a rule recorded. The goal is for complete graphs to be reducible to the empty graph, so reversing the rules can construct them. The presenter notes that hierarchy growth can become too large to guarantee this for all cases.

For generation, the method starts from an empty graph and applies rules iteratively. Vertex and edge positions are determined through equations involving edge length and direction, assembled into a matrix and solved using its null space. Candidate solutions that produce intersections are rejected and sampled again. The presentation also discusses bending or deforming edges, extending the approach to 3D, and adding textures and decorations after structural generation.

### Reported limitations and caveats

- Generation is substantially random and offers limited direct control; optimization could guide it, but may be slow.
- The graph hierarchy can grow rapidly.
- The presented method mainly handles polygonal forms; circular curves are not directly handled without extension.
- It assumes clean input shapes and does not handle noisy input well.
- Geometric intersections are handled through rejection and resampling, which may be inefficient.
- Frequencies of subgraphs could influence rule probabilities, but the presenter says this was not implemented in the described work.
- The presentation does not establish a complete interactive level editor, designer-lock workflow, incremental updates for a changing level, gameplay validation or material-transition system.

### Interpretation for Solve-Me

Potentially transferable ideas include:
- representing a construction as a graph of structural parts and relationships;
- recognizing a substructure and replacing it with another structure that preserves a defined boundary/interface;
- using rewrite rules to expand, branch or reorganize structures;
- separating a simplified structural representation from the final detailed visual geometry;
- learning candidate structural patterns from authored examples, if this proves more useful than manually defining every rule.

The most important distinction for Solve-Me is that graph rewriting could describe how structures relate and transform, while geometric generation produces their physical shape. These responsibilities should be tested separately. A graph rewrite that is topologically valid may still produce impossible, ugly, intersecting or unplayable geometry.

### Questions and risks for Solve-Me

- What should graph nodes and edges represent: assets, surfaces, regions, connectors, boundaries, or several graph layers?
- How are potential relationships represented before pieces touch?
- What boundary/interface must remain invariant during a rewrite?
- Which rules are hard constraints, preferences or weighted alternatives?
- Should Solve-Me learn rules from examples, author them manually, or combine both?
- How are rules constrained by designer locks and manually edited geometry?
- How are rewrite cascades bounded during interactive editing?
- How are intersections, self-intersections, invalid thickness and gameplay failures detected?
- Can graph rewriting and WFC share a compatible representation, or should they exchange constraints through an explicit interface?
- When is a direct geometric operation simpler and more reliable than a graph rewrite?

### Research integrity

This section records the supplied presentation, not an independently verified implementation or a claim that the method is suitable unchanged for Solve-Me. The presentation's exact title, author and publication details were not supplied here; do not invent them. Graph Grammar remains a candidate technique to investigate, not an approved architecture.

## 10. Combined research direction: constraint solving, structural rewriting and geometry

The designer clarified that WFC, Graph Grammar/graph rewriting and procedural geometry should be investigated as cooperating approaches. The intent is not to use Graph Grammar only for mesh modeling. Its possible role includes structural relationships, recognition, substitution and branching. WFC remains a major reference for pattern domains, compatibility, propagation and frequency-guided choices. Geometry generation may then create or adapt the actual terrain and transitions.

A useful research decomposition is:
- **Constraint layer:** what configurations are allowed or preferred under current conditions?
- **Structural layer:** what parts relate, what larger structures do they form, and what rewrites or branches are possible?
- **Geometric layer:** what actual surfaces, volumes, borders and transitions realize the selected structure?
- **Validation layer:** does the result satisfy structural, visual, designer and gameplay requirements?

This decomposition is only a way to organize experiments. It must not be mistaken for a finalized architecture or a requirement that every edit invokes every method. A simple rule may be better than WFC or graph rewriting for a particular transition.

## 11. New design example: adaptive layered terrain

The designer described building an initially flat grass area from placed blocks, then expecting the builder to create suitable outer borders and drops. Further block placement or movement should cause the border and irregularities to adapt. Floating terrain may need a layered underside: grass at the walkable surface, soil below, and rock deeper down. Where grass meets rock, the builder may create context-dependent intermediate zones such as grass with stones and stony soil. A rock placed above a grass surface may require a different result from rock placed beside the terrain edge.

This example creates research questions that the earlier tile-compatibility references do not answer by themselves: how to infer a larger terrain region from pieces, generate a coherent volume, preserve designer-authored irregularities, coordinate material transitions, and construct on top of a large existing terrain foundation.


## 12. Townscaper — the evolution from grid-based building tools to adaptive irregular construction

### Reference context

The designer supplied the transcript of an *AI and Games* episode about Townscaper, including an interview with its creator, Oskar Stålberg. The episode traces ideas across Brick Block, Bad North, Night Call and Townscaper. This is a particularly useful reference because it explains not just the final game, but how several earlier experiments contributed different technical ideas.

The source presents Townscaper as a mixed-initiative construction toy: the player decides where to add or remove a block and may choose its color; the procedural system interprets the resulting shape and supplies architectural modules and details. The player controls the broad construction, while the system handles much of the local adaptation.

### A. Brick Block — topology-aware building construction

The episode describes Brick Block as an early prototype using a fixed 5×5×7 grid. It allowed players to place blocks only when a new cell connected to polygons in neighboring cells, preventing isolated floating blocks while still allowing unusual building forms.

The video describes a tool similar to Marching Cubes: a discretized 3D space is sampled at points and selected points define a polygonal shape. The episode says this helped pieces of apartment architecture fit together around the player's constructed shape.

The prototype exposed a limitation: on a larger grid, the resulting architecture became repetitive. This motivated further work on variation and more flexible spatial layouts.

**Interpretation for Solve-Me:** connectivity rules can provide freedom without allowing every arbitrary placement. However, simple adjacency and a fixed grid do not by themselves solve visual variety, irregular geometry or the designer's need to preserve intentional non-connected pieces.

### B. A central artistic principle: transitions are where the design becomes visible

In the interview, Stålberg explains that he pays particular attention to what happens when things change: one material meeting another, a wall turning a corner, a wall meeting a roof, or a surface changing direction. A uniform wall may need only a subtle texture; the transition is where the construction deserves a deliberate visual response.

**Interpretation for Solve-Me:** this strongly supports treating transitions as first-class design problems rather than as leftover gaps between finished assets. A grass-to-rock edge, a road meeting a platform, a slope meeting a flat surface, or a wall changing direction should each have an intentional treatment. The exact Solve-Me rules remain open.

### C. Bad North — constraints plus gameplay-aware generation

The episode revisits Bad North as a bespoke 3D WFC-like system using more than 300 authored terrain tiles. Tile edges are analyzed to establish possible connections along X, Y and Z. Initial conditions such as water below and sky above, map boundaries, coastlines and cliffs constrain the possibilities. Additional restrictions reduce undesirable repetition.

The episode also emphasizes that visual compatibility is not enough for a strategy level. Houses need suitable surrounding land, and routes must connect beaches to houses. The interview describes a tile-level navigability heuristic, while acknowledging that the implementation assumed too much about movement within a tile and was not fully integrated. The episode separately describes level validation, hard and soft constraints, and restarting generation from a saved initial state when requirements cannot be met.

**Interpretation for Solve-Me:** keep visual/structural compatibility separate from gameplay validation. A piece that visually connects to its neighbor does not automatically guarantee that the player can traverse the resulting surface. Conversely, a visually inaccessible area may be useful if it is deliberately designated as non-traversable. The source also provides a caution: a tile's external connectors do not fully describe its internal navigability.

### D. Night Call — irregular quadrilateral grids

The episode explains that Stålberg developed a grid-deformation tool for Night Call so building forms could fit the shapes of real city blocks. The resulting grid was irregular and skewed rather than a rigid square lattice. The interview describes an approach inspired by hexagonal grids: start from a fixed hexagonal grid, subdivide it into quadrilaterals, subdivide again, and move points to relax the shape.

The purpose was to combine the handcrafted detail possible with modular pieces and the freedom of less regular urban topology.

**Interpretation for Solve-Me:** internal spatial organization need not dictate a visibly rigid grid. A hidden or auxiliary topology may help organize construction while the final geometry remains skewed or irregular. This is relevant to the open question of whether Solve-Me should use one spatial representation for all tasks or combine representations. The episode does not prove that an irregular quad grid is appropriate for Solve-Me's terrain, roads or platforms.

### E. Townscaper — combining multiple specialized methods

The episode characterizes Townscaper as a combination of earlier ideas:

- irregular quadrilateral grids provide a more flexible spatial layout;
- WFC-inspired constraint selection determines which building modules can fit the current topology;
- a Marching-Cubes-like fitting process adapts building corner segments to the irregular cells.

The episode stresses that the building modules are no longer simply complete chunks duplicated along walls. They are corner-oriented segments that can be assembled to fit the cell shapes.

This is an important architectural lesson from the reference: the system's output is produced by several cooperating mechanisms, not by asking one algorithm to solve every aspect of construction.

### F. Real-time re-evaluation and separation of structure from decoration

The episode says Townscaper's constraint process was adapted to operate interactively. When a block is placed or removed, the existing structure is re-evaluated: constraints change, possible modules are reconsidered, and new opportunities may appear. The system first identifies suitable structural modules; decoration is applied afterwards. This explains why a block may appear before its details fill in.

The episode also reports that the cost of re-evaluation grows with the size and complexity of the connected structure, because one edit can propagate through a large connected area.

The creator explains that Townscaper may silently ignore a configuration when no compatible modules can be found. The episode gives long, thin steel support structures as a case where the WFC approach can struggle. This is a documented limitation, not a behavior Solve-Me should copy.

**Interpretation for Solve-Me:**
- distinguish the structural decision from later decoration;
- consider whether a local edit should trigger a broader constraint re-evaluation;
- investigate ways to bound the affected region and preserve unaffected valid work;
- never silently conceal a conflict from the designer;
- do not assume that local compatibility alone guarantees a globally coherent result.

The source describes re-evaluation of a connected structure, but does not provide enough detail to claim that Townscaper uses the same incremental-region strategy already desired for Solve-Me.

### G. Topology-dependent decoration and special recipes

The episode describes small decorative patterns that respond to available local topology and surfaces. Examples include windows, chimneys, bushes and benches. Windows are described as being cut from a placed mesh using a stencil buffer rather than being embedded in every possible tile variant, reducing edge cases such as windows split by corners.

Larger, distinctive arrangements are called **recipes**. They receive higher priority than ordinary patterns and are designed to be discoverable yet reproducible. The garden example is particularly revealing: garden modules are only eligible in an enclosed, flat area. Because their boundary conditions are restrictive, they appear predictably when the player creates the required enclosure. Smaller details, such as little garden walls, are allowed more variation.

The creator explicitly describes a design goal: players should feel in control of large shapes, while the system can vary smaller shapes. The larger structure should be predictable; small-scale details may be more variable.

**Interpretation for Solve-Me:**
- distinguish large-scale composition decisions from small-scale variation;
- use topology to determine which decorative elements are eligible;
- consider special multi-part recipes for recognizable structures that are awkward to express as independent local pieces;
- make recipe eligibility understandable and reproducible rather than arbitrary;
- investigate a hierarchy of control in which the designer retains authority over major shapes while the builder has bounded freedom over details.

These are candidate principles. Solve-Me still needs to define what counts as a large shape, what details may vary, and how the designer can lock either scale.

### H. What this reference contributes — and what it does not

**Strong research contributions:**
- transitions deserve explicit artistic and technical treatment;
- spatial topology, module selection and geometric fitting can be separate cooperating responsibilities;
- a construction system can re-evaluate existing content after additions and removals;
- structural generation can precede decoration;
- large-scale shape can be predictable while smaller details vary;
- topology-dependent recipes can make special compositions both discoverable and reproducible;
- visual connectivity and gameplay navigability require separate consideration;
- irregular internal grids can support less rigid final geometry.

**Limitations and unknowns:**
- the episode is an explanatory account, not source code or a complete technical specification;
- it does not disclose every data structure, solver detail or performance optimization;
- Townscaper's silent failure behavior is unsuitable as a model for Solve-Me's designer-facing conflict handling;
- it does not establish a general solution for arbitrary terrain volumes, organic roads, floating landforms or the designer's full lock/edit workflow;
- it does not prove that WFC, Marching Cubes or irregular quad grids are individually necessary for Solve-Me.

### Questions to carry into Solve-Me research

- Which transitions should be authored as explicit assets, and which should be generated geometrically?
- Can a hidden topology organize irregular geometry without forcing the visible world onto a rigid grid?
- How should the builder separate major composition from small-scale decoration?
- What conditions make a special recipe eligible, and how can its appearance remain predictable?
- Can the system re-evaluate only a bounded affected region while still detecting wider dependencies?
- How should structural compatibility, internal traversability and gameplay reachability be represented separately?
- How can generated detail remain readable at different viewing distances?
- What should happen when no valid module exists? The current project direction requires a visible diagnostic and designer choice, not silent omission.

### Source record

- **Reference:** *AI and Games* episode about Townscaper, supplied by the designer as a full timestamped transcript.
- **Interviewed creator:** Oskar Stålberg.
- **Other projects discussed:** Brick Block, Bad North and Night Call.
- **Evidence:** transcript supplied in the conversation; timestamps are retained in the source material above (not reproduced line-by-line here).
- **Status for Solve-Me:** research reference only; no algorithm or grid representation has been approved.


## 11. Irregular topology, adaptive regions and geometry beyond logical footprints

**DESIGNER-CONFIRMED REQUIREMENT; technical methods remain candidates**

The designer confirmed that Solve-Me should investigate an irregular adaptive spatial organization inspired by the observed Townscaper experience and the previously studied code/research. The important transferable idea is not a particular internal grid, but the separation between the spatial organization used to place/reason about structures and the final geometry shown to the player.

### Requirement extracted for Solve-Me

- Regions may differ in shape, size, proportions, spacing and subdivision.
- A more regular center and more irregular outer boundary may coexist.
- Neighborhood can include shared edges, vertices, corners, proximity and composition-level relationships; fixed four/six-neighbor adjacency is not assumed sufficient.
- An asset's logical region/attachment need not equal its rendered mesh bounds.
- Visible geometry may extend beyond a logical region in a controlled way to improve silhouette, surface continuity, merging, connections and transitions.
- Assets/components should adapt to local region geometry and available space rather than being forced into identical cell footprints.
- Overlap must be classified: permitted overhang, shared/fused boundary, intentional intersection, ownership conflict or forbidden collision.
- Visual fusion, logical ownership, structural support, collision and gameplay connectivity must be validated separately.

### Candidate methods to compare, not prematurely select

- irregular polygonal region graphs;
- shared-vertex/shared-edge topology;
- adaptive triangle/quad meshes;
- triangulation and quadrangulation;
- subdivision and vertex relaxation;
- hierarchical spatial partitions;
- volumetric or layered representations;
- hybrid topology plus spatial indexing.

These methods have different trade-offs. For example, a mesh can represent a continuous surface but may complicate local edits and ownership; a region graph can represent semantic relationships but does not itself generate smooth geometry; a spatial index accelerates queries but is not the topology; WFC can select compatible patterns but does not automatically solve arbitrary geometric fusion or gameplay collision.

### Research integrity

The designer's Townscaper observations are experiential observations, not proof of Townscaper's exact source implementation. Earlier research notes may discuss techniques used in studied projects, but they do not establish that the same method is best for Solve-Me. Do not copy code/assets or assume that one algorithm solves topology, geometry, designer intent and gameplay together.

See [CP-0006](checkpoints/CP-0006-irregular-adaptive-spatial-grid.md).
