# CP-0006 — Irregular adaptive spatial grid and flexible asset geometry

**Date:** 17 December 2026  
**Status:** spatial behavior confirmed by designer; representation, algorithms and implementation architecture remain open.  
**Scope:** spatial topology, asset footprints, visual geometry, overlap, composition, merging and transitions.

## 1. Confirmed direction: irregular and adaptive spatial organization

**CONFIRMED BY DESIGNER — 17 December 2026**

Solve-Me's World Builder must support an **irregular, adaptive spatial grid/topology**, informed by the designer's Townscaper observations and the previously studied implementations and research.

The world must not be constrained to a uniform square/cubic grid in which every region has the same dimensions, shape or spacing. Spatial regions may vary in shape, size, proportions and local density. Their organization may be more regular in one area and more irregular in another when that better serves the composition.

The word *grid* remains useful as a broad idea of spatial organization and neighborhood, but it must not be interpreted as approval of a fixed Cartesian lattice, equal square cells, six-neighbor adjacency or a single universal cell size.

The exact representation is **OPEN**. Candidate approaches to investigate include irregular polygonal regions, adaptive meshes, shared-vertex topology, triangulation/quadrangulation, hierarchical spatial partitions, geometric regions and hybrid representations. None is selected by this checkpoint.

## 2. Logical spatial regions and visible geometry are distinct

**CONFIRMED BY DESIGNER — 17 December 2026**

An asset or component must adapt to the shape and available space of the region/composition in which it participates. Its visible geometry does not have to occupy exactly the same dimensions or shape as the underlying logical region.

The builder may allow controlled visual extension beyond a logical region when this improves:
- aesthetic quality and silhouette;
- continuity between surfaces;
- coherent contact, fusion or merging between neighboring pieces;
- corners, borders, junctions and transitions;
- the overall appearance of a composition that should read as one coherent structure rather than disconnected prefabricated blocks.

A region is therefore not necessarily a rigid container that clips every asset to its boundary. Likewise, an asset's mesh bounds are not automatically its logical occupancy or gameplay collision bounds.

## 3. Controlled overlap is not unrestricted intersection

The system must distinguish at least these different situations:

1. **Logical ownership/occupancy:** which region or structural element owns a space or boundary.
2. **Visual extension/overhang:** geometry extends beyond its logical region for a controlled aesthetic or continuity reason.
3. **Shared boundary/fusion:** neighboring pieces contribute to one continuous surface or merged visual result.
4. **Intentional geometric intersection:** two components overlap by design and the overlap is resolved coherently.
5. **Forbidden collision/interference:** geometry, collision or gameplay surfaces intersect in a way that causes holes, z-fighting, blocked routes, unstable physics or invalid construction.

A visual overhang must not silently claim another region, create false connectivity, damage protected geometry or produce invalid gameplay collision. Visual, structural, logical and gameplay overlap need explicit and separately testable semantics.

## 4. Assets and components must be spatially adaptive

Asset definitions and generated components should eventually expose enough information for the builder to adapt them to context. Candidate information includes:
- intended role/family and semantic constraints;
- logical attachment or influence region;
- boundary shape and boundary profile;
- preferred and permitted scale ranges;
- orientation and deformation capabilities;
- connection/transition interfaces;
- visual extension allowance;
- structural support requirements;
- gameplay surface and collision constraints;
- whether geometry may merge with neighboring geometry or must remain distinct.

This is a requirements list for investigation, not an approved schema. Do not add every field blindly or duplicate data that can be derived reliably.

The same asset family may need to produce different geometry according to the shape, scale, orientation, elevation, neighboring composition and available space. A collection of discrete assets may remain useful, but the system must not require a unique pre-authored mesh for every possible arrangement.

## 5. Composition, fusion and transitions

The builder must reason about the composition, not only about pairs of touching cell faces.

It should be able to investigate and eventually support:
- shared or compatible boundaries;
- smooth or deliberately stylized surface continuity;
- controlled merging of adjacent terrain volumes;
- coherent corners and junctions;
- changes in width, height, slope and direction;
- layered terrain and exposed side/underside profiles;
- transitions between different asset families and materials;
- openings, holes, islands and separated regions that must remain distinct.

A visual fusion does not automatically mean that two structures are one logical or gameplay object. Topology, visual continuity, collision and navigation may need separate representations and validation.

## 6. Relationship to prior decisions

This checkpoint extends, rather than replaces, CP-0005:
- composition-level adaptation remains dominant, with local-first and dependency-aware regional reactions;
- physical proximity does not force a connection;
- empty space is meaningful and is preserved by default;
- explicit designer protection has stronger authority than inferred intent;
- generated changes must preserve valid unaffected elements;
- the designer may override, lock or redesign results;
- WFC, graph analysis/rewriting and procedural geometry remain candidate cooperating methods, not a finalized universal architecture.

The new spatial direction does not approve Townscaper's exact internals, source code, assets or algorithms.

## 7. Implications for the current implementation

The current development branch contains a strongly regular-grid-oriented foundation, including:
- fixed metric cell dimensions and integer coordinates in `Grid3D.ts`;
- integer `GridFootprint` occupancy in `TileDefinition.ts`;
- cell-anchored `TileInstance` records and min/max-cell regions in `LevelAsset.ts`;
- six-direction connector and face-adjacency assumptions;
- terrain adaptation based on horizontal neighboring cells.

These are observations from a static source review of development branch head `4a86823b601602423f177cd5459dbd578c0dad47`, not a runtime validation. The existing code must be audited again at implementation time.

The refactor should evaluate what can be retained behind better abstractions and what must be replaced. Existing compatibility rules, connectors, asset metadata, transition builders, road geometry, deterministic adaptation and designer-authority logic are candidates for reuse only after their assumptions are checked against irregular regions and flexible geometry.

## 8. Required conceptual separation to investigate

The implementation research must explicitly compare how to represent and synchronize:

- **Spatial topology:** regions, vertices, edges, faces, neighborhood and hierarchy.
- **Logical ownership/occupancy:** which structure or region claims which space.
- **Asset attachment/influence:** where an asset belongs and which surrounding space it can affect.
- **Generated visual geometry:** meshes, surfaces, borders, overhangs, merges and transitions.
- **Structural validity:** support, continuity, thickness and allowed intersections.
- **Gameplay representation:** walkable surfaces, collision, navigation, jumpable gaps and player clearance.
- **Designer authority:** manual placements, protected regions, intentional empty space and editable generated results.

These concerns may share data, but must not be conflated into one rigid cell occupancy map.

## 9. Acceptance scenarios for the future system

At minimum, the design and tests must cover:
1. irregular regions with different shapes and sizes;
2. a more regular central area transitioning into irregular boundaries;
3. one asset whose visible geometry extends beyond its logical region;
4. two neighboring assets whose surfaces merge without a visible seam;
5. pieces that visually overlap but must remain logically separate;
6. an intentional gap or hole that remains open;
7. a width/height/shape mismatch resolved by an appropriate transition;
8. a boundary shared by more than two regions;
9. moving or resizing one region while preserving unaffected neighboring compositions;
10. protected designer geometry that automatic adaptation cannot deform or replace;
11. collision and walkable surfaces remaining valid despite visual overhang;
12. deterministic replay of the same edit sequence and seed.

## 10. Open technical decisions — do not assume

- Is the core topology polygonal, triangular, quadrilateral, volumetric, hierarchical or hybrid?
- How are irregular regions created, subdivided, merged, relaxed and edited?
- Are vertices shared between regions, and who owns a shared boundary?
- How are 3D volumes and vertical layers represented?
- How are logical footprints and visual bounds queried efficiently?
- What kinds of overhang are permitted, and how are they bounded?
- When should geometry be merged, intersected, stitched or kept separate?
- How are seams, normals, UVs, materials and collision handled at generated boundaries?
- How do connectors work when boundaries are curved or non-planar?
- Which operations need WFC, graph reasoning, direct rules or geometry algorithms?
- How are incremental updates bounded and kept deterministic?
- What is the simplest first vertical slice that proves the representation?

## 11. Next implementation principle

Do not begin by converting every existing tile into a polygon or by replacing the entire builder in one unverified step.

First perform a fresh audit of the active implementation branch, map every grid-dependent assumption, identify reusable behavior, and design a small vertical slice that demonstrates irregular topology plus the separation between logical region, visual geometry and gameplay collision. Implement and validate that slice before expanding to all asset families.

**Design principle:** the spatial system organizes the world; assets and generated geometry adapt to that organization. Neither must be forced to imitate the shape of the other.
