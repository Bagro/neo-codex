# Roadmap

## Phase 0 · Foundation and approval

The [architecture](architecture.md) records the approved stack, data layout and identity rules. The [NEO integration study](neo-integration.md) sets desktop novels from NEO v2.0.2 as the initial compatibility target, with targeted v1.6.6 checks. Screenplays and composed volumes remain outside that target.

The owner approved the Phase 0 foundation with both minor review changes incorporated and authorized Phase 1. The owner has approved the [MIT License](../LICENSE) for NEO Codex. Unsigned development and test packages are approved. Signing and notarization for public distribution are outside the Phase 1 test package scope.

## Phase 1 · Read-only bookshelf and manuscript

The local-library implementation incorporates the independent review's minor changes. See the [review resolutions](phase-1-review.md) and [verification and open checks](../ai_context/CURRENT_STATE.md#verification-and-open-checks).

Phase 1 introduced the bilingual desktop shell, pinned NEO cover composition, and read-only chapter and scene references. The Phase 3 revision supersedes its source-first setup and keeps the shelf presentation in Books. Use synthetic fixtures first, then generate disposable NEO libraries to compare behavior on the two reference releases. See Phase 4 for the current packaging and offline verification scope.

Create versioned `library.json` and book bindings. Check byte-identical JSON, LF checkouts and small Git diffs. Exercise transient and persistent Windows replacement failures and external edits during a retry. Verify that failed saves preserve the previous file. Ordinary local libraries and Git synchronization are the primary use cases.

Verify discovery with a read-only source tree and compare source files and directory entries before and after the workflow. Cover the sibling default, custom paths, direct relaunch, local mappings for moved roots and another machine, copied folders, last-known titles for unavailable sources, non-ASCII text, concurrent source saves, chapter kinds and scene markers. Test local availability detection and bounded UI behavior for provider placeholders on each OS without requesting hydration. Verify all cover modes offline, including title and author layout, Swedish glyphs and packaged reuse notices. Verify that portable data stays in the Codex Library and that settings, absolute paths and runtime writes stay in OS per-user app data.

## Phase 2 · Records and occurrences

**Complete.** The owner approved the revised architecture and the redesigned workspace after hands-on evaluation. The initial independent technical review returned **APPROVED WITH MINOR CHANGES**. The targeted independent re-review of commit `8c179e5` returned **APPROVED** with no remaining blocking issues, and the owner formally accepted Phase 2 on December 12, 2026. Deferred findings and platform verification remain open. [Revised architecture](architecture.md#records-and-manuscript-references) · [Review and verification](phase-2-review.md)

Phase 2 introduced Characters, Locations and Objects, versioned entity files, stable book binding IDs, descriptions and aliases, optional object categories and relationships between entity types. The Phase 3 revision keeps the approved workspace and scopes it to the open Codex. Keep entity listing independent of bookshelf loading. Verify per-file recovery, cross-source and unavailable book associations, and stable ordering. Verify automatically generated mentions with book and chapter labels and excerpts for Swedish and English text. Cover character first names, explicit aliases, possessives, composed and decomposed accents, inline markup, overlapping terms and shared names. Verify that footnote bodies and markers produce no mentions and that U+200B does not interrupt matching. Keep the manuscript reader available for context.

## Phase 3 · Events and timeline

**Complete.** The independent targeted re-review of commit `d7e3831` returned **APPROVED** with no remaining blocking issues. The owner formally approved Phase 3 on December 12, 2026, following hands-on evaluation and successful migration of an existing library. Phase 3 established standalone Codices with optional NEO integration, Codex-scoped records and chronology, and the refined workspace. The finalization passed 51 unit tests and 16 desktop scenarios on macOS arm64. [Phase 3 review and open checks](phase-3-review.md) · [Architecture and schema](architecture.md#phase-3-story-dates-and-manuscript-references)

Series management and automatic event extraction remain outside Phase 3.

## Phase 4 · Local installation and practical use

**macOS installation confirmed by the owner.** Phase 4 provides an Apple Silicon app bundle and a local CachyOS or Arch Linux x86-64 package recipe. Both use the pinned Electron runtime, the same machine-local profile as development builds and a dedicated open-book icon. [Packaging and application identity](architecture.md#local-application-packages) · [Installation and updates](../README.md#install-locally)

- macOS arm64 passed all 51 unit tests and 16 pinned Electron desktop scenarios. The ad-hoc-signed bundle passed strict code-signature verification. LaunchServices opened a copied bundle from a disposable Applications folder and reopened it after replacing the bundle. With Chromium offline and external web traffic directed to an unavailable proxy, it reloaded the local interface, restored the saved profile and read a chapter from a read-only NEO fixture. Settings, workspace preferences, authored Codex files and the NEO tree matched the original snapshots.
- On macOS, electron-builder assembled the Linux x86-64 payload with Electron 45.7.0. ELF architecture and library dependencies, archive metadata, fuse states, recipe and launcher syntax, and desktop entry paths were inspected.
- The owner successfully installed version 0.4.0 on macOS and approved continued feature development. The owner later reported successful CachyOS installation and practical use. A native Arch package build and an offline probe of the installed application under Hyprland/Wayland passed. Interactive Rofi discovery and native Windows verification remain open. Pacman package replacement and removal were outside the native follow-up. The owner directed that platform checks proceed independently of feature development. [Native Linux verification](native-linux-verification.md)

Defer GitHub Actions, public GitHub Releases, public distribution infrastructure, automatic updates, distribution signing and notarization, and Windows-specific packaging. Carry forward the documented packaging dependency findings, compatibility limits and performance observations. [Phase 3 open checks](phase-3-review.md#non-blocking-observations-and-open-checks)

## Phase 5 · Visual relationship map

**Complete.** The independent targeted re-review of `6545792` returned **APPROVED** with no remaining defects or blockers, and the owner formally approved Phase 5. The entity-centered radial overlay shows direct relationships in the current Codex. Finalization associates directional labels with accessible neighbor nodes, extracts the layout math and stabilizes relayout. The owner will continue evaluating dense networks during practical use. [Review and acceptance](phase-5-review.md#targeted-re-review-and-owner-acceptance) · [Architecture](architecture.md#relationship-map)

Finalization passed 56 unit tests and 17 Electron desktop scenarios on macOS arm64 with disposable Codex libraries, NEO fixtures and profiles. At 160 synthetic neighbors, median opening time was 27.35 ms wide and 31.55 ms narrow. Occasional edge-label overlaps remain in dense graphs. Manual screen-reader testing and native Windows verification remain open. [Verification and open checks](phase-5-review.md#finalization-verification) · [Measurements](phase-5-review.md#layout-and-collisions)

## Phase 6 · Codex-wide relationship overview

**Complete.** The owner approved Phase 6 after the independent technical review of `1388db8` returned **APPROVED WITH MINOR CHANGES**, with no verified defects in code or behavior. The Relationships workspace shows the current Codex's explicit relationships, including disconnected components, standalone entries and unresolved endpoints. It shares endpoint description placement with the entity-centered map. [Architecture](architecture.md#codex-wide-relationship-overview) · [Verification and accepted limitations](phase-6-verification.md) · [Try the overview](../README.md#try-the-codex-wide-relationship-overview)

## Phase 7 · Custom and Parallel Timelines

**Complete.** The owner approved Phase 7 after the independent targeted re-review of `187098d` returned **APPROVED** with no remaining blocking defects. Phase 7 adds author-defined manual and entity-based timelines and a shared-axis comparison. A standalone Codex supports planning long before writing begins. Events and manuscript references retain their existing identities as the story develops. [Architecture](architecture.md#custom-and-parallel-timelines) · [Verification and owner acceptance](phase-7-verification.md)

## Phase 8 · Optional reference images

**Complete.** The owner approved Phase 8 after the independent technical review of `c40ae22` returned **APPROVED WITH MINOR CHANGES**, with no verified defects in code or behavior. The owner accepted the documented limitations and authorized closure. Phase 8 adds one optional reference image to Characters, Locations and Objects, and one optional custom cover per Codex with independent title and icon visibility, using locally optimized and portable WebP images while preserving the existing appearance for records with no image. [Architecture](architecture.md#managed-images) · [Phase 8 verification and closure](phase-8-verification.md)

## Phase 9 · Application Settings and Per-Codex Language

**Complete.** The owner authorized formal closure after the final independent verification of `ab623a1` returned **APPROVED**. The final baseline was 81 passing unit tests and 30 desktop scenarios across seven consecutive successful full runs on macOS. Accepted limitations and open platform checks are recorded in the verification report. [Phase 9 verification and screenshots](phase-9-verification.md)

Phase 9 delivered the following features. [Codex storage](architecture.md#codex-storage) · [Workspace preferences](architecture.md#workspace-preferences)

- Dedicated Application Settings modal (General, Appearance, Libraries) with NEO source names and locations, accessible from the bookshelf header and Codex topbar.
- Platform-conventional `CmdOrCtrl+,` shortcut and localized native menus (`NEO Codex → Settings` on macOS; `Edit → Settings` on Linux/Windows).
- Independent Application theme (`System` default for new profiles, `Dark`, `Light`) and Manuscript appearance (`Follow application theme` default, `Paper`) preserving existing explicit themes via legacy preference mapping. Existing pre-Phase 9 profiles with neither appearance preference stored retain Dark and Paper.
- Per-Codex Settings modal consolidating the Codex name, interface language, custom cover image, and name and icon visibility controls while keeping Codex deletion separate.
- Optional per-Codex interface language stored in `library.json`. New Codices default to the application language and unconfigured legacy Codices inherit it. Application Settings uses the application language.

## Phase 9.1 · Practical Use Refinements

**Complete.** The owner formally accepted all five parts and authorized Phase 9.1 closure. [Formal closure](phase-9.1-verification.md#formal-closure)

1. **Part 1 is complete.** Library schema 3 physically separates each Codex's metadata, records and managed images and provides an explicit, recoverable offline migration from schema 2. The owner authorized closure after the independent re-review of `dc9b974` returned **APPROVED** with no verified defects. The owner successfully migrated the actual library to schema 3 and verified its contents through practical use. [Storage and migration](architecture.md#codex-storage) · [Final verification](phase-9.1-verification.md#final-independent-re-review-and-owner-closure)
2. **Complete.** Birth dates stay on character records. Births appear in chronology when explicitly authored as events.
3. **Complete.** Lists and parallel tracks apply shared filters before determining which entries are visible and how the comparison fits them.
4. **Complete.** Character Age calculates completed years at an entry's effective date or a date chosen in comparison. The character selection is local to each Codex. [Timeline architecture](architecture.md#timeline-workspace) · [Verification](phase-9.1-verification.md#parts-24-timeline-refinements)

The owner accepted the cross-platform reliability corrections in `0ba10db`. Native CachyOS x86-64 verification under Hyprland/Wayland passed, and the owner reported successful macOS regression verification. [Verification report](native-linux-verification.md)

### Part 5 · Relationship Overview Refinements

**Complete.** Part 5 adds automatic routing around cards, directional label placement, free card dragging, portable per-Codex positions, automatic placement of new cards and reset to automatic layout. Zoom and pan remain local. The independent re-review of `141a67c` returned **APPROVED**, as documented in `985120a`. Native CachyOS verification and owner evaluation succeeded. The owner accepted the documented routing and performance limitations and deferred the separate visual and interaction review. [Architecture](architecture.md#codex-wide-relationship-overview) · [Independent re-review](phase-9.1-part5-review.md#focused-independent-re-review-of-141a67c) · [Accepted limitations](phase-9.1-verification.md#limits-and-open-checks)

Native macOS regression verification for Part 5 and Windows verification remain outstanding and non-blocking. For future phases, platform-specific regression verification continues as ongoing maintenance, and phases may close with platform checks outstanding. [Formal closure](phase-9.1-verification.md#formal-closure)

## Phase 10 · Documentation

**Implemented, awaiting owner evaluation and independent review.** The owner approved the [implementation plan](phase-10-plan.md) with amendments. [Verification](phase-10-verification.md) The owner approved the future scope of a dedicated **Documentation** tab (**Dokumentation** in Swedish) within each Codex. It gives authors a place for thoughts, ideas, backstory, worldbuilding, research, established facts and continuity notes.

- A searchable list of Codex-wide documents, each with a title, Markdown content and automatic saving.
- Optional book associations that indicate where the information is used. Authors manage these associations from the document. New documents and newly added books never create associations automatically.
- Optional associations with individual timeline dates, periods and existing events, all managed from the document. Timeline associations reference the document without duplicating its content.
- Documents remain valid and accessible without associations. Book associations neither restrict availability nor create timeline entries.
- Git-friendly storage within the owning Codex. Directly readable Markdown files with stable identities and associated metadata are preferred. The precise storage design requires architectural review before implementation.

A nine-book series can consist of three trilogies written in reverse chronological order. Documentation should help the author connect historical consequences established in the first-written trilogy to their causes as those causes are written later. Keep the workspace simple, with no mandatory categories, status fields or nested document hierarchies.

## Phase 11 · Fictional Calendars and Alternative Time Reckoning

Detailed scope will follow concrete author needs. Considerations recorded during Phase 10: year-only dates, approximate historical dates, open-ended periods, dates before year 1, and fictional calendars or alternative time reckoning.

## Phase 12 · Markdown Export

Detailed scope will follow concrete author needs.

## Future priorities

- **No planned implementation** — Internal text links.
