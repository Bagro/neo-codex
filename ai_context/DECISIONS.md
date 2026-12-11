# Decisions

## Approved

- Use Electron with plain JavaScript, HTML and CSS. Use JSDoc and static type checking where useful and keep the toolchain minimal. [Stack and boundaries](../docs/architecture.md#stack-and-boundaries)
- Store a separate versioned JSON binding per book. Keep portable authored data and library metadata in the Codex Library. Place machine settings, absolute paths, logs, caches and Electron runtime files in OS per-user application data. [Codex storage](../docs/architecture.md#codex-storage)
- Map Codex-generated source-library IDs to local NEO Library paths. Retain the NEO folder ID and last-known title. Preserve book binding IDs on relink. [Codex storage](../docs/architecture.md#codex-storage)
- The owner approved the direction for library-level characters, objects and future events. Keep one versioned file per entity, use globally unique IDs and ID-only relationships, and link entities to books through stable binding IDs. NEO shelves supply presentation and the model has no series entity. This supersedes the earlier book-scoped entity model. [Records and manuscript references](../docs/architecture.md#records-and-manuscript-references)
- Use unsigned packages for development and testing. [Roadmap](../docs/roadmap.md)
- License NEO Codex under MIT. Set `"license": "MIT"` when `package.json` is created and preserve applicable copyright and license notices for reused material. [Project license](../LICENSE) · [Architecture](../docs/architecture.md#stack-and-boundaries) · [Reuse obligations](../docs/neo-integration.md#license-and-reuse)
- Maintain provider-independent agent context in five Git-tracked Markdown files. [Agent continuity rules](../AGENTS.md#agent-continuity)

- The owner approved Phase 0 subject to both minor changes from the independent re-review and authorized Phase 1 with the approved architecture, MIT license, stack and initial compatibility target of desktop novels from NEO v2.0.2 with targeted v1.6.6 checks. Screenplays and composed volumes are outside that target. [NEO integration study](../docs/neo-integration.md#evidence-and-scope)
- The owner approved the Phase 1 evaluation revisions on December 11, 2026. Setup selects the source first and defaults the Codex Library to a sibling folder. The bookshelf mirrors NEO’s shelf order and cover composition and selectively reuses the pinned implementation, CSS and assets with Codex branding. [Architecture](../docs/architecture.md#phase-1-visual-direction)

## Deferred

- Platform-specific placeholder checks remain an open Phase 1 acceptance item. Ordinary local libraries and Git synchronization take priority. The matching method for scene links is a Phase 3 implementation choice. [Local availability](../docs/neo-integration.md#local-availability-of-source-files) · [Scene references](../docs/architecture.md#records-and-manuscript-references)
- Configure Electron fuses with release packaging. [Roadmap](../docs/roadmap.md#release-packaging)

## Pending owner decisions

- Approve the revised Phase 2 architecture and authorize implementation. [Current state](CURRENT_STATE.md) · [Phase 2 design](../docs/architecture.md#records-and-manuscript-references)
- Any native dependency for reliable cloud placeholder detection requires explicit owner approval. [Availability policy](../docs/neo-integration.md#local-availability-of-source-files)
