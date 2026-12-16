# Phase 10 · Documentation: implementation and verification

**Status: implemented, awaiting owner evaluation and independent technical review.** The work follows the [approved plan](phase-10-plan.md) and its amendments. The phase is not closed.

## What was built

- A **Documentation** tab (**Dokumentation**) in every Codex: a searchable document list with a book filter, and a document view with title, book links, timeline associations and text.
- Automatic saving after a 450 ms pause and at least every five seconds during continuous writing. Leaving a document, the tab or the window saves first.
- **Edit**, **Preview** and **Split** modes. The chosen mode is a local preference.
- Manual associations with existing events, dates and periods. Dates and periods can also be placed on chosen custom timelines.
- Document rows on the Main Timeline and chosen custom timelines, a separate period-bar layer in comparison view, and document links wherever a referenced event appears, including its own page.
- Revision conflicts with *Keep local changes*, *Use external version*, *Save mine as new document* and *Continue editing*. A removed file offers a replacement.

## Storage example

`codices/<codex-id>/documents/7d1c0a52-3b7e-4c1a-9f0e-2a6d5b8c4e11.md`, with synthetic data:

```markdown
---
{
  "version": 1,
  "id": "7d1c0a52-3b7e-4c1a-9f0e-2a6d5b8c4e11",
  "codexId": "1f0b2c9a-6d3e-4a58-8b71-0c4e9a2d7f35",
  "title": "The fall of Varn bridge",
  "bookIds": ["5c4404ce-0919-5d4f-9b78-ce8879a49726"],
  "chronology": [
    { "kind": "event", "eventId": "a3e1d7c4-92b6-4f0a-8c5d-1e7b3a9f2d60" },
    { "kind": "moment", "moment": { "date": "0412-03-05", "time": "06:30" }, "timelineIds": [] },
    { "kind": "period", "start": { "date": "0380-01-01" }, "end": { "date": "0412-12-31" },
      "timelineIds": ["f6dd7a59-a135-455e-b19f-ce48cb5ea9a3"] }
  ]
}
---

The guild refused to pay for repairs.

- The bridge stays in ruins through the later books.
```

The file on disk uses two-space JSON indentation with one value per line; arrays are condensed here.

## Decisions made during implementation

| Decision | Reason |
| --- | --- |
| Documents are not a record collection. | Record loading, layout migration and older builds are unaffected. |
| `markdown-it` 15.0.3 (MIT) is the one runtime dependency. | A smaller candidate took 36 s on a 90,000-character adversarial input. `markdown-it` stayed under 50 ms on the same samples. Its own dependencies are MIT, BSD-2-Clause and Python-2.0 (`argparse`, used only by its command line). |
| The preview builds DOM nodes from parser tokens. | No HTML string is ever assigned to the page, and the Content Security Policy is unchanged. |
| Links show their address as text. Images show their description and address. | No navigation, network request or local file access from document content. |
| A copy or replacement keeps the references of its original. | Without this, *Save mine as new document* failed when a referenced event or timeline had been removed. New references are still validated. |
| New libraries get `*.md text eol=lf`. | Stable bytes across platforms. Existing libraries are left as authored. |
| Tabs move to their own row below 961 px (before: 721 px), and are no longer centered below 1201 px. | The ninth tab squeezed the story title to nothing at about 1060 px. **This changes the header in every view.** |

## Screenshots

All use synthetic data.

| | |
| --- | --- |
| Split view | ![Split view](phase-10-screenshots/documentation-split.png) |
| Light theme | ![Light theme](phase-10-screenshots/documentation-split-light.png) |
| Swedish | ![Swedish](phase-10-screenshots/documentation-swedish.png) |
| Associations | ![Associations](phase-10-screenshots/documentation-associations.png) |
| Period dialog | ![Period dialog](phase-10-screenshots/documentation-period-dialog.png) |
| Main Timeline | ![Main Timeline](phase-10-screenshots/documentation-main-timeline.png) |
| Comparison | ![Comparison](phase-10-screenshots/documentation-comparison.png) |

## Verification

Run on native CachyOS x86-64 under Wayland with Node 26.15.0 and Electron 45.7.0, using disposable libraries and profiles.

| Check | Result |
| --- | --- |
| `npm test` | 114 tests: 113 passed, 0 failed, 1 macOS-specific skip. |
| `NEO_CODEX_TEST_TIMELINE_MEASURE=1 npm run test:desktop` | 41 of 41 scenarios passed: 34 existing and 7 new. Timeline and both relationship benchmarks ran. |
| `npm audit --omit=dev` | 0 vulnerabilities. |
| `npm audit` | 12 moderate, all in development packaging dependencies, as before this phase. |
| `git diff --check` | Passed. |
| Package build (`electron-builder --dir`) | Succeeded. `app.asar` contains the parser, its dependencies and their licences. The packaged application was not launched. |

Existing expectations changed in two places: the tab lists now include Documentation, and new libraries now have the Markdown line in `.gitattributes`.

Screenshots were captured with Electron forced to X11, because a second capture hangs under this Wayland session. A full desktop run with X11 and every suite's screenshots enabled failed in the older `phase8-images` scenario. That scenario passed in the normal full run, and the failure was not investigated.

### Measurements

With 502 documents: listing 101 ms, one search keystroke 12 ms.

| Document | Characters | Lines | Open | Keystroke, median | Preview |
| --- | --- | --- | --- | --- | --- |
| Prose | 998,990 | 7,061 | 66 ms | 149 ms | 142 ms |
| Short lines | 99,994 | 5,883 | 34 ms | 141 ms | 58 ms |

Timeline comparison medians stayed at 18–20 ms to open and 17–18 ms to pan.

## Known limitations

- **Very long documents with many lines type slowly.** The delay is in Chromium's text area and grows roughly with the square of the line count. A bare text area with no application code behaved the same: about 170 ms per keystroke at 100,000 characters of short lines, 660 ms at 200,000, 1.6 s at 300,000 and 16 s at 1,000,000. Prose with long lines is far cheaper. The 1,000,000-character limit therefore does not promise responsive editing. Splitting such a text into several documents avoids it.
- Links cannot be clicked and images are not shown. HTML appears as text.
- Dates are Gregorian and complete. Year-only, approximate and open-ended periods are deferred to Phase 11.
- Comparison view shows four lanes of overlapping periods per track, then a button for the rest.
- Preview of a document over 100,000 characters updates at most once a second.
- All documents, including their text, are held in memory while a Codex is open.
- Deletion is permanent. Git or a backup is the recovery route.
- An external editor that rewrites the header as YAML makes the document unreadable to Codex until the header is restored. The file is left intact.
- Existing libraries need the `*.md text eol=lf` line added by hand. Codex reads either line ending.

Not verified: macOS, Windows, the Arch package build, the launched packaged application and screen readers.
