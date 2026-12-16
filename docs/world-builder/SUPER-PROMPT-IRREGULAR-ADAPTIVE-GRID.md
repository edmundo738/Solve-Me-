# SUPER PROMPT — Refactor the Solve-Me World Builder for an Irregular Adaptive Spatial Grid

## Mission

You are working in the existing **Solve-Me** game repository. Your mission is to audit, redesign, refactor and improve the current World Builder so it can support an **irregular, adaptive spatial grid/topology** and assets/components whose logical placement, visible geometry, structural relationships and gameplay collision do not have to occupy identical shapes or dimensions.

This is a real engineering task, not a request for a concept demo, a superficial visual polish, or a new isolated prototype that ignores the existing project.

The desired outcome is a robust, understandable and testable foundation that lets the designer create coherent worlds from meaningful spatial decisions while the system handles appropriate adaptation, connections, geometry, fusions and transitions.

Do not assume that the existing architecture is correct. Do not assume that it is worthless either. Inspect it, prove what works, identify what conflicts with the approved direction, and then reuse, refactor, replace or remove components based on evidence.

## 1. Product and design intent

Solve-Me is a 3D platform/adventure game with a strong focus on expressive movement, exploration, puzzles, coherent level composition and stylized physical worlds.

The World Builder should feel intuitive and collaborative:
- the designer makes a relatively small number of meaningful spatial decisions;
- the system interprets context and supplies coherent construction work;
- routine, safe adaptations happen automatically;
- ambiguous or risky changes are prepared as proposals rather than silently forced;
- the designer can intervene, lock, replace, redraw or protect any result.

The experience should encourage continued creation. Do not turn the editor into a technical control panel that requires the designer to manually solve every corner, seam, connector or transition.

The project is influenced by Townscaper's intuitive, context-sensitive construction experience and by previously studied approaches such as irregular topology, WFC, graph analysis/rewriting, procedural geometry and modular construction. These are references and candidate methods. **Do not copy Townscaper's code, assets, proprietary implementation or assume its exact internal algorithms.**

## 2. Non-negotiable spatial direction

### 2.1 Irregular and adaptive topology

The World Builder must not depend on every spatial region being an identical square/cube or on every object occupying an integer number of fixed cells.

Support a spatial organization in which regions may vary in:
- shape;
- dimensions and proportions;
- local density and spacing;
- orientation;
- boundary complexity;
- subdivision level;
- relation to neighboring regions.

Different areas may have different degrees of regularity. A composition can be relatively regular in its central area and become more irregular near its outer boundary when that produces a better result.

The term "grid" means a spatial organization/topology, not necessarily a uniform Cartesian lattice. Do not assume four-neighbor or six-neighbor adjacency is sufficient. Corner, diagonal, shared-edge, shared-vertex, containment, proximity and composition-level relationships may matter.

Investigate candidate representations rather than selecting one from habit:
- irregular polygonal regions;
- adaptive triangle/quad meshes;
- shared-vertex and shared-edge topology;
- hierarchical or locally refined spatial partitions;
- volumetric or layered region representations;
- hybrid representations for different tasks.

Choose only after comparing their suitability, complexity, update behavior, precision, memory cost, editor usability and performance. A hybrid may be appropriate, but justify it.

### 2.2 Separate logical region from visible geometry

An asset's logical region/attachment/ownership does not have to match its rendered mesh bounds.

A component may:
- occupy a logical region but render slightly beyond it;
- adapt its shape to an irregular boundary;
- extend an edge or form an overhang;
- share or fuse its visible surface with a neighboring component;
- contribute to a continuous composition while remaining a separate logical object.

This flexibility is required for aesthetics, coherent silhouettes, surface continuity, connections, fusions and transitions.

Do not clip all meshes to logical region boundaries by default. Do not allow arbitrary uncontrolled overlap either.

### 2.3 Separate the different meanings of space

Design and document clear distinctions between:
1. spatial topology and neighborhood;
2. logical ownership/occupancy;
3. asset attachment and influence region;
4. visible mesh/geometry bounds;
5. intentional visual overhang;
6. shared or fused visual boundaries;
7. structural support and validity;
8. gameplay collision and walkable surfaces;
9. navigation/gameplay connectivity;
10. designer-protected geometry and empty space.

These representations may exchange information, but do not collapse them into a single rigid occupancy grid or a single mesh-bounds test.

### 2.4 Controlled overlap and intersection

The system must distinguish:
- permitted visual overhang;
- shared boundary or seamless surface fusion;
- intentional intersection between components;
- logical ownership conflicts;
- forbidden geometric intersections;
- collision interference;
- invalid gameplay surfaces.

Visual overhang must not silently:
- claim or overwrite another region;
- create a false structural connection;
- bridge an intentional gap;
- damage protected designer geometry;
- create z-fighting, holes, spikes or inverted normals;
- create invalid collision or unstable movement.

The system needs explicit, testable policies for overlap classes. Avoid a single global "allow overlap" boolean.

## 3. Asset and component adaptation

Assets must become adaptable participants in a spatial composition, not rigid blocks that only fit one fixed footprint.

Audit the current asset schema and determine the minimum useful metadata needed to describe:
- semantic family and structural role;
- logical attachment/ownership region;
- boundary/interface description;
- supported orientations;
- scale and deformation limits;
- shape/profile adaptation capabilities;
- preferred and permitted overhang;
- merge/stitch/intersection behavior;
- connection and transition compatibility;
- structural support constraints;
- visual material behavior;
- gameplay surface/collision constraints;
- designer-authored or protected properties.

Do not add every conceivable field to every asset. Prefer small, explicit capabilities and family-specific data. Derive values where reliable instead of duplicating state.

A grass terrain asset should be able to adapt its outline to a region. A rock edge should adapt to a neighboring soil/grass boundary. A path should form a coherent curve or junction instead of being a sequence of visibly disconnected fixed modules. A platform may extend or merge visually without corrupting its logical anchor or collision semantics.

One authored asset family may generate multiple contextual geometries. The system should not require a unique pre-authored mesh for every possible combination.

## 4. Composition, merging and transitions

The builder must reason about regions and compositions, not only adjacent pairs of cells.

Investigate and implement support for:
- shared boundary matching;
- smooth or intentionally stylized transitions;
- continuous terrain surfaces;
- coherent corners and junctions;
- varying widths and heights;
- sloped and non-planar boundaries;
- layered terrain (grass, soil, rock and other families);
- outer edges, cliffs, overhangs and undersides;
- holes, openings, islands and separated regions;
- transition geometry between different asset families;
- controlled merging without losing designer-authored identity.

A visual merge must not automatically merge gameplay identity, ownership, navigation or collision. Validate each independently.

Pay particular attention to:
- seams and cracks;
- z-fighting and coplanar surfaces;
- T-junctions and non-manifold edges;
- duplicated/internal faces;
- inverted or inconsistent normals;
- UV/material discontinuities;
- abrupt changes in surface height;
- collision seams and invisible barriers;
- player movement over joins, slopes and transitions.

## 5. Preserve the previously approved World Builder behavior

The irregular grid is an extension of the established design, not a reason to discard prior decisions.

Retain these principles:
- composition-level adaptation is dominant;
- local changes are handled locally first;
- regional analysis expands only when actual direct or indirect dependencies require it;
- connectivity alone is not a reason to rebuild;
- preserve valid unaffected elements;
- validate the boundary between modified and preserved areas;
- full-world regeneration is not the default;
- empty space is meaningful and is preserved by default;
- explicit designer protection is stronger than contextual inference;
- inferred intent is a hypothesis, not certainty;
- designer placements and protected geometry are not arbitrarily moved, deformed, replaced or deleted;
- automatic adaptation is used for safe, expected cases;
- ambiguous or consequential changes become proposals or require designer input;
- the designer can lock, replace, redraw, redesign and undo;
- the same input gesture may have different contextual meanings;
- spatial proximity does not force a connection.

## 6. Mandatory audit before architecture changes

Before changing code, inspect the actual current repository state.

1. Confirm repository, active branch, HEAD commit and working-tree state.
2. Read the World Builder vision, research, open questions and all relevant checkpoints.
3. Inspect the active implementation branch, not only the documentation branch.
4. Read the current code and tests for at least:
   - `src/level-builder/core/Grid3D.ts`
   - `src/level-builder/core/TileCompatibility.ts`
   - `src/level-builder/core/TileRotation.ts`
   - `src/level-builder/core/TileRegistry.ts`
   - `src/level-builder/schema/TileDefinition.ts`
   - `src/level-builder/schema/LevelAsset.ts`
   - `src/level-builder/schema/TileConnector.ts`
   - `src/level-builder/transitions/TransitionBuilder.ts`
   - `src/level-builder/terrain/TerrainAdaptation.ts` (if present)
   - `src/level-builder/roads/RoadMeshBuilder.ts`
   - `src/level-builder/dev/DevTileBuilderEngine.ts`
   - `src/components/DevBuilderStudio.tsx`
   - all relevant tests, fixtures and audit reports.
5. Search for all assumptions tied to integer cell coordinates, fixed cell dimensions, `GridFootprint`, six-direction adjacency, cell occupancy, min/max-cell regions, grid snapping and mesh bounds.
6. Trace how a designer action flows from pointer/face/stroke input through placement validation, adaptation, geometry generation, collision, history and serialization.
7. Establish a fresh test/build baseline by actually running the available scripts. Record exact commands, environment and results. Do not copy old audit claims as current evidence.
8. Compare the active implementation branch with `main` and documentation branch. Do not silently merge, reset or overwrite unrelated work.

Produce an audit report with:
- current architecture and data flow;
- grid-dependent assumptions and where they occur;
- reusable modules and why;
- incompatible modules and why;
- hidden coupling and duplicated logic;
- tests that cover behavior and gaps in coverage;
- baseline failures separated from regressions;
- recommended migration sequence.

Do not begin destructive refactoring until the audit and migration plan exist.

## 7. Architecture requirements — responsibilities before technology

Design explicit responsibilities and interfaces for the following concerns. They may become modules, services or layers, but avoid premature abstraction for its own sake.

### A. Spatial topology
Represents regions, boundaries, vertices, edges, faces, neighborhood and hierarchy. Must support irregular geometry and local refinement.

### B. Spatial queries
Answers questions such as:
- which region contains this point?
- which regions share a boundary or vertex?
- which surfaces are nearby or overlap?
- what is the nearest valid attachment region?
- which candidate regions are influenced by this edit?

Use efficient indexing appropriate to the chosen representation. Do not assume a single query structure solves every query type.

### C. Logical ownership and occupancy
Tracks which assets/regions own or reserve logical space, without treating every visible overhang as a hard occupancy conflict.

### D. Asset adaptation
Adapts an asset family to its assigned region, scale, boundary, orientation and contextual constraints.

### E. Relationship and composition analysis
Recognizes direct and potential relationships, including relationships before physical contact. Distinguishes proximity from meaningful connection.

### F. Constraint and candidate resolution
Combines hard constraints, preferences, semantic rules, designer decisions and candidate alternatives. WFC may be used where its domain/compatibility model is appropriate. Do not force WFC to solve geometry or all spatial reasoning.

### G. Geometry generation and fusion
Builds or adapts surfaces, boundaries, transitions, overhangs, merged geometry and layered volumes. Establish clear ownership of shared boundaries and avoid duplicate generation.

### H. Structural and gameplay validation
Checks support, continuity, clearance, walkable surfaces, collision, navigation and platform-gameplay requirements separately from visual quality.

### I. Designer authority and history
Preserves manual decisions, protected boundaries/voids, locks, overrides and undo/redo. Generated results must remain identifiable and revisable.

### J. Incremental update coordinator
Starts from the edited area, discovers actual dependencies, expands the impact set only when required, preserves valid unaffected elements and validates the modified boundary.

## 8. Research and technique selection

Evaluate candidate methods against concrete requirements:
- irregular polygonal or adaptive mesh topology;
- shared vertices/edges and boundary representation;
- triangulation and quadrangulation;
- subdivision and geometric relaxation;
- spatial graphs and graph rewriting;
- WFC and constraint propagation;
- procedural mesh generation;
- spline/surface methods for roads and continuous paths;
- signed-distance/implicit or volumetric representations where relevant;
- hybrid methods.

For every serious candidate, explain:
- what problem it solves;
- what it does not solve;
- update cost after a small edit;
- how it handles boundaries and shared geometry;
- determinism and serialization;
- suitability for interactive editing;
- memory/CPU/GPU cost;
- failure modes;
- how it integrates with designer authority and gameplay collision.

Do not choose a fashionable algorithm because it sounds advanced. Prefer the simplest combination that meets the acceptance criteria. A regular grid may remain useful as an auxiliary index or coarse planning layer, but it must not dictate the visible topology or force every asset into identical cells.

## 9. Migration and implementation strategy

Refactor in controlled, evidence-backed stages. Do not rewrite the entire World Builder in one giant untestable change.

### Stage 0 — Audit and baseline
Deliver the audit report, dependency map, baseline tests and migration proposal.

### Stage 1 — Spatial model prototype
Prove an irregular region representation with:
- regions of different shapes and sizes;
- vertices and boundaries;
- neighborhood queries;
- deterministic serialization/reconstruction;
- point-to-region and region-to-region queries;
- local edits without rebuilding the entire world.

Keep it small and testable.

### Stage 2 — Logical/visual/gameplay separation
Demonstrate one asset whose logical attachment region differs from its visual mesh bounds and collision bounds. Include controlled overhang and validation.

### Stage 3 — Adaptive asset geometry
Demonstrate one terrain/ground family adapting to irregular regions. Generate coherent outlines, corners and side profiles.

### Stage 4 — Composition and transitions
Demonstrate two or more regions that can:
- remain separate;
- connect when context and designer intent justify it;
- share/fuse a visual surface;
- form a transition when shapes/materials/heights differ;
- preserve an intentional gap.

### Stage 5 — Incremental reactions and designer authority
Edit, move, resize and remove a region. Expand the affected set only when real dependencies require it. Preserve unaffected geometry and protected designer decisions. Verify undo/redo and deterministic replay.

### Stage 6 — Expand asset families
Only after the core behavior is proven, extend to rocks, soil, grass, roads, bridges, platforms, cliffs, floating terrain, decorations and other families.

These stages are a migration guide, not a requirement to create a separate throwaway system for each stage. Reuse a coherent foundation where it is justified.

## 10. Acceptance tests and visual test scenes

Create automated tests plus repeatable visual scenes. At minimum test:

1. a single irregular region;
2. neighboring regions with different shapes and sizes;
3. a regular center transitioning into an irregular boundary;
4. a component that overhangs its logical region within allowed limits;
5. two surfaces that merge without a seam;
6. two visually overlapping pieces that remain logically separate;
7. a deliberate opening/hole that is not filled;
8. two separated regions that should connect;
9. two nearby regions that must remain separate;
10. a multi-region junction;
11. different widths, elevations and slopes meeting through a transition;
12. a protected/manual asset next to generated geometry;
13. an edit whose consequences affect a direct and an indirect dependency;
14. a local edit that must not rebuild unrelated regions;
15. move/resize/remove followed by undo and redo;
16. deterministic reconstruction from the same saved level and seed;
17. gameplay collision and player movement across every generated join;
18. no invalid normals, holes, z-fighting, internal faces or non-manifold boundaries.

Tests must assert meaningful geometric and behavioral properties, not merely that a function returns an object or a mesh has vertices.

Visual test scenes must make failures obvious: wireframe/topology view, region ownership view, logical footprint view, visual bounds/overhang view, collision view and final shaded view. Provide a way to inspect why a transition or connection was selected.

## 11. Performance and target hardware

Solve-Me must remain practical on modest hardware, including an Intel UHD 620-class integrated GPU and 12 GB RAM.

Measure rather than guess:
- edit latency;
- affected region count;
- geometry rebuild count;
- generated vertex/index counts;
- CPU and memory cost;
- draw calls and GPU cost where measurable;
- serialization and reload time.

Do not rebuild the whole level for a small edit. Cache only when invalidation is correct. Prefer incremental geometry updates where practical, but do not introduce complex caching before correctness is established.

## 12. Code quality and data integrity

- Use clear types and explicit units.
- Avoid one giant manager class that owns every responsibility.
- Avoid duplicating compatibility rules across solvers.
- Keep deterministic behavior where practical; record seeds and relevant choices.
- Version serialized level data and provide migration for existing saved assets.
- Do not silently discard assets that cannot be migrated; report them with reasons.
- Preserve existing rooms/scenes and gameplay behavior unless a change is required and tested.
- Keep editor-only logic out of runtime gameplay paths where appropriate.
- Remove dead code only after proving it is unused and documenting the replacement.
- Do not loosen tests to hide a regression.
- Do not invent test, build, preview, screenshot or playtest results.

## 13. Required deliverables

Deliver:
1. a fresh implementation audit;
2. a grid-dependency and data-flow map;
3. a comparison of candidate spatial representations;
4. a proposed architecture with explicit responsibility boundaries;
5. a staged migration plan;
6. the implemented vertical slice(s), with code and tests;
7. repeatable visual validation scenes;
8. performance measurements on available hardware or clearly documented proxy measurements;
9. migration notes for existing levels/assets;
10. updated World Builder documentation and a checkpoint recording what was actually implemented and verified.

For each stage, report:
- what changed;
- why it changed;
- what was reused/refactored/replaced;
- files touched;
- tests executed and exact results;
- visual validation performed (or not performed);
- known limitations;
- next stage and risks.

## 14. Strict working rules

- The designer owns the creative direction. Do not invent new game design decisions to fill gaps.
- Do not ask questions already answered in the World Builder documents.
- If an unresolved choice blocks progress, present the concrete alternatives and their trade-offs; ask only the single most important question.
- Do not treat the existing code as sacred, but do not delete or replace it without an evidence-backed migration plan.
- Do not implement an entire universal procedural system before a small representative slice proves the foundation.
- Do not turn this into a purely decorative mesh generator. Spatial logic, composition, geometry, collision and gameplay must agree.
- Do not force all components to have identical logical and visual footprints.
- Do not permit arbitrary overlap or automatic filling of intentional empty space.
- Do not claim success from static code inspection alone.
- Keep commits small and coherent. Do not merge branches, rewrite history or push to a different branch without explicit authorization.
- If you cannot run the game or visual preview, say so plainly and provide the best available automated evidence.

## 15. Definition of success

The World Builder succeeds when the designer can create and edit irregular spatial compositions naturally, while assets and components adapt to their actual context; visual geometry can extend, merge and transition coherently without corrupting logical ownership or gameplay collision; deliberate gaps and manual decisions remain respected; and local edits cause only the necessary bounded reactions.

**Core principle: the spatial topology organizes the world; assets adapt to it; visible geometry may extend beyond it; gameplay validity remains independently protected.**
