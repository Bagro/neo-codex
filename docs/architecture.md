# Architecture

This document records the approved Phase 0 architecture decisions. The [NEO integration study](neo-integration.md) records the source evidence and the limits of compatibility. The owner approved this architecture and authorized Phase 1.

## Stack and boundaries

Use Electron with Node.js, plain JavaScript modules, HTML and CSS. Use JSDoc and static type checking where they clarify data shapes and interfaces. Keep the JavaScript toolchain minimal. Use npm with a lockfile, Node's built-in test runner for data and matching, and electron-builder for desktop packages. Electron supplies native folder selection, filesystem access in the main process and one Chromium rendering engine on all three platforms. This makes NEO's Canvas art and shelf typography practical to adapt. Use a supported Electron release when Phase 1 starts. [Upstream packaging precedent](https://github.com/hughhowey/neo/blob/bd76b79f59f52078150bd72580930df3aa75b3be/package.json), [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model).

When creating `package.json`, set `"license": "MIT"` to match the [project license](../LICENSE). Preserve the applicable copyright and license notices for reused material in source and packages. [NEO integration and reuse](neo-integration.md#license-and-reuse) · [npm license metadata](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#license)

- **Main process.** Choose the source root, read NEO via a small adapter, and validate and save Codex JSON through a separate store. Give the source adapter read-only operations and the store only the Codex root.
- **Preload.** Expose narrow operations such as list books, read one book and save a validated Codex record. Resolve IDs to paths in the main process. Keep context isolation and sandboxing enabled and Node access out of the renderer.
- **Renderer.** Show a bookshelf and one book workspace with a searchable record list and a timeline. Extract plain data from manuscript markup with an inert template created in a detached `DOMParser` document. Only strings and scene metadata leave the parser. The renderer uses a local protocol, restrictive content policy and network request guard. Display prose as text and source covers as validated raster bytes. Phase 1 uses NEO's shelf layout, seeded Canvas art, cover composition and bundled fonts. It reflects the upstream shelf metadata and shows unshelved and unavailable bound books in separate groups. [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security).

Use system UI fonts and a serif for excerpts, with Codex-specific CSS, a light and dark palette, and keyboard-visible controls. Ship complete `en` and `sv` JSON message catalogs, localized chapter and scene numbers via `Intl`, and an explicit language choice saved in machine settings. Use `Intl` for dates and plurals as those features arrive. Start from the system locale when supported. Keep the interface locale independent of the book's contents and preserve original spelling and diacritics.

## Phase 1 visual direction

The owner approved selective reuse from pinned NEO v2.0.2 for the companion interface. Codex uses NEO's inset macOS title bar, native framing on Windows and Linux, shelf spacing and dividers, and Paper, Night and Light palette conventions. The bookshelf uses Codex branding and native menus for library settings, refresh, locale and theme. NEO owns shelf and book organization. Codex reflects it from the read-only library. The [integration study](neo-integration.md#license-and-reuse) records the source and font notices.

## Codex storage

Phase 1 creates `library.json` and one versioned JSON binding per book, with safe writes and deterministic serialization. Phase 2 adds authored records to the book files. Keep portable source-library identifiers in the Codex Library's metadata. Store descriptions as plain strings. Assign globally unique UUIDs to Codex records and store relationships using record IDs alone. Keep records book-scoped and defer shared series codices.

```text
NEO Codex Library/
  library.json
  books/
    <codex-book-id>.json
```

First launch asks for the existing NEO Library and suggests the OS Documents location if available. The next step offers a separate `NEO Codex Library` alongside the selected source. The user can instead choose an empty folder or reconnect an existing Codex Library to one of its saved source IDs. Keep only portable authored data and library metadata there. Use an app-specific directory under Electron's OS per-user `appData` path for settings, absolute paths, logs, caches and Electron runtime data. Read machine settings at startup to find a custom Codex Library and map Codex-generated source-library IDs to local NEO Library paths. When the portable library is opened on another machine or a source root moves, let the author map the existing ID to the source on that machine. Configure Electron's writable paths before window and session startup and verify their actual locations on each OS. [Electron app paths](https://www.electronjs.org/docs/latest/api/app#appgetpathname).

Phase 1 uses schema version 1. `library.json` contains `version`, `id` and an array of source IDs in `sources`. Each binding contains `version`, `id`, `sourceId`, `folderId` and `lastKnownTitle`. Machine settings map each source ID to its local canonical root and remember the selected Codex Library, active source, locale and theme. A missing configured Codex Library is reported and can be reopened through folder selection.

Serialize portable JSON as UTF-8 without a BOM, using two-space indentation, LF line endings and exactly one final LF. Use fixed property order for each schema version and sort unordered record arrays by ID using locale-independent comparison. Apply a fixed locale-independent order to other unordered collections and preserve any order that has authored meaning. Identical data must produce identical bytes on each OS. For Git checkouts of a Codex Library, use `*.json text eol=lf` in the library's root `.gitattributes`. [Git attributes](https://git-scm.com/docs/gitattributes).

Validate canonical roots before reads and writes. Reject equal or nested libraries and disallow path or link traversal. Keep machine data and runtime writes outside both libraries. Save to a temporary file beside the destination, close it, then replace the destination within the Codex Library. Serialize saves in the main process. Electron allows one Codex instance per local application profile, and saves recheck expected bytes to detect external edits. Changes from another machine are subject to normal Git conflict resolution. On Windows, retry only replacement failures consistent with a transient sharing conflict, up to three retries after 50, 100 and 200 ms. Recheck the destination for external edits before each retry. If replacement fails, preserve the previous file, clean up the temporary file when possible and surface the error. Keep unreadable or newer-version files intact. Recheck parent paths and identities before replacement. The portable Node filesystem API leaves a narrow race if another process replaces a parent directory between validation and a filesystem call. Keep source text, excerpts and derived matches in memory, rebuilt on book open, refresh or alias change as needed.

## Records and manuscript references

| Record | Initial fields |
| --- | --- |
| Book binding | Codex book ID, Codex-generated source-library ID, NEO folder ID and last-known book title. Use the saved title when source metadata is unavailable. |
| Character or object | ID, name, aliases and free-form description. Objects can reference a book-level category by ID. |
| Object category | ID and name. |
| Relationship | ID, two record IDs and a user-written label. Characters, objects and events can be endpoints. |
| Event | ID, name, description, story date when known, optional local story time and optional scene links. |
| Scene date | ID, a scene reference with an author-assigned story date and optional time. |

Use exact names and explicit aliases with Unicode normalization and case-insensitive, word-aware matching. Match multiword aliases across inline markup within prose, preserve meaningful diacritics, and derive excerpts from the original visible text. Initially exclude footnote bodies and markers. Strip NEO's invisible U+200B marker from the text used for matching and scene comparison while preserving meaningful Unicode characters. Track offsets back to the visible text so highlights survive normalization. Shared aliases can yield matches for more than one record. Other forms, such as a Swedish genitive, can be added as aliases. Each result gets its current chapter label from NEO ordering and metadata.

Store dates as ISO calendar dates and optional local clock times without timezone conversion. An event can have zero scene links. Derive scenes on refresh and date them only through author input. Sort dated entries by story date and known time, group unknown times within the same day without inventing a time, and show undated items separately. Use chapter and scene order to make equal-date scene results predictable.

Prefer a persistent NEO section ID when it identifies a single validated scene across all chapters of the book. Aim to preserve links through minor prose edits, reordering and moves between chapters, including chapter merges, when the same scene can be identified reliably. Chapter and scene position can help display a reference but cannot establish identity by themselves. If the scene is missing or the evidence is ambiguous, show the link as unresolved, retain its date and related event data, and let the author relink it explicitly. Choose the matching method in Phase 3.
