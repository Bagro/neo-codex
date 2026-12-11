# NEO Codex

NEO Codex is an independent, unofficial companion application. It is not affiliated with or endorsed by NEO.

NEO Codex is a local story bible for authors who write in [NEO](https://hughhowey.com/neo/). It will open existing books with their titles and covers, help authors track characters and objects, find their mentions in the manuscript, and put events and scenes in story order.

NEO Codex reads the NEO Library without modifying it. A separate **NEO Codex Library** holds portable authored data and library metadata in open, human-readable files suitable for Git. Machine settings and runtime files live in the OS per-user application data directory. The app will run offline on Linux, macOS and Windows, with Swedish and English interfaces from the first runnable version. It requires no accounts, cloud services, subscriptions or AI, and provides no manuscript editing.

## Status

Phase 1 is ready for owner evaluation as a local-library implementation. It includes a Swedish and English bookshelf, source covers, and read-only chapter and scene browsing. The pinned desktop smoke test passed on macOS arm64. Cross-platform acceptance checks remain open. See the [verification record](ai_context/CURRENT_STATE.md).

## Run and test

### Launch on macOS

Use Node.js 22.12 or newer and npm in a regular macOS Terminal window. Run these commands from the project directory.

```sh
npm ci --include=dev
./node_modules/.bin/install-electron
./node_modules/.bin/electron --version
npm start
```

The version check should print `v45.7.0`, the Electron pin in `package.json` and `package-lock.json`. Setup needs access to the npm registry and GitHub Releases. The app runs offline after installation. The earlier macOS package assembly used the available cached Electron 44.9.3 after the pinned binary download failed. Use the commands above to evaluate the pinned build in a desktop session. [Electron installation](https://www.electronjs.org/docs/latest/tutorial/installation#binary-download-step)

### Open your libraries

1. To choose a custom Codex Library, open **Libraries → Choose Codex Library** first. Select an existing Codex Library or a separate empty folder. Otherwise, Codex creates `~/Documents/NEO Codex Library` when you connect a source with the standard macOS Documents location.
2. Select **Open NEO Library** and choose the existing library root that contains `library.json` and the `book-…` folders. Use the Documents shortcut if your library is in the standard location. Keep both libraries separate, with neither inside the other.
3. Pick a book, then a chapter. Use the language selector to switch between English and Svenska. For a moved source or the same Codex Library on a different computer, use **Locate this NEO Library** to keep its bindings. For a renamed book folder, use **Relink book** on the saved tile.

Use fully local folders. Recognized cloud-provider roots can be unavailable even when their files are downloaded. The Phase 1 compatibility target covers desktop novels. Screenplays and composed volumes are outside that target.

### Run checks

```sh
npm test
npm run test:desktop
npm run package
```

`npm test` exercises the filesystem reader and store using disposable fixtures. `npm run test:desktop` requires a working desktop session and launches Electron with synthetic libraries and a temporary application profile. `npm run package` builds an unpacked development package for the host system under `dist/`.

Use a fully local checkout for Git synchronization. In the Codex Library's root `.gitattributes`, add `*.json text eol=lf` for consistent checkouts. For provider-managed sources, consult the [local availability limits](docs/neo-integration.md#phase-1-implementation-findings).

## Project documents

- [Product vision](docs/product-vision.md)
- [NEO integration and source findings](docs/neo-integration.md)
- [Architecture and storage](docs/architecture.md)
- [Roadmap and approval gate](docs/roadmap.md)

## License

NEO Codex is licensed under the [MIT License](LICENSE). Reused NEO code and third-party assets retain their applicable copyright and license notices. See [license and reuse](docs/neo-integration.md#license-and-reuse).
