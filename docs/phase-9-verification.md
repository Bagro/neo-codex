# Phase 9 verification and screenshots

Phase 9 replaces the temporary Libraries panel with a dedicated Application Settings modal (`CmdOrCtrl+,`; `NEO Codex → Settings` on macOS, `Edit → Settings` on Linux and Windows), adds a live `System` theme alongside `Paper`, `Night` and `Light`, introduces a per-Codex Settings modal, and stores optional per-Codex interface languages in `library.json`. Implementation stays offline, read-only against NEO libraries and free of unrequested future features.

## Try with a disposable library

Use disposable libraries and `npm start` from the repository root (see [Launch on macOS](../README.md#launch-on-macos)):

1. On first launch with a clean profile, open **Settings** (`CmdOrCtrl+,` or the bookshelf settings button) and confirm **Appearance** defaults to **System** and resolves OS light appearance to **Light** and dark appearance to **Night**, updating live when the OS appearance changes.
2. In **Settings → Libraries**, verify that connected NEO sources show folder names, canonical roots and sample book summaries instead of generic labels. Switch between Paper, Night, Light and System, change application language between English and Svenska, and test **Choose Codex Library…**, **Open NEO Library…**, **Locate…** and **Set active**.
3. Create a Codex under English and a second Codex under Swedish (or adjust an existing Codex in **Codex settings** from the bookshelf card `⋯` menu or the workspace topbar). Verify that legacy Codices without stored language follow the application language, explicitly configured Codices retain their language across application language changes, and **Settings** stays in the application language even when opened inside a differently localized Codex.
4. Inside a Codex workspace, edit a field until dirty and open both **Codex settings** and **Settings** via the topbar controls and `CmdOrCtrl+,`. Change theme and interface language, close the modal with **Escape** or **Done**, and verify that drafts, selections and scroll positions remain intact and that returning to the bookshelf restores the application language.
5. In **Codex settings**, rename the Codex, add/replace/remove a custom cover image, toggle **Show Codex name** and **Show book icon**, verify deletion remains separate in the bookshelf card `⋯` menu, then quit and relaunch to confirm preferences and per-Codex metadata persist.

## Verification

Verified locally on macOS arm64 (`Node.js 24.14.0`, `Electron 45.7.0`) against synthetic fixtures and disposable profiles:

| Check | Result | Scope and notes |
| :--- | :--- | :--- |
| `npm test` | 78 passed, 0 failed | Includes schema 2 `language` persistence, conflict checking, determinism, System theme default, explicit theme preservation, source summaries, custom cover isolation and failed `chooseCodex` checks in [test/settings.test.js](../test/settings.test.js) |
| `npm run test:desktop` | 30 passed, 0 failed | Adds `phase9-settings` and `phase9-returning` in [test/desktop-settings.js](../test/desktop-settings.js) covering `CmdOrCtrl+,` / menu / header / topbar Settings triggers, live `System` theme switching, meaningful NEO source cards, non-destructive Codex/App settings, per-Codex language isolation & legacy fallback, draft/scroll preservation, cover management and relaunch persistence, with clean authored/NEO snapshot comparisons |
| `npm audit --omit=dev` | 0 vulnerabilities | Production runtime dependency tree |
| `npm audit` | 11 moderate vulnerabilities | Development-only `electron-builder` packaging chain (`glob` / `minimatch`), unchanged from Phase 3–8 |

Native Linux (CachyOS/Arch) and native Windows desktop execution were not run on this macOS machine and must not be claimed as verified here.

## Electron screenshots

Synthetic desktop screenshots captured via `NEO_CODEX_TEST_SCREENSHOTS=docs/phase-9-screenshots npm run test:desktop` and inspected directly:

- Application Settings modal across themes: [Paper](phase-9-screenshots/phase9-app-settings-paper.png) · [Night](phase-9-screenshots/phase9-app-settings-night.png) · [Light](phase-9-screenshots/phase9-app-settings-light.png)
- Per-Codex Settings modal in English and Swedish: [Codex settings (en)](phase-9-screenshots/phase9-codex-settings-en.png) · [Codex settings (sv)](phase-9-screenshots/phase9-codex-settings-sv.png)
- Swedish bookshelf across themes: [Bookshelf Light (sv)](phase-9-screenshots/phase9-bookshelf-light-sv.png) · [Bookshelf Paper (sv)](phase-9-screenshots/phase9-bookshelf-paper-sv.png)

## Accepted limitations and open checks

- Native CachyOS/Arch Linux and Windows desktop/package verification (including `Edit → Settings` native menu placement and `Ctrl+,` accelerator behavior outside macOS) remain open until tested natively on those platforms.
- Manual screen-reader testing and system-initiated OS shutdown checks remain open from earlier phases.
- Source summaries inspect the cached bookshelf JSON when a NEO source is not currently located on the active machine; once located, folder name, canonical path and live book count update immediately.
