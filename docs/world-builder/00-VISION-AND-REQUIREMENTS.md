# Solve-Me World Builder — Vision, Requirements and Design Rationale

**Version:** 0.2  
**Last updated:** 16 December 2026  
**Status:** living design document; not a final technical specification.  
**Intended readers:** designer, gameplay programmers, tools programmers, technical artists, QA and AI agents.

---

## 1. Project context: what are we trying to build?

Solve-Me is a 3D platform/adventure game project whose levels are expected to combine different kinds of spaces and structures: natural terrain, grass, soil and rock; roads and paths; platforms; floating or otherwise fantastical structures; and compositions that serve exploration, movement and puzzles.

The designer wants a level-construction system that supports expressive manual building while helping the designer create coherent results. The system should understand enough about the pieces and their spatial relationships to propose or produce suitable connections, transitions, variants and local adaptations.

This work is about the **world/level builder**, not a commitment to the current level format, current art assets, current physics implementation or current procedural-generation code. Those may change if they do not serve the intended result.

The central design challenge is to combine:
- artistic control and deliberate manual placement;
- reusable pieces with well-defined identities and local properties;
- global coordination of composition rules;
- automatic adaptation of neighboring and nearby elements;
- visual quality and, where applicable, structural and gameplay validity;
- responsive editing without uncontrolled recomputation.

The target is not a generic random tile generator. It is a rule-driven, designer-guided construction system.

## 2. Desired behavior: adaptive composition is the default

**CONFIRMED BY DESIGNER**

The designer considered three broad behaviors for how pieces should relate:

- **Independent behavior:** pieces remain separate unless an explicit relationship or rule connects them.
- **Continuous behavior:** the system fills or bridges spaces to create a connected surface or structure.
- **Adaptive behavior:** the system interprets the overall spatial arrangement and decides, according to rules and designer intent, whether pieces should connect, transition, remain separate, form islands, create cut-outs or produce another coherent composition.

The third behavior is the dominant direction. The first two remain useful as controlled cases, not as the default for every placement.

### Example: four grass pieces around an empty area

Imagine the designer places four grass pieces near the four corners of a roughly square region. The pieces do not physically touch. A simplistic adjacency-only system would treat them as unrelated because no edge-to-edge contact exists. A forced-continuity system would always fill the entire middle.

Neither behavior captures the desired flexibility. The intended system should be able to recognize the broader spatial arrangement and, according to rules and context, consider possibilities such as:
- keeping four separate grass islands;
- creating partial or complete connections;
- adding intermediate modules or transition pieces;
- producing an irregular continuous region;
- preserving an intentional opening or empty area.

Which result is correct is not yet specified. The confirmed requirement is that the system must not assume either “no contact means no relationship” or “nearby pieces must always be joined.” The criteria for proximity, region recognition and fill behavior remain open.

## 3. Designer authority and procedural assistance

**CONFIRMED BY DESIGNER**

The builder should assist rather than take ownership of the design. It may propose, select and adapt configurations, but explicit designer decisions take precedence.

The editing workflow must support all three kinds of intervention, depending on the situation:

1. **Replace:** the designer rejects a proposed configuration and chooses another valid option.
2. **Lock:** the designer protects a piece or region from automatic changes.
3. **Redesign manually:** the designer directly modifies the arrangement or shape.

The procedural system should continue adapting the unprotected parts where possible. A locked decision must not be silently overwritten to make the solver's job easier.

The exact granularity of locks is not decided. A lock might eventually apply to a whole piece, one property, one layer, a connector, or a larger region; these are design questions, not current requirements.

### Example: preserve an intentional opening

If the designer creates a grass platform with a hole or open center, the system may improve the outer border or adapt neighboring soil and rock. It must not fill the opening merely because a generic continuity rule prefers a solid surface, if the opening has been explicitly protected.

## 4. Incremental updates and expanding analysis

**CONFIRMED BY DESIGNER**

When the designer places, removes or edits a piece, the builder should not blindly regenerate the whole level. It should begin with the affected neighborhood and expand its analysis only when local changes are insufficient.

A desired high-level sequence is:

1. detect the edit and identify directly affected pieces or spatial cells;
2. re-evaluate nearby compatibility and composition rules;
3. search for a valid local adaptation;
4. if local resolution fails, expand the affected region;
5. preserve existing arrangements that remain valid and do not conflict with the edit;
6. stop when a coherent result is found or when the system needs designer input.

This is an intended behavior, not yet a chosen algorithm. The system may need to track dependencies, regions, constraints or other information to perform it efficiently.

**Important distinction:** recalculating a region does not mean replacing every element in it. The builder should minimize unnecessary changes and preserve valid work, especially deliberate designer choices.

### Example: removing a piece from the middle of a grass area

The first response should concern the removed piece and its nearby modules. If the resulting opening affects a larger border, road connection or terrain composition, the analysis may expand. The system should not rebuild distant, unrelated regions merely because they belong to the same level.

## 5. Conflict handling and failure transparency

**CONFIRMED BY DESIGNER**

Sometimes the designer's locked choices and the construction rules may leave no valid arrangement. The system should try to solve the problem automatically, but it must not hide failure or silently damage the construction.

Expected behavior:

1. detect that the current constraints cannot all be satisfied;
2. search for alternative configurations;
3. modify only elements that are permitted to change;
4. if a valid result is found, apply or present it according to the future editing workflow;
5. if no valid result is found, explain that a conflict remains and return control to the designer.

A useful conflict report should eventually identify:
- the affected location or pieces;
- which rules or requirements disagree;
- which locked choices constrain the solution;
- what alternatives the system attempted or can offer.

The exact UI and diagnostic format are open. The confirmed principle is transparent failure and human decision when automatic resolution is not possible.

## 6. Where intelligence belongs: central coordination plus local asset knowledge

**CONFIRMED BY DESIGNER**

The designer wants both a central construction system and assets that contain some simple local knowledge.

### Central construction system

The central system is responsible for coordinating the larger construction:
- interpreting spatial relationships between pieces;
- applying shared and family-specific rules;
- deciding which pieces or regions need re-evaluation;
- coordinating compatibility and transitions;
- managing automatic proposals and conflict resolution;
- respecting designer locks and manual edits.

The central system is where overall composition is coordinated. It should not depend on every asset implementing its own independent copy of the entire solver.

### Assets and pieces

Each asset should still expose enough local information to participate meaningfully. Depending on the future design, this may include identity, dimensions, occupied space, connection possibilities, variants, boundaries, local behavior or other metadata.

The designer does **not** want assets to become needlessly complicated or expensive at runtime. Their local behavior should be simple and lightweight where possible, while the central system handles the larger reasoning.

However, “simple” does not mean crude, generic, unfinished or visually poor. The simplification is architectural: avoid duplicated intelligence and unnecessary runtime cost, not artistic quality.

### Analogy and limitation: Minecraft blocks

The designer cited Minecraft as a useful conceptual example of elements with defined identities and behaviors, including blocks and connectors such as redstone, rails and fences. These illustrate how different element types can follow recognizable connection and placement rules.

The desired result is not to copy Minecraft's square voxel appearance or its exact grid logic. The reference is useful for studying predictable local rules and connector behavior, while Solve-Me needs its own spatial, visual and construction language.

## 7. Assets, layers and composition examples

The builder must support different families of pieces rather than treating every asset as an interchangeable cube.

Examples already raised include:
- grass, soil and rock;
- roads and paths;
- platforms, including floating or fantastical platforms;
- connectors such as rails, fence-like structures and other continuous elements.

### Example: a grass piece as part of a layered terrain composition

The designer described a grass element not merely as a flat green model. A terrain composition may visually or structurally involve a grass surface, soil beneath it and a rocky substrate below that. Smaller modules may contribute to each layer, and neighboring grass pieces may require coordinated borders or transitions so the result does not look like disconnected square blocks.

This example establishes an artistic and compositional goal: terrain pieces should relate to one another and to their underlying structure. It does **not** decide whether the layers will be separate meshes, one generated mesh, voxel data, material regions, nested modules or another representation.

### Example: roads meeting at different angles

The designer specifically wants to investigate what happens when two roads meet perpendicularly or when a road reaches a larger piece or irregular space. Questions include whether the system chooses a junction, curve, connector, width transition or geometric adaptation; how corners and vertices are formed; and how seams or awkward overlaps are avoided.

No road-junction rule has yet been approved. These are important future rule-design exercises.

## 8. Visual quality and the game's own identity

**CONFIRMED BY DESIGNER**

The system must produce results that look deliberately authored and appropriate for Solve-Me. The designer explicitly rejects the idea that a technically simple asset is automatically acceptable.

Desired qualities:
- carefully modelled and finished assets;
- interesting detail that rewards looking closely;
- clean, intentional transitions and junctions;
- coherent materials and surface treatment;
- a stylized fantasy/adventure identity;
- freedom from strict realism where fantasy calls for another result;
- avoidance of arbitrary gloss, strange material response or effects that damage the composition.

Two different quality problems must be considered:
1. **Asset quality:** an individual grass, rock, road or platform piece must be well designed.
2. **Composition quality:** when pieces meet, the resulting arrangement must still look intentional, continuous where appropriate and coherent as a whole.

Good individual assets do not guarantee good composition. The rules and transitions are equally important.

## 9. References and what they are being used to study

The project is using existing games and techniques as research material, not as templates to copy.

- **Wave Function Collapse (WFC):** study of pattern compatibility, constraint propagation and procedural selection.
- **Bad North:** study of 3D tile connectivity, edge compatibility, larger tile footprints and gameplay constraints.
- **Townscaper:** study of how a construction can react when blocks are added or removed, and how special recipes can represent particular compositions.
- **Minecraft:** study of clear local block behavior, neighborhoods and connectors such as rails, redstone and fences.

The available notes are summarized in [Studies and References](01-STUDIES-AND-REFERENCES.md). Source claims, interpretations and Solve-Me decisions must remain separate.

## 10. WFC: a candidate technique, not the entire design

Wave Function Collapse is a constraint-based generation method. In a common form, a set of possible patterns is associated with each cell or variable. The algorithm selects a variable to observe, chooses one of its possible patterns, and propagates the resulting compatibility restrictions to related variables. This repeats until the system reaches a complete assignment or a contradiction.

This is relevant because Solve-Me needs to reason about which pieces can coexist in particular spatial relationships.

However, the desired builder includes more than pattern selection. It also needs designer editing and locks, spatial reasoning beyond direct adjacency, incremental updates, transitions, asset metadata, geometry, diagnostics and gameplay validation. WFC by itself should not be assumed to solve all of these concerns.

Possible supporting techniques may include spatial queries, region analysis, connector graphs, geometry generation, rule evaluation, recipes and validation. Their roles and combination remain open. A hierarchical WFC approach is a hypothesis to investigate, not an approved architecture.

## 11. Implementation independence: the current game is not sacred

**CONFIRMED BY DESIGNER — NEW PRINCIPLE, CHECKPOINT CP-0002**

The project must not become attached to its current implementation merely because code already exists or because work has already been invested in it.

Solve-Me may go through multiple reboots, remakes, deletions, redesigns or subsystem replacements until the project is moving toward the intended quality and direction. Existing code is not automatically good, correct or worth preserving. It must be evaluated honestly against the design goals.

Consequences:
- do not defend a weak system just because it is already implemented;
- do not treat the current architecture, assets, tools or level structure as permanent constraints;
- do not lower the intended quality to accommodate a poor technical foundation without first examining alternatives;
- be willing to stop, replace or rebuild a subsystem when evidence shows that it is the wrong approach;
- do not delete or rewrite impulsively: document the problem, identify dependencies and reusable work, define the replacement target, and validate the result.

**Acceptance is based on demonstrated behavior and quality, not the existence of code.** A system that compiles but fails the intended design is not complete.

This principle applies to the game as a whole and to the world builder in particular. The research branch is kept separate so that design exploration does not force changes into the main game branch.

## 12. Performance and technical constraints

The project has previously identified modest target hardware, including an Intel UHD 620-class integrated GPU and 12 GB RAM. This should inform later profiling and implementation choices.

It does not justify prematurely choosing a crude representation or reducing visual ambition without evidence. First define the required behavior and quality; then measure candidate approaches and optimize based on actual costs.

Still undecided:
- spatial representation and base units;
- whether any grid is used and at which level;
- asset footprints and multi-cell occupancy;
- connector representation;
- geometry and transition strategy;
- update scheduling and region expansion limits;
- runtime versus editor responsibilities;
- memory, CPU, GPU and rendering budgets.

## 13. Explicitly unresolved design problems

The following are examples of work to be done, not decisions already made:

1. Two roads meet at right angles. Should the result be a crossing, a T-junction, a corner, a shared junction asset, a blended geometry or a conflict?
2. A narrow road reaches a much wider platform. Does the road widen, use a transition module, branch, terminate or remain separate?
3. How are corners, vertices, curves and intersections generated and represented?
4. How does the system distinguish direct contact from meaningful proximity?
5. When four grass pieces surround an empty region, what determines whether to fill, partially connect or preserve the opening?
6. How are grass, soil and rock layers represented and joined?
7. How can natural terrain rules coexist with floating platforms and other deliberately fantastical structures?
8. Which rules belong to an asset family, and which belong to the central coordinator?
9. How should probabilistic choices be used without undermining consistency or designer intent?
10. How are visually coherent results checked for collision, traversal and platform-gameplay validity?
11. How can the builder explain a contradiction and show useful alternatives?

## 14. Design and development process

The designer owns the creative direction and approves the intended behavior. The assistant/research partner helps analyze examples, compare techniques, formulate rules, identify edge cases and maintain accurate records. Developers implement only after requirements are sufficiently clear and agreed.

For every proposed rule, document:
- the use case and motivating example;
- the input conditions;
- the expected output;
- prohibited or undesirable outputs;
- exceptions and priority;
- interaction with designer locks;
- failure behavior;
- visual and gameplay acceptance criteria;
- evidence needed to validate it.

Do not move directly from an interesting reference to implementation. Do not pretend that a technical term is a complete design.

## 15. Current status

### Confirmed by the designer
- Adaptive composition is the dominant behavior; independence and forced continuity are controlled special cases.
- The system proposes and adapts but respects explicit designer decisions.
- The designer can replace a proposal, lock elements and redesign manually.
- Updates start locally and expand when necessary.
- Valid existing work should be preserved where possible.
- The system tries to resolve conflicts automatically and asks the designer when it cannot.
- A central coordinator owns global reasoning; assets retain simple, lightweight local knowledge.
- Architectural simplicity must not mean poor asset quality.
- Visual coherence and Solve-Me's own identity are essential.
- The current implementation may be rebooted or replaced if it does not meet the intended direction.

### Not decided
Spatial model, grid or voxel use, cell size, footprints, connector schema, road junctions, transition geometry, corner/vertex generation, proximity rules, layer representation, solver choice, recipes, update implementation, editor/runtime split, performance budgets and acceptance tests.

### Next work
Continue collecting reference material and concrete construction examples. Use those to define individual rules and test cases. Do not treat the builder architecture as settled until these rules have been examined together.

## 16. Adaptive terrain construction, material transitions and emergent geometry

**CONFIRMED BY DESIGNER — DISCUSSION OF 16 DECEMBER 2026; detailed rules remain open**

The designer clarified that the builder must recognize and construct structural relationships that do not yet exist physically between placed assets. Position, orientation, dimensions, geometry, material identity and the wider construction context may provide evidence of a potential relationship. Physical contact is therefore not a prerequisite for analysis. A potential relationship is not automatically a command to connect: the system must interpret it under explicit rules and designer intent.

### Example: building a floating grass island from a flat starting surface

The designer may begin a level by placing grass blocks until they form an approximately 20-metre flat starting area. The builder should recognize the resulting surface as a larger terrain composition, rather than treating each block as an isolated cube. It may then propose or generate suitable outer edges, soil exposure, drops and underside structure. As the designer adds, removes, moves or adjusts blocks, the composition should be re-evaluated and its border and shape adapted. The designer must remain able to pull an edge, introduce irregularities and manually influence the final silhouette.

A floating platform is a distinct contextual case. Where a terrain mass is suspended in the air rather than resting on a supporting landscape, the system may construct a coherent underside and volume. A triangular or tapered underside was offered as an example, not as a universal rule. The result should be derived from the actual footprint, dimensions, shape, style and applicable construction rules; it should not be forced into one primitive shape.

### Layered terrain and material transitions

A grass terrain composition may contain a walkable grass surface, soil beneath it and rock as a deeper substrate. The layers should form a convincing, gradual visual and structural composition. The system may need to coordinate surface geometry, side profiles, underside geometry, material regions and transition modules. The representation is not decided: separate meshes, generated meshes, material blending, modular layers, volumetric data or a hybrid remain candidates.

Material identity and placement context should influence transitions. For example, a grass region meeting a rock region may use an intermediate sequence such as grass, grass with scattered stones, stony soil, and exposed rock. Another context may require a more direct soil-to-rock transition. A rock piece placed on top of grass may be treated differently from a rock mass placed beside a grass terrain edge. The system must interpret the designer's placement and the local configuration rather than applying one universal material blend.

The designer wants rules that can express ecological or artistic progression, such as vegetation gradually becoming sparse over increasingly stony ground before a rocky mountain face appears. These are rule-governed transitions, not arbitrary decorative noise. The exact transition families, ordering constraints, exceptions and authoring controls remain to be designed.

### Adaptive response to edits

The designer described the construction as having a relatively calm or stable configuration until an edit changes its conditions. Adding, moving or removing a piece may increase the number of possible arrangements and trigger re-evaluation. The system then searches for a new coherent configuration under its rules. This analogy describes a responsive constraint system, not literal physical anger, autonomous goals or unconstrained randomness.

The desired response is bounded and explainable:
- an edit changes the relevant conditions and candidate possibilities;
- the system identifies affected relationships and regions;
- it searches for valid adaptations, transitions or structural rewrites;
- it preserves accepted and unaffected work wherever possible;
- it respects explicit designer choices and locks;
- it reports unresolved conflicts instead of silently violating rules.

### Terrain on top of authored or generated landforms

The builder should not be limited to constructing small floating islands or block-based terrain. The designer also wants to create larger, open, explorable areas using an optimized terrain foundation, then use the same family of construction capabilities to place and adapt structures on top of that terrain. The system must therefore be investigated for both modular terrain composition and construction over an existing larger terrain surface. The relationship between terrain representation, surface sampling, spatial analysis and upper-level assets is still open.

## 17. Candidate techniques: a cooperative system, not a single algorithm

**CONFIRMED DIRECTION; technical division of responsibility remains a research task**

The designer wants WFC to remain the principal reference and a major candidate for constraint-based pattern selection, while also investigating Graph Grammar and graph rewriting for structural relationships and transformations that WFC may not naturally express. Procedural geometry and other specialized methods may support both. No technique is assumed to solve the complete World Builder problem.

Candidate responsibilities to investigate include:
- **WFC / constraint propagation:** maintaining domains of possible local patterns or modules, enforcing compatibility, propagating restrictions and using frequencies to influence valid variation.
- **Graph representation and graph analysis:** representing pieces, regions, connectors, boundaries and their relationships, including potential relationships before physical connection.
- **Graph Grammar / graph rewriting:** describing or learning structural rewrite rules that can replace or expand substructures while preserving required interfaces or boundary conditions. Solve-Me's rules must be deliberately authored, constrained and validated for the game's needs; blindly copying a research method is not the goal.
- **Spatial and geometric analysis:** reasoning about position, orientation, distance, overlap, surfaces, volumes, boundaries and shape compatibility.
- **Procedural geometry:** producing or adapting terrain profiles, layered volumes, borders, junctions and transition geometry where discrete assets alone are insufficient.
- **Validation and designer control:** checking structural, visual and gameplay constraints, preserving explicit decisions and explaining failure.

These are candidate responsibilities, not a finalized architecture. Research must identify where methods complement one another, where they overlap, where their representations conflict, and whether a simpler deterministic rule or geometric method is preferable for a particular problem. More supporting systems may be introduced if evidence shows a real need.

### Frequencies, branching and combinations

The designer specifically wants to investigate how combinations can have frequencies or weights, how structures can branch, and how the system can form useful combinations without requiring every result to be a pre-authored external asset. This raises separate questions: whether frequencies belong to WFC pattern selection, graph rewrite rules, recipes or another layer; how branching is represented; and how generated geometry remains bounded, valid and artistically coherent. These are research questions, not a decision to make every structure fully procedural.

### Important boundary

“Entropy” in the WFC sense describes uncertainty or the number/distribution of remaining possibilities in a solver's domain. The designer's animal analogy is a useful description of the overall adaptive response, but it must not be mistaken for a precise algorithmic definition. We must define which variables have domains, what constraints change after an edit, how the affected region is selected, and what stopping or escalation conditions apply.

## 18. Newly confirmed requirements and unresolved details

### Confirmed by the designer
- The builder must recognize potential structural relationships before assets physically touch, using spatial and geometric evidence.
- Adaptive composition remains the dominant behavior; proximity must not force a connection.
- The designer expects terrain borders, drops, irregularities and layered undersides to adapt as the placed blocks change.
- Grass, soil and rock must be able to form context-sensitive, rule-governed transitions.
- Floating terrain and terrain built over a larger landform are both important use cases.
- WFC is the principal research reference for constraint-based pattern composition; Graph Grammar/rewriting is also to be studied and potentially combined with it.
- Procedural geometry and further specialized systems may support the combined builder.
- Frequencies, branching and combinations that do not depend entirely on pre-authored external assets are important research topics.
- No single technique is presumed sufficient; methods should complement one another where useful.

### Still open
- Exact definition and thresholds for potential relationships and spatial influence.
- How to distinguish a deliberate gap from a gap that should receive a transition or bridge.
- How terrain footprints, surfaces, volumes and floating undersides are represented.
- Whether and how a default border profile is generated from a flat grass region.
- How the designer edits generated irregularity and how those edits become constraints or source geometry.
- Material-transition grammar, hard requirements, preferences and exceptions.
- How graph nodes/edges correspond to assets, surfaces, regions, boundaries and potential connections.
- How graph rewrites preserve interfaces and avoid invalid geometry.
- How WFC domains interact with graph rewrites and geometric generation.
- How frequencies are measured, authored or learned, and how they interact with hard constraints.
- How branches are created, limited, merged and validated.
- How large terrain foundations expose suitable surfaces for construction above them.
- Performance and update scope for large open areas.


## 19. Irregular adaptive spatial organization and flexible asset geometry

**CONFIRMED BY DESIGNER — 17 December 2026**

The World Builder must support an irregular, adaptive spatial grid/topology. Regions need not be equal squares or cubes and may vary in shape, dimensions, spacing, orientation and local density. A composition may be more regular in one area and more irregular near its boundaries. The exact topology and algorithm remain open; do not assume a fixed Cartesian grid, six-neighbor model, triangulation or a particular mesh technique.

The logical spatial region used to organize or attach an asset is not required to match the visible geometry of that asset. Components must adapt to the region's shape and available space, but may extend beyond its logical boundary when this improves aesthetics, silhouette, continuity, merging, connections or transitions.

This flexibility must be controlled. The system must distinguish logical ownership, visual bounds, permitted overhang, shared/fused boundaries, intentional intersections, structural validity, collision and gameplay connectivity. A visual overhang must not silently overwrite another region, connect deliberately separated structures, deform protected designer work or create invalid collision.

Assets should expose only the metadata and capabilities needed to adapt their shape, scale, orientation, boundaries, transitions and permitted overlap to context. Avoid a universal schema full of unused flags. A family may generate multiple contextual geometries rather than requiring a unique pre-authored mesh for every composition.

The builder must reason about regions and compositions, including shared boundaries, corners, junctions, surface fusion, layered terrain, openings and non-planar transitions. Visual continuity does not automatically imply shared logical ownership or gameplay connectivity.

See [CP-0006](checkpoints/CP-0006-irregular-adaptive-spatial-grid.md). This is a confirmed behavioral direction, not approval of a specific implementation architecture.
