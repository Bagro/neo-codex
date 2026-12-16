# Phase 9 verification and screenshots

Phase 9 replaces the temporary Libraries panel with a dedicated Application Settings modal (`CmdOrCtrl+,`; `NEO Codex → Settings` on macOS, `Edit → Settings` on Linux and Windows), separates **Application theme** (`System`, `Dark`, `Light` / `System`, `Mörkt`, `Ljust`) from **Manuscript appearance** (`Follow application theme`, `Paper` / `Följ applikationstemat`, `Papper`) with backward-compatible legacy mapping, introduces a per-Codex Settings modal, and stores optional per-Codex interface languages in `library.json`. Implementation stays offline, read-only against NEO libraries and free of unrequested future features.

**Complete.** The final independent verification of `ab623a1` returned **APPROVED**, and the owner authorized formal Phase 9 closure. The current phase sequence is recorded in the [roadmap](roadmap.md#phase-91--practical-use-refinements).

## Try with a disposable library

Use disposable libraries and `npm start` from the repository root (see [Launch on macOS](../README.md#launch-on-macos)):

1. On first launch with a clean profile, open **Settings** (`CmdOrCtrl+,` or the bookshelf settings button) and confirm **Appearance** defaults to **System** and **Follow application theme**, reacting live when the OS appearance changes.
2. Switch **Application theme** (**System**, **Dark**, **Light**) independently of **Manuscript appearance** (**Follow application theme**, **Paper**), and verify that existing explicit settings are not overwritten. Open a chapter in the manuscript reader and verify **Paper** always renders light paper pages with dark text in both Dark and Light application themes while **Follow application theme** tracks Dark/Light.
3. In **Settings → Libraries**, verify that connected NEO sources show folder names, canonical roots and sample book summaries instead of generic labels. Change application language between English and Svenska, and test **Choose Codex Library…**, **Open NEO Library…**, **Locate…** and **Set active**.
4. Create a Codex under English and a second Codex under Swedish (or adjust an existing Codex in **Codex settings** from the bookshelf card `⋯` menu or the workspace topbar). Verify that legacy Codices without stored language follow the application language, explicitly configured Codices retain their language across application language changes, and **Settings** stays in the application language even when opened inside a differently localized Codex.
5. Inside a Codex workspace or manuscript reader, edit a field or scroll until active, open both **Codex settings** and **Settings** via topbar controls or `CmdOrCtrl+,`, change theme, manuscript appearance and language, close with **Escape** or **Done**, and verify drafts, selections and scroll positions stay intact and that returning to the bookshelf restores the application language.
6. In **Codex settings**, rename the Codex, add/replace/remove a custom cover image, toggle **Show Codex name** and **Show book icon**, verify deletion remains separate in the bookshelf card `⋯` menu, then quit and relaunch to confirm preferences and per-Codex metadata persist.

## Independent review and corrections

The independent technical review of `fa81d8f` through `c1e9204` returned **APPROVED WITH MINOR CHANGES**. The owner approved the visual design and authorized the corrections below.

| Finding | Correction and regression coverage |
| :--- | :--- |
| V1 · Existing profiles changed appearance on upgrade | Valid settings files with both appearance fields omitted retain Dark application appearance and Paper manuscript appearance. A new profile starts with System and Follow application theme, which are saved on its first settings write. Explicit legacy mappings and already migrated values retain their meaning. Tests reopen profiles before and after a settings write and verify that malformed settings still require confirmation and retain their original bytes in the recovery backup. |
| V2 · Optional Codex metadata survived a Git update | The renderer now uses the authoritative metadata returned when opening a Codex. The desktop test fast-forwards a disposable Codex Library from a local Git clone with `language` and `cover` removed while the bookshelf still shows its cached card. It checks the returned metadata and cover UI, and verifies that the renderer and native menus follow the application's language on open and when it changes. |
| R1 · Settings dialogs could stack during a Codex Settings lookup | Codex Settings checks again for an open modal after its asynchronous lookup. A gated IPC test opens Application Settings during the lookup and verifies that it remains the only dialog and restores focus on Escape. |
| R2 · Application Settings controls could stay disabled after unrelated work | Completion of a renderer-level working operation refreshes open Application Settings. A gated desktop test opens Settings during a Codex open, observes disabled controls while the operation is pending, then changes language after the controls re-enable. Existing relationship map coverage and a new image-preview check exercise intentional overlays. The latter checks that Escape restores focus to the preview and a second Escape closes it. |
| R6 · Public screenshots exposed temporary path identifiers | The three Application Settings screenshots use synthetic display paths during capture. The actual path display is still exercised by the desktop checks. |

Removed the unused `renameStoryCodex` and `sourceLabel` entries from both locale catalogs after checking static and constructed keys.

## Desktop reliability re-review

The independent targeted re-review of `8a9411e` returned **APPROVED WITH MINOR CHANGES**. It verified the corrections above and reported these four desktop attempts in order.

| Independent run | Result |
| :--- | :--- |
| 1 | Failed in `phase9-settings`. Switching to Light left detail scroll at 0 instead of 140. |
| 2 | 30 passed, 0 failed |
| 3 | 30 passed, 0 failed |
| 4 | Failed in `phase9-settings`. Closing Application Settings left an empty active-element ID instead of `codex-settings-btn`. |

### Focus restoration

The workspace draws its toolbar before the initial record catalog finishes loading. The catalog redraw replaces the toolbar. If it lands while Codex Settings is reading metadata and Application Settings is open, the stored focus target is detached and the rebuilt Settings buttons are disabled by the global busy state. Closing the modal then leaves focus on the document body. Holding both IPC requests and releasing the catalog first reproduced the exact empty-ID failure. Releasing the catalog after the metadata lookup instead restored focus to the generic Application Settings button and still failed the assertion.

Codex Settings keeps its lookup guard without disabling controls rebuilt during the read. A workspace redraw preserves a focused Settings button, and modal close resolves a replaced opener by its ID before trying the fallback. The desktop regression forces the catalog redraw while the metadata lookup is held, waits for the rebuilt sidebar and enabled Application Settings controls, then checks that only Application Settings is open and Escape returns focus to `codex-settings-btn`. [Settings scenario](../test/desktop-settings.js) · [Modal focus restoration](../src/ui/workspace-modal.js)

### Detail-pane scroll

Later CachyOS tracing identified a product redraw race in the rename and language checks. The owner approved the correction in `0ba10db` and reported successful macOS regression verification. The original Light-theme failure remains historically unresolved. [Native Linux investigation](native-linux-verification.md#scroll-preservation)

The reported scroll reset did not recur in the isolated baseline or in 225 traced appearance checks across five runs. The appearance handlers update body classes and Settings controls. The gated save stays at the IPC boundary before publication or catalog reload. The original test installed a gate but could start switching appearance before the debounced save reached it. That is a synchronization gap in the test setup. The original reset remains unexplained, and the investigation did not establish a product scroll defect.

The test now waits for the description's initial resize and sufficient scroll range, edits the focused field, confirms the exact starting offset of 140, and waits for the save request to reach the gate. Each selection must be pressed and Settings controls enabled before Escape. The test checks the draft and the same exact offset after every change, with the save held throughout. [Settings scenario](../test/desktop-settings.js)

### Isolated Electron runs

Each numbered run used a fresh disposable profile. The traced probe repeated the five appearance selections nine times per run. The two focus probes varied when the first record catalog returned. The corrected focus and scroll checks ran separately with the necessary Phase 9 setup.

| Checks in run order | 1 | 2 | 3 | 4 | 5 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Original `phase9-settings` scenario | Pass | Pass | Pass | Pass | Pass |
| Original focus check with redraw after the lookup | Fail | Fail | Fail | Fail | Fail |
| Original scroll check with tracing | Pass | Pass | Pass | Pass | Pass |
| Corrected focus check | Pass | Pass | Pass | Pass | Pass |
| Corrected scroll check | Pass | Pass | Pass | Pass | Pass |

One additional original focus probe redrew the workspace before releasing the metadata lookup and failed with the reported empty ID. The five focus probes with the opposite ordering failed with `app-settings-btn` as the active element.

## Final verification and owner acceptance

Implementation verification ran on macOS arm64 with Node.js 24.14.0 and Electron 45.7.0. Desktop suites ran sequentially against synthetic libraries and disposable profiles. The final independent review of `ab623a1` separately ran the unit suite and two sequential full desktop suites on macOS.

| Check | Result |
| :--- | :--- |
| `npm test` | 81 passed, 0 failed in both implementation and independent verification |
| Implementation desktop runs 1–5 | 30 passed, 0 failed in each run |
| Independent desktop run 1 | 30 passed, 0 failed, exit 0 |
| Independent desktop run 2 | 30 passed, 0 failed, exit 0 |
| `npm audit` | 11 moderate development-only packaging vulnerabilities, exit 1 |
| `npm audit --omit=dev` | 0 vulnerabilities, exit 0 |
| Dependencies | None added |

All 30 scenarios passed in seven consecutive full desktop runs after the final correction. The independent reviewer confirmed the focus-restoration root cause and correction, including the forced catalog redraw and the exact Escape focus target. The reviewer also confirmed that the scroll test waits for the pending autosave and checks the exact scroll position and draft after every appearance change. The original scroll reset remains unexplained.

## Initial local verification of `8a9411e`

Verified locally on macOS arm64 (`Node.js 24.14.0`, `Electron 45.7.0`) against synthetic fixtures and disposable profiles:

| Check | Result | Scope and notes |
| :--- | :--- | :--- |
| `npm test` | 81 passed, 0 failed | The initial independent review through `c1e9204` counted 79. Includes new and returning profile defaults, legacy and current preferences across restarts, and malformed settings recovery. [Settings tests](../test/settings.test.js) · [Recovery test](../test/phase1.test.js) |
| `npm run test:desktop` | 30 passed, 0 failed | Adds the gated modal and Git synchronization regressions to `phase9-settings` and `phase9-returning`, and the image-preview overlay check to `phase8-images`. Existing theme, language, cover, draft, scroll and read-only source assertions still run. [Settings scenarios](../test/desktop-settings.js) · [Image scenarios](../test/desktop-images.js) |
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
- Native CachyOS/Arch Linux and Windows verification were open at Phase 9 closure. The subsequent native CachyOS desktop suite, Arch package build and installed offline probe passed. Interactive Rofi discovery and native Windows verification remain open. [Native Linux verification](native-linux-verification.md)
- Manual screen-reader testing and system-initiated OS shutdown checks remain open from earlier phases.
- Source summaries inspect the cached bookshelf JSON when a NEO source is not currently located on the active machine; once located, folder name, canonical path and live book count update immediately.
