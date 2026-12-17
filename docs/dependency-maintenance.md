# Dependency and packaging maintenance

**Status: implemented, owner approved the electron-builder 27 prerelease.** Local commit, not pushed. Verified on native CachyOS x86-64 only.

## Before and after

| Measure | Before (electron-builder 26.18.0) | After (27.0.0-alpha.17) |
| --- | --- | --- |
| Installed packages (`npm ci`) | 286 | 209 |
| Advisories, `npm audit` | 12 moderate | 0 |
| Advisories, `npm audit --omit=dev` | 0 | 0 |
| Deprecation warnings | `inflight`, `rimraf@2.6.3`, `glob@7.2.3`, `boolean` | none |
| Blocked install scripts | `electron-winstaller@5.4.0` | none (`npm install-scripts ls`: no unreviewed scripts) |
| Install-script policy | Blocked by npm default | Unchanged. No package is allowed and no global allowance exists. |

## Dependency chains (before)

- `electron-builder` 26.18.0 → `app-builder-lib` → `@electron/asar` 3.4.1 (exact pin) → `glob` 7 → `inflight`; `minimatch` 3.
- `app-builder-lib` → `@electron/universal` 2.0.3 → `@electron/asar` 3.x, `minimatch`.
- `app-builder-lib` → `@electron/get` 3 → optional `global-agent` → `boolean`, `roarr`.
- `app-builder-lib` → `semver ~7.7.3` (advisory range 7.0.0–7.8.5).
- `electron-builder-squirrel-windows` → `electron-winstaller` 5.4.0 → `temp` → `rimraf` 2.6.3 → `glob`; install script `select-7z-arch.js`.

The stable 26.x line (latest 26.18.1) keeps all of these. Overriding `glob` or `rimraf` would break the older APIs those packages call, so no override was tried. `npm audit fix --force` would only have proposed the older electron-builder 25.1.0.

## Change

- `electron-builder` 26.18.0 → 27.0.0-alpha.17. It uses `@electron/asar` 4.3.4, `@electron/get` 5.1 and no Squirrel.Windows package, which removes all four deprecations and the install script.
- New override `app-builder-lib → semver 7.8.6`. `app-builder-lib` pins `~7.7.3`, which is inside the ReDoS advisory range, and 7.8.6 is the patched release of the same major version. The override is scoped to the builder. The existing `tar 8.0.2` override stays because `node-gyp` 12 (via `@electron/rebuild`) still asks for the vulnerable `tar` 7.
- `package.json` `build` migrated with `electron-builder migrate-schema`: `mac.identity` and `mac.hardenedRuntime` moved under `mac.sign`, `win.signAndEditExecutable: false` became `win.sign: false`, and `files` moved to `fileOptions.files`. Fuses, icons, targets and the app ID are unchanged. `publish: null` was added afterwards.

## electron-winstaller install script

`select-7z-arch.js` copies a bundled `7z` binary within the package's own `vendor/` folder for the Squirrel.Windows installer. NEO Codex uses the default NSIS target, so the script was never needed and stayed blocked. The package is no longer installed.

## Verification (native CachyOS x86-64, Node 26.15.0, Electron 45.7.0)

- Clean `npm ci`: 209 packages, 0 vulnerabilities, no deprecations, no install-script warning.
- `npm test`: 113 passed, 1 macOS-specific skip.
- `npm run test:desktop` with `NEO_CODEX_TEST_TIMELINE_MEASURE=1`: 41 of 41 scenarios passed. The documentation measurement and the Relationship benchmarks are application-code measurements and ran unchanged. The build tool does not ship in the application.
- `npm run package -- --linux --x64` succeeded. `makepkg` built `neo-codex-0.4.0-1-x86_64.pkg.tar.zst` from the PKGBUILD.
- The packaged binary launched with a disposable profile, loaded `codex://app/index.html` and showed the library setup screen.
- `git diff --check` clean.

## Remaining risks and open checks

- **Temporary pin.** `electron-builder` 27.0.0-alpha.17 is a prerelease, pinned explicitly and exactly in `package.json`. It stays only until a suitable stable release is available. Then move to it and drop the `semver` override if `app-builder-lib` no longer pins a vulnerable range.
- **Unverified:** macOS (ad hoc signing, the `mac.sign` migration, the tightened default entitlements) and Windows builds. v27 always edits Windows executable resources, which `signAndEditExecutable: false` previously skipped.
- v27 infers an update feed from the Git remote and would write `app-update.yml`. `build.publish` is set to `null`, and the generated Linux `app.asar` and package resources contain no `app-update.yml`. The application contains no updater and makes no network requests.
- Electron 45.7.0 and markdown-it 15.0.3 are deliberately unchanged. Newer releases exist (45.8.1, 15.1.0) but have no advisories.
