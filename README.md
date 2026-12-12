# NEO Codex

NEO Codex is an independent, unofficial application with optional [NEO](https://hughhowey.com/neo/) integration.

Create a standalone story bible for a story, world or book series. Track characters, locations, objects and events, and check their chronology in the Timeline. Connect NEO at any time to associate manuscripts and find mentions.

NEO Codex reads the NEO Library without modifying it. A separate **NEO Codex Library** holds portable authored data and library metadata in open, human-readable files suitable for Git. Machine settings and runtime files live in the OS per-user application data directory. The app runs offline and has Swedish and English interfaces. Linux, macOS and Windows are the target platforms. It requires no accounts, cloud services, subscriptions or AI, and provides no manuscript editing.

## Status

Phase 3 is complete. The owner formally approved it after the independent targeted re-review of `d7e3831` returned **APPROVED** with no remaining blocking issues. [Phase 3 review and verification](docs/phase-3-review.md)

NEO Codex is developed primarily for the owner's personal writing workflow. Phase 4 will focus on local installation and practical use on macOS Apple Silicon and CachyOS Linux. Public release preparation is deferred. [Phase 4 roadmap](docs/roadmap.md#phase-4--local-installation-and-practical-use)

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

1. Select an existing **NEO Codex Library** or accept the suggested location. When the standard NEO Library is present, the suggestion is its sibling. Otherwise the app uses the Documents directory.
2. Select **New Codex**, give the story bible a name and open it. Its six views include **Characters**, **Locations**, **Objects**, **Events**, **Timeline** and **Books**. Use **+** to create a record and edit existing records inline. Object categories and relationship endpoints come from the open Codex. The default list includes standalone records, and the optional book filter narrows the list.
3. To connect manuscripts, select **Open NEO Library…** in **Books** or in the native **File** menu. Keep the two libraries in separate, non-nested folders. Choose **Associate books** and select books from the NEO shelves. A book can be associated with one Codex at a time. Open a cover in **Books** to reach the chapter and scene structure.
4. Use **Link book** in an entry to associate it with any member book. Expand manuscript mentions by book, chapter and scene, and open a mention to see its passage. Character mentions match derived first names when the manuscript occurrence begins with an uppercase letter. Add explicit aliases for other forms.
5. The book card's **Remove book from Codex** action preserves inactive book links, dates and event references. Associating the same manuscript again restores them. The book chip's removal action removes just that entry's link.

Use **View** to refresh, switch between English and Svenska or select Paper, Night or Light. In **File → Libraries**, select a saved NEO source and use **Locate this NEO Library…** when restoring access to the same source. Existing books remain unavailable when another source is active. For a moved book folder within the active source, use **Relink book** from the association picker. If local settings are malformed, resetting them saves the original settings in a local backup. If the configured portable library has moved, use **File → Libraries → Choose Codex Library…**.

When a record changes externally, **Review conflict** allows keeping local changes, accepting the latest record or continuing to edit the draft. A deleted record can be explicitly replaced with a new UUID. Existing relationships keep their original reference. After a successful write with a failed catalog reload, use **Retry refresh** to resume saving.

Use fully local folders on a filesystem that supports hard links for the Codex Library. Recognized cloud-provider roots can be unavailable even when files are downloaded. The compatibility target covers desktop novels. Screenplays and composed volumes are outside that target.

### Migrate a Phase 1–3 library

Copy the portable library or commit it to Git, then open it in Codex. The migration screen can assign the collection to one named Codex. To split it, add the intended Codices and assign each book. Keep each book with its associated entities and manuscript references, and keep linked categories, relationship endpoints and event references together. If the proposed split crosses a boundary, adjust the assignments in the migration plan or use one Codex. Migration keeps the original files and IDs and writes a recovery copy of the version 1 metadata. After an interruption, refresh and review the plan if migration is still offered. [Storage, migration and recovery](docs/architecture.md#migration-and-recovery)

### Phase 3 owner evaluation

Use disposable local libraries and launch with `npm start`. In an existing installation, select the disposable Codex Library through **File → Libraries** before running the evaluation. Use a fresh OS user profile to exercise first launch with no existing settings.

1. Set up without selecting NEO. Create two Codices, add a standalone character with a birth date and a dated event, and check the Timeline. Add categories and a two-way relationship with independent descriptions. Confirm the second Codex has its own lists and selections.
2. Connect NEO from **Books**. Associate two books with the first Codex and one with the second. Check covers and shelf order. Attempt to add a book already assigned to the other Codex. Move one book between shelves in the disposable NEO Library and refresh.
3. Open a book from **Books** and set a chapter date. Add a scene time and override another scene date. Link an event to more than one book, including a scene with a long excerpt, and verify that the dialog fits at a smaller window size.
4. In the Timeline, select several books, entry types or entities. Check that Scenes and Events can appear together, and that standalone records remain eligible with Books set to **All**. Check chapter and mixed timed/untimed scene order, ages, mentions and **Undated**. Switch views and Codices, then restart and reopen the same Codex to check restoration. Use **Reset filters** to clear Timeline selections while retaining the entity views. Remove and then reassociate a book. Check that book filtering and mentions respect active membership and that the dates and references return. Temporarily move the disposable NEO Library and confirm the independent views still work.
5. In a separate copy of a pre-revision library, exercise migration into one Codex or a split. If NEO adds a persistent ID to a uniquely matching fingerprint reference in its original chapter, refresh and choose **Use persistent scene ID** in Manuscript structure. For manual relinking, edit the prose of an unoutlined scene in a disposable manuscript and use **View → Refresh** before relinking the unresolved reference. [Scene identification limits](docs/neo-integration.md#phase-3-scene-identification)

### Run checks

```sh
npm test
npm run test:desktop
npm run package
```

`npm test` exercises the filesystem reader and store using disposable fixtures and requires Git for the merge and publication tests. `npm run test:desktop` requires a working desktop session and launches the pinned Electron with synthetic libraries and temporary profiles. It covers first launch, relaunch, reconnecting an existing Codex Library, confirming or canceling local settings recovery, and creating, associating and reopening Phase 2 records and manuscript references. It also checks autosave conflicts, failed catalog reloads, category selection, deletion and keyboard interactions. Phase 3 scenarios cover migration, chapter and scene dates, independent event dates, relinking after a simulated manuscript edit, persistent scene-ID promotion, timeline filters and workspace restoration across view changes and restarts. The restoration scenarios compare the authored tree before and after the checks. The runner reports each scenario's result and the executed, passed and failed counts. `npm run package` builds an unpacked development package for the host system under `dist/`.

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
- [Phase 3 review and corrections](docs/phase-3-review.md)

## License

NEO Codex is licensed under the [MIT License](LICENSE). Reused NEO code and third-party assets retain their applicable copyright and license notices. See [license and reuse](docs/neo-integration.md#license-and-reuse).
