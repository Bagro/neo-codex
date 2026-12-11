# Current state

Phase 1 incorporates the minor changes from its independent technical review. The owner approved the bookshelf and the direction for library-level entities. Approval of the revised architecture text and authorization to start Phase 2 are pending. [Decisions](DECISIONS.md) · [Roadmap](../docs/roadmap.md)

- The Phase 1 independent verdict was **APPROVED WITH MINOR CHANGES**. New binding IDs are deterministic and existing IDs survive relinks. Malformed, newer and conflicting bindings produce per-file diagnostics. The shelf remains readable and binding changes pause until unresolved files are repaired. The unsupported-book error has its own message. [Review resolutions](../docs/phase-1-review.md)
- Main owns setup paths. Machine settings recovery requires explicit confirmation and retains the original bytes. New libraries get Git attributes when the filename is free. The bookshelf retains the owner-approved NEO shelf order, cover composition and bilingual interface. [Architecture](../docs/architecture.md)
- The revised Phase 2 design adds library-level versioned entity files linked to books by stable binding IDs. The initial book workspace centers on characters, objects and generated occurrences. Events and timelines are scoped to Phase 3. [Phase 2 design](../docs/architecture.md#records-and-manuscript-references)

## Verification and open checks

- All 18 Node tests passed on macOS arm64 with Node 24.14.0. Added coverage includes a real two-clone Git merge, per-file binding recovery and write guards, new-file publication races, settings backup, unsupported book formats and Swedish filesystem normalization.
- The pinned Electron 45.7.0 smoke suite passed across four launches on macOS arm64. It covered setup, relaunch, reconnecting saved bindings, main-owned setup paths, and canceling and confirming settings reset. The synthetic sources remained unchanged and the renderer issued no remote requests.
- The full audit reports 11 moderate and zero high findings after pinning tar 8.0.2 with an npm override. The production-only audit reports zero. The remaining glob and minimatch findings are in the development chain. The macOS arm64 unsigned development package assembled with pinned Electron, and local synthetic tar creation and node-gyp extraction passed. [Audit and review](../docs/phase-1-review.md#dependency-audit)
- The two pinned NEO book-creation handlers previously generated disposable layouts Codex opened. Full desktop runs against both pinned NEO releases remain open. Linux and Windows desktop smoke and package assembly and offline package launch on all target platforms remain open. Release installers will include fuse configuration. [Roadmap](../docs/roadmap.md)
- Live provider tests remain open. The Windows reparse tag and recall attributes are outside Node's public stat interface. Any native provider dependency requires owner approval. [Availability findings](../docs/neo-integration.md#phase-1-implementation-findings)
