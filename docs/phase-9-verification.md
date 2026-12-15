# Phase 9 verification and screenshots

Phase 9 replaces the temporary Libraries panel with a dedicated Application Settings modal (`CmdOrCtrl+,`; `NEO Codex → Settings` on macOS, `Edit → Settings` on Linux and Windows), separates **Application theme** (`System`, `Dark`, `Light` / `System`, `Mörkt`, `Ljust`) from **Manuscript appearance** (`Follow application theme`, `Paper` / `Följ applikationstemat`, `Papper`) with backward-compatible legacy mapping, introduces a per-Codex Settings modal, and stores optional per-Codex interface languages in `library.json`. Implementation stays offline, read-only against NEO libraries and free of unrequested future features.

## Try with a disposable library

Use disposable libraries and `npm start` from the repository root (see [Launch on macOS](../README.md#launch-on-macos)):

1. On first launch with a clean profile, open **Settings** (`CmdOrCtrl+,` or the bookshelf settings button) and confirm **Appearance** defaults to **System** and **Follow application theme**, reacting live when the OS appearance changes.
2. Switch **Application theme** (**System**, **Dark**, **Light**) independently of **Manuscript appearance** (**Follow application theme**, **Paper**), and verify that existing explicit settings are not overwritten. Open a chapter in the manuscript reader and verify **Paper** always renders light paper pages with dark text in both Dark and Light application themes while **Follow application theme** tracks Dark/Light.
3. In **Settings → Libraries**, verify that connected NEO sources show folder names, canonical roots and sample book summaries instead of generic labels. Change application language between English and Svenska, and test **Choose Codex Library…**, **Open NEO Library…**, **Locate…** and **Set active**.
4. Create a Codex under English and a second Codex under Swedish (or adjust an existing Codex in **Codex settings** from the bookshelf card `⋯` menu or the workspace topbar). Verify that legacy Codices without stored language follow the application language, explicitly configured Codices retain their language across application language changes, and **Settings** stays in the application language even when opened inside a differently localized Codex.
5. Inside a Codex workspace or manuscript reader, edit a field or scroll until active, open both **Codex settings** and **Settings** via topbar controls or `CmdOrCtrl+,`, change theme, manuscript appearance and language, close with **Escape** or **Done**, and verify drafts, selections and scroll positions stay intact and that returning to the bookshelf restores the application language.
6. In **Codex settings**, rename the Codex, add/replace/remove a custom cover image, toggle **Show Codex name** and **Show book icon**, verify deletion remains separate in the bookshelf card `⋯` menu, then quit and relaunch to confirm preferences and per-Codex metadata persist.

## Independent review and corrections

The independent technical review of `fa81d8f` through `c1e9204` returned **APPROVED WITH MINOR CHANGES**. The owner approved the current visual design and authorized the corrections below. Phase 9 remains open pending targeted independent re-review.

| Finding | Correction and regression coverage |
| :--- | :--- |
| V1 · Existing profiles changed appearance on upgrade | Valid settings files with both appearance fields omitted retain Dark application appearance and Paper manuscript appearance. A new profile starts with System and Follow application theme, which are saved on its first settings write. Explicit legacy mappings and already migrated values retain their meaning. Tests reopen profiles before and after a settings write and verify that malformed settings still require confirmation and retain their original bytes in the recovery backup. |
| V2 · Optional Codex metadata survived a Git update | The renderer now uses the authoritative metadata returned when opening a Codex. The desktop test fast-forwards a disposable Codex Library from a local Git clone with `language` and `cover` removed while the bookshelf still shows its cached card. It checks the returned metadata and cover UI, and verifies that the renderer and native menus follow the application's language on open and when it changes. |
| R1 · Settings dialogs could stack during a Codex Settings lookup | Codex Settings checks again for an open modal after its asynchronous lookup. A gated IPC test opens Application Settings during the lookup and verifies that it remains the only dialog and restores focus on Escape. |
| R2 · Application Settings controls could stay disabled after unrelated work | Completion of a renderer-level working operation refreshes open Application Settings. A gated desktop test opens Settings during a Codex open, observes disabled controls while the operation is pending, then changes language after the controls re-enable. Existing relationship map coverage and a new image-preview check exercise intentional overlays. The latter checks that Escape restores focus to the preview and a second Escape closes it. |
| R6 · Public screenshots exposed temporary path identifiers | The three Application Settings screenshots use synthetic display paths during capture. The actual path display is still exercised by the desktop checks. |

Removed the unused `renameStoryCodex` and `sourceLabel` entries from both locale catalogs after checking static and constructed keys.

## Verification

Verified locally on macOS arm64 (`Node.js 24.14.0`, `Electron 45.7.0`) against synthetic fixtures and disposable profiles:

| Check | Result | Scope and notes |
| :--- | :--- | :--- |
| `npm test` | 81 passed, 0 failed | Independent baseline was 79. Includes new and returning profile defaults, legacy and current preferences across restarts, and malformed settings recovery. [Settings tests](../test/settings.test.js) · [Recovery test](../test/phase1.test.js) |
| `npm run test:desktop` | 30 passed, 0 failed | Matches the independent baseline. Adds the gated modal and Git synchronization regressions to `phase9-settings` and `phase9-returning`, and the image-preview overlay check to `phase8-images`. Existing theme, language, cover, draft, scroll and read-only source assertions still run. [Settings scenarios](../test/desktop-settings.js) · [Image scenarios](../test/desktop-images.js) |
| `npm audit --omit=dev` | 0 vulnerabilities | Production runtime dependency tree |
| `npm audit` | 11 moderate vulnerabilities | Development-only `electron-builder` packaging chain (`glob` / `minimatch`), unchanged from Phase 3–8 |

Native Linux (CachyOS/Arch) and native Windows desktop execution were not run on this macOS machine and must not be claimed as verified here.

## Electron screenshots

All ten synthetic screenshots were inspected. The three Application Settings captures were regenerated with `NEO_CODEX_TEST_SCREENSHOTS` pointing to a scratch directory. The capture code displays `/Example Libraries/` in place of the fixture root while retaining the folder names, source summaries and controls.

- Application Settings modal across appearances: [Dark + Follow](phase-9-screenshots/phase9-app-settings-dark.png) · [Dark + Paper](phase-9-screenshots/phase9-app-settings-paper.png) · [Light + Follow](phase-9-screenshots/phase9-app-settings-light.png)
- Manuscript reader across combinations: [Dark + Paper](phase-9-screenshots/phase9-reader-dark-paper.png) · [Dark + Follow](phase-9-screenshots/phase9-reader-dark-follow.png) · [Light + Follow](phase-9-screenshots/phase9-reader-light-follow.png)
- Per-Codex Settings modal in English and Swedish: [Codex settings (en)](phase-9-screenshots/phase9-codex-settings-en.png) · [Codex settings (sv)](phase-9-screenshots/phase9-codex-settings-sv.png)
- Swedish bookshelf across themes: [Bookshelf Dark (sv)](phase-9-screenshots/phase9-bookshelf-dark-sv.png) · [Bookshelf Light (sv)](phase-9-screenshots/phase9-bookshelf-light-sv.png)

## Accepted limitations and open checks

- Native workspace menus follow the active Codex language. Application Settings and dialogs it opens use the application language.
- A Codex with an explicitly set interface language has no control to return to following the application language.
- Downgrading to a pre-Phase 9 build may require local settings recovery because that build rejects newer theme values such as `system`.
- The previously reported transient DevTools node error did not recur in the independent review and remains unconfirmed. Expected IPC errors from deliberately missing fixture files are part of the regression checks.
- Native CachyOS/Arch Linux and Windows desktop/package verification (including `Edit → Settings` native menu placement and `Ctrl+,` accelerator behavior outside macOS) remain open until tested natively on those platforms.
- Manual screen-reader testing and system-initiated OS shutdown checks remain open from earlier phases.
- Source summaries inspect the cached bookshelf JSON when a NEO source is not currently located on the active machine; once located, folder name, canonical path and live book count update immediately.
