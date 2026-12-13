# Phase 7 verification and owner acceptance

The owner authorized Custom and Parallel Timelines after Phase 6 closed in `a13eff0`. Phase 7 supports planning before a manuscript exists and using the same events as references while writing. Following the filter fix in `26e1b0b`, the Timeline workspace was refined for streamlined inline chronological outlining and uncluttered navigation, and the owner approved the Timeline UI and interaction design. [Architecture](architecture.md#custom-and-parallel-timelines)

## Targeted re-review and owner acceptance

**Phase 7 is complete.** The independent targeted re-review of `187098d` returned **APPROVED** with no remaining blocking defects. The owner approved Phase 7 and reported the independently verified baseline.

- **69** passing unit tests.
- **26** passing Electron desktop scenarios.
- **11** moderate development-only packaging vulnerabilities.
- **Zero** production dependency vulnerabilities.

The remaining observations and verification gaps are recorded under [Limits and open checks](#limits-and-open-checks).

## Independent technical review

The independent review of `896b046` returned **REVISION REQUIRED**. It reproduced a Relationships filter renderer crash and identified a duplicate-event path after a catalog reload failure. It also found that normal closure bypassed draft safeguards and reported one failed manuscript restore out of four desktop runs. The review passed all 69 unit tests and reported 11 moderate development dependency findings and zero production findings.

### Relationships filter and search

The new Chromium pointer test on the original Relationships handler opened the disclosure and pressed checkbox label text. The renderer exited with `reason: 'crashed', exitCode: 5`. As in `26e1b0b`, a label press could blur the summary without a new focus target. Closing the disclosure during that transition removed the hit target while Chromium was processing the press. The corrected handler closes on focus moving to a known outside target. Outside clicks dismiss after the press and Escape returns focus to the summary. Native pointer toggles also exposed stale connector paths after relayout. Redrawing now replaces the previous paths.

A separate pre-fix run reached the Relationships search and showed the original handler dismissing the no-results message when its nonfocusable text was pressed. The search now uses the same focus-loss rule and post-press outside dismissal. The regression covers pressing the no-results text, selecting a result with a real pointer and using the existing keyboard search path. The other focus-loss handlers were checked. Timeline already uses guarded disclosure dismissal, the workspace tabs only update their tab indices, comboboxes retain focus when pressing an option and defer other blur cleanup, and record field blur schedules or starts saves.

### Quick-entry recovery

The event write, membership write and catalog refresh are separate stages. A failed event write retains the draft. A membership failure retains the saved event ID and only retries the membership and subsequent refresh. After both writes succeed, a failed refresh retains the same ID and offers a reload-only retry. The saved title, date and time remain visible during recovery. The injected-failure test fails the refresh twice after successful writes and asserts one event write, one membership write, the original UUID and exactly one occurrence of that UUID in the target timeline.

### Shutdown and preferences

Ordinary window closure and application quit wait for queued authored writes and reuse the workspace draft checks. A submission that writes several records in sequence can finish all its writes before closing. The author can cancel and resume an unsaved entity or quick-entry draft. Leaving a pending membership after confirmation keeps the event in Main Timeline and Events. The macOS window-close test checks that closing the window leaves the process available, and the application-quit tests exercise cancellation and confirmed exit separately. The app captures current machine-local preferences before allowing closure and waits for accepted mutation requests. See the [close and quit lifecycle](architecture.md#orderly-window-close-and-application-quit).

The original parallel viewport could lose a last zoom or pan if quit occurred before its scheduled animation-frame callback submitted the preference. A scratch run of `896b046` held that frame and used ordinary Electron quit. The saved span stayed at about 392.4 minutes after a second zoom. The regression with the fix uses the same held frame and checks the smaller span on disk immediately after closure. The manuscript regression also holds the final selection and filter IPC write across the quit request, then verifies its publication and restores the same selection and filter in a new Electron process. The manuscript test also waits for the actual loading status to clear before pressing filters.

## Try it locally

1. Open a disposable standalone Codex and choose **Timeline**. Click **+ Add event**, enter a sequence of dated (`2020-12-08`), timed and undated planning notes directly in the inline row, and press **Enter** after each note. Check that the title and time clear while the date stays ready for the next beat and focus returns to the title field. Open **Events** and check that each quick-created item is an ordinary event editable in the full event editor.
2. Open the header `⋯` menu and create a manual timeline, then add quick events directly inside it. Check that the events appear in Main Timeline and Events. Use `⋯ → Add existing entry` to add an entry to a second timeline, edit the date in Events and revisit both tracks. Hover or focus an entry row and use its `⋯` menu (or right-click) to add to another timeline or remove explicit membership.
3. In a Codex using a disposable manuscript, create an entity-based timeline for a character, location or object with recognized manuscript mentions. Check the mention labels, `Automatic` / `Manually added` origin markers and explicitly related events. Add an automatic entry manually and remove the explicit membership from its row `⋯` menu. From manuscript structure, try **Add to timeline** on a chapter or scene.
4. Choose **Compare timelines** and select two tracks. Move one up, switch Main on and off, and compare a shared entry with independent entries at the same recorded time. Try the date field, **Find entry**, zoom, horizontal scroll and the pan slider. Focus the chart and use the Left and Right arrow keys. Open a cluster and follow an entry into its details. Return to Timeline and check the tracks and viewport.
5. Try one day with several exact times and a date-only entry. Then compare a range that spans several millennia. Check **Undated** below the tracks, the date-only shading and the chronological list alternative. Try Paper, Night and Light in English and Swedish. Restart and reopen the same Codex to check the local view settings.

## Verification

- `npm test` passed **69 unit tests**. Coverage includes additive persistence, ownership, revision conflicts, failed publication, missing references, deletion preserving authorship, manuscript relinking, mention aliases and event associations, precision and viewport calculations, and stable ordering, including independently created positions that tie.
- Finalization retained all **23 baseline desktop scenarios** and added **3 shutdown scenarios** on macOS arm64 with Node 24.14.0 and Electron 45.7.0. All **26 scenarios** passed in two complete finalization runs, including real-pointer and keyboard coverage, failure injection, orderly close and quit, preference restoration and the existing authored-data and NEO source integrity checks. Each run used disposable libraries and application profiles.
- The initial desktop sweep passed **22 Electron scenarios** on macOS arm64 with Node 24.14.0 and Electron 45.7.0. It covered timeline authoring, membership, standalone event planning, write-failure recovery, comparison controls, keyboard focus, Chromium accessibility-tree semantics, themes, languages and restart restoration. The filter-label regression below escaped that sweep.
- `npm audit` reported 11 moderate development-only packaging dependency findings. `npm audit --omit=dev` reported zero vulnerabilities. The dependency and packaging configurations are unchanged.

### Filter-label crash during owner evaluation

On the pre-fix build, open **Timeline** in a disposable standalone Codex, create an empty manual timeline, open **Entry type**, then click the text of **Event** beside its checkbox. The window goes blank and the macOS window controls remain. The regression test also triggers the crash with the **Chapter** label on pre-fix commit `f17116e`.

The filter's `focusout` handler closed the native `<details>` even when the pointer press moved focus away from the summary without a new focus target. Pressing the label text produced that transition. The handler hid the label while Chromium was still processing the mouse press. Chromium's selection code then tried to compute a position for the hit target inside the now-closed disclosure and trapped in `blink::HitTestResult::GetPosition()`. The macOS evaluation and disposable reproduction reports have matching native stack offsets. Symbolication used the matching macOS arm64 symbols. [Electron 45.7.0 release and symbols](https://github.com/electron/electron/releases/tag/v45.7.0)

The disposable run captured this main-process diagnostic and an empty renderer JavaScript exception list.

```text
Desktop renderer exited { reason: 'crashed', exitCode: 5 }
```

Dismissal on focus loss now requires a known focus target outside the disclosure. Clicks elsewhere in the timeline panel dismiss the menu after pointer-down processing. The fix applies to the shared Main and custom list filters. The comparison track picker has no focus-loss handler that closes its disclosure. The regression coverage uses real Chromium mouse presses on label text in the list filters and comparison picker, and fails immediately if the renderer exits.

The desktop regression exercises every available book, entry type, character, location and object option, along with per-menu clearing, multi-selection and global reset. It covers newly created empty and populated manual and entity-based timelines in both standalone and NEO-connected Codices. It also checks switches through Main and comparison, dated and undated comparison content, restart restoration, and byte-for-byte preservation of disposable authored and source files during browsing. The owner's libraries and app profile were outside the test runs.

After the filter correction and UI/UX refinement, the complete suites passed **69 unit tests** and **23 desktop scenarios** on macOS arm64 with Node 24.14.0 and Electron 45.7.0. The desktop run includes focused regression checks for inline event quick entry in Main, manual, entity-based and standalone timelines; date-only/undated creation; sequential entry with retained date, cleared time and preserved scroll; Enter-key submission and focus restoration; duplicate submission blocking; failed event writes; failed membership writes and same-ID recovery; unsaved input confirmation on navigation; discoverability when hidden by active filters or collapsed undated disclosures; appearance in Events and Main; and zero unexpected JavaScript exceptions or renderer exits.

## Measurements

The renderer benchmark in `test/desktop-timeline-measure.js` uses production chart code and synthetic chronology. It times opening through the next animation frame and layout read, then times a keyboard pan one frame after zooming. Five samples per case follow three warm-up runs. Entry counts are unique before track overlap. The samples include long titles and undated entries. Timings include animation-frame scheduling and exclude filesystem I/O, manuscript indexing, manuscript projection and mention matching, and initial record loading.

| Synthetic chronology | Tracks | Fit markers | Open median / max | Pan median / max |
| --- | ---: | ---: | ---: | ---: |
| 36 entries over hours | 3 | 35 | 11.1 / 11.6 ms | 8.2 / 8.5 ms |
| 3,000 entries over 8,500 years | 8 | 256 | 12.5 / 19.1 ms | 9.5 / 10.8 ms |
| 10,000 entries, mostly coincident | 8 | 24 | 9.9 / 10.4 ms | 9.1 / 9.7 ms |

## Screenshots

All ten views were checked for public repository use. They use synthetic story data, disposable Electron libraries and disposable profiles. The connected Timeline and Relationships captures were regenerated after sanitizing their shared fixture.

| View | Capture |
| --- | --- |
| Main Timeline | [Main Timeline](phase-7-screenshots/main-timeline.png) |
| Inline quick entry | [Inline quick entry](phase-7-screenshots/quick-entry-timeline.png) |
| Custom lists | [Manual](phase-7-screenshots/manual-timeline.png) · [Entity-based](phase-7-screenshots/entity-timeline.png) |
| Before the manuscript | [Standalone world-history planning](phase-7-screenshots/world-history-planning.png) |
| Shared axis | [Within a day](phase-7-screenshots/parallel-day.png) · [Across millennia](phase-7-screenshots/parallel-millennia.png) |
| Dense and undated entries | [Dense cluster](phase-7-screenshots/parallel-dense-undated.png) · [Undated entries](phase-7-screenshots/parallel-undated.png) |
| Light and Swedish | [Parallella tidslinjer](phase-7-screenshots/parallel-light-sv.png) |

## Limits and open checks

- The Gregorian range is **0001-01-01 through 9999-12-31**, with optional **HH:mm** wall-clock precision. BCE, year zero, five-digit years and fictional calendars are outside the current date model. Date-only shading indicates possible placement within a day. There are no durations.
- Extremely dense or coincident entries still cluster at maximum zoom. Click a cluster for paginated details with full titles. The chart draws connectors for shared visible single markers. Labels can truncate in tight space. Find results show the first 50 matches and accept a more specific query.
- Concurrent Git edits to the same timeline's sorted `entryIds` can merge or require ordinary Git conflict resolution. Conflict markers are reported as a record conflict, while unrelated records remain usable.
- Entity-based timeline membership searches the available manuscripts in the whole Codex. The list's entity filter respects the entity's book associations and can exclude a mention that qualifies for timeline membership.
- Parallel plotting bounds visible marker controls with clusters and zoom and indexes selected tracks in memory. The independent review's separate synthetic Node projection test used 3,000 scenes of 30 blocks each. Mention matching took about 22 ms for one track, 75 ms for four and 136 ms for eight. The chart benchmark excludes that projection cost. Individual lists still render their full chronology. Manuscript mentions depend on source availability and index refresh. Refresh the workspace after external manuscript changes.
- Event and membership writes are sequential. If the process is interrupted between those writes, the saved event remains in Main Timeline and Events for later addition. Orderly closure waits for an in-progress save. Forced termination, operating-system crashes and power loss are outside that protection.
- An unresponsive renderer that stays running can leave orderly close or quit pending indefinitely because the main process waits for a reply without a timeout. If the renderer process exits while a close request is pending, the main process proceeds after draining accepted writes.
- If a Timeline quick-entry draft and an entity draft coexist, the checks run sequentially. Confirming discard of the quick-entry draft can clear it before the entity prompt appears. Canceling at the second prompt can therefore keep the workspace open after the first draft was discarded.
- System-initiated shutdown remains untested. The desktop scenarios cover ordinary window close and application quit.
- The exact cause of the earlier intermittent manuscript preference restoration failure remains unconfirmed. The verified regression covers a held preference write across quit and restoration in a new process.
- Native CachyOS and Windows acceptance and manual screen-reader testing remain open. Local macOS and CachyOS packaging are carried forward without a Phase 7 packaging change.
