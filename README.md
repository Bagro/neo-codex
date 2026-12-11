# NEO Codex

NEO Codex is an independent, unofficial companion application. It is not affiliated with or endorsed by NEO.

NEO Codex is a local story bible for authors who write in [NEO](https://hughhowey.com/neo/). Open existing books with their titles and covers, track characters, locations and objects, and find their mentions in the manuscript. Events and story chronology are planned for Phase 3.

NEO Codex reads the NEO Library without modifying it. A separate **NEO Codex Library** holds portable authored data and library metadata in open, human-readable files suitable for Git. Machine settings and runtime files live in the OS per-user application data directory. The app runs offline and has Swedish and English interfaces. Linux, macOS and Windows are the target platforms. It requires no accounts, cloud services, subscriptions or AI, and provides no manuscript editing.

## Status

The revised Phase 2 functionality is ready for owner evaluation. The workspace design still awaits approval and a dedicated visual redesign. See the [verification record](ai_context/CURRENT_STATE.md) for completed and outstanding platform checks.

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
3. Pick a book to open its Codex workspace. Choose **Characters**, **Locations** or **Objects**, then create a record with a name, optional aliases and a free-form description. Later launches open the bookshelf using your saved local configuration.
4. To reuse a record in another book, open that book, switch the list from **This book** to **Whole library**, find the record, and select **Associate with this book**. Edit the same record from either book. **Remove book association** removes only that link.
5. Under **Objects**, use **Manage categories** to create or rename an optional category and expand **Filter by category** to narrow the list. Add a relationship from either record and follow the related name to open its details. Select a manuscript mention to see its highlighted passage, then use **Back to Codex** to return. Character mentions include the full name and the first word of the name automatically. Add a surname as an alias when the manuscript uses it on its own.

Use **View** to refresh the bookshelf, change between English and Svenska, or select Paper, Night or Light. Use **File → Libraries** to locate a moved source or Codex Library. For a renamed book folder, use **Relink book** on its saved tile. If the bookshelf reports a binding problem, follow the guidance for the named file and refresh after resolving it. If local settings are malformed, the recovery view shows their path. Confirming a reset saves the original settings in a local backup.

Choose fully local folders on a filesystem that supports hard links for the Codex Library. Recognized cloud-provider roots can be unavailable even when their files are downloaded. The compatibility target covers desktop novels. Screenplays and composed volumes are outside that target.

### Run checks

```sh
npm test
npm run test:desktop
npm run package
```

`npm test` exercises the filesystem reader and store using disposable fixtures and requires Git for the two-machine merge test. `npm run test:desktop` requires a working desktop session and launches the pinned Electron with synthetic libraries and temporary profiles to check first launch, relaunch, reconnecting an existing Codex Library, confirming or canceling local settings recovery, and creating, associating and reopening Phase 2 records and manuscript references. `npm run package` builds an unpacked development package for the host system under `dist/`.

Use a fully local checkout for Git synchronization. New Codex libraries get `*.json text eol=lf` in the root `.gitattributes` when the file is absent. Existing libraries can add the same rule for consistent checkouts. For provider-managed sources, consult the [local availability limits](docs/neo-integration.md#phase-1-implementation-findings).

## Project documents

- [Product vision](docs/product-vision.md)
- [NEO integration and source findings](docs/neo-integration.md)
- [Architecture and storage](docs/architecture.md)
- [Roadmap and approval gate](docs/roadmap.md)

## License

NEO Codex is licensed under the [MIT License](LICENSE). Reused NEO code and third-party assets retain their applicable copyright and license notices. See [license and reuse](docs/neo-integration.md#license-and-reuse).
