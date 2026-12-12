# Phase 3 technical review and finalization

## Targeted re-review and owner acceptance

The owner reported that the independent targeted re-review of commit `d7e3831` returned **APPROVED** with no remaining blocking issues. The owner formally approved Phase 3 on December 12, 2026. **Phase 3 is complete.** The macOS finalization results and remaining non-blocking observations are recorded below. [Phase 4 roadmap](roadmap.md#phase-4--local-installation-and-practical-use)

## Independent review of `b40ac5d`

The independent reviewer found no blocking defects and confirmed Codex isolation. Disposable main-process probes rejected cross-Codex category, book, manuscript and entity references, unauthorized edits and deletion, book-binding reads and book takeover. The reviewer also verified leap-day ages and inspected IPC scope, renderer isolation and preservation of dangling references.

The reviewer reproduced V1 by interrupting migration at the recovery-copy step, then changing the source configuration of the version 1 library. The recovery file's older bytes blocked every migration retry. The reviewer also reproduced leading untimed scenes sorting after a noon event when the first manuscript scene with a time was at 14:00 and a later manuscript scene had an authored flashback at 09:00. Code inspection identified explicit migration assignment overrides and fingerprint references that remained dependent on prose after NEO added an ID.

The reviewer recorded 47 passing unit tests, a passing run on Electron 45.7.0 without a confirmed scenario count, 11 moderate development packaging findings, and zero production audit findings. The review did not cover every line of the renderer or include a manual accessibility or theme pass.

## Owner decisions and corrections

- The owner approved the Phase 3 visual design and functional direction. The corrections use the existing migration form and manuscript structure controls.
- **V1.** A retry checks the current version 1 plan against metadata, bindings and authored records. It preserves any older valid recovery copy for the same library in a content-addressed archive before updating the primary copy. Unsafe copies and changed plans produce localized guidance. [Migration and recovery](architecture.md#migration-and-recovery)
- **Migration ownership.** The main process enforces book, manuscript and linked-record ownership for both inferred and explicit assignments. It reports a conflicting link and leaves the plan open. The whole-library option remains available. [Migration and recovery](architecture.md#migration-and-recovery)
- **Timeline.** Date-only chapters and leading untimed scenes in mixed-time groups precede the day's timed rows. Later untimed scenes stay near their preceding same-day timed scene. The review example now reads chapter, S1 untimed, S3 at 09:00, event at 12:00, S2 at 14:00. This uses presentation order only. [Timeline rules](architecture.md#timeline-workspace)
- **Manuscript references.** Authors can explicitly adopt a unique persistent NEO scene ID when exact evidence identifies the same scene in its recorded chapter. The operation reruns the scan and checks the revision before saving the existing reference. The reference UUID, dates and event links are retained. The source scan is bounded by the current chapter list and remains subject to concurrent upstream edits. [Scene identification](neo-integration.md#phase-3-scene-identification)
- **Smoke reporting.** The desktop runner prints each scenario's name and result and totals the scenarios executed. Fixture assertions associated with a scenario are included in its result.

## Finalization verification

| Check | Result on macOS arm64 |
| --- | --- |
| `npm test` | 51 passed, 0 failed on Node 24.14.0 |
| `npm run test:desktop` | 16 executed, 16 passed, 0 failed on Electron 45.7.0 |
| `npm audit` | Exit 1 with 11 moderate findings in the development-only Electron packaging dependency chain. The suggested forced fix would downgrade Electron Builder to 25.1.0. |
| `npm audit --omit=dev` | Exit 0 with 0 vulnerabilities |

Focused coverage includes interrupted recovery after source and external metadata changes, archive reuse and collisions, explicit and automatic ownership conflicts, mixed-time scenes and flashbacks, and promotion eligibility with missing, ambiguous or incomplete evidence. The desktop suite exercises rejected grouping and retry through the migration UI, plus scene-ID promotion after cancellation and a revision conflict. The fixtures verify that event links and authored dates survive promotion, ordinary viewing preserves the portable data, and each scenario leaves its synthetic NEO sources unchanged. Dependency versions were kept.

## Non-blocking observations and open checks

- Phase 1 assembled an unsigned macOS arm64 development package. Native macOS Apple Silicon and CachyOS installation, update and packaged offline checks belong to Phase 4. Native platform acceptance continues through hands-on use. Windows packaging and native verification are deferred. Full desktop workflows with the pinned NEO releases and live provider-placeholder checks remain outstanding. [Phase 4 roadmap](roadmap.md#phase-4--local-installation-and-practical-use) · [Integration limits](neo-integration.md#phase-1-implementation-findings)
- The 11 moderate development packaging dependency findings remain open. Electron fuse configuration and verification remain deferred with public release preparation.
- Concurrent edits to the same portable file can still require manual Git conflict resolution. Wider Git-merge behavior remains unverified beyond existing tests. Identical prose can still satisfy an exact fingerprint after deletion of the original, so the author reviews the scene before promotion. Concurrent source changes can affect a live scan.
- Mention scan performance remains deferred pending measurements. Stale local workspace preferences for deleted Codices remain a cosmetic finding. Preserve unresolved references, ambiguous legacy publication files and independently edited duplicates for author review. [Phase 2 deferred findings](phase-2-review.md#deferred-or-retained)
