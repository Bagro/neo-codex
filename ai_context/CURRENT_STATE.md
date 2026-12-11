# Current state

Phase 1 implementation is at the owner evaluation boundary. Phase 2 awaits an owner decision.

- Phase 0 independent re-review verdict was **APPROVED WITH MINOR CHANGES**. The owner approved the Phase 0 foundation and authorized Phase 1 on December 11, 2026. Both minor changes are incorporated, covering Phase 1 storage and the native placeholder dependency approval gate. [Decisions](DECISIONS.md) · [Roadmap](../docs/roadmap.md)
- Phase 1 includes a bilingual source-first setup with a sibling Codex default, custom folder selection and reconnection to saved source IDs. Saved configurations open directly. The bookshelf reflects upstream shelf order and membership and groups unshelved and unavailable bound books. The app uses pinned NEO cover composition and theme styling with Codex branding. [Architecture](../docs/architecture.md)
- The project checkout is attached to `main` and tracks GitHub `origin/main` for `Bagro/neo-codex`. The owner evaluation revisions are local.

## Verification and open checks

- The 12 Node tests passed on macOS arm64 with Node.js 24.14.0. They cover source bytes and tree entries, sibling and custom Codex locations, existing settings and documents, shelf order, local mapping and relinking, cover selection, path and link guards, exact JSON bytes, newer schema preservation, localization catalog parity, and simulated Windows rename failure and retry.
- The pinned Electron 45.7.0 smoke suite passed on macOS arm64 across three launches. It exercised first launch, configured relaunch, and reconnecting an existing Codex Library through scripted native picker responses. It verified named and empty shelves, unshelved books, 104 × 150 cover tiles, decoded raster and painted Canvas art, bundled cover typography, chapter restoration, themes, both languages, unchanged source trees and zero remote requests. A synthetic bookshelf capture was visually reviewed against the owner’s screenshots.
- The two pinned NEO `book:create` handlers generated disposable book layouts that Codex opened successfully. Existing NEO libraries and the upstream repository were untouched. Live end-to-end testing against both desktop releases remains open.
- macOS arm64 package assembly was previously checked with cached Electron 44.9.3. Native packaging and offline launch with the pin remain open on the target platforms. The Windows save retry checks use injected errors. [Roadmap](../docs/roadmap.md#phase-1--read-only-bookshelf-and-manuscript)
- The install audit reported 11 moderate and 1 high finding in development dependencies. The inspected macOS app archive contains the app, assets and license notices and excludes npm tooling. A fresh full audit was blocked by npm registry DNS.
- Cloud provider support remains a documented limitation. The Windows reparse tag and recall attributes are outside Node's public stat interface, and live provider tests remain open on every platform. Owner approval is required before adding any native provider dependency. [Implementation findings](../docs/neo-integration.md#phase-1-implementation-findings)
