# Agent handoff

The owner approved Phase 0 and authorized Phase 1. The owner-approved Phase 1 revisions are ready for a second owner evaluation. [Current state](CURRENT_STATE.md) · [Decisions](DECISIONS.md)

- The project checkout tracks GitHub `origin/main`. If a required Git operation is blocked by sandbox permissions, request elevation for that operation in this checkout. [Current state](CURRENT_STATE.md)
- Launch instructions for the pinned macOS development build and local library selection are in the [README](../README.md#launch-on-macos).
- The first-launch, relaunch and existing-library smoke scenarios passed with pinned Electron 45.7.0 on macOS arm64. Source libraries were synthetic. [Current state](CURRENT_STATE.md)
- Outstanding Phase 1 checks include Linux and Windows desktop smoke tests, native packaging and offline launch on all target platforms, and full disposable-library runs against both pinned NEO releases. Verify live provider behavior before claiming provider support. [Roadmap](../docs/roadmap.md#phase-1--read-only-bookshelf-and-manuscript)
- Wait for owner evaluation before Phase 2. Obtain owner approval before adding a native dependency for placeholder detection. [Availability findings](../docs/neo-integration.md#phase-1-implementation-findings)
