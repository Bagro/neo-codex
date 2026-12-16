# Phase 9.1 verification

## Formal closure

**Complete.** The owner formally accepted Phase 9.1, including Part 5, after successful hands-on evaluation. The independent technical re-review of Part 5 at `141a67c` returned **APPROVED** and was documented in `985120a`. Native CachyOS x86-64 under Hyprland/Wayland passed 105 unit tests with one macOS-specific skip, all 34 desktop scenarios and both graph benchmarks. [Independent verification](phase-9.1-part5-review.md#focused-independent-re-review-of-141a67c)

The owner accepted the documented routing and performance limitations, including crossings and shared connector segments in dense graphs, the straight fallback where no clear passage exists, and slower routing with heavily overlapping cards or high-degree hubs. The separate visual and interaction review is deferred and has been removed from the closure requirements. [Limits and open checks](#limits-and-open-checks) · [Manual obstacle routing](#manual-obstacle-routing-correction)

Native macOS regression verification for Part 5 and Windows verification remain outstanding and non-blocking. Going forward, platform-specific regression verification is ongoing maintenance. Phases may close with outstanding platform checks. Phase 10, Documentation, is next and implementation has yet to begin. [Phase 10 scope](roadmap.md#phase-10--documentation)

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

Phase 9.1 Parts 2–4 are complete. Part 5, Relationship Overview Refinements, followed after separate owner authorization. [Roadmap](roadmap.md#part-5--relationship-overview-refinements)

## Native Linux follow-up

**Accepted and complete.** The owner approved `0ba10db` and reported successful macOS regression verification following the CachyOS corrections. Native CachyOS x86-64 under Hyprland/Wayland passed 95 unit tests with one intentional macOS-specific skip and all 34 desktop scenarios in three consecutive runs. The Arch package build and installed offline probe passed. Interactive Rofi discovery and native Windows verification remain open. [Native Linux verification](native-linux-verification.md)

## Part 5 Relationship Overview

The owner authorized automatic edge routing, directional label placement, manual card positioning, a portable layout and a return to automatic placement. Part 5 closed after independent technical approval, native CachyOS verification and successful owner evaluation. [Formal closure](#formal-closure) · [Architecture and storage trade-offs](architecture.md#codex-wide-relationship-overview)

### Approach

The previous overview used breadth-first columns and curves for parallel links. The curves and straight connectors ignored unrelated cards. Part 5 keeps the component placement, refines the ordering passes, and uses short port-to-port connectors and outside lanes. The initial implementation used a bounded corner search for blocked routes. The manual obstacle-routing correction replaces that search with a graph of clear passages. The overview keeps native HTML and SVG and adds no dependencies. The entity-centered map retains its Phase 5 geometry. [Current routing behavior](#manual-obstacle-routing-correction)

One sparse, versioned file per Codex keeps position edits separate from the authored records and allows an atomic reset. Each stable entity ID gets one coordinate line. Individual files would isolate concurrent moves more completely, at the cost of a multi-file reset and its recovery rules. A conflict preserves the latest file and reloads its positions. A failed write restores the acknowledged layout. View zoom, pan and filters are local profile settings.

### Graph measurements

Measured on native CachyOS x86-64 under Hyprland/Wayland with Node 26.15.0 and Electron 45.7.0. Both versions use the same fixed-size viewport and synthetic fixture generator from the desktop benchmark. The baseline uses `48d7e45` with the extended measurement harness. Opening includes projection, DOM construction, intrinsic measurement, placement, routing and synchronous geometry reads. Each sample has 13 draws with the first three excluded. Opening measurements exclude paint.

Edge–card counts are distinct intersections with unrelated card rectangles. Crossings are proper interior segment intersections, counted once per pair of routes without a shared endpoint. The old quadratic curves use a 16-segment approximation. These counts exclude shared runs and tangencies and do not measure perceived clutter. Label–label and label–card counts use rendered boxes at 100% zoom with the existing 0.1 px tolerance. Edge–label counts exclude labels belonging to that edge.

| Entities / edges | Open median / max (ms) | Edge–card | Crossings | Edge–label | Label–label | Label–card |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 / 27 | 4.1 / 5.6 → 3.9 / 4.4 | 0 → 0 | 0 → 0 | 6 → 3 | 2 → 1 | 0 → 0 |
| 100 / 143 | 11.7 / 19.8 → 14.1 / 15.3 | 11 → 0 | 10 → 10 | 57 → 37 | 1 → 1 | 0 → 0 |
| 300 / 699 | 61.4 / 75.2 → 101.9 / 124.1 | 1,581 → 0 | 900 → 1,370 | 3,653 → 1,465 | 58 → 55 | 3 → 1 |
| 100 / 103 (high-degree) | 10.8 / 11.7 → 24.7 / 37.2 | 282 → 0 | 0 → 0 | 722 → 392 | 123 → 52 | 0 → 2 |

All four samples had zero card–card overlaps before and after. The dense sample traded longer opening and additional proper crossings for zero unrelated edge–card intersections and fewer edge–label intersections. The first obstacle-routing variant measured 1,841 proper crossings on that fixture. Refining layer ordering and increasing the crossing cost brought that to 1,370 while retaining zero edge–card intersections. The high-degree sample cut label–label overlaps from 123 to 52, with two label–card overlaps remaining.

The drag preview benchmark moves the first fixture entity across 16 graph positions, discards three warm-ups and measures routing and label placement. It excludes DOM updates and paint. The baseline has no card dragging. Four actual pointer moves on the visible Copper Inlet fixture at 100% and 156.25% zoom took 3.2–5.6 ms from dispatch through the observed geometry update, including DevTools overhead. The entity-centered map benchmark also ran. At 160 neighbors and 190 links, its median was 16.9 ms wide and 20.1 ms narrow.

| Entities / edges | Preview median / max (ms) |
| --- | ---: |
| 30 / 27 | 0.2 / 0.4 |
| 100 / 143 | 0.2 / 0.6 |
| 300 / 699 | 1.6 / 1.9 |
| 100 / 103 (high-degree) | 14.8 / 15.8 |

### Verification

| Check | Result on native CachyOS x86-64 |
| --- | --- |
| `npm test` | 98 passed, 1 macOS-specific test skipped |
| `npm run test:desktop` | 34 scenarios passed |
| Overview and entity-centered graph benchmarks | Completed |
| `npm audit` | Exit 1, 12 moderate findings in development-only packaging dependencies |
| `npm audit --omit=dev` | Exit 0, zero vulnerabilities |
| English and Swedish locale parity | 470 matching keys and matching interpolation fields |
| `git diff --check` | Passed |

The unit checks cover deterministic, disconnected, deep and high-degree graphs, routing clearance, parallel and directional labels, manual obstacle movement, automatic placement, scope, missing layout files, stale IDs, failed publication, link protection and revisions. The desktop scenarios exercise live routes and labels at two zoom levels, canvas panning, filtering and restoring pinned cards, fresh automatic placement, workspace switching, app relaunch, local viewport restoration, conflicting writes, a failed save and reset. The fixture tree comparisons allow only the deliberately added synthetic entity and the expected layout file. The source fixture stays byte-identical.

### Synthetic captures

- [Automatic placement](phase-9.1-screenshots/phase91-overview-automatic.png)
- [Manual placement with Ivo moved and a newly added event placed automatically](phase-9.1-screenshots/phase91-overview-manual.png)

Regenerate these two captures by setting `NEO_CODEX_TEST_OVERVIEW_SCREENSHOTS` to an output directory before running the desktop suite. This displays the disposable synthetic overview window for capture on native Wayland.

### Limits and open checks

- Some newly visible edges cross, especially in densely connected components, and some unrelated connectors still share a line. Overlapping manual cards can hide connectors. The original bounded corner search could miss viable detours even when the cards did not overlap. The manual obstacle-routing correction supersedes that behavior. [Current limits](#manual-obstacle-routing-correction)
- The portable layout is one file. Concurrent moves of entries on adjacent lines, or two branches that each create the file, can conflict in Git. Conflict markers leave the file intact, show the layout as unavailable and disable reset.
- Labels can still compete in congested areas and may move away from the nominal 10 px endpoint gap. Hover highlights the relationship and reveals its full description. Very tall layers can extend beyond the viewport at minimum zoom.
- Opening and releasing a drag run full routing. Moving a very high-degree hub can consume a frame at 60 Hz before paint. The reported benchmarks cover up to 300 entities and 699 edges.
- Native macOS regression verification for Part 5 and Windows verification are outstanding maintenance checks. The existing macOS reliability acceptance predates Part 5. Manual screen-reader testing remains open, and the separate visual and interaction review is deferred. [Formal closure](#formal-closure)

### Independent technical review

The independent review of `95b1daf` returned **CHANGES REQUIRED**. A saved card position can hang the renderer. The increase in dense-graph crossings was judged an acceptable trade-off. [Review and findings](phase-9.1-part5-review.md)

### Corrections after the independent review

The owner requested corrections for all five [findings](phase-9.1-part5-review.md#findings). The correction commit is `b96624e`.

- **F1.** Displaced automatic cards now move in one pass over the occupied boxes, sorted from the top, to a whole-unit position. The work is bounded by the number of boxes and no longer depends on floating-point equality. A unit test runs 5,604 fractional layouts for four card heights in a worker with a time limit. It does not terminate against `95b1daf`. Positions already saved need no repair.
- **F2.** An outside lane steps up to three times further out, 8 units at a time, while an unrelated connector uses it. Every candidate still passes the card clearance checks, and a shared line now costs the same as a crossing. A unit test covers the two links in one column.
- **F3.** A cancelled drag refits if the view was fitted when the drag started. The desktop scenario cancels with Escape and `pointercancel`, resizes the window both ways and checks that nothing is written. It fails against `95b1daf`.
- **F4.** The limitations above and in the [architecture](architecture.md#portable-relationship-layout) now describe routes through cards and Git conflicts.
- **F5.** Added the tests above and a storage test for a newer layout file version, which must be reported and left unchanged.

#### Comparison with `95b1daf`

Both runs used native CachyOS x86-64 under Wayland, Node 26.15.0, Electron 45.7.0 and the same benchmark harness, extended to count shared lines: pairs of unrelated routes that run on one line for more than 20 units.

| Entities / edges | Open median (ms) | Proper crossings | Shared lines | Edge–label | Label–label | Label–card |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 / 27 | 4.7 → 4.8 | 0 → 0 | 0 → 0 | 3 → 3 | 1 → 1 | 0 → 0 |
| 100 / 143 | 14.0 → 14.4 | 10 → 10 | 2 → 2 | 37 → 37 | 1 → 1 | 0 → 0 |
| 300 / 699 | 98.4 → 105.1 | 1,370 → 1,548 | 516 → 157 | 1,465 → 1,522 | 55 → 51 | 1 → 1 |
| 100 / 103 (high-degree) | 23.5 → 24.9 | 0 → 0 | 0 → 0 | 392 → 392 | 52 → 52 | 2 → 2 |

Edge–card intersections and card–card overlaps stayed at zero in all four. Drag preview medians were 0.3, 0.3, 1.6 and 15.4 ms, against 0.2, 0.3, 1.6 and 15.1 ms. The dense case trades 13% more crossings and 4% more edge–label intersections for 70% fewer shared lines. A lower cost for shared lines gave fewer crossings and left more lines stacked. Timings are one run of the harness for each commit.

| Check | Result |
| --- | --- |
| `npm test` | 100 passed, 1 macOS-specific test skipped |
| `npm run test:desktop` | All 34 scenarios passed in three consecutive runs |
| `npm audit` | 12 moderate findings in development-only packaging dependencies |
| `npm audit --omit=dev` | Zero production findings |
| `git diff --check` | Passed |

The dependency manifest, lockfile, locale files, main process and the files changed for the cross-platform reliability corrections are unchanged. The package build, native macOS and native Windows were not run. Very high-degree hubs can still take much longer than one frame during a drag, as [recorded in the review](phase-9.1-part5-review.md#theoretical-risks-and-optional-improvements).

### Targeted independent re-review

The re-review of `b96624e` returned **CHANGES REQUIRED**. The freeze, lane separation and fit cancellation checks passed, and the complete Linux suites and graph benchmarks ran successfully. A five-card manual layout with a clear detour still produced a route through an unrelated card on both revisions. The owner accepted the increase in dense-graph crossings in exchange for fewer shared connector segments. [Reproduction and results](phase-9.1-part5-review.md#targeted-independent-re-review-of-b96624e)

### Manual obstacle-routing correction

The five-card reproduction clears the unrelated cards during drag preview and after layout reconstruction. The original bounded search followed corners of obstacles on the ray toward the destination, which could miss a passage that first led away from it. The fallback now connects open vertical spans at obstacle sides across clear horizontal passages. It searches only after the straight, dogleg and outside-lane candidates fail, and reuses the padded obstacle graph within a layout or preview. A second search can attach to any exposed part of the actual endpoint borders when the regular ports cannot connect, with 9 px of graph-space clearance around unrelated cards. A final clearance check permits straight shortcuts through the resulting path.

The tests cover the original five-card coordinates, fully blocked standard ports with alternate points on the card border, a jittered grid, and a drag that opens a passage for a previously blocked route. They also check deterministic reconstruction, preservation of pin coordinates, and directional labels at their respective endpoints. The five-card and blocked-port regressions failed against `b96624e`. The placement, lane separation, cancellation and layout-file compatibility tests from F1–F5 still pass.

If padding closes a corridor, joins obstacles into a barrier around a card, or fully covers an endpoint's accessible border, the router can still display the straight fallback through a card. Fallback routes can be longer than a direct connector, may share crowded passages and do not optimize global crossing counts. Very dense manual layouts can take longer to rebuild, particularly when many connectors need a separate search at their real endpoint borders. A blocked connector is retried during a drag because the moving card can open a passage. The automatic-layout benchmarks measure layout through geometry reads, and the manual stress probe isolates routing. Both exclude paint.

On native CachyOS x86-64 under Hyprland/Wayland with Node 26.15.0 and Electron 45.7.0, both revisions passed all 34 desktop scenarios. The first corrected run exposed a missing renderer-module entry in the local protocol's file allowlist. The full rerun passed after adding that one entry. The corrected unit suite passed 104 tests with one macOS-specific skip. The npm audit reported 12 moderate development-only packaging findings and zero production findings. `git diff --check` passed.

| Automatic fixture, entities / edges | Open median before / after (ms) | Preview median before / after (ms) | Proper crossings before / after | Shared pairs before / after |
| --- | ---: | ---: | ---: | ---: |
| 30 / 27 | 4.75 / 4.85 | 0.2 / 0.3 | 0 / 0 | 0 / 0 |
| 100 / 143 | 14.10 / 13.95 | 0.3 / 0.3 | 10 / 10 | 2 / 2 |
| 300 / 699 | 106.25 / 105.85 | 1.6 / 1.7 | 1,548 / 1,555 | 157 / 158 |
| 100 / 103, high-degree | 25.40 / 24.75 | 15.2 / 15.2 | 0 / 0 | 0 / 0 |

Both automatic runs had zero unrelated edge–card intersections and zero card overlaps. At 160 neighbors and 190 links, the entity-centered map opened in 16.5 / 16.9 ms wide and 19.7 / 20.7 ms narrow. Both used the same desktop harness.

The manual stress probe uses the same unlabeled jittered grids and random long links as the targeted re-review. It alternated revisions on the same fixtures, with nine measured rebuilds after four warm-ups and 13 measured preview positions after three warm-ups. Preview routing uses the geometry from the full rebuild, as it does during an interactive drag. Clearance was checked after rebuilding and at the final preview position.

| Manual fixture, entities / edges | Routing rebuild median before / after (ms) | Preview median before / after (ms) | Rebuilt routes inside unrelated padding before / after | Final preview routes inside unrelated padding before / after |
| --- | ---: | ---: | ---: | ---: |
| 30 / 45 | 3.07 / 2.26 | 0.94 / 0.74 | 0 / 0 | 0 / 0 |
| 100 / 160 | 117.70 / 18.96 | 4.09 / 2.39 | 20 / 0 | 22 / 0 |
| 300 / 450 | 1,031.52 / 119.57 | 134.40 / 9.66 | 173 / 0 | 176 / 0 |

In the 300-card manual fixture the corrected preview reached 16.75 ms before paint, and the reconstructed median connector length grew from 1,413 to 2,140 graph units as the routes cleared cards. The unit and desktop runs used synthetic data and disposable libraries. The subsequent re-review identified the endpoint defect addressed below.

### Endpoint ordering correction

The [focused re-review of `f36cc5a`](phase-9.1-part5-review.md#focused-independent-re-review-of-f36cc5a) found that detoured connectors could stop short of their destination card (R1) and that the tests did not check route ends (R2). `connect` now seeds the backward path with the destination's border point first. No other application code changed.

The clearance assertion now also requires both route ends to lie on their card borders, which covers the five-card, blocked-port, jittered-grid and drag-retry tests. The five-card test adds a reversed edge and a parallel pair, and checks that each description sits nearer its own card than the other. A new test checks ends and clearance throughout an automatic layout. With the old line restored in a scratch copy, the five-card and jittered-grid tests fail. The automatic-layout test passes either way and serves as a regression guard.

On native CachyOS x86-64 under Wayland with Node 26.15.0 and Electron 45.7.0, `npm test` passed 105 tests with one macOS-specific skip and all 34 desktop scenarios passed. The audits reported 12 moderate development-only packaging findings and zero production findings. `git diff --check` passed.

| Automatic fixture, entities / edges | Open median (ms) | Preview median (ms) | Proper crossings | Shared pairs | Unrelated edge–card pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| 30 / 27 | 4.8 | 0.3 | 0 | 0 | 0 |
| 100 / 143 | 13.9 | 0.3 | 10 | 2 | 0 |
| 300 / 699 | 104.8 | 1.6 | 1,556 | 158 | 0 |
| 100 / 103, high-degree | 23.6 | 15.2 | 0 | 0 | 0 |

The dense fixture has one more proper crossing than before the correction. At 160 neighbors and 190 links, the entity-centered map opened in 16.9 ms wide and 19.5 ms narrow.

Scratch probes, not committed, repeated the re-review's checks:

- In 8,000 random layouts each, non-overlapping and overlapping, every route ended on both cards and no viable detour was missed, compared with an independent reachability search.
- The manual grids at 30, 100 and 300 cards had no detached ends and no routes through unrelated padding. Rebuild medians were 2.4, 16.6 and 97 ms and preview medians 0.9, 1.3 and 18 ms, matching `f36cc5a`.

The owner accepts stacked connectors in dense manual layouts and slower performance with heavily overlapping cards. [Re-review measurements](phase-9.1-part5-review.md#focused-independent-re-review-of-f36cc5a) · [Formal closure](#formal-closure)

The independent re-review of `141a67c` verified that R1 and R2 were resolved and returned **APPROVED**. Native CachyOS passed 105 unit tests with one macOS-specific skip, all 34 desktop scenarios and both graph benchmarks. [Independent verification and measurements](phase-9.1-part5-review.md#focused-independent-re-review-of-141a67c)
