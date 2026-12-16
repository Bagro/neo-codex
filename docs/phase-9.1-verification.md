# Phase 9.1 Part 1 verification

Part 1 implements physical storage separation by Codex and the schema 2 to schema 3 upgrade. Book bindings, membership and portable source identities remain shared. Changes to chronology, filtering, age calculation and graph layout remain on the roadmap. [Architecture and recovery](architecture.md#codex-storage) · [Roadmap](roadmap.md#phase-91--practical-use-refinements)

## Automated verification

Run on macOS arm64 with Node 24.14.0 and Electron 45.7.0. All library, image, manuscript and profile fixtures are synthetic and disposable.

| Check | Result |
| --- | --- |
| `npm test` | 89 passed, including eight schema 3 and migration scenarios |
| `npm run test:desktop` | 32 passed |
| `npm audit` | 12 moderate findings in development packaging dependencies |
| `npm audit --omit=dev` | Zero production findings |
| `git diff --check` | Passed |

Compared with Phase 9's audit, the registry currently reports one additional moderate development finding. The dependency manifest and lockfile are unchanged.

The migration tests compare the full logical graph before and after upgrade and SHA-256 hashes of the managed WebP files. They compare the entire portable backup with the original synthetic tree and confirm that the NEO tree is unchanged. Coverage includes:

- New schema 3 libraries, lazy collection directories, stable directory identity on rename, independently revisioned Codex metadata, misplaced and duplicate records, linked paths and mixed Git layouts.
- Multiple Codices, a standalone Codex, active, inactive, unassigned and unavailable books, reassociation after removal, and a recoverable deleted Codex.
- Character, location, object and event records, categories, directional and legacy relationships, birth and story dates, chapter and scene references, manual and entity-based timelines, covers and reference images, and unresolved relationships and missing image references. Valid orphan images and supplementary files also survive.
- Explicit confirmation, interrupted publication and post-switch cleanup, write protection, malformed sources, unknown ownership, unsafe links, permissions, external revisions, conflicting destinations and altered backups.
- Git clone, a fast-forward across the schema change, reopening after synchronization, historical checkout confirmation, and rejection of a newer schema. Reserved journal and temporary publication paths are excluded from the completed Git changeset.

The desktop upgrade scenario cancels and then confirms both the historical grouping and the physical migration. It reopens the migrated content and renames a Codex. The harness checks the moved record and its original backup bytes. The full suite retains the Settings, timeline, draft-conflict, shutdown, relationship view and image coverage. During development, the desktop suite caught stale flat-path checks in draft and relationship diagnostics. Those checks now recognize the scoped paths and retain the original unavailable-record behavior.

## Open verification

Native Windows and CachyOS remain separate checks. The macOS run exercises simulated Windows sharing retries and tests path and link guards in disposable libraries. Manual screen-reader testing and system-initiated shutdown verification remain open from earlier phases. Migration tests inject filesystem failures and check process-interruption states. Device power loss and concurrent synchronization by an external provider remain unverified.

Independent technical review and owner evaluation are pending.
