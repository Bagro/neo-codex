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

## Deferred

- Platform-specific placeholder checks remain an open Phase 1 acceptance item. Ordinary local libraries and Git synchronization take priority. [Local availability](../docs/neo-integration.md#local-availability-of-source-files) · [Scene references](../docs/architecture.md#records-and-manuscript-references)
- Configure Electron fuses with release packaging. [Roadmap](../docs/roadmap.md#release-packaging)

## Pending owner decisions

- Complete final owner visual evaluation of the Phase 3 UI/UX refinement pass (Codex Library overview book cards with deterministic ID-derived colors and contextual `⋯` menus, Books contextual menu and alignment, Events date/reference refinements, Timeline visual hierarchy and filter summaries, and Manuscript structure hierarchy). Independent technical review and Phase 3 approval remain pending. [Architecture](../docs/architecture.md#phase-2-book-workspace) · [Roadmap](../docs/roadmap.md#phase-3--events-and-timeline)
- Any native dependency for reliable cloud placeholder detection requires explicit owner approval. [Availability policy](../docs/neo-integration.md#local-availability-of-source-files)
