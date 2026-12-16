# Solve-Me — World Builder Research

**Audience:** designer, programmers, technical artists, reviewers and AI agents contributing to Solve-Me.  
**Purpose:** provide a self-contained record of the intended modular world/level construction system, the reasoning behind its requirements, the research informing it, and the decisions still awaiting investigation.

> **Project status:** research and design. This is not a final technical specification, and it does not authorize implementation choices that have not been approved.

## What is Solve-Me and what is this work about?

Solve-Me is a 3D platform/adventure game project. Its intended levels may combine natural-looking terrain, paths, platforms, floating structures and fantasy environments. The project needs a construction workflow that lets a designer place and shape modular elements while a procedural system helps those elements fit together visually, spatially and, where relevant, structurally and for gameplay.

The goal is not merely to scatter random tiles or to preserve whatever construction code happens to exist today. The goal is to discover and build a system that serves the intended game and its visual identity.

## Start here

1. [Vision, requirements and design rationale](00-VISION-AND-REQUIREMENTS.md) — what the system is meant to do and why.
2. [Studies and references](01-STUDIES-AND-REFERENCES.md) — what has been learned from WFC, Bad North, Townscaper and Minecraft, with evidence separated from interpretation.
3. [Open questions](02-OPEN-QUESTIONS.md) — unresolved design and engineering problems.
4. [Checkpoint CP-0005](checkpoints/CP-0005-hybrid-adaptive-construction.md) — hybrid adaptive construction, designer collaboration and the proposed first vertical slice.
5. [Checkpoint CP-0002](checkpoints/CP-0002-context-and-reboot-principle.md) — documentation review and the principle that the current implementation is not sacred.
6. [Checkpoint CP-0001](checkpoints/CP-0001-initial-vision.md) — historical record of the first captured vision.

## Working vocabulary

- **Designer:** the person directing the game's creative and level-design intent.
- **Asset / piece:** a reusable authored element, such as a grass section, rock, road segment or platform.
- **Module:** a smaller reusable part that may contribute to an asset or a transition.
- **Composition:** a group of pieces whose spatial arrangement is interpreted together.
- **Connector:** information or geometry describing how an element can meet, continue or relate to another element.
- **Transition:** a piece or generated adaptation that makes two different shapes, heights, widths, materials or directions meet.
- **Rule:** a condition that determines which arrangements are allowed, preferred or rejected.
- **Recipe:** a named multi-part arrangement or special composition that the system can recognize or produce.
- **WFC (Wave Function Collapse):** a constraint-based pattern-generation technique under study; it is not yet the chosen architecture for the whole builder.

These terms are working definitions. Their formal data structures and exact semantics remain to be designed.

## Knowledge labels

- **CONFIRMED BY DESIGNER** — explicitly stated project intent or decision.
- **OBSERVED IN SOURCE** — information directly reported by a supplied reference or source.
- **INTERPRETATION** — a possible lesson inferred from a source or discussion.
- **HYPOTHESIS** — a proposed Solve-Me solution not yet accepted or tested.
- **OPEN** — requires further discussion, research or experiment.
- **DO NOT ASSUME** — a tempting conclusion that has not been established.

## Documentation and decision discipline

Every substantial design decision should explain:
1. the problem being solved;
2. the context and example that exposed the problem;
3. the alternatives considered;
4. the selected behavior and why;
5. exceptions, limitations and unresolved cases;
6. whether the statement is confirmed, inferred or hypothetical.

Do not write shorthand such as “use C” without restating what C means. Conversation option labels are not meaningful to a reader who was not present.

Do not turn a suggestion into a requirement merely because it appears in a document. Do not claim that a reference proves something it did not demonstrate. Do not repeat a question already answered unless new evidence makes it necessary to reopen it; if reopened, explain why.

## Implementation independence and reboots

The current codebase is not the definition of the intended game and is not automatically the correct foundation for future systems. Existing code, assets and architecture must be evaluated against the approved design goals and acceptance criteria.

The project may undergo refactors, reboots, remakes, deletions or complete subsystem replacements when evidence shows that the current approach is unsuitable. Existing implementation is a candidate to inspect and reuse, not something to defend merely because time has been invested in it.

This does **not** mean deleting work impulsively. Before a destructive change, identify what is wrong, what must be preserved, what can be reused, what must be replaced, and how the replacement will be validated. A prototype or implementation is successful only when it meets the intended requirements, not because code exists or runs.

## Research-to-implementation workflow

1. Collect the designer's explanations, reference videos, transcripts, images and reports.
2. Describe the problem in standalone language, with concrete examples.
3. Extract what the source actually shows; separate it from our interpretation.
4. Compare candidate techniques and identify trade-offs.
5. Formulate explicit rules, exceptions and conflict behavior.
6. Create representative and edge-case test scenarios.
7. Review the rules with the designer and record approval or revision.
8. Only then specify architecture and implementation.
9. Implement incrementally with evidence, tests and checkpoints.
10. Reassess or replace an implementation if it fails the intended requirements.

## Checkpoints

Each checkpoint records:
- new information and its origin;
- decisions confirmed by the designer;
- hypotheses and unresolved questions;
- changes to documents or requirements;
- evidence or tests available;
- next investigation step.

Documentation is kept on the separate `docs/world-builder-research` branch. This branch is not the game's main implementation branch.

## Latest design clarification — 16 December 2026

The designer confirmed that the builder must infer potential structural relationships before assets physically touch, using position, orientation, geometry and context as evidence. The builder should adapt terrain borders and irregularities as the designer places or moves pieces; create coherent layered terrain (for example grass, soil and rock); and form context-sensitive material transitions. Floating landforms and construction over larger terrain foundations are both important use cases.

The research direction is to investigate WFC as a principal constraint/pattern reference alongside Graph Grammar and graph rewriting for structural recognition, substitution and branching, with procedural geometry and validation supporting them. This is a cooperative research direction, not a finalized architecture. See [Checkpoint CP-0003](checkpoints/CP-0003-adaptive-terrain-and-hybrid-research.md), the expanded [vision](00-VISION-AND-REQUIREMENTS.md), [studies](01-STUDIES-AND-REFERENCES.md) and [open questions](02-OPEN-QUESTIONS.md).


## Latest adaptation-scope decision — 17 December 2026

CP-0005 §13 records the designer's decision to combine local and regional adaptation: reactions may propagate through direct and indirect dependencies, but only across the subset genuinely affected by an edit. Physical/topological connectivity alone must not trigger reconstruction. The system should start locally, expand its impact set when dependencies require it, preserve valid unaffected elements, and validate the boundary against the preserved world. Full-world regeneration is not the default.

## Latest interaction and spatial-construction clarification — 16 December 2026

Checkpoint CP-0005 now records a refined empty-space policy: contextual inference is useful but weaker; explicit designer protection is a strong authority signal; the preferred behavior combines both, preserving empty space by default and treating uncertain inference as a hypothesis.

It also records the designer's play-session observations of Townscaper: intent-driven face/placement interaction, irregular spatial organization, context-sensitive structural roles, composition-level connections, generated secondary details, and continuous but bounded adaptation. These observations guide further research; they do not approve Townscaper's exact implementation or a fixed grid/neighbor model. See [Checkpoint CP-0005](checkpoints/CP-0005-hybrid-adaptive-construction.md), especially §§11–12.

## Latest research addition — Townscaper

[Checkpoint CP-0004](checkpoints/CP-0004-townscaper-transitions-and-topology.md) records a new study of the Townscaper development process: deliberate transitions, the evolution from Brick Block through Bad North and Night Call, irregular quadrilateral topology, structural selection before decoration, edit-triggered re-evaluation, special recipes, and the separation of visual connectivity from gameplay navigability. These are research findings and candidate lessons, not approved Solve-Me architecture. See [Studies and references](01-STUDIES-AND-REFERENCES.md).


## Latest spatial-topology decision — 17 December 2026

[Checkpoint CP-0006](checkpoints/CP-0006-irregular-adaptive-spatial-grid.md) records the designer's confirmation that Solve-Me must support an irregular/adaptive spatial grid. Regions may vary in shape and size. Assets/components adapt to their region and available space, while visible geometry may extend beyond logical boundaries when needed for aesthetics, continuity, merging and transitions. Logical ownership, visual bounds, permitted overhang, structural validity and gameplay collision must remain distinct concerns. The exact topology and algorithms are still open.

The [implementation super prompt](SUPER-PROMPT-IRREGULAR-ADAPTIVE-GRID.md) translates this direction into an audit-first refactor and staged implementation brief. It is a task brief, not evidence that implementation has begun or passed validation.
