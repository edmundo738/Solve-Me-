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