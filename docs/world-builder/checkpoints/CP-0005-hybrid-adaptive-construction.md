# CP-0005 — Hybrid adaptive construction and designer collaboration

**Date:** 16 December 2026  
**Status:** newly captured design direction; behavior confirmed at high level, detailed rules and architecture still open.  
**Scope:** World Builder interaction, spatial adaptation and first implementation planning.

## 1. New confirmed direction: a collaborative builder

The World Builder should behave like a creative partner, not a passive tile placer and not an autonomous system that takes control away from the designer.

The intended experience is approachable and rewarding: the designer should feel encouraged to keep building. Routine work should be handled automatically where safe; the system should understand context, anticipate useful adaptations and reduce unnecessary manual operations. The designer must still be able to express a precise intention and override or redirect the result.

**Principle:** automate by default, adapt to context, expose control whenever the designer wants it.

This is a hybrid behavior, not a fixed choice between automatic and manual construction.

## 2. Adaptation scope: composition-first, local response, bounded regional reconsideration

The dominant behavior is composition-level adaptation:
- interpret a group of nearby pieces as a spatial composition or region;
- adapt its shape, boundaries, corners, transitions and connections coherently;
- avoid treating every piece as an isolated cube or relying only on face-to-face adjacency.

Local adaptation remains important for small edits. A local change should normally affect its immediate dependencies first.

Broader reconsideration is also required, but it is bounded and conditional:
- when a new placement changes the relationship between nearby regions, the system may expand its analysis to the relevant area;
- nearby empty/available spaces may be reconsidered to find a coherent connection or preserve a meaningful separation;
- a nearby region must not automatically be joined merely because it is within a fixed distance;
- distance is a contextual signal, not by itself a command to connect;
- the designer's deliberate placements must be preserved unless the designer explicitly edits or replaces them.

The previously discussed distance of roughly one to two tiles is an example for exploration, not a universal constant or approved world unit.

## 3. Automatic, assisted and explicitly requested construction

The system should support a continuum of intervention:

1. **Automatic adaptation:** perform safe, expected local adaptations without asking for every detail.
2. **Prepared possibility:** recognize a potential connection or extension and make a suitable action available when automatic construction would be ambiguous or destructive.
3. **Designer-requested construction:** interpret a click, face/edge selection, stroke or other gesture as an intention (for example, grow upward, extend sideways, connect two regions or draw a continuous path).
4. **Manual override:** allow the designer to replace, lock or redesign the result.

The correct level of automation depends on confidence, context, risk and designer settings. The exact thresholds and UI are open.

## 4. Spatial intent and geometry are separate

A designer action expresses intent; it should not prescribe the final mesh or force the result to remain a literal block.

Examples:
- selecting an upper face may request upward growth;
- selecting a side face may request lateral growth or a connection;
- selecting an edge may request an oriented transition or extension;
- drawing a stroke may request a continuous route, strip or terrain form.

The system interprets the intent, finds a valid construction and generates suitable geometry. A sequence of placed or drawn control points may become a smooth, coherent form rather than a row of visibly separate cubes.

Potential stroke inputs include direction, spacing, speed, duration and pressure where the input device supports them. Their meanings are **OPEN** and must be designed and tested; do not assume that all devices provide pressure data.

## 5. Protected decisions and editable space

Designer-authored placements are protected from arbitrary automatic movement, deformation, replacement or deletion. The system may adapt uncommitted/available space and generated connections around them.

The future data model must distinguish at least:
- explicit designer decisions;
- system-generated results;
- available or unresolved space;
- protected properties or regions.

The existing `TileInstance.locked` field was reported by the code-evidence document as not being enforced by current adaptation code. This is a known implementation gap and must be verified again before implementation.

## 6. Candidate first vertical slice (proposal, not yet approved)

Do not begin by rebuilding every family or implementing a universal generator. First prove the central behavior with a small, representative terrain composition.

Suggested slice:
- one grass/ground family;
- two or more designer-placed terrain anchors;
- a bounded area of available space between/around them;
- region recognition and an influence area;
- contextual decision to preserve a gap, adapt the boundary, or offer/build a connection;
- generated border/corner/transition geometry;
- protection of designer placements;
- deterministic seed/replay and visible explanation of why an adaptation was chosen.

Test at least: isolated piece; adjacent pieces; separated pieces that should remain separate; separated pieces that should connect; an intentional opening; a locked/manual piece; and an edit that expands then contracts the affected region.

This slice is a proposal for review. It does not approve a fixed grid, a specific mesh-generation method, WFC as the master architecture, or a universal two-tile radius.

## 7. Candidate architecture responsibilities to investigate

Research and compare, without selecting prematurely:
- spatial representation and region/relationship analysis;
- intent interpretation for clicks, faces, edges and strokes;
- rule evaluation with hard constraints, preferences and confidence;
- incremental dependency tracking and bounded re-analysis;
- candidate generation/selection (WFC may be one solver among several);
- procedural geometry and material/boundary transitions;
- designer authority, locks, undo/redo and conflict explanation;
- gameplay/physics validation and performance budgets.

A candidate pipeline is: **designer action → intent → spatial analysis → candidate solutions → constraints/selection → geometry update → validation → explanation/preview or commit**. This is a research model, not a finalized architecture.

## 8. Questions deliberately left open

- What exactly defines a region: contact, distance, visibility, terrain continuity, shared anchors, semantic family, or a combination?
- How should the influence area expand and stop?
- When may the system build automatically, and when should it prepare a proposal?
- How should strokes map to geometry and how should speed/pressure affect the result?
- Which geometry representation best supports irregular surfaces, slopes, holes, layers and seamless transitions?
- Which existing code is reusable after a fresh audit?
- How should generated results be previewed, committed, undone and reproduced?

## 9. Governance

- This checkpoint records the designer's latest intent; it is not a final implementation specification.
- Do not hard-code a universal distance, grid or solver based on these examples.
- Re-audit the current implementation and branch heads before coding.
- Preserve useful existing behavior only when it passes the new requirements and regression tests.
- No implementation or test result should be claimed without actual execution evidence.


## 10. Confirmed behavior: preserve empty space and prepare connections

**CONFIRMED BY DESIGNER — 16 December 2026**

When several terrain pieces surround an unoccupied area, the default behavior is to **preserve the empty space while recognizing and preparing possible connections**. Empty space is not automatically an error, a missing tile or a gap that must be filled.

Two additional behaviors are valid, but must not override that default:

- **Contextual interpretation:** analyze the surrounding composition and, under appropriate rules, decide whether the opening should remain or whether filling it is a coherent possibility.
- **Continuous-surface construction:** create a continuous surface through the opening when the rules, context and designer intent justify it.

Priority and safeguards:
1. Preserve the opening and keep connection possibilities available by default.
2. Contextual analysis may identify a suitable alternative, but must not silently convert every opening into continuous terrain.
3. Filling/connecting is subordinate to intentional empty space and protected designer decisions.
4. If intent is ambiguous or the change would be consequential, prepare a possibility or request designer input rather than committing a destructive change.

The system must distinguish an intentional opening from unresolved/unclaimed space. How that intent is represented (explicit empty-space marker, protected region, contextual inference, or a combination) remains an implementation question.


## 11. Empty-space intent: contextual inference plus explicit protection

**CONFIRMED BY DESIGNER — 16 December 2026**

The designer prefers a combined approach, but not an equal-weight or inference-only version of it:

- **Explicit protection is a strong authority signal.** The designer must be able to mark an opening, empty region or spatial boundary as intentional and protected. The builder must respect that decision.
- **Contextual inference remains useful, but is the weakest signal.** The system should study geometry, placement history, surrounding composition and interaction patterns to estimate whether an empty area is intentional or simply unresolved. This inference must not be treated as certainty and must not silently override stronger designer intent.
- **The combined approach is preferred.** The system should infer where possible and allow explicit protection at any time. Explicit designer marking can correct, strengthen or override the system's interpretation.

This refines §10: preserving empty space remains the default, while the system prepares possible connections. An inferred intention is a hypothesis; an explicit protection is a designer decision. If confidence is low or an automatic change would be consequential, preserve the current space and expose a proposal rather than filling or connecting it.

## 12. Townscaper as a reference for intuitive, context-aware construction

**DESIGNER-REPORTED OBSERVATIONS — 16 December 2026; further source study required**

After playing Townscaper, the designer identified several behaviors that are highly relevant to Solve-Me. These are observations from the designer's play session, not yet an independent technical analysis of the game's source or a specification to copy.

### 12.1 The designer expresses intent; the system resolves the construction

The interaction should remain simple and immediate. A placement or click should communicate a spatial intention, while the builder determines a coherent structural and geometric result. The designer should not need to manually place every border, corner, support, stair, pillar, window or decorative detail.

Examples described:
- placing another land/terrain element can cause the surrounding composition to connect or reshape;
- selecting a side face can request lateral extension or a side-oriented structure;
- selecting an upper face can request vertical growth;
- selecting a face on a building or pier can produce a context-sensitive continuation, such as another building level, a support, a stair or an extension;
- the same gesture may produce different results according to the selected face, orientation, surrounding space and existing composition.

These are examples of intent interpretation, not fixed one-click recipes.

### 12.2 Spatial organization should not be reduced to a uniform square tile grid

The designer described a spatial field whose cells/regions can vary in shape and spacing: more regular near a central area and increasingly irregular or differently sized toward the boundary. Neighbor relationships may include diagonal and corner relationships, not only four edge-adjacent directions.

The visible pieces may overlap or extend beyond an underlying placement region, helping separate the logical placement structure from the final rendered geometry. The designer wants us to investigate irregular topology, vertices, faces, shared geometry and composition-level surface generation rather than assume every visible piece is a literal cube or a fixed square tile.

No exact grid, eight-neighbor rule, mesh representation, triangulation or relaxation method is approved by this observation. The key requirement is spatial flexibility and coherent results, not reproducing Townscaper's internals.

### 12.3 Context-sensitive structural roles and relationships

A spatial element may acquire a different role according to its context and relationship to other elements. Examples from the play session include isolated pier-like structures, connected piers, bridges between separated structures, supports, courtyards, buildings and vertical extensions.

The builder should recognize possible relationships before direct contact where appropriate. It should not connect every nearby element automatically: distance, alignment, orientation, height, semantic role, available space and designer intent must be considered together. A close placement may do nothing, while a placement in a meaningful intermediate position may create a bridge or another connection.

### 12.4 Structure first, then coherent detail that can adapt

The designer especially valued how structural changes can trigger secondary detail: railings/parapets, stairs, pillars, windows, chairs, trees, birds and other contextual elements. These details are generated by the system rather than manually placed one by one.

A useful research direction is to distinguish:
1. primary structure and spatial topology;
2. structural support and access;
3. boundaries and transitions;
4. secondary architectural or natural details;
5. visual variation and material treatment.

These layers should respond to edits. If a building grows, reaches an edge, changes role or becomes connected to another structure, the builder may replace, relocate, resize or remove generated details so they remain coherent. Generated detail must not become an obstacle to editing or override protected designer work.

### 12.5 Continuous adaptation, with limits and reversibility

The designer values seeing the composition update while building. The builder should re-evaluate the affected composition when the designer adds, removes or extends elements, while avoiding unnecessary whole-world regeneration. The reference also has limits: not every face or location accepts every action, and continued growth can change the resulting structure in ways the designer may not have intended.

Solve-Me should therefore investigate:
- contextual eligibility for each action;
- bounded growth and composition limits;
- preservation of deliberate placements;
- controlled replacement of generated details;
- preview, undo/redo and clear feedback when an action is unavailable or changes the structure substantially.

### 12.6 Design principle extracted

**The designer makes a small number of meaningful spatial decisions; the builder supplies the coherent construction work around them.**

The system should feel helpful and expressive rather than intrusive. It should offer structure, connections, transitions and details that make the designer want to continue building, while preserving the ability to redirect, protect or manually redesign the result.

This is a design direction to investigate, not approval to copy Townscaper's code, assets, exact topology or algorithms.


## 13. Bounded adaptive reaction: local-first, dependency-aware expansion

**CONFIRMED BY DESIGNER — 17 December 2026**

A designer edit must trigger reactions where appropriate, but those reactions must not compromise the whole world. The system should adapt a small affected part, structure or group of structures that depends directly or indirectly on the edit — not indiscriminately rebuild the entire composition.

The designer also wants the local and regional approaches combined intelligently, rather than choosing one as an exclusive strategy.

### 13.1 Local-first reaction

- Begin with the edited element and its immediate spatial/compositional neighborhood.
- Preserve valid existing geometry and placements.
- Expand the affected area only when an actual dependency or incompatibility requires it.
- Affected elements may include indirectly dependent structures, not only direct neighbors.

### 13.2 Dependency is not the same as connectivity

Being physically or topologically connected to the edited area is not, by itself, sufficient reason to rebuild an element. The system must ask whether the edit changes a condition that the element depends on: for example, support, access, alignment, boundary continuity, surface compatibility, structural role or a shared geometric interface.

A distant or indirectly connected element may need adaptation if a real dependency propagates to it. Conversely, a connected region that remains valid should remain untouched.

### 13.3 Bounded impact region

The system should maintain an impact region/set that can expand from local to regional scope as required. Expansion is driven by discovered dependencies, not by a fixed global radius or by blindly traversing every connected element.

The process should stop at valid boundaries: elements whose relevant constraints remain satisfied do not need to be reconstructed merely because they are nearby or connected.

### 13.4 Preserve the valid whole

The adaptation plan should:
1. identify the edit and its direct effects;
2. discover affected dependencies;
3. expand the impact set only as necessary;
4. preserve unaffected and still-valid elements;
5. adapt or regenerate only the invalid/necessary subset;
6. validate the resulting local composition and its boundary against the preserved world;
7. report unresolved conflicts rather than silently damaging protected designer decisions.

This combines local incremental adaptation with regional composition-level reasoning. It does not authorize full-world regeneration as the default.

### 13.5 Open technical questions

Still to investigate: how dependencies are represented; how the impact set is computed; how shared geometry/interfaces are owned; how to avoid cycles and oscillating adaptations; how to make the process deterministic, undoable and performant. No specific graph, spatial index, solver or mesh architecture is approved yet.

**Design principle:** react as far as the consequences genuinely reach, but no farther.
