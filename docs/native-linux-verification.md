# Native Linux verification

**Accepted and complete.** The owner approved the cross-platform reliability corrections in `0ba10db` and reported successful macOS regression verification after the CachyOS corrections.

Native CachyOS verification passed with 95 unit tests and one intentional macOS-specific skip, plus 34/34 desktop scenarios in each of three consecutive runs. The Arch package build and offline installed-application probe both passed.

The later independent review of the Phase 9.1 Part 5 correction at `141a67c` verified 105 passing unit tests with one macOS-specific skip, all 34 desktop scenarios and both graph benchmarks on native CachyOS. Native macOS regression verification for Part 5 and Windows verification remain outstanding and non-blocking. [Part 5 independent verification and closure](phase-9.1-part5-review.md#focused-independent-re-review-of-141a67c)

CachyOS x86-64, Hyprland with native Wayland, Node.js 26.15.0, npm 12.2.3 and the repository's pinned Electron 45.7.0. All automated library tests used synthetic data and disposable profiles. The installed package was left in place.

## Scroll preservation

The native baseline reproduced the zero offset at the rename assertion. A traced rerun reached the same failure at the language assertion. The trace showed a 1060 × 731 renderer viewport, an applied offset of 140, and a 681 px high detail pane. During workspace reconstruction the textarea initially had no measured height and the detail pane had zero scroll range. Chromium clamped the restored offset to 0. Once the animation frame sized the textarea to 2342 px, the pane's scroll height rose to 2880 px and the stored offset could be applied.

Returning from Books and the manuscript reader rebuilds Characters before rename. Rename updates the title in place. A language change explicitly rebuilds the workspace. Catalog refreshes use the same draw path. The description survived each redraw, and the trace showed the stored 140 reaching the restore function. Changing modal focus could not create the missing scroll range. Modal focus restoration already uses `preventScroll`, and the scenario still checks the exact focus target on close.

The product now sizes the attached description textarea before registering and restoring detail scroll, within the same draw. The desktop scenario checks 140 immediately on return to Characters, after rename and after the language change before any optional screenshot. Appearance checks still gate autosave and assert 140 after each selection. The Phase 9 Light-theme incident cannot be attributed conclusively to this mechanism because it did not reproduce under the earlier tracing. [Phase 9 investigation](phase-9-verification.md#detail-pane-scroll)

## Test harness corrections

- The story-date timezone test now writes its formatted date and numeric age directly to stdout. This bypasses console inspection, which added ANSI color around the age, and allows an exact output comparison regardless of terminal color settings.
- Responsive checks use Chrome DevTools Protocol desktop viewport metrics at the requested dimensions. Hyprland could leave the native test window narrow after `BrowserWindow.setSize` requested the wide bounds. The assertions still exercise resizing, layout and interaction in the renderer.
- The smoke harness keeps renderer scheduling active for hidden test windows. Timeline interactions that depend on animation frames keep their mapped window visible. A native run stalled when the test hid the window before comparing timelines. Even with background throttling disabled, another redraw left a connected ruler with no axis label or markers until the hidden-window dependency was removed.

## Graphics and expected diagnostics

The native runner invoked the pinned binary with `--ozone-platform=wayland` and inherited the live Wayland socket. The Chromium warning comes from the Wayland surface factory and appeared in both failing and passing Settings runs. The measured scroll range and test window scheduling explain the observed failures without a backend comparison. GPU acceleration and Chromium security settings were left at their defaults.

The suite intentionally exercises negative IPC paths such as conflicts, nonempty destination rejection, and unavailable synthetic manuscript files. The hostile manuscript fixture deliberately triggers a CSP rejection of an inline event handler. Unexpected renderer errors, JavaScript exceptions, assertion failures and scenario exits remain failures.

For a run from a TTY, export the Wayland socket and session type from the live graphical session. The runner's `NEO_CODEX_TEST_ELECTRON` override accepts the path to an executable wrapper. Use the absolute checkout path in the wrapper so it launches the pinned Electron directly:

```sh
#!/bin/sh
exec /absolute/path/to/neo-codex/node_modules/electron/dist/electron --ozone-platform=wayland "$@"
```

With that wrapper marked executable, run `NEO_CODEX_TEST_ELECTRON=/path/to/wrapper npm run test:desktop`.

## Package and practical use

The owner reported building, installing and using NEO Codex on CachyOS under Hyprland. The installed app worked in practical use despite the Vulkan diagnostic. The owner reported ANSI color around the numeric age and a passing unit run with `env -u FORCE_COLOR NO_COLOR=1 npm test`. The two Settings failures preserved the description and reported 0 instead of 140. The earlier attempts with `ELECTRON_OZONE_PLATFORM_HINT=x11` and an npm-script `--disable-vulkan` argument did not establish a backend change.

A fresh `makepkg` run from a temporary copy built `neo-codex-0.4.0-1-x86_64.pkg.tar.zst` with the corrected sources and the existing PKGBUILD. `makepkg` finished successfully after a `libfakeroot internal error: payload not recognized!` warning during package tidying. Inspection confirmed a readable archive and package metadata, a root-owned 4755 Chromium sandbox helper, and the launcher, desktop entry and icon. The packaged workspace module matched the corrected source byte for byte. The separately installed application was left in place. The installed desktop file passed `desktop-file-validate`. Interactive Rofi discovery remains unverified because Rofi was unavailable on the test host.

The existing installed package was launched with a disposable XDG configuration and synthetic libraries. Chromium reported the effective `--ozone-platform=wayland` argument, and Hyprland reported `xwayland=false` for its window. With Chromium set offline, the package reloaded, opened the configured Codex and read synthetic manuscript prose. DevTools recorded zero HTTP(S) requests. Both library trees matched their initial snapshots. The Vulkan diagnostic also appeared during this successful probe.

## Verification runs

| Run | Result |
| --- | --- |
| Desktop baseline in the automation sandbox | 0/1 passed. Chromium sandbox initialization hit a restricted system call. |
| Desktop baseline outside the automation sandbox with only `WAYLAND_DISPLAY` set | 0/1 passed. Electron selected X11 in the TTY environment, which had no X server. |
| Desktop baseline with an explicit native Wayland argument | 0/1 passed. Settings failed at rename, 0 instead of 140. |
| Desktop Wayland baseline with temporary renderer tracing | 0/1 passed. Rename passed on this run. Language failed, 0 instead of 140. |
| Desktop with synchronous textarea sizing | 0/1 passed. Exact Settings scroll checks passed. The wide native window resize timed out. |
| Desktop with renderer viewport sizing | 6/7 passed. Planning timed out waiting for markers after hiding the timeline window. |
| Desktop with renderer background throttling disabled | 6/7 passed. Planning reached the later exact-marker check and timed out. |
| Desktop with initial Timeline viewport fixed at 1060 × 760 | 6/7 passed. The exact-marker check still timed out. The ruler had width 804 with no axis label and no markers. |
| Desktop with Timeline kept visible | 30/31 passed. Overview compared a reset zoom measured at the initial native viewport height with a reset at the emulated height. The test now compares identical viewport dimensions. |
| Desktop final run 1 | 34/34 passed. |
| Desktop final run 2 | 34/34 passed. |
| Desktop final run 3 | 34/34 passed. All three final runs were consecutive on native Wayland. |
| Forced-color unit baseline in the automation sandbox | Failed in four test files including the story-date test. The sandboxed summary reported file-level results. The owner isolated the numeric ANSI output on the native baseline. |
| `npm test` | 95 passed, 1 intentional macOS path skip, 0 failed. |
| `FORCE_COLOR=1 npm test` | 95 passed, 1 intentional macOS path skip, 0 failed. |
| `npm audit` in the automation sandbox | Registry DNS failed. |
| `npm audit` with registry access | 12 moderate development-only packaging advisories. npm reports exit 1 for the advisories. |
| `npm audit --omit=dev` | Zero production vulnerabilities across three runs. |
| `git diff --check` | Passed. |
| Temporary PKGBUILD build and archive inspection | Passed with the fakeroot diagnostic described above. |
| Installed package metadata check | The sandbox translated system ownership to 65534 and reported UID/GID differences. Outside the automation sandbox, Pacman verified 89 files with zero alterations and the sandbox helper was 4755, owned by root. |
| Installed offline probe 1 | Inconclusive. The helper checked the wrong DevTools port file location. |
| Installed offline probe 2 | Inconclusive. Reading the process title through `/proc` did not verify the effective argument. |
| Installed offline probe 3 | Passed. Chromium and Hyprland confirmed native Wayland. Offline reload and manuscript read passed with both fixture trees unchanged. |

## Remaining verification

Interactive Rofi discovery and native Windows verification remain outstanding. Manual screen-reader testing and system-initiated shutdown also remain open. Package replacement and removal were outside this run.
