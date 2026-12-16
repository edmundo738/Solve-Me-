# Checkpoint CP-0003 — Adaptive terrain, potential relationships and hybrid procedural research

**Date:** 16 December 2026  
**Branch:** `docs/world-builder-research`  
**Status:** designer-confirmed direction; detailed rules and architecture remain open.  
**Scope:** documentation only. No game code, assets or main-branch implementation changed.

## 1. What prompted this checkpoint

The designer explained a concrete level-building workflow: begin with manually placed grass blocks to form a flat starting area (approximately 20 metres in the example); expect the builder to recognize the larger surface and propose suitable outer borders, drops and irregularities; continue placing, moving and adjusting pieces while the generated composition adapts. The designer also described floating terrain with a coherent underside and layered materials, context-sensitive grass/soil/rock transitions, and construction over a larger terrain foundation.

The designer explicitly confirmed that the builder should infer potential structural relationships before assets physically touch, using position, orientation, geometry and context as evidence. This inference must not force every nearby piece to connect.

## 2. Confirmed design direction

- Adaptive composition remains the dominant behavior.
- Potential structural relationships may exist before physical contact.
- A placed set of blocks should be interpreted as a larger terrain composition when the rules and context support that interpretation.
- Terrain borders, drops, irregularities and underside geometry should adapt as the designer edits the arrangement.
- Floating terrain may have a layered volume: walkable grass surface, soil below and deeper rock substrate. The triangular/tapered underside is an example, not a universal shape rule.
- Material transitions should be context-sensitive. Grass may transition through stony grass and stony soil before exposed rock; a rock placed above grass may require a different response from rock placed beside the terrain.
- The system should also be investigated for construction over large existing terrain foundations, not only block-built floating islands.
- WFC remains a principal research reference for constraint-based pattern selection and propagation.
- Graph Grammar/graph rewriting must also be studied for structural relationships, recognition, substitution and branching. The designer does not want a blind copy of a research implementation; Solve-Me's rules must be designed and validated for the game.
- Procedural geometry and other specialized systems may support these methods. No single technique is presumed sufficient.
- Frequencies, branching and combinations that do not require a unique pre-authored asset for every outcome are important research topics.

## 3. Important interpretation boundary

The designer's analogy of a calm system becoming agitated after an edit describes an adaptive constraint system: edits change conditions and possible configurations, after which the builder seeks a new coherent arrangement under fixed rules. It is not a specification for literal autonomous behavior or unconstrained randomness.

Likewise, the use of the word “entropy” in this analogy must be separated from the formal entropy measure used in WFC. The algorithmic meaning must be defined precisely during research.

## 4. Candidate research decomposition — not an approved architecture

- Constraint solving (including WFC): possible patterns, compatibility, propagation and weighted variation.
- Graph representation and analysis: parts, regions, connectors, boundaries and potential relationships.
- Graph Grammar/rewriting: structural expansion, substitution and branching while preserving required interfaces.
- Spatial/geometric analysis: positions, orientations, distances, shapes, surfaces and volumes.
- Procedural geometry: borders, layers, transitions, underside forms and other generated geometry.
- Validation and designer control: structural, visual and gameplay checks; locks; conflict reporting.

These responsibilities are a way to organize research. Each technique must be compared against simpler alternatives, and the system should invoke only the methods needed for a given edit.

## 5. Limitations and unresolved questions

The following are not decided: spatial influence thresholds; how to distinguish intended separation from potential connection; terrain representation; border-profile rules; how manual sculpting is preserved; material-transition grammar; graph semantics and boundary invariants; interaction between WFC and graph rewriting; frequency sources; branch growth limits; large-terrain integration; incremental update bounds; and performance.

A structurally valid graph rewrite may still create invalid or unattractive geometry. A WFC solution may be locally compatible but visually poor or unplayable. Generated geometry must therefore be validated independently for shape, intersections, visual quality and gameplay.

## 6. Documentation updated

- `00-VISION-AND-REQUIREMENTS.md`: new sections on adaptive terrain, material transitions, floating landforms, construction over larger terrain, cooperative techniques and confirmed/open requirements.
- `01-STUDIES-AND-REFERENCES.md`: Graph Grammar presentation findings, reported limitations, Solve-Me interpretations and combined research decomposition.
- `02-OPEN-QUESTIONS.md`: new groups covering potential relationships, adaptive terrain, material transitions, hybrid methods, frequencies and branching.
- `README.md`: latest design clarification and links to this checkpoint.

## 7. Next research step

Continue with one concrete case at a time. A strong next case is the 20-metre grass starting area: define what the builder can infer from the placed surface, what makes a border eligible for generation, how the designer can reshape it, and which parts must remain stable after subsequent edits. Do not begin implementation until the rules and acceptance cases are sufficiently clear.
