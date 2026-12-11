# Decisions

## Approved

- Use Electron with plain JavaScript, HTML and CSS. Use JSDoc and static type checking where useful and keep the toolchain minimal. [Stack and boundaries](../docs/architecture.md#stack-and-boundaries)
- Store a separate versioned JSON binding per book. Keep portable authored data and library metadata in the Codex Library. Place machine settings, absolute paths, logs, caches and Electron runtime files in OS per-user application data. [Codex storage](../docs/architecture.md#codex-storage)
- Map Codex-generated source-library IDs to local NEO Library paths. Retain the NEO folder ID and last-known title. Preserve book binding IDs on relink. [Codex storage](../docs/architecture.md#codex-storage)
- The owner approved Phase 2 implementation and the library-level model after the independent Phase 1 targeted re-review found no blockers. Store entities, categories and relationships once per UUID in separate collections. Link entities to books by stable bindings, and derive both relationship views. NEO shelves supply presentation. The Phase 2 delivery stops at owner evaluation. [Records and manuscript references](../docs/architecture.md#records-and-manuscript-references)
- The owner approved Locations as a third primary entity type in the existing version 1 collection, with common entity fields and relationships in any type combination. Objects retain optional author-defined categories with a collapsible list filter. Character mentions derive the first name at search time. Mentions support Swedish genitives and English possessives. [Phase 2 workspace](../docs/architecture.md#phase-2-book-workspace)
- Use unsigned packages for development and testing. [Roadmap](../docs/roadmap.md)
- License NEO Codex under MIT. Set `"license": "MIT"` when `package.json` is created and preserve applicable copyright and license notices for reused material. [Project license](../LICENSE) · [Architecture](../docs/architecture.md#stack-and-boundaries) · [Reuse obligations](../docs/neo-integration.md#license-and-reuse)
- Maintain provider-independent agent context in five Git-tracked Markdown files. [Agent continuity rules](../AGENTS.md#agent-continuity)

- The owner approved Phase 0 subject to both minor changes from the independent re-review and authorized Phase 1 with the approved architecture, MIT license, stack and initial compatibility target of desktop novels from NEO v2.0.2 with targeted v1.6.6 checks. Screenplays and composed volumes are outside that target. [NEO integration study](../docs/neo-integration.md#evidence-and-scope)
- The owner approved the Phase 1 evaluation revisions on December 11, 2026. Setup selects the source first and defaults the Codex Library to a sibling folder. The bookshelf mirrors NEO’s shelf order and cover composition and selectively reuses the pinned implementation, CSS and assets with Codex branding. [Architecture](../docs/architecture.md#phase-1-visual-direction)

- The owner requested a Phase 2 UI/UX redesign guided by NEO's minimalist aesthetic (`Characters`/`Locations`/`Objects` primary navigation, supporting reader via mentions, workspace-themed reference entries, inline editing, natural inline object category creation, progressive mention disclosure, contextual controls). Design choices and rationale are recorded in [Phase 2 workspace](../docs/architecture.md#phase-2-book-workspace) and [NEO integration](../docs/neo-integration.md#phase-2-workspace-and-prose), reusing NEO v2.0.2 (`bd76b79`) theme tokens, `.pop-menu`, `.modal`, borderless list rows and subtle hover/`focus-within` reveals under MIT notice.

## Deferred

- Platform-specific placeholder checks remain an open Phase 1 acceptance item. Ordinary local libraries and Git synchronization take priority. The matching method for scene links is a Phase 3 implementation choice. [Local availability](../docs/neo-integration.md#local-availability-of-source-files) · [Scene references](../docs/architecture.md#records-and-manuscript-references)
- Configure Electron fuses with release packaging. [Roadmap](../docs/roadmap.md#release-packaging)

## Pending owner decisions

- Evaluate the revised Phase 2 functionality and the redesigned workspace interface. Phase 3 remains deferred until owner approval. [Roadmap](../docs/roadmap.md#phase-2--records-and-occurrences)
- Any native dependency for reliable cloud placeholder detection requires explicit owner approval. [Availability policy](../docs/neo-integration.md#local-availability-of-source-files)
