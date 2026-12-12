# NEO Codex

NEO Codex is an independent, unofficial companion application. It is not affiliated with or endorsed by NEO.

NEO Codex is a local story bible for authors who write in [NEO](https://hughhowey.com/neo/). Open existing books with their titles and covers, track characters, locations and objects, and find their mentions in the manuscript. Record events and use the Timeline to check story chronology across books.

NEO Codex reads the NEO Library without modifying it. A separate **NEO Codex Library** holds portable authored data and library metadata in open, human-readable files suitable for Git. Machine settings and runtime files live in the OS per-user application data directory. The app runs offline and has Swedish and English interfaces. Linux, macOS and Windows are the target platforms. It requires no accounts, cloud services, subscriptions or AI, and provides no manuscript editing.

## Status

Phase 2 is complete and formally accepted by the owner. The independent targeted re-review of commit `8c179e5` returned **APPROVED** with no remaining blocking issues. Phase 3 is implemented and ready for owner evaluation. [Review, acceptance and open verification](docs/phase-2-review.md)

## Run and test

### Launch on macOS

Use Node.js 22.12 or newer and npm in a regular macOS Terminal window. Run these commands from the project directory.

```sh
npm ci --include=dev
./node_modules/.bin/install-electron
./node_modules/.bin/electron --version
npm start
```

The version check should print `v45.7.0`, the Electron pin in `package.json` and `package-lock.json`. Setup needs access to the npm registry and GitHub Releases. The app runs offline after installation. Use these commands to evaluate the pinned build in a desktop session. [Electron installation](https://www.electronjs.org/docs/latest/tutorial/installation#binary-download-step)

### Open your libraries

1. On first launch, select your existing **NEO Library**. Codex offers the standard location in your OS Documents folder when it is available.
2. Confirm **NEO Codex Library** alongside the selected NEO Library, or choose another empty folder or an existing Codex Library. When reconnecting an existing Codex Library, select its saved source to retain the book bindings. The libraries must be in separate, non-nested folders.
3. Pick a book to open its Codex workspace. Choose **Characters**, **Locations**, **Objects** or **Events**, select **+** to create a record with a name, optional aliases and a free-form description, and edit existing entries inline with automatic saving. Later launches open the bookshelf using your saved local configuration.
4. To reuse a record in another book, open that book, switch the list from **This book** to **Whole library**, find the record, and select **+ Associate with this book** (or use **+ Link book** in the entry's **Associated books** section). Edit the same record from either book. Removing a book association removes only that link; deleting from the library is available under the entry's **⋯** menu.
5. Under **Objects**, type directly in the **Category** combobox while creating or editing an object to select an existing category or create a new one. Use the sidebar category menu to filter the list or open **Manage categories** to rename or delete categories. Add a relationship with **+ Add** and follow the related name to open its details. Add or clear a description from either entity’s perspective. Expand **Manuscript mentions** by book, chapter and scene to reveal excerpts, select a mention to see its highlighted passage in the supporting manuscript reader, and use **Back to Codex** to return. Character mentions include the full name and automatically match a first name when the manuscript occurrence starts with an uppercase letter. Add an explicit alias for a surname used alone or a first name that should also match lowercase occurrences.

Use **View** to refresh the bookshelf, change between English and Svenska, or select Paper, Night or Light. Use **File → Libraries** to locate a moved source or Codex Library. For a renamed book folder, use **Relink book** on its saved tile. If the bookshelf reports a binding problem, follow the guidance for the named file and refresh after resolving it. If local settings are malformed, the recovery view shows their path. Confirming a reset saves the original settings in a local backup.

When a record changes externally, **Review conflict** lets you keep local changes, accept the latest on-disk record or continue editing the unsaved draft. A deleted record can be explicitly replaced with a new record. Existing relationships retain their original reference. If a write succeeds and the catalog cannot be refreshed, use **Retry refresh** to resume saving.

Choose fully local folders on a filesystem that supports hard links for the Codex Library. Recognized cloud-provider roots can be unavailable even when their files are downloaded. The compatibility target covers desktop novels. Screenplays and composed volumes are outside that target.

### Phase 3 owner evaluation

Use disposable local libraries and launch the app with `npm start` after completing the setup above.

1. Open a book. Under **Characters**, set a birth date and add a relationship with a description. Open the other endpoint and give it a different description, or leave it empty.
2. Open **Timeline → Manuscript structure** and expand a chapter. Set a chapter date and time. Check that the scene rows inherit the date. Give one scene its own time and another an earlier explicit date to model a flashback.
3. Create a standalone **Event** with its own date. Use **Link chapter or scene** to associate manuscript references across books. In **Manuscript structure**, use **New event** or **Link existing event** from a chapter or scene. Check that linking leaves the event's story date intact.
4. In **Timeline**, select books and a character under **Filters**. Check story order, ages, the textual mention labels and **Undated**. Select an entry to open its record or manuscript reference.
5. In a disposable source, edit an unoutlined scene's visible prose in NEO, then choose **View → Refresh** in Codex. Its previous reference can appear under **Unresolved manuscript references**. Use **Relink** to choose a uniquely identifiable scene while retaining the authored date and event links. [Scene identification limits](docs/neo-integration.md#phase-3-scene-identification)

### Run checks

```sh
npm test
npm run test:desktop
npm run package
```

`npm test` exercises the filesystem reader and store using disposable fixtures and requires Git for the merge and publication tests. `npm run test:desktop` requires a working desktop session and launches the pinned Electron with synthetic libraries and temporary profiles. It covers first launch, relaunch, reconnecting an existing Codex Library, confirming or canceling local settings recovery, and creating, associating and reopening Phase 2 records and manuscript references. It also checks autosave conflicts, failed catalog reloads, category selection, deletion and keyboard interactions. Phase 3 scenarios cover chapter and scene dates, independent event dates, relinking across a simulated manuscript edit, timeline filters and navigation. `npm run package` builds an unpacked development package for the host system under `dist/`.

Use a fully local checkout for Git synchronization. New Codex libraries get `*.json text eol=lf` in the root `.gitattributes` when the file is absent. Existing libraries can add the same rule for consistent checkouts. For provider-managed sources, consult the [local availability limits](docs/neo-integration.md#phase-1-implementation-findings).

### Ignore temporary publication files

New Codex libraries get the following root `.gitignore` rules when no file exists. In an existing library or one with a custom `.gitignore`, add these rules to the end of the file, preserving any other entries.

```gitignore
/.codex-publish-*.tmp
/books/.codex-publish-*.tmp
/entities/.codex-publish-*.tmp
/categories/.codex-publish-*.tmp
/relationships/.codex-publish-*.tmp
/manuscript/.codex-publish-*.tmp
```

If a publication file is already tracked, remove its exact verified path from the Git index with `git rm --cached -- <path>`. This leaves the file on disk for any active or recoverable publication. The ignore rules apply once the path leaves the index.

## Project documents

- [Product vision](docs/product-vision.md)
- [NEO integration and source findings](docs/neo-integration.md)
- [Architecture and storage](docs/architecture.md)
- [Roadmap and approval gate](docs/roadmap.md)
- [Phase 2 review and corrections](docs/phase-2-review.md)

## License

NEO Codex is licensed under the [MIT License](LICENSE). Reused NEO code and third-party assets retain their applicable copyright and license notices. See [license and reuse](docs/neo-integration.md#license-and-reuse).
