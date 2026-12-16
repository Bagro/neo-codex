# Phase 9.1 verification

## Part 1 storage separation

Part 1 implements physical storage separation by Codex and the schema 2 to schema 3 upgrade. Book bindings, membership and portable source identities remain shared. [Architecture and recovery](architecture.md#codex-storage) · [Roadmap](roadmap.md#phase-91--practical-use-refinements)

### Initial implementation verification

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

### Open verification

Native Windows and CachyOS remain separate checks. The macOS run exercises simulated Windows sharing retries and tests path and link guards in disposable libraries. Manual screen-reader testing and system-initiated shutdown verification remain open from earlier phases. Migration tests inject filesystem failures and check process-interruption states. Device power loss and concurrent synchronization by an external provider remain unverified.

### Targeted recovery corrections

The independent review of `70411fc` against `e2f9c36` returned **APPROVED WITH MINOR CHANGES** and found no data loss or corruption. The owner requested corrections before migrating the authored library. The correction work used disposable profiles and synthetic libraries throughout.

On the original commit, an injected disk-full failure left schema 2 authoritative. Changing the root `.DS_Store` afterward made the next preview fail with `layoutChanged` (E1). An injected `EBUSY` left schema 3 authoritative and surfaced the raw error. Creating `codices/.DS_Store` then blocked cleanup (E2). Removing the journal made the original preview reject recovery while the flat record was still present (E8). The original conversion trimmed a name, sorted and deduplicated aliases, reduced a duplicated unresolved book ID to one copy, and reordered the endpoints of a version 1 relationship (E3/E4). A disk-full interruption during backup still offered a resumable preview (E10).

The corrected tests cover the following cases.

- Changing regular operating-system metadata at the root and in the destination before and after schema publication. The backup retains captured metadata bytes. Metadata symlinks, hard links and lookalike filenames still block unsafe or unexpected layouts.
- Abandoning a schema 2 attempt with an incomplete backup and no journal by making a separate working copy. A staged independent edit stays in the preserved tree. The fresh copy begins with the same authoritative logical graph and upgrades normally.
- Resuming an incomplete backup from schema 2 after disk space is available. The verification marker appears only after the backup passes verification.
- Resuming schema 3 cleanup without the journal using one matching verified backup. A damaged journal, missing marker, incomplete backup, ambiguous evidence, changed destination or unexpected authored file keeps the remaining flat record in place. The edited or unexpected files are preserved.
- Exercising four attempts on persistent `EBUSY` and successful cleanup after two transient failures. The persistent failure names the affected file and leaves cleanup pending. The completed retry removes the verified legacy file and the journal.
- Comparing the complete logical graph and managed WebP SHA-256 hashes, including missing images, unresolved references, deleted Codices and their images. The migration preserves each hand-edited record byte for byte except for inserting missing ownership. An earlier journal's preview counts and names its affected fields, and its backup preserves the original bytes.
- Finding the backup profile path in desktop Settings, reopening the profile, and checking the adjacent verification marker. Reserved journals and backup markers stay outside the completed portable Git changeset.
- Exercising schema 3 record publication and recovery through the store, including the owned hard link, stale and independent concurrent edits, malformed record isolation and cross-Codex access. After a fast-forward across the schema upgrade, independent schema 3 records added in separate Codices merge cleanly. The migration and image suites cover book removal and reassociation, image ownership, and cleanup when another record or revision may still own the file. The legacy tests still exercise the historical formats and compatibility paths.

The correction run used macOS arm64, Node 24.14.0 and Electron 45.7.0. `npm test` passed 94 tests. `npm run test:desktop` passed all 32 scenarios. `npm audit` reported 12 moderate development packaging findings, and `npm audit --omit=dev` reported zero vulnerabilities. The dependency manifest and lockfile are unchanged. `git diff --check` passed.

Manual reconciliation is required when the authoritative version is unclear, staged files contain independent work, a prior journal's full fingerprint cannot be reproduced, or no unique verified backup matches the current schema 3 data and remaining flat files. The recovery guide covers these cases and records the Windows path-length and power-loss limitations. Native Windows and CachyOS remain open. The owner's library was outside verification. [Recovery procedures](architecture.md#schema-3-backup-recovery-and-synchronization)

### Final independent re-review and owner closure

The targeted independent re-review of `dc9b974` against `70411fc` returned **APPROVED**, with no verified defects. The reviewer observed no data loss or corruption, and every recovery refusal preserved the affected files. The owner authorized formal closure of physical per-Codex storage separation and schema 3 migration on 2026-12-16. At closure, four Phase 9.1 refinements remained open. [Roadmap](roadmap.md#phase-91--practical-use-refinements)

| Final verification | Result |
| --- | --- |
| Unit tests | 94 passed |
| Electron desktop scenarios | 32 passed |
| Additional independent failure-injection tests | 10 passed using disposable synthetic libraries |
| Development dependency audit | 12 moderate vulnerabilities in development-only packaging dependencies |
| Production dependency audit | Zero vulnerabilities |

The independent tests confirmed recovery after changes to ordinary OS metadata on both sides of the schema switch, while links, special files and unexpected content continued to block unsafe operations. They exercised abandonment by copy, recovery with one matching verified backup and safe refusal when evidence was changed, missing or ambiguous. They also confirmed safe retries after interruption during journal recreation or cleanup. Persistent sharing errors left cleanup pending with an error naming the affected file. The review confirmed that hand-edited records retained their bytes apart from insertion of missing ownership, the logical graph and image SHA-256 hashes were unchanged, and the backup folder remained visible in Settings after restart.

#### Non-blocking recovery risks and maintenance observations

- Abandoning an attempt that left a verified backup and retrying on a working copy can leave two matching backups. If the retry later loses its journal, recovery refuses as ambiguous, reports the profile path as unreadable and requires manual reconciliation.
- The total retry back-off for sharing errors is 350 ms. Antivirus or indexing locks, especially on Windows, can outlast it and require a manual resume.
- Unicode lowercasing can treat a lookalike metadata name such as `DESKTOP.INI` as `Desktop.ini`. The file is backed up and left in place but excluded from change detection.
- The recovery message points to `docs/architecture.md`, which is absent from the installed application bundle.
- The documented abandonment copy excludes `.git`. The reviewer noted that before schema publication a Git user could set the staged `codices/` directory and journal aside in place. The documented recovery procedure uses a separate working copy and preserves the entire interrupted tree. [Recovery procedures](architecture.md#schema-3-backup-recovery-and-synchronization)

The open checks above remain outstanding, including native CachyOS and Windows, manual screen-reader testing and system-initiated shutdown. The Windows path-length limitation remains. Durability of directory updates during abrupt power loss and concurrent edits by external synchronization providers remain unverified. [Open verification](#open-verification) · [Recovery procedures](architecture.md#schema-3-backup-recovery-and-synchronization)

#### Owner library migration

The owner reported successfully migrating the actual library to schema 3 and verifying its contents through practical use. This records the owner's practical acceptance of Part 1. The implementation and verification runs used disposable libraries. For future migrations, make an independent full backup outside the application profile, commit and finish Git synchronization, and quit Codex on other machines and profiles. Keep the Codex Library and application profile on local APFS, with synchronization and external editors paused during migration. After migration, review the result, commit the finished layout as one changeset and keep the profile backup and its adjacent `.verified.json` marker together at least until the review is complete. [Backup, recovery and synchronization](architecture.md#schema-3-backup-recovery-and-synchronization)

## Parts 2–4 timeline refinements

The owner authorized removing automatic birth entries, sharing timeline filters and adding the Character Age tool after accepting the schema 3 migration in practical use. [Roadmap](roadmap.md#phase-91--practical-use-refinements) · [Timeline architecture](architecture.md#timeline-workspace)

Verification ran on macOS arm64 with Node 24.14.0 and Electron 45.7.0.

| Check | Result |
| --- | --- |
| `npm test` | 96 passed |
| `npm run test:desktop` | 34 passed |
| `npm audit` | 12 moderate findings in development packaging dependencies |
| `npm audit --omit=dev` | Zero production findings |
| `git diff --check` | Passed |

The dependency manifest and lockfile were unchanged. This was the implementation baseline before owner evaluation and independent technical review.

Two Electron scenarios exercise the refinements with a disposable schema 3 library, two Codices, a manuscript fixture and a profile containing a legacy Birth-only filter. The tests verify an explicit birth event remains visible and a character born centuries earlier contributes no row or date-range extent. They apply all five filters in comparison, check the reduced range, cluster count, connector, undated entries and empty track, then confirm the same results in the list and the restored range after reset.

The age scenarios exercise name and alias lookup, individual add and remove, effective dates for inherited scenes, another dated entry, and dates chosen without comparison tracks. They check pre-birth, leap-day and missing-date results, Escape and focus restoration, and preservation of an unsaved quick-entry title. The second launch checks each Codex's separate selection, reflects an external birth-date edit and skips a deleted Character. The harness compares the entire NEO and portable library trees before and after each run. Its intentional external birth-date edit and deletion occur between snapshots. Unit coverage also checks legacy mixed entry-type filters and UUID validation.

The earlier chronology scenarios now check the first authored reference after birth projection removal and the named empty track that an Event filter produces for manuscript-only membership. The manuscript scenario still checks that comparison browsing leaves the authored library byte-for-byte identical. During a full run, the existing cover scenario queried a tile before the Bookshelf transition finished. Its wait now tolerates the tile's temporary absence and still requires the cover menu button to be enabled before clicking.

The live Electron captures were inspected in dark English and light Swedish with synthetic story data. The light dialog fit an 840 × 620 window. The existing workspace header crowds the Codex settings icon and first tab at that width. The captures stay outside the repository. Native CachyOS and Windows, manual screen-reader testing and system-initiated shutdown verification remain open.

### Independent review and final corrections

The independent review of `de7cab8` returned **APPROVED WITH MINOR CHANGES**. The reviewer found no shipped application defects and reproduced a syntax error in the opt-in timeline benchmark. The independent run passed 96 unit tests and 34 desktop scenarios, confirmed English and Swedish locale parity, and matched both synthetic library trees before and after each Character Age launch. The owner approved Character Age and requested the final corrections.

- Removed the extra braces in the benchmark stub and supplied the current `showAge` callback. The benchmark still uses eight trials per case and measures opening and keyboard panning after discarding three warm-up trials.
- Used both the physical library UUID and the Codex UUID to validate the fresh character catalog. A failed or mismatched read now shows a localized character loading error.
- Saved the removal of deleted UUIDs in the local profile after a complete entity read. A failed read or an entity file or directory diagnostic preserves the selection. The desktop scenarios inject scope mismatches, read failures and incomplete responses, and verify persisted selections across two Codices. The portable and NEO fixture snapshots bracket each launch, with the deliberate external birth-date edit and character deletion between launches.

The review confirmed that a single comparison marker opens entry details, where Character Age and the original entry link are available. The pure age function uses ISO date ordering and Gregorian anniversary rules. Alternative calendars would need their own ordering and anniversary rules. The workspace header still crowds the Codex settings icon and first tab at 840 px.

Native CachyOS and Windows, manual screen-reader testing and system-initiated shutdown verification remain open.

### Parts 2–4 closure verification

The final verification used macOS arm64, Node 24.14.0 and Electron 45.7.0. All 96 unit tests and 34 desktop scenarios passed. The English and Swedish locale keys and placeholders matched. `npm audit` reported 12 moderate vulnerabilities in development-only packaging dependencies. `npm audit --omit=dev` reported zero production vulnerabilities. The dependency manifest and lockfile stayed unchanged. `git diff --check` passed.

`NEO_CODEX_TEST_TIMELINE_MEASURE=1 npm run test:desktop` completed all 34 scenarios and exercised the repaired opt-in benchmark. Opening and keyboard pan durations include animation frame waits. The five measured trials per case produced these results.

| Synthetic range | Entries | Tracks | Visible markers at opening | Opening median / max (ms) | Pan median / max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| One day | 36 | 3 | 35 | 11.1 / 11.5 | 8.3 / 8.7 |
| Historical | 3,000 | 8 | 256 | 11.5 / 13.1 | 10.2 / 10.7 |
| Dense | 10,000 | 8 | 24 | 10.0 / 10.4 | 8.6 / 8.7 |

Phase 9.1 Parts 2–4 are complete. Part 5, Relationship Overview Refinements, is the next implementation priority and awaits separate authorization. [Roadmap](roadmap.md#part-5--relationship-overview-refinements)

## Native Linux follow-up

**Accepted and complete.** The owner approved `0ba10db` and reported successful macOS regression verification following the CachyOS corrections. Native CachyOS x86-64 under Hyprland/Wayland passed 95 unit tests with one intentional macOS-specific skip and all 34 desktop scenarios in three consecutive runs. The Arch package build and installed offline probe passed. Interactive Rofi discovery and native Windows verification remain open. [Native Linux verification](native-linux-verification.md)
