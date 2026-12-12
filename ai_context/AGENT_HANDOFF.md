# Agent handoff

Phase 4 is implemented and paused for owner evaluation. macOS arm64 unit and pinned desktop suites passed. LaunchServices launched and relaunched the locally installed bundle with a disposable profile, including after replacement. Offline Chromium checks preserved the settings, workspace preferences, authored files and NEO fixture. [Verification](../docs/roadmap.md#phase-4--local-installation-and-practical-use)

- Next is the owner's practical evaluation using the README workflows. On CachyOS, check native package build, install, Rofi discovery, Wayland, a restart without internet, upgrade and Pacman removal. On macOS, check Finder and Spotlight discovery. Windows remains deferred. [Installation](../README.md#install-locally)
- Preserve the Antigravity workspace, strictly read-only NEO boundary, one active NEO Library, and Codex ownership enforced in the main process and store.
- See [open checks](CURRENT_STATE.md#verification-and-open-checks) and [future priorities](../docs/roadmap.md#future-priorities).
