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
