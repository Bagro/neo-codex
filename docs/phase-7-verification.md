# Phase 7 verification and owner evaluation

The owner authorized Custom and Parallel Timelines after Phase 6 closed in `a13eff0`. Phase 7 supports planning before a manuscript exists and using the same events as references while writing. The implementation is ready for hands-on owner evaluation. [Architecture](architecture.md#custom-and-parallel-timelines)

## Try it locally

1. Open a disposable standalone Codex and choose **Timeline**. Create a dated historical event and an undated planning note with **New event**. Open **Events** and check that both use the same event editor. Add optional books and manuscript links later when the manuscript exists.
2. Create a manual timeline and an event from it. Check the event in Main and Events. Use **Add existing entry** to add the same event to a second timeline. Edit the date in Events and revisit both tracks. Rename, move or delete the first timeline through **More actions**. The event stays in Main.
3. In a Codex using a disposable manuscript, create an entity-based timeline for a character, location or object with recognized manuscript mentions. Check the mention labels and its explicitly related events. Add an automatic entry manually and remove the explicit membership. The automatic entry remains. From manuscript structure, try **Add to timeline** on a chapter or scene.
4. Choose **Compare timelines** and select two tracks. Move one up, switch Main on and off, and compare a shared entry with independent entries at the same recorded time. Try the date field, **Find entry**, zoom, horizontal scroll and the pan slider. Focus the chart and use the Left and Right arrow keys. Open a cluster and follow an entry into its details. Return to Timeline and check the tracks and viewport.
5. Try one day with several exact times and a date-only entry. Then compare a range that spans several millennia. Check **Undated** below the tracks, the date-only shading and the chronological list alternative. Try Paper, Night and Light in English and Swedish. Restart and reopen the same Codex to check the local view settings.

## Verification

- `npm test` passed **69 unit tests**. Coverage includes additive persistence, ownership, revision conflicts, failed publication, missing references, deletion preserving authorship, manuscript relinking, mention aliases and event associations, precision and viewport calculations, and stable ordering, including independently created positions that tie.
- `npm run test:desktop` passed **22 Electron scenarios** on macOS arm64 with Node 24.14.0 and Electron 45.7.0. The suite exercises timeline authoring, manual and derived membership, standalone event planning, write-failure recovery for a saved event, comparison controls, keyboard focus, Chromium accessibility-tree semantics, themes, languages and restart restoration. The runner compares disposable NEO source trees byte-for-byte, and comparison browsing is checked against an authored Codex snapshot.
- `npm audit` reported 11 moderate development-only packaging dependency findings. `npm audit --omit=dev` reported zero vulnerabilities. The dependency and packaging configurations are unchanged.

## Measurements

The renderer benchmark in `test/desktop-timeline-measure.js` uses production chart code and synthetic chronology. It times opening through the next animation frame and layout read, then times a keyboard pan one frame after zooming. Five samples per case follow three warm-up runs. Entry counts are unique before track overlap. The samples include long titles and undated entries. Timings include animation-frame scheduling and exclude filesystem I/O, manuscript indexing and initial record loading.

| Synthetic chronology | Tracks | Fit markers | Open median / max | Pan median / max |
| --- | ---: | ---: | ---: | ---: |
| 36 entries over hours | 3 | 35 | 11.1 / 11.6 ms | 8.2 / 8.5 ms |
| 3,000 entries over 8,500 years | 8 | 256 | 12.5 / 19.1 ms | 9.5 / 10.8 ms |
| 10,000 entries, mostly coincident | 8 | 24 | 9.9 / 10.4 ms | 9.1 / 9.7 ms |

## Screenshots

All views use disposable Electron libraries and profiles.

| View | Capture |
| --- | --- |
| Main Timeline | [Main Timeline](phase-7-screenshots/main-timeline.png) |
| Custom lists | [Manual](phase-7-screenshots/manual-timeline.png) · [Entity-based](phase-7-screenshots/entity-timeline.png) |
| Before the manuscript | [Standalone world-history planning](phase-7-screenshots/world-history-planning.png) |
| Shared axis | [Within a day](phase-7-screenshots/parallel-day.png) · [Across millennia](phase-7-screenshots/parallel-millennia.png) |
| Dense and undated entries | [Dense cluster](phase-7-screenshots/parallel-dense-undated.png) · [Undated entries](phase-7-screenshots/parallel-undated.png) |
| Light and Swedish | [Parallella tidslinjer](phase-7-screenshots/parallel-light-sv.png) |

## Limits and open checks

- The Gregorian range is **0001-01-01 through 9999-12-31**, with optional **HH:mm** wall-clock precision. BCE, year zero, five-digit years and fictional calendars are outside the current date model. Date-only shading indicates possible placement within a day. There are no durations.
- Extremely dense or coincident entries still cluster at maximum zoom. Click a cluster for paginated details with full titles. The chart draws connectors for shared visible single markers. Labels can truncate in tight space. Find results show the first 50 matches and accept a more specific query.
- Parallel plotting bounds the number of visible marker controls using clusters and zoom, but still indexes selected tracks in memory. Individual chronological lists use the existing full list rendering. Manuscript mentions depend on availability and the existing index refresh behavior. Refresh the workspace after external manuscript changes.
- A custom-timeline event save writes the event first and membership second. A failed membership write leaves the event saved and offers a retry for the same ID. If the process exits between writes, the event remains in Main and Events for later addition.
- Native CachyOS and Windows acceptance and manual screen-reader testing remain open. Local macOS and CachyOS packaging are carried forward without a Phase 7 packaging change.
