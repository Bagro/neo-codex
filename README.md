# NEO Codex

NEO Codex is an independent, unofficial application with optional [NEO](https://hughhowey.com/neo/) integration.

Create a standalone story bible for a story, world or book series. Track characters, locations, objects and events, and check their chronology in the Timeline. Connect NEO at any time to associate manuscripts and find mentions.

NEO Codex reads the NEO Library without modifying it. A separate **NEO Codex Library** holds portable authored data and library metadata in open, human-readable files suitable for Git. Machine settings and runtime files live in the OS per-user application data directory. The app runs offline and has Swedish and English interfaces. Linux, macOS and Windows are the target platforms. It requires no accounts, cloud services, subscriptions or AI, and provides no manuscript editing.

## Status

NEO Codex is a public GitHub repository. [NEO Codex on GitHub](https://github.com/Bagro/neo-codex)

Phase 3 is complete. The owner formally approved it after the independent targeted re-review of `d7e3831` returned **APPROVED** with no remaining blocking issues. [Phase 3 review and verification](docs/phase-3-review.md)

The owner accepted the cross-platform reliability corrections in `0ba10db` and reported successful macOS regression verification. Native CachyOS x86-64 under Hyprland/Wayland passed 95 unit tests with one intentional macOS-specific skip and all 34 desktop scenarios in three consecutive runs. The Arch package build and offline installed-application probe passed. Interactive Rofi discovery and native Windows verification remain open. [Native Linux verification](docs/native-linux-verification.md)

Phase 5 is complete. The owner approved the relationship map after the independent targeted re-review of `6545792` returned **APPROVED** with no remaining defects or blockers. [Phase 5 review and verification](docs/phase-5-review.md) · [Roadmap](docs/roadmap.md#phase-6--codex-wide-relationship-overview)

Phase 6 is complete. The owner approved the Codex-wide Relationships tab and shared endpoint descriptions after the independent review of `1388db8` returned **APPROVED WITH MINOR CHANGES** and found no verified defects in code or behavior. [Phase 6 verification and accepted limitations](docs/phase-6-verification.md)

Phase 7 is complete. The owner approved custom timelines, parallel comparison and standalone event planning after the independent targeted re-review of `187098d` returned **APPROVED** with no remaining blocking defects. [Phase 7 verification and screenshots](docs/phase-7-verification.md) · [Roadmap](docs/roadmap.md#phase-8--optional-reference-images)

Phase 8 is complete (`fa81d8f`). It added optional entity reference images and per-Codex covers. [Phase 8 verification and closure](docs/phase-8-verification.md)

Phase 9 is complete. It adds a dedicated Application Settings modal (`CmdOrCtrl+,`), independent Application theme (`System`, `Dark`, `Light`) and Manuscript appearance (`Follow application theme`, `Paper`), per-Codex Settings and independent per-Codex interface languages. [Phase 9 verification and screenshots](docs/phase-9-verification.md)

Phase 9.1 is complete. It covers Codex-specific storage with offline migration and recovery, timeline refinements, Character Age and the refined Relationship Overview. The owner accepted Part 5 after successful evaluation, independent technical approval of `141a67c`, and successful native CachyOS verification. Native macOS regression verification for Part 5 and Windows verification remain open as non-blocking maintenance. Phase 10, Documentation, is implemented and awaits owner evaluation and independent review. [Phase 10 verification](docs/phase-10-verification.md) [Phase 9.1 closure](docs/phase-9.1-verification.md#formal-closure) · [Phase 10 scope](docs/roadmap.md#phase-10--documentation)

## Install locally

Build from a checkout. Builds need access to the npm registry and GitHub Releases. After installation, the app runs offline from Applications or the system package. Both development and installed builds use the same local `neo-codex` profile, so existing library locations and workspace preferences carry over.

### macOS on Apple Silicon

Use macOS 13 or later with native arm64 Node.js 22.12 or later, npm and Apple command-line tools (`xcode-select --install` if needed). From the repository root, build and install into your user Applications folder.

```sh
npm ci --include=dev
npm run package:mac
mkdir -p "$HOME/Applications"
test ! -e "$HOME/Applications/NEO Codex.app" &&
  ditto "dist/mac-arm64/NEO Codex.app" "$HOME/Applications/NEO Codex.app"
open "$HOME/Applications/NEO Codex.app"
```

Open **NEO Codex** from Finder, Applications or Spotlight once indexed. The bundle is ad-hoc signed for local use. A copy downloaded or transferred from another Mac can be blocked by Gatekeeper. Build on the Mac where you plan to use it.

- **Update** by quitting the app, running `git pull --ff-only`, `npm ci --include=dev` and `npm run package:mac`. Run `open -R "dist/mac-arm64/NEO Codex.app"` and copy the new bundle into your Applications folder in Finder. Choose **Replace**.
- **Uninstall** by quitting the app and moving only `NEO Codex.app` to the Trash. This retains `~/Library/Application Support/neo-codex` and both libraries.

### CachyOS or Arch Linux on x86-64

Install `base-devel` and Git. The recipe installs its build dependencies through Pacman, including Node.js and npm, and bundles the project's pinned Electron. From the repository root, run the following as a regular user.

```sh
sudo pacman -Syu --needed base-devel git
cd packaging/arch
makepkg -si
```

To build and install separately, run `makepkg -s` and then `sudo pacman -U ./neo-codex-0.4.0-1-x86_64.pkg.tar.zst` with the generated archive path. Run `rofi -show drun` and search for **NEO Codex**, or run `neo-codex` from a terminal.

- **Update** by quitting the app, running `git pull --ff-only` from the repository root and running `makepkg -fsi` in `packaging/arch`. The force flag rebuilds when an archive with the same version already exists.
- **Uninstall** with `sudo pacman -R neo-codex`. This retains `${XDG_CONFIG_HOME:-$HOME/.config}/neo-codex` and both libraries.
- **Wayland** is automatic when the session reports `XDG_SESSION_TYPE=wayland`. To troubleshoot, try `neo-codex --ozone-platform=wayland` from the terminal or `neo-codex --ozone-platform=x11` with XWayland. For a sandbox error, run `pacman -Qkk neo-codex` and check that `/usr/lib/neo-codex/chrome-sandbox` is owned by root with mode `4755`. Reinstall the package if those permissions differ. [Electron Wayland behavior](https://www.electronjs.org/blog/electron-38-0)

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
3. To connect manuscripts, select **Open NEO Library…** in **Books** or open **Settings** (`CmdOrCtrl+,`: **NEO Codex → Settings** on macOS, **Edit → Settings** on Linux and Windows, or the settings button on the bookshelf and workspace topbar). Keep the two libraries in separate, non-nested folders. Choose **Associate books** and select books from the NEO shelves. A book can be associated with one Codex at a time. Open a cover in **Books** to reach the chapter and scene structure.
4. New Characters, Locations and Objects start with all active books in the current Codex selected. Remove unwanted book chips before or after saving, and use **Link book** to add an association. Expand manuscript mentions by book, chapter and scene, and open a mention to see its passage. Character mentions match derived first names when the manuscript occurrence begins with an uppercase letter. Add explicit aliases for other forms.
5. The book card's **Remove book from Codex** action preserves inactive book links, dates and event references. Associating the same manuscript again restores them. The book chip's removal action removes just that entry's link.

Use **View → Refresh** to reload the libraries, and open **Settings** (`CmdOrCtrl+,`) from the bookshelf or any Codex workspace to configure:

- **General**: application language (English or Svenska) for the bookshelf and global settings.
- **Appearance**: choose an **Application theme** (**System**, **Dark** or **Light**; **System** follows OS light/dark live) independently from **Manuscript appearance** (**Follow application theme** or always-light **Paper** pages in the reader).
- **Libraries**: inspect or change the active **NEO Codex Library**, manage saved NEO sources by folder name and book summary, set the active source or locate a moved NEO Library, and reset malformed local settings while keeping a local backup.

For a moved book folder within the active source, use **Relink book** from the association picker. Existing books remain unavailable when another NEO source is active.

Each Codex also has **Codex settings** (from the bookshelf card's **⋯** menu or the open Codex topbar) for its name, independent interface language (inherited from the application language unless overridden), and custom cover image options. Destructive Codex deletion stays separate in the bookshelf card's **⋯** menu.

When a record changes externally, **Review conflict** allows keeping local changes, accepting the latest record or continuing to edit the draft. A deleted record can be explicitly replaced with a new UUID. Existing relationships keep their original reference. After a successful write with a failed catalog reload, use **Retry refresh** to resume saving.

Use fully local folders on a filesystem that supports hard links for the Codex Library. Recognized cloud-provider roots can be unavailable even when files are downloaded. The compatibility target covers desktop novels. Screenplays and composed volumes are outside that target.

### Upgrade an existing Codex Library

Schema 3 gives each Codex its own folder under `codices/<codex-id>/`. The app shows an upgrade preview for a schema 2 library. Finish any synchronization, quit Codex on other devices and pause Git or other sync operations. Review the counts and reported issues, then confirm **Migrate library**. Codex checks the source, makes and verifies a complete local backup under the application profile, and moves the records without requiring NEO. It shows the backup path when finished.

For a schema 1 library, first use the grouping screen to assign books and records to one or more Codices. Keep linked records together. After confirming the grouping, review the separate schema 3 preview.

If interrupted, return to the same library and profile and review **Resume migration**. The recovery guide covers safely abandoning a schema 2 attempt and finishing schema 3 cleanup if the journal is missing. To find the backup after restarting, open Application Settings and look under **Libraries** for the local migration backup folder. After a successful migration, commit the finished layout together and update the app on your other machines before opening the synchronized library. [Backup, recovery and synchronization](docs/architecture.md#schema-3-backup-recovery-and-synchronization)

### Phase 3 owner evaluation

Use disposable local libraries and launch with `npm start`. In an existing installation, select the disposable Codex Library through **Settings** (`CmdOrCtrl+,`) before running the evaluation. Use a fresh OS user profile to exercise first launch with no existing settings.

1. Set up without selecting NEO. Create two Codices, add a standalone character with a birth date and a dated event, and check the Timeline. Add categories and a two-way relationship with independent descriptions. Confirm the second Codex has its own lists and selections.
2. Connect NEO from **Books**. Associate two books with the first Codex and one with the second. Check covers and shelf order. Attempt to add a book already assigned to the other Codex. Move one book between shelves in the disposable NEO Library and refresh.
3. Open a book from **Books** and set a chapter date. Add a scene time and override another scene date. Link an event to more than one book, including a scene with a long excerpt, and verify that the dialog fits at a smaller window size.
4. In the Timeline, select several books, entry types or entities. Check that Scenes and Events can appear together, and that standalone records remain eligible with Books set to **All**. Check chapter and mixed timed/untimed scene order, ages, mentions and **Undated**. Switch views and Codices, then restart and reopen the same Codex to check restoration. Use **Reset filters** to clear Timeline selections while retaining the entity views. Remove and then reassociate a book. Check that book filtering and mentions respect active membership and that the dates and references return. Temporarily move the disposable NEO Library and confirm the independent views still work.
5. In a separate copy of a pre-revision library, exercise migration into one Codex or a split. If NEO adds a persistent ID to a uniquely matching fingerprint reference in its original chapter, refresh and choose **Use persistent scene ID** in Manuscript structure. For manual relinking, edit the prose of an unoutlined scene in a disposable manuscript and use **View → Refresh** before relinking the unresolved reference. [Scene identification limits](docs/neo-integration.md#phase-3-scene-identification)

### Try the relationship map

Launch the current checkout using the commands under [Launch on macOS](#launch-on-macos). In a disposable Codex, create or reuse related characters, locations, objects and events. A standalone Codex works without connecting NEO.

1. In any saved record, open **Relationships → View map**. Compare the direct connections with the textual list. Add two relationships to the same record in the workspace and leave one description blank. Check that the map draws both connections.
2. Select a related node. Check the descriptions by both endpoints, use **Back** to retrace your selections, and use **Open details** to open its full record. Use **Close** or **Escape** to return to the originating workspace. Tab to a node and press Enter to select it with the keyboard.
3. Try a busy map and a long name. Scroll or drag the background to pan, use **−** and **+** to zoom, and use **Reset view** to restore the starting view. With the map viewport focused, the arrow keys pan. Resize the window and switch between System, Dark, Light or Paper manuscript appearance or between English and Svenska from **Settings** (`CmdOrCtrl+,`) or **Codex settings**.
4. To check draft preservation, clear a saved record’s name so its current edit cannot autosave. Open and explore the map, then close it and confirm the draft text, selection and filters are still present. Opening another record’s details uses the existing unsaved-changes confirmation.

The [Phase 5 review record](docs/phase-5-review.md) includes layout measurements and remaining collisions for synthetic neighborhoods up to 160 neighbors.

### Try the Codex-wide relationship overview

1. Open a Codex and select **Relationships** between **Events** and **Timeline**. Try a Codex with two disconnected networks, a standalone record and a pair linked more than once.
2. Check both ends of a labeled relationship. If Ivo calls Mira “Mentor” and Mira calls Ivo “Rival”, “Mentor” belongs next to Mira and “Rival” next to Ivo. Hover a long label to read it in full. Open **Relationships → View map** in an entity detail to check the same link in the radial map.
3. Filter entity types, toggle descriptions and show entities without relationships. A card whose links were filtered out says **Relationships hidden by filters**. **Reset filters** restores the defaults.
4. Search the visible network by name or alias. Choose a result with the pointer or press Enter to center on the first match. Drag the canvas or use the arrow keys while the viewport is focused. Use **−**, **+** and **Reset view** to change the zoom.
5. Select a card to highlight its direct connections. Press Escape in the graph or use **Clear selection**. Double-click the card, activate **Open details**, or press Enter on the selected card to open its existing detail. Return to **Relationships** to check the selection and viewport. Reopen the Codex to check that its filters and viewport were saved.
6. Drag an entity card to move it. Routes and directional descriptions update as it moves. The Codex saves its position when you release it. **Reset layout** restores automatic positioning, including for cards hidden by filters.
7. Try Dark, Light and Paper combinations, and switch between English and Swedish. Check a dense network at your usual window size and use search to reach a distant card.

[Relationship overview measurements and screenshots](docs/phase-9.1-verification.md#part-5-relationship-overview)

### Plan and compare timelines

Open **Timeline** in any Codex. **Main Timeline** contains the Codex chronology and can create events before you connect a manuscript. **New timeline** creates a manual timeline or an entity-based timeline. Manual timelines start empty. Entity-based timelines follow recognized manuscript mentions and explicit event associations. Both can add existing entries directly and accept **Add to timeline** from chapter, scene and event details.

Open **Compare timelines** and choose the tracks to show. Use the date field or **Find entry** to navigate, and use the slider, horizontal scroll or arrow keys on the chart to pan. Cluster buttons show entries crowded together. Dashed connectors identify shared entries. Undated entries are grouped below the tracks. [Phase 7 evaluation and screenshots](docs/phase-7-verification.md)

### Write documentation

Open a Codex and choose **Documentation**. **+** starts a document; it is saved as you write, with or without a title. Switch between **Edit**, **Preview** and **Split** above the text. Link books, events, dates and periods from the document; dates and periods can also be added to custom timelines. Documents are Markdown files under `codices/<codex-id>/documents/`. Links and images in the preview are shown as text. Very long texts with many short lines type slowly, so prefer several documents. [Known limitations](docs/phase-10-verification.md#known-limitations)

### Add a reference image or Codex cover

Open a saved Character, Location or Object and use **⋯ → Add image**. The image appears below the description. Click it or focus it and press Enter or Space to open a larger preview. Press Escape or choose **Close** to return. The same menu replaces or removes the image. When an image is unavailable, you can retry after synchronization or replace or remove it from the menu.

Open a Codex's **Codex settings** from the bookshelf card's **⋯ → Codex settings** item or the workspace topbar's settings button to set a custom cover image, replace or remove it, and toggle **Show Codex name** and **Show book icon** independently. The card retains its book count and exposes its name on hover and to assistive technology. **Remove cover image** restores the generated cover.

Import a local, still JPEG, PNG or WebP up to 20 MiB, 8,192 pixels per side and 24 megapixels. NEO Codex stores an optimized WebP in the portable library. Synchronize or back up the `images/` directory along with the JSON records. [Image storage and recovery](docs/architecture.md#managed-images) · [Evaluation checklist and screenshots](docs/phase-8-verification.md)

### Run checks

```sh
npm test
npm run test:desktop
```

`npm test` exercises the filesystem reader and store using disposable fixtures and requires Git for the merge and publication tests. `npm run test:desktop` requires a working desktop session and launches the pinned Electron with synthetic libraries and temporary profiles. It covers first launch, relaunch, reconnecting an existing Codex Library, confirming or canceling local settings recovery, and creating, associating and reopening Phase 2 records and manuscript references. It also checks autosave conflicts, failed catalog reloads, category selection, deletion and keyboard interactions. Phase 3 scenarios cover migration, chapter and scene dates, independent event dates, relinking after a simulated manuscript edit, persistent scene-ID promotion, timeline filters and workspace restoration across view changes and restarts. The relationship maps cover both descriptions, parallel links, unresolved endpoints, narrow windows and draft safeguards. The overview tests also check cross-book and standalone graphs, search and centering, filters, navigation, viewport restoration and screen-reader semantics exposed by Chromium. Phase 7 exercises standalone event planning, manuscript membership, comparison interaction, accessibility and restoration. Phase 8 checks image formats, optimization, ownership, failure recovery, workspace and shelf interactions, restart persistence and orderly close with an image import in progress. Phase 9.1 checks confirmation and cancellation, physical ownership, and offline migration and recovery using complete logical graph and image hash comparisons. Phase 9 checks Application Settings (`CmdOrCtrl+,`), platform native menus, independent Application theme (`System`/`Dark`/`Light`) and Manuscript appearance (`Follow application theme`/`Paper`) including legacy preference mapping, Codex Settings, per-Codex language inheritance and isolation, draft and scroll preservation, and restart persistence. Responsive checks drive the renderer viewport so native compositor window-sizing policy does not dictate the dimensions. Read-only scenarios compare the authored tree and the NEO source before and after the checks. The runner reports each scenario's result and the executed, passed and failed counts. See [Install locally](#install-locally) for package builds.

Use a fully local checkout for Git synchronization. New Codex libraries get `*.json text eol=lf` and `*.md text eol=lf` in the root `.gitattributes` when the file is absent. Existing libraries can add the same rules for consistent checkouts. Codex reads documents with either line ending. For provider-managed sources, consult the [local availability limits](docs/neo-integration.md#phase-1-implementation-findings).

### Ignore temporary publication files

New Codex libraries include the following rules in the root `.gitignore`. Migration adds the schema 3 rules while preserving existing entries. If you maintain your own rules, include these entries and keep publication files and migration journals out of Git.

```gitignore
/.codex-publish-*.tmp
/books/.codex-publish-*.tmp
/codices/*/.codex-publish-*.tmp
/codices/*/*/.codex-publish-*.tmp
/.codex-layout-migration.json
```

If a publication file is already tracked, remove its exact verified path from the Git index with `git rm --cached -- <path>`. This leaves the file on disk for any active or recoverable publication. The ignore rules apply once the path leaves the index.

## Project documents

- [Product vision](docs/product-vision.md)
- [NEO integration and source findings](docs/neo-integration.md)
- [Architecture and storage](docs/architecture.md)
- [Roadmap and approval gate](docs/roadmap.md)
- [Phase 2 review and corrections](docs/phase-2-review.md)
- [Phase 3 review and corrections](docs/phase-3-review.md)
- [Phase 5 review and closure](docs/phase-5-review.md)
- [Phase 6 verification and screenshots](docs/phase-6-verification.md)
- [Phase 7 verification and screenshots](docs/phase-7-verification.md)
- [Phase 8 verification and screenshots](docs/phase-8-verification.md)
- [Phase 9 verification and screenshots](docs/phase-9-verification.md)

## License

NEO Codex is licensed under the [MIT License](LICENSE). Reused NEO code and third-party assets retain their applicable copyright and license notices. See [license and reuse](docs/neo-integration.md#license-and-reuse).
