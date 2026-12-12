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

**Next phase.** NEO Codex remains an opinionated, MIT-licensed open-source application developed primarily for the owner's personal writing workflow. Public release preparation is deferred.

- Package and install the app locally on macOS Apple Silicon and CachyOS Linux.
- Create a dedicated application icon.
- Make local builds and updates simple and repeatable.
- Verify that installations and updates preserve existing application settings, workspace preferences and authored libraries. Keep machine-specific state in OS per-user application data and portable authored files in the separate NEO Codex Library.
- Verify that the installed packages run offline on both platforms.

Native platform acceptance will continue through regular hands-on use. Windows compatibility remains an architectural objective. Native Windows verification is deferred until a suitable test environment is available.

Defer GitHub Actions, public GitHub Releases, public distribution infrastructure, automatic updates, distribution signing and notarization, and Windows-specific packaging and acceptance work. Electron fuse configuration and verification remain deferred with release packaging. Carry forward the documented packaging dependency findings, compatibility limits and performance observations. [Phase 3 open checks](phase-3-review.md#non-blocking-observations-and-open-checks)

## Future priorities

The owner's practical writing experience will guide when these features are developed.

- **High priority** — Visual relationship maps.
- **High priority** — Parallel timelines using shared story chronology.
- **Future feature** — Optional local reference images.
- **Future feature** — Markdown export.
- **Future feature** — Fictional calendars and alternative time reckoning configured per Codex, driven by concrete author requirements.
- **No planned implementation** — Internal text links.
