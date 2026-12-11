# NEO Codex

NEO Codex is an independent, unofficial companion application. It is not affiliated with or endorsed by NEO.

NEO Codex is a local story bible for authors who write in [NEO](https://hughhowey.com/neo/). It will open existing books with their titles and covers, help authors track characters and objects, find their mentions in the manuscript, and put events and scenes in story order.

NEO Codex reads the NEO Library without modifying it. A separate **NEO Codex Library** holds portable authored data and library metadata in open, human-readable files suitable for Git. Machine settings and runtime files live in the OS per-user application data directory. The app will run offline on Linux, macOS and Windows, with Swedish and English interfaces from the first runnable version. It requires no accounts, cloud services, subscriptions or AI, and provides no manuscript editing.

## Status

Phase 1 is ready for owner evaluation as a local-library implementation. It includes a Swedish and English bookshelf, source covers, and read-only chapter and scene browsing. Desktop launch and cross-platform acceptance checks remain open. See the [verification record](ai_context/CURRENT_STATE.md).

## Run and test

Install Node.js 22.12 or newer and npm. Setup downloads the development tools and Electron. The app works with fully local libraries.

```sh
npm ci
npm start
npm test
npm run test:desktop
npm run package
```

`npm test` exercises the filesystem reader and store using disposable fixtures. `npm run test:desktop` launches Electron with synthetic libraries and a temporary application profile. It requires a working desktop session. `npm run package` builds an unpacked development package for the host system under `dist/`.

Open a NEO Library in **Libraries** or use the Documents shortcut when offered. Codex creates a separate **NEO Codex Library** under Documents by default. To use a custom location, choose an existing Codex Library or an empty folder in **Choose Codex Library**. When moving a source or opening a synced Codex Library on a new computer, use **Locate this NEO Library** to preserve its bindings. For a renamed book folder, use **Relink book** on the saved tile.

Use a fully local checkout for Git synchronization. In the Codex Library's root `.gitattributes`, add `*.json text eol=lf` for consistent checkouts. For provider-managed sources, consult the [local availability limits](docs/neo-integration.md#phase-1-implementation-findings).

## Project documents

- [Product vision](docs/product-vision.md)
- [NEO integration and source findings](docs/neo-integration.md)
- [Architecture and storage](docs/architecture.md)
- [Roadmap and approval gate](docs/roadmap.md)

## License

NEO Codex is licensed under the [MIT License](LICENSE). Reused NEO code and third-party assets retain their applicable copyright and license notices. See [license and reuse](docs/neo-integration.md#license-and-reuse).
