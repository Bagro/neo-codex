# Decisions

## Approved

- Use Electron with plain JavaScript, HTML and CSS. Use JSDoc and static type checking where useful and keep the toolchain minimal. [Stack and boundaries](../docs/architecture.md#stack-and-boundaries)
- Store a separate versioned JSON binding per book. Keep portable authored data and library metadata in the Codex Library. Place machine settings, absolute paths, logs, caches and Electron runtime files in OS per-user application data. [Codex storage](../docs/architecture.md#codex-storage)
- Map Codex-generated source-library IDs to local NEO Library paths. Retain the NEO folder ID and last-known title. Preserve book binding IDs on relink. [Codex storage](../docs/architecture.md#codex-storage)
- The owner historically approved Phase 2 implementation and the library-level model after the independent Phase 1 targeted re-review found no blockers. Store entities, categories and relationships once per UUID in separate collections. Link entities to books by stable bindings, and derive both relationship views. NEO shelves supply presentation. [Records and manuscript references](../docs/architecture.md#records-and-manuscript-references)
- The owner approved Locations as a third primary entity type in the existing version 1 collection, with common entity fields and relationships in any type combination. Objects retain optional author-defined categories with a collapsible list filter. Character mentions derive the first name at search time. Mentions support Swedish genitives and English possessives. [Phase 2 workspace](../docs/architecture.md#phase-2-book-workspace)
- Use unsigned packages for development and testing. [Roadmap](../docs/roadmap.md)
- License NEO Codex under MIT. Set `"license": "MIT"` when `package.json` is created and preserve applicable copyright and license notices for reused material. [Project license](../LICENSE) · [Architecture](../docs/architecture.md#stack-and-boundaries) · [Reuse obligations](../docs/neo-integration.md#license-and-reuse)
- Maintain provider-independent agent context in five Git-tracked Markdown files. [Agent continuity rules](../AGENTS.md#agent-continuity)

- The owner approved Phase 0 subject to both minor changes from the independent re-review and authorized Phase 1 with the approved architecture, MIT license, stack and initial compatibility target of desktop novels from NEO v2.0.2 with targeted v1.6.6 checks. Screenplays and composed volumes are outside that target. [NEO integration study](../docs/neo-integration.md#evidence-and-scope)
- The owner approved the Phase 1 evaluation revisions on December 11, 2026. The Phase 1 setup selected the source first. The Phase 3 revision supersedes that order. The bookshelf mirrors NEO’s shelf order and cover composition and selectively reuses the pinned implementation, CSS and assets with Codex branding. [Architecture](../docs/architecture.md#phase-1-visual-direction)

- The owner approved the redesigned Phase 2 workspace after hands-on evaluation. Preserve the Antigravity design, including the three primary entity tabs, the supporting reader via mentions, inline reference editing, progressive mention disclosure and contextual controls. See the [workspace rationale](../docs/architecture.md#phase-2-book-workspace) and [pinned upstream reuse](../docs/neo-integration.md#phase-2-workspace-and-prose).
- The owner formally accepted Phase 2 on December 12, 2026, following the **APPROVED** independent targeted re-review of commit `8c179e5` with no remaining blocking issues. [Phase 2 acceptance](../docs/phase-2-review.md#targeted-re-review-and-owner-acceptance)

- The owner authorized Phase 3 with independent directional relationship descriptions, civil Gregorian time, chapter and scene dating, manuscript references, library events, character birth dates and a chronological Timeline. Preserve the Antigravity workspace and stop for owner evaluation before the separate visual refinement. [Phase 3 architecture](../docs/architecture.md#phase-3-story-dates-and-manuscript-references) · [Roadmap](../docs/roadmap.md#phase-3--events-and-timeline)

- The owner approved the Phase 3 architectural revision. A Codex is the primary story-bible container. Codices are independent within one active Codex Library. NEO integration is optional through one active NEO Library shared by all Codices. Shelves provide presentation only. Books are optional members of a Codex, and entity book associations are optional and scoped to their Codex. This supersedes book-centered navigation and library-wide entity ownership. [Architecture](../docs/architecture.md#codex-storage)

- The owner confirmed successful hands-on migration and approved the Codex-centered direction. Final owner revisions request workspace preferences in the local profile, chronology where author-assigned dates and times take precedence, and persistent multi-selection Timeline filters. [Migration](../docs/architecture.md#migration-and-recovery) · [Workspace preferences](../docs/architecture.md#workspace-preferences) · [Timeline](../docs/architecture.md#timeline-workspace)

- The owner approved the Phase 3 visual design and functional direction. In mixed-time groups, leading untimed scenes display at the start of the date group. Explicit chronology takes precedence and presentation order carries no inferred timestamp. The owner authorized migration recovery and ownership corrections and safe promotion of scene references before targeted re-review. [Phase 3 review](../docs/phase-3-review.md)
- The owner formally approved Phase 3 on December 12, 2026, following the **APPROVED** independent targeted re-review of `d7e3831` with no remaining blocking issues. Phase 3 is complete. [Phase 3 acceptance](../docs/phase-3-review.md#targeted-re-review-and-owner-acceptance)
- The owner set Phase 4's direction to local installation and practical use on macOS Apple Silicon and CachyOS. Native acceptance continues through hands-on use. Windows compatibility remains an architectural objective. [Phase 4 roadmap](../docs/roadmap.md#phase-4--local-installation-and-practical-use)
- Develop the opinionated, MIT-licensed app primarily for the owner's personal writing workflow. Let practical writing experience guide future priorities. Retain visual relationship maps, parallel timelines using shared chronology, optional local reference images, Markdown export and per-Codex fictional calendars driven by concrete author requirements. [Product vision](../docs/product-vision.md#product-boundaries) · [Future priorities](../docs/roadmap.md#future-priorities)

## Deferred

- Platform-specific placeholder checks remain an open Phase 1 acceptance item. Ordinary local libraries and Git synchronization take priority. [Local availability](../docs/neo-integration.md#local-availability-of-source-files) · [Scene references](../docs/architecture.md#records-and-manuscript-references)
- The owner deferred GitHub Actions, public GitHub Releases, public distribution infrastructure, automatic updates, and distribution signing and notarization. Electron fuse checks remain deferred with release packaging. Windows-specific packaging and acceptance are deferred, with native verification pending a suitable environment. [Phase 4 roadmap](../docs/roadmap.md#phase-4--local-installation-and-practical-use)

## Pending owner decisions

- Any native dependency for reliable cloud placeholder detection requires explicit owner approval. [Availability policy](../docs/neo-integration.md#local-availability-of-source-files)
