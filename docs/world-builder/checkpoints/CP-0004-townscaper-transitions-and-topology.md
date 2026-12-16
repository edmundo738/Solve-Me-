# Checkpoint CP-0004 — Townscaper: transitions, irregular topology and multi-stage construction

**Date:** 16 December 2026  
**Branch:** `docs/world-builder-research`  
**Status:** research findings recorded; no new Solve-Me architecture or implementation decision approved.  
**Scope:** documentation only. No game code, assets or main-branch implementation changed.

## 1. Source supplied

The designer supplied a timestamped transcript of an *AI and Games* episode examining Townscaper and interviewing its creator, Oskar Stålberg. The episode traces the development of several related experiments and projects: Brick Block, Bad North, Night Call and Townscaper.

This checkpoint records what the transcript reports, separates interpretation from fact, and identifies questions worth testing in Solve-Me. It does not treat the video's explanatory account as source code or a complete technical specification.

## 2. Main findings from the reference

### 2.1 Transitions are a central design problem

Stålberg describes paying special attention to what happens when forms and materials change: corners, wall-to-roof transitions, and one material meeting another. The visual identity of a construction is not only its repeated surfaces; it is also the deliberate treatment of boundaries and changes.

**Relevance:** Solve-Me should investigate transitions as first-class construction and art problems. Grass meeting rock, a road meeting a platform, or a slope meeting a flat surface should not be treated as incidental gaps.

### 2.2 Different projects contributed different mechanisms

- **Brick Block:** a fixed 3D grid, connectivity restrictions and a Marching-Cubes-like shape construction tool. It exposed repetition as the grid grew.
- **Bad North:** a custom 3D WFC-like tile system with directional compatibility, boundary conditions, repetition restrictions and gameplay-related constraints. The episode distinguishes tile connectivity from navigability and describes separate validation/restart behavior.
- **Night Call:** an irregular, deformable quadrilateral grid used to fit building structures to real city-block shapes.
- **Townscaper:** combines irregular spatial topology, WFC-inspired module selection and a Marching-Cubes-like fitting process for building segments.

**Relevance:** the reference supports investigating cooperating specialized systems rather than assuming one algorithm should perform spatial organization, compatibility selection, geometry fitting, decoration and gameplay validation.

### 2.3 Structure is evaluated before decoration

The episode describes Townscaper as first identifying suitable structural modules and then adding decoration. A block may therefore appear before its decorative detail.

**Relevance:** Solve-Me should investigate separating structural decisions from surface detail and decoration. This is a candidate separation of responsibilities, not an approved architecture.

### 2.4 Additions and removals can trigger re-evaluation

The transcript reports that placing or removing a block changes constraints and opportunities in the existing connected structure. It also notes that larger structures can take longer to re-evaluate because a change can propagate widely.

**Relevance:** this is useful evidence for reactive construction, but does not prove that Townscaper uses the same bounded local-update policy desired for Solve-Me. The performance cost and propagation boundaries remain research questions.

### 2.5 Large forms predictable; small details variable

The creator describes wanting players to control the large shapes while allowing smaller forms to vary. The garden example uses restrictive eligibility conditions (an enclosed flat area) so the larger garden result is predictable, while smaller details can differ.

The episode also describes special multi-part arrangements called **recipes**, assigned higher priority so they can be discovered and reproduced.

**Relevance:** investigate a distinction between designer-controlled major composition and bounded small-scale variation, plus explicit recipes for recognizable structures. The meaning of scale, priority and recipe eligibility must still be designed for Solve-Me.

### 2.6 Important limitations

The transcript reports that Townscaper can silently ignore some incompatible arrangements, with long thin support structures given as an example of WFC difficulty. This must not be copied as a user-facing behavior: Solve-Me's established direction requires understandable conflict reporting and designer authority.

The episode also describes a navigability heuristic in Bad North that assumed too much about movement within a tile. This reinforces the need to validate internal traversal and global gameplay reachability separately from visual tile compatibility.

## 3. Candidate lessons for Solve-Me — not approved decisions

- Treat material and geometric transitions as deliberate outputs.
- Separate spatial topology, module selection, geometric fitting, decoration and gameplay validation for research and testing.
- Investigate hidden or irregular topology that does not force the visible world into a rigid grid.
- Distinguish predictable large-scale composition from variable small-scale detail.
- Investigate topology-dependent recipes with explicit eligibility conditions.
- Re-evaluate existing content after edits, while measuring and controlling propagation.
- Report unresolved conflicts instead of silently omitting content.
- Do not infer traversability from visual connection alone.

## 4. What remains undecided

No decision has been made to use Townscaper's architecture, WFC, Marching Cubes, irregular quadrilateral grids, stencil-based windows, recipes or any particular update strategy. Their suitability must be evaluated against Solve-Me's terrain, roads, floating structures, transitions, designer locks, visual identity, gameplay and target hardware.

## 5. Documentation updated

- `01-STUDIES-AND-REFERENCES.md`: expanded Townscaper research covering Brick Block, Bad North, Night Call, Townscaper's combined approach, interactive re-evaluation, decoration, recipes, limitations and open questions.
- This checkpoint records the source and its relevance for future contributors.

## 6. Suggested next investigation

Use one concrete Solve-Me case to compare the ideas: a grass platform assembled from placed pieces, with an outer edge that needs a coherent drop, soil/rock underside and context-sensitive transitions. Examine which decisions are about topology, which are about module eligibility, which require generated geometry, and which must remain under direct designer control. Do not begin implementation until the behavior and acceptance cases are clear.
