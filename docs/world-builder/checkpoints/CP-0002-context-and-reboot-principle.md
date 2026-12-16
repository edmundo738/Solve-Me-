# Checkpoint CP-0002 — Context, standalone documentation and implementation independence

**Date:** 16 December 2026  
**Status:** recorded; awaiting designer review.  
**Branch:** `docs/world-builder-research`  
**Scope:** documentation revision and one new project principle. No game code was changed.

## 1. Why this checkpoint exists

After reading the first documentation set, the designer identified a weakness: although the files were organized and captured several decisions, some passages relied too heavily on the private context of the conversation that produced them.

For example, referring to behavior as “A, B and C” without restating what each option means is not sufficient for an external reader. A programmer or AI agent receiving the documents independently might not know:
- what original problem was being discussed;
- what the alternatives meant;
- which examples led to the decision;
- why one behavior was preferred;
- which parts were confirmed and which remained open.

This is a real documentation defect because the files are intended to be shared with developers and agents, not only reread by the original participants.

## 2. Documentation rule confirmed

**A project document must be understandable without access to the original conversation.**

Every significant decision must include enough context for a new reader to understand:
1. the project and subsystem involved;
2. the problem or use case;
3. the concrete example discussed;
4. the alternatives considered;
5. the selected direction and its reasoning;
6. the limitations and unresolved questions.

Conversation shorthand must be expanded. A/B/C labels may be mentioned as historical references only if their meanings are restated. Documents must not assume that the reader knows what “we discussed earlier” means.

This applies to vision documents, study notes, open-question lists, technical specifications, implementation prompts and agent handoffs.

## 3. New project principle: implementation is not sacred

**CONFIRMED BY DESIGNER**

The designer explicitly warned against becoming attached to the current state of the game. Solve-Me may go through multiple reboots, remakes, deletions, restarts or major subsystem replacements before reaching the intended direction.

The existence of code is not evidence that the system is good. A feature that compiles, runs or already has substantial work invested in it may still be the wrong solution.

### Required attitude

- Evaluate existing code and assets against the intended game and approved requirements.
- Do not defend a weak implementation merely because it already exists.
- Do not treat the current architecture as a permanent constraint.
- Be willing to stop, redesign, replace or rebuild when evidence justifies it.
- Do not lower the creative or technical target simply to preserve an unsuitable foundation.

### Necessary safeguards

This principle is not permission for careless deletion. Before a destructive change:
- explain the failure or mismatch;
- identify dependencies and data that matter;
- distinguish reusable work from work that should be replaced;
- define the desired behavior of the replacement;
- define tests or acceptance criteria;
- preserve recoverability through version control and checkpoints.

**The project should preserve valuable knowledge and validated results, not preserve code out of sentiment or inertia.**

## 4. Documentation changes made in this checkpoint

The following documents were rewritten to provide context for readers who did not participate in the original conversation:

- `README.md`: explains the project purpose, audience, vocabulary, workflow, documentation labels and implementation-independence rule.
- `00-VISION-AND-REQUIREMENTS.md`: expands the motivation, examples, alternatives and reasoning behind the confirmed builder behavior; includes the new reboot principle.
- `01-STUDIES-AND-REFERENCES.md`: explains why each reference is relevant, what the supplied transcripts report, what can be inferred and what remains unknown.
- `02-OPEN-QUESTIONS.md`: explains why each group of unresolved questions matters, instead of presenting unexplained bullet points.

Checkpoint CP-0001 remains as a historical snapshot of the first captured vision. It is not silently rewritten to pretend the later documentation standard existed from the beginning.

## 5. Existing decisions retained

The review does not reverse the decisions recorded in CP-0001:

1. Adaptive composition is the dominant behavior. Independent pieces and forced continuity are controlled special cases.
2. The system may propose and adapt, but explicit designer decisions take precedence.
3. The designer can replace a proposal, lock elements and redesign manually.
4. Updates begin with the affected neighborhood and expand when necessary.
5. Valid existing work should be preserved where possible.
6. The system attempts automatic conflict resolution; if it cannot solve the conflict, it explains the issue and asks the designer.
7. A central construction system coordinates global reasoning; assets retain simple, lightweight local knowledge.
8. Architectural simplicity must not mean poor visual quality.
9. Solve-Me needs its own visual and construction identity; references are studied, not copied.
10. WFC remains a candidate technique, not an approved complete architecture.

## 6. Current state and limitations

- Documentation is stored on `docs/world-builder-research`, separate from the game's main branch.
- The current checkpoint changes documentation only.
- No world-builder implementation was modified.
- The revised documents are more self-contained, but remain living design documents.
- The designer has not yet completed reading and approving the full documentation set.
- The spatial model, connector rules, road junction behavior, transition geometry, solver architecture and acceptance tests remain unresolved.

## 7. Next step

The designer will continue reading the documents gradually and provide corrections, examples, videos, transcripts or reports. Each new contribution should be integrated with enough context that a future developer or agent can understand it independently.

Do not rush into implementation. The immediate goal is to develop a correct shared understanding, explicit rules and testable expectations.