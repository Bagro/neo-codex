# Phase 10 · Documentation: approved plan

**Status: approved by the owner with amendments**, on the proposal committed as `198b51b`, and implementation authorized. The [roadmap](roadmap.md#phase-10--documentation) holds the scope. Results are in the [verification report](phase-10-verification.md).

## Owner approval and amendments

1. **Storage:** approved as proposed. One UUID-named Markdown file per document with embedded JSON metadata.
2. **Markdown preview:** required. **Edit**, **Preview** and **Split** modes, remembered as a local preference. Headings, paragraphs, lists, emphasis, tables, blockquotes, horizontal rules, inline and fenced code. A small established Markdown dependency is permitted. No executable HTML, automatic network requests, local file access through references or weaker Content Security Policy. No rich-text framework.
3. **Custom timelines:** date and period associations support explicit, manual membership in custom timelines, managed from the document. All of them appear on the Main Timeline. Nothing is assigned to entity-based timelines automatically, and book associations have no effect on membership. Event references appear wherever the event is displayed.
4. **Periods:** full start and end dates, both required.
5. **Entity filters:** character, location and object filters hide document date and period entries.
6. **Deletion:** permanent after confirmation. Git or a backup is the recovery route.
7. **Untitled documents:** allowed.

The five second maximum autosave interval is approved.

Considerations recorded for Phase 11, none implemented here: year-only dates, approximate historical dates, open-ended periods, dates before year 1, and fictional calendars or alternative time reckoning.

## Recommendation in brief

- One Markdown file per document at `codices/<codex-id>/documents/<uuid>.md`, with a small JSON metadata header. All associations live in that header.
- A **Documentation** tab (**Dokumentation**) with the familiar list and detail layout, a plain text editor and a Markdown preview.
- Dates and periods appear as rows on the Main Timeline and on the custom timelines the author chooses. A linked event carries a link to the document wherever the event appears.
- No schema migration or database. One runtime dependency, `markdown-it`, for parsing Markdown.

## Storage

```text
NEO Codex Library/
  codices/
    <codex-id>/
      codex.json
      documents/                    # appears on first save
        7d1c0a52-….md
      entities/
      timelines/
```

Illustrative file with synthetic content:

```markdown
---
{
  "version": 1,
  "id": "7d1c0a52-3b7e-4c1a-9f0e-2a6d5b8c4e11",
  "codexId": "1f6a2c90-8d44-4b7f-a1c3-5e9b0d27f6a4",
  "title": "Why the Varn bridge was never rebuilt",
  "bookIds": [
    "c2b7e4a1-6f3d-5a9c-8b12-4d7e9f0a1c35"
  ],
  "chronology": [
    {
      "kind": "event",
      "eventId": "a94f3d17-52c8-4e6b-9a0d-7c1b8e2f4d60"
    },
    {
      "kind": "moment",
      "moment": {
        "date": "0412-03-05"
      },
      "timelineIds": [
        "5e0f8b2a-91d4-4c37-8a6b-3f2d7e1c9a48"
      ]
    },
    {
      "kind": "period",
      "start": {
        "date": "0380-01-01"
      },
      "end": {
        "date": "0412-12-31"
      },
      "timelineIds": []
    }
  ]
}
---

## Established

The bridge is still in ruins when the first-written trilogy opens.

## Possible causes

- The guild refuses to pay.
```

### Format rules

- The header is JSON between two `---` lines. `JSON.parse` reads it without a dependency. JSON is also YAML flow syntax, so tools that understand front matter are expected to read it. That has not been tested against any particular editor.
- The body is everything after the closing line and one separating blank line. Codex adds one final LF on write and removes it on read, so text round-trips exactly. It never trims or reformats the body.
- Writes use UTF-8 without a BOM, LF line endings, fixed property order, sorted `bookIds` and a fixed association order. Reads accept a BOM and CRLF. Opening a document never rewrites it.
- The filename is the document ID. Renaming changes only the `title` line.
- Limits: title 512 characters on one line (empty is allowed), body 1,000,000 characters, 256 chronology associations. The body limit keeps a file within the existing 4 MiB read limit.
- A newer `version` is refused and left intact, following the existing records.
- New libraries add `*.md text eol=lf` to `.gitattributes`. Existing Git settings stay as authored. The existing `.gitignore` rules already cover publication temporaries in `documents/`.

### Why one file

| Option | For | Against |
| --- | --- | --- |
| **Markdown with a header (recommended)** | One atomic write, one revision, nothing to pair up. Copying or merging a file carries its metadata. | An external editor can damage the header. |
| Markdown plus a JSON file | The `.md` file is pure prose. | Two writes cannot be published atomically. Sync and merges can leave one half missing or stale. |
| Text inside JSON | Matches existing records. | Not readable as Markdown and poor line diffs. |

Readable filenames derived from titles would make the folder easier to browse. They would also rename files when titles change, produce Git rename conflicts and need collision rules. The UUID name is recommended.

### Recovery, deletion and references

| Situation | Behavior |
| --- | --- |
| Unreadable header, unknown file name, duplicate ID or newer version | Listed as a problem by path. The file stays untouched and other documents and records remain usable. No automatic repair or import. |
| Git conflict in the header | Reported as a conflict. Resolve it outside Codex. |
| Git conflict markers only in the body | The document opens normally with a notice, so the author can resolve them in the editor. |
| File removed externally while open | The text stays in the editor. Saving offers a replacement with a new ID, as entries do today. |
| Delete document | Confirmed, permanent and revision-checked, using the same guarded unlink as other records. Git or a backup is the way back. |
| Delete Codex | The existing recoverable tombstone keeps `documents/`. |
| Delete an event, or remove a book from the Codex | Document files are untouched. The association shows as unavailable and can be removed. Restoring the target restores it. |

New associations may point only to books active in the open Codex and to events in it. Existing unresolved references survive edits. No reference uses a title or name.

### Compatibility

`documents` stays out of the existing `collections` list. That list drives layout migration and the shared record catalog, and neither needs documents. A separate format module and two store operations (list and change) reuse `snapshot`, `replace`, `ensureDirectory`, the Codex write guard and the scope checks. Documents require schema 3, like other writes.

The current loader reads only the known folders inside a Codex, so an older build should ignore `documents/`. Stage 1 verifies this. No existing record changes.

Documents load separately from the record catalog. This keeps long bodies out of the reload that follows every record save.

## Interface

The tab sits between Timeline and Books.

```text
┌ Characters … Timeline  [Documentation]  Books ─────────── Saved  ⚙ ┐
│ [Search…]          │  Why the Varn bridge was never rebuilt     ⋯  │
│ [All books ▾]      │  Books:    [Ashfall ×]  + Link book           │
│ + New document     │  Timeline: [0380-01-01 – 0412-12-31 ×] + Add  │
│                    │  [Edit] [Preview] [Split]                     │
│                    │ ───────────────────────────────────────────── │
│ Guild charter      │  ## Established                               │
│ Why the Varn …     │                                               │
│ Winter customs     │  The bridge is still in ruins when …          │
└────────────────────┴───────────────────────────────────────────────┘
```

- **Create.** **+ New document** opens an empty editor with the title focused. Enter moves to the text. The file is created on the first input, so an abandoned blank draft leaves nothing behind. An untitled document shows a localized placeholder that is never written to the file.
- **Find.** Search covers titles and text. The list sorts by title. The optional book filter answers which documents a book uses.
- **Write.** A plain text area fills the remaining height and scrolls on its own, with a comfortable line width. Typing, paste and undo behave natively.
- **Associate.** Two compact chip rows above the text. **+ Link book** matches entity entries. **+ Add** offers **Date**, **Period** and **Event**. New documents start with no associations, unlike new entities, which preselect all books.
- **Navigate.** An event chip opens the event. A date or period chip opens the Main Timeline at that row.
- **Delete.** In the `⋯` menu.
- **Remember.** The local workspace profile stores the selection, search, filter and scroll positions.
- **Language and appearance.** All strings ship in Swedish and English. Existing theme variables apply. Authored text is never translated.

### Preview

`markdown-it` 15.0.3 (MIT) parses the text with raw HTML disabled. Codex builds the preview element by element from the parser's tokens and never inserts HTML. Links show their address and cannot be activated. Images show their description and address and are never loaded.

| Candidate | Result |
| --- | --- |
| `markdown-it` 15.0.3 | Chosen. CommonMark parser, self-contained browser module, six small transitive packages. Adversarial samples parsed in under 50 ms. |
| `marked` 18 | Rejected. No dependencies, but one 90,000 character adversarial sample took 36 seconds. |

The mode choice is stored with the other local view preferences for each Codex.

### Autosave and conflicts

- Save after a 450 ms pause, as entries do, **and at least every 5 seconds during continuous typing**. The current pause-only timer would postpone saving a long writing session.
- Use the workspace save queue, so navigation and window close wait for writes and reuse the existing discard checks.
- A save updates the list row and status in place. It must not redraw the editor, which would disturb the caret, scroll position and undo history.
- Every write checks the expected revision. **Refresh** and re-entering the tab reload unchanged open documents. There is no file watcher.
- On conflict the local text stays. Fields changed on one side only merge, following the entity rules. If both sides changed the text, offer **Keep mine**, **Use the external version**, **Save mine as a new document** and **Continue editing**.

Unsaved text lives only in memory. A forced kill or power loss can lose the last few seconds, or more if a conflict or write error is unresolved.

## Timeline integration

Associations are stored only in the document. Codex derives timeline rows and links in memory and writes nothing to events or timeline definitions. A date or period lists the custom timelines chosen for it in `timelineIds`.

| Association | Main Timeline | Custom timeline | Comparison |
| --- | --- | --- | --- |
| Date or date-time | A **Document** row | A row when chosen for it | A marker on those tracks |
| Period | One row at its start, labelled with both ends | A row when chosen for it | A bar in a period layer under the track |
| Event | A link on the event row | A link wherever the event is a member | A link in the event's details |
| None | Not shown | Not shown | Not shown |

- A document can have any number of associations. Activating a row or link opens the document.
- Event links also appear on the event's own page.
- An undated event keeps its link in the undated section. A missing event or deleted timeline shows as unavailable in the document, where it can be removed.
- Date and period rows follow the same-day ordering. A period leads its start day. Both ends are included, and the start must not follow the end.
- **Document** joins the entry type filter when a document has a date or period. The book filter matches the document's book chips, or the event's books for an event link. An active character, location or object filter hides document rows. Text mentions create no associations.
- Membership is manual. Entity-based timelines gain no documents automatically.

### Room for Phase 11

Moments reuse the existing Gregorian story-date validation and projection. Associations are tagged by `kind` in a versioned header, so a later format can add calendar information. Phase 10 adds no calendar field or abstraction. Dates remain `0001-01-01` to `9999-12-31`, so earlier backstory cannot be placed on the timeline until Phase 11 addresses it. It can still be written about in the text.

## Implementation stages

Each stage ends with passing tests.

1. **Storage.** Format module (parse, validate, serialize), store list and change operations, IPC and preload entries. Unit tests.
2. **Documentation tab.** List, search, editor, autosave, conflicts, delete, preferences and locales. Register new UI files in the protocol allowlist. Extend the close checks.
3. **Books.** Chips, list filter and unavailable states.
4. **Chronology.** Association editor, Main Timeline rows, event links, filters and navigation both ways.
5. **Comparison.** Markers and period bars.
6. **Finish.** README, architecture, screenshots, verification report, full regression and independent review.

## Verification

Synthetic fixtures, disposable libraries and profiles only.

| Area | Checks |
| --- | --- |
| Compatibility | A schema 3 library without `documents/` loads and stays byte-identical. A previous build opens a library with documents and leaves them intact. Schema 2 migration still passes. |
| Lifecycle | Create, edit, rename, search, delete, relaunch. Abandoned drafts write nothing. Deterministic bytes, exact body round-trip, CRLF and BOM input. |
| Recovery | Malformed header, merge conflict, newer version, duplicate ID, missing and oversized files. |
| Autosave and conflicts | Continuous typing, close during a pending write, external edit, external delete, every conflict choice, failed write. |
| Associations | No automatic book links, including after adding a book. Inactive book and deleted event survive edits and can be removed. Another Codex's IDs are rejected. |
| Markdown | Supported syntax, Edit, Preview and Split. Script, HTML, link and image content stays inert. No network requests. |
| Long documents | A 1,000,000-character document: typing latency, caret, undo and scroll across saves. Listing and search with 500 documents. Record measurements. |
| Timeline | Existing list, filter and comparison tests unchanged. Ordering, periods crossing the view edge, undated and missing events, filter rules. |
| Security | Links, path traversal, scope checks, atomic publication failures. The NEO fixture stays byte-identical. |
| Interface | Both languages, all themes, keyboard use, and the nine tabs at the minimum window width. |

Platform regression checks continue as ongoing maintenance and do not gate closure.

## Risks and trade-offs

- **External editors** may rewrite the header as block YAML, for example through a properties panel. Codex would report the file and leave it intact. The text stays readable, but the header needs manual restoring.
- **Git merges** of two edits to the same paragraph or header list need manual resolution.
- **UUID filenames** are hard to browse outside Codex. The title is near the top of each file.
- **Whole-list loading** keeps search simple and grows with total text. Measure before adding an index.
- **Date precision.** Historical periods need full start and end dates, even when only years are known.
- **Tab width.** An eighth tab with a long Swedish label may require layout work.

Out of scope: rich text, links between documents, folders, categories, status, attachments, chapter or scene associations, mention scanning of documents, listing documents on entity pages, and Markdown export.
