# Architecture

The [NEO integration study](neo-integration.md) records the source evidence and the limits of compatibility. The owner approved the Phase 1 architecture and the revised Phase 2 architecture for library-level records, and authorized Phase 2 implementation after the independent targeted re-review.

## Stack and boundaries

Use Electron with Node.js, plain JavaScript modules, HTML and CSS. Use JSDoc and static type checking where they clarify data shapes and interfaces. Keep the JavaScript toolchain minimal. Use npm with a lockfile, Node's built-in test runner for data and matching, and electron-builder for desktop packages. Electron supplies native folder selection, filesystem access in the main process and one Chromium rendering engine on all three platforms. This makes NEO's Canvas art and shelf typography practical to adapt. Use a supported Electron release when Phase 1 starts. [Upstream packaging precedent](https://github.com/hughhowey/neo/blob/bd76b79f59f52078150bd72580930df3aa75b3be/package.json), [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model).

When creating `package.json`, set `"license": "MIT"` to match the [project license](../LICENSE). Preserve the applicable copyright and license notices for reused material in source and packages. [NEO integration and reuse](neo-integration.md#license-and-reuse) · [npm license metadata](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#license)

- **Main process.** Choose the source root, read NEO via a small adapter, and validate and save Codex JSON through a separate store. Give the source adapter read-only operations and the store only the Codex root.
- **Preload.** Expose narrow operations such as list books, read one book and save a validated Codex record. Resolve IDs to paths in the main process. Keep context isolation and sandboxing enabled and Node access out of the renderer.
- **Renderer.** Show the bookshelf and the active book workspace. Extract plain data from manuscript markup with an inert template created in a detached `DOMParser` document. Only strings and scene metadata leave the parser. The renderer uses a local protocol, restrictive content policy and network request guard. Display prose as text and source covers as validated raster bytes. Phase 1 uses NEO's shelf layout, seeded Canvas art, cover composition and bundled fonts. It reflects the upstream shelf metadata and shows unshelved and unavailable bound books in separate groups. [Electron security guidance](https://www.electronjs.org/docs/latest/tutorial/security).

Use system UI fonts and a serif for excerpts, with Codex-specific CSS, a light and dark palette, and keyboard-visible controls. Ship complete `en` and `sv` JSON message catalogs, localized chapter and scene numbers via `Intl`, and an explicit language choice saved in machine settings. Use `Intl` for dates and plurals as those features arrive. Start from the system locale when supported. Keep the interface locale independent of the book's contents and preserve original spelling and diacritics.

## Phase 1 visual direction

The owner approved selective reuse from pinned NEO v2.0.2 for the companion interface. Codex uses NEO's inset macOS title bar, native framing on Windows and Linux, shelf spacing and dividers, and Paper, Night and Light palette conventions. The bookshelf uses Codex branding and native menus for library settings, refresh, locale and theme. NEO owns shelf and book organization. Codex reflects it from the read-only library. The [integration study](neo-integration.md#license-and-reuse) records the source and font notices.

## Codex storage

The Codex Library stores book bindings, entities, categories and relationships in separate, versioned JSON files. Collection directories are created on the first write to that collection.

```text
NEO Codex Library/
  .gitattributes
  library.json
  books/
    <uuid>.json
  entities/
    <uuid>.json
  categories/
    <uuid>.json
  relationships/
    <uuid>.json
```

First launch asks for the existing NEO Library and suggests the OS Documents location if available. The next step offers a separate `NEO Codex Library` alongside the selected source. The user can instead choose an empty folder or reconnect an existing Codex Library to one of its saved source IDs. Keep only portable authored data and library metadata there. Use an app-specific directory under Electron's OS per-user `appData` path for settings, absolute paths, logs, caches and Electron runtime data. Read machine settings at startup to find a custom Codex Library and map Codex-generated source-library IDs to local NEO Library paths. When the portable library is opened on another machine or a source root moves, let the author map the existing ID to the source on that machine. Configure Electron's writable paths before window and session startup and verify their actual locations on each OS. [Electron app paths](https://www.electronjs.org/docs/latest/api/app#appgetpathname).

Phase 1 uses schema version 1. `library.json` contains `version`, `id` and an array of source IDs in `sources`. Each binding contains `version`, `id`, `sourceId`, `folderId` and `lastKnownTitle`. New binding IDs use UUIDv5 with namespace `033b3090-86d7-446d-b4c5-c6e2952f4868` and the UTF-8 bytes of the compact JSON array `[sourceId, folderId]` as the name. The folder ID is the exact ID returned by NEO discovery. Reopening or relinking a binding preserves its stored ID, including existing UUIDv4 IDs. If a folder reappears after its deterministic ID was relinked elsewhere, Codex reports the occupied ID and leaves the book readable. Independent discovery with the same source ID and folder ID produces the same file path. Divergent titles can still require Git conflict resolution in that file.

The loader reports each unresolved binding by filename with recovery guidance. If multiple valid files claim the same source ID and folder ID, exclude every member of that group from association. Keep readable books and unique valid bindings visible. A malformed or newer file may conceal an existing binding, so pause all binding changes and source registration until the reported files are resolved. Leave the unresolved bytes intact.

Machine settings map each source ID to its local canonical root and remember the selected Codex Library, active source, locale and theme. The main process owns the suggested and dialog-selected paths. The renderer confirms a selection and can supply a saved source ID. A missing configured Codex Library can be reopened through folder selection. If local settings are malformed, show the file path and require confirmation before resetting. Keep a byte-for-byte backup under the local application profile.

Serialize portable JSON as UTF-8 without a BOM, using two-space indentation, LF line endings and exactly one final LF. Use fixed property order for each schema version and sort unordered record arrays by ID using locale-independent comparison. Apply a fixed locale-independent order to other unordered collections and preserve any order that has authored meaning. Identical data must produce identical bytes on each OS. Initialize new Codex libraries with `*.json text eol=lf` in the root `.gitattributes` when the user has no existing file. [Git attributes](https://git-scm.com/docs/gitattributes).

Validate canonical roots before reads and writes. Reject equal or nested libraries and disallow path or link traversal. Keep machine data and runtime writes outside both libraries. Save to a temporary file beside the destination and close it before publication. Publish a new file with a hard link that fails if the name is already in use, then remove the temporary name. Replace an existing file after checking its expected bytes. New-file publication requires local hard-link support. Codex reports explicit capability failures separately from ordinary permission and write errors. A temporary name includes a reserved marker and a hash of the destination filename. After interruption, Codex verifies the sibling location, parent and file identities, current ownership where the OS exposes it, and two links before unlinking the temporary name. It verifies the surviving destination before use. Unverified names and files are preserved. [Phase 1 re-review](phase-1-review.md#targeted-re-review) Serialize saves in the main process. Electron allows one Codex instance per local application profile, and saves recheck expected bytes to detect external edits. Changes from another machine are subject to normal Git conflict resolution. On Windows, retry only replacement failures consistent with a transient sharing conflict, up to three retries after 50, 100 and 200 ms. Recheck the destination for external edits before each retry. If replacement fails, preserve the previous file, clean up the temporary file when possible and surface the error. Keep unreadable or newer-version files intact. Recheck parent paths and identities before replacement. The portable Node filesystem API leaves a narrow race if another process replaces a parent directory between validation and a filesystem call. Keep source text, excerpts and derived matches in memory, rebuilt on book open, refresh or alias change as needed.

## Records and manuscript references

Characters, locations and objects are library-level entities. Each entity has a globally unique UUID and exists once at `entities/<uuid>.json`. A version 1 entity carries its type, name, aliases, free-form description and stable Codex book binding IDs. Objects can also carry a category ID. Store each relationship once under `relationships/`, with its own UUID, two entity IDs of any type and a user-defined label. Derive both endpoint views from that record. Store each user-defined object category under `categories/`, with its own UUID and name. A book workspace filters by book association. NEO shelves supply bookshelf presentation only. The model has no series entity or shelf-derived memberships.

Load the record catalog independently of the bookshelf. Validate each file and report malformed, unsupported and conflicting records by path. Keep other records usable. Each edit or deletion checks the original file revision. Creating an association does not create another entity. Removing a book association updates only that entity record and can leave it with zero books. Explicit record and category deletion keeps references in other records. Keep associations to unavailable books and books in other configured sources. Resolve labels from current or last-known book titles when available and show unresolved IDs as unavailable.

Phase 2 introduces entity, category and relationship files at version 1 without changing the existing version 1 library or binding schema. Opening a Phase 1 library yields an empty entity collection until the author creates records. The owner evaluation revisions add `location` as a version 1 entity type. Existing record types, files and IDs are preserved, including objects whose names describe places. If a later schema requires migration, define the affected versions, preserve IDs and unresolved references, retain recoverable originals and verify failed and repeated migrations before enabling it.

### Phase 2 book workspace

Opening a book lands in its Codex workspace with Characters, Locations and Objects as the primary views. Creating a record there associates it with the current book. Select Whole library to find an existing entity and associate it with the current book. Authors see the same description and relationships from each associated book. Objects have a collapsible category filter that includes uncategorized objects. Keep the read-only manuscript reader as a supporting view reachable from mentions. The current workspace design awaits owner approval and a dedicated visual redesign. It uses the pinned NEO navigation rows, tabs and paper treatment with Codex layout and branding. [Adapted stylesheet](../src/ui/neo-workspace.css) · [MIT notice](../src/ui/NEO-COVER-LICENSE.txt)

| Record | Initial fields |
| --- | --- |
| Book binding | Codex book ID, Codex-generated source-library ID, NEO folder ID and last-known book title. Use the saved title when source metadata is unavailable. |
| Character, location or object | ID, name, aliases, free-form description and associated book binding IDs. Objects can optionally reference a library-level category by ID. |
| Object category | ID and author-defined name. |
| Relationship | ID, two entity IDs in any type combination and a user-written label. |

Generate mentions from full names and explicit aliases in available associated manuscripts. For characters, also derive the first whitespace-delimited word of the trimmed name at search time. A hyphenated given name stays together, while a space-separated compound name yields only its first word. Surname-first names and other naming conventions can yield a token the author would have chosen differently. Explicit aliases can supply additional forms, including compound given names or surnames used alone. Derived terms stay in memory. Location and object names are searched whole unless the author adds an alias.

Use Unicode normalization, case-insensitive matching and word boundaries. Match a bare genitive `s` after terms that end in a character other than `s`, `x` or `z`, apostrophe plus `s` with straight or curly apostrophes, and a trailing apostrophe after `s`, `x` or `z`. A suffix must end at a word boundary. Identical spellings, including plurals for some names, can still yield textual matches. Within one record, overlapping matches yield one mention and favor the longest span, then the earliest start on a tie. Shared first names and aliases can yield the same mention for multiple records. Mentions identify text and make no claim about character identity or presence.

Match multiword terms across inline markup within prose, preserve meaningful diacritics, and derive excerpts from the original visible text. Exclude footnote bodies and markers. Strip NEO's invisible U+200B marker from the text used for matching and scene comparison while preserving meaningful Unicode characters. Track offsets back to the visible text so highlights survive normalization. Each result identifies the book, the current chapter from NEO ordering and metadata, the scene when applicable, and a contextual excerpt. The supporting reader opens the chapter and highlights the passage when the visible text still matches. Mention results stay in memory.

### Phase 3 design

Store dates as ISO calendar dates and optional local clock times without timezone conversion. An event can have zero scene links. Derive scenes on refresh and date them only through author input. Sort dated entries by story date and known time, group unknown times within the same day without inventing a time, and show undated items separately. Use chapter and scene order to make equal-date scene results predictable.

Prefer a persistent NEO section ID when it identifies a single validated scene across all chapters of the book. Aim to preserve links through minor prose edits, reordering and moves between chapters, including chapter merges, when the same scene can be identified reliably. Chapter and scene position can help display a reference but cannot establish identity by themselves. If the scene is missing or the evidence is ambiguous, show the link as unresolved, retain its date and related event data, and let the author relink it explicitly. Choose the matching method in Phase 3.
