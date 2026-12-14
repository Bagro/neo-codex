# Phase 8 verification and closure

**Complete.** The independent technical review of commit `c40ae22` returned **APPROVED WITH MINOR CHANGES**, with no verified defects in code or behavior. The owner approved Phase 8, accepted the documented limitations and authorized closure. Following the initial Phase 8 implementation in `e13b0af` and the UI/UX refinements in `c40ae22`, closure removes the unused book-card menu ID in `src/ui/app.js`, restores indentation, and distinguishes an image exceeding the 1 MB final encoding size limit (`imageEncodedTooLarge`) from an invalid image (`imageInvalid`). [Architecture](architecture.md#managed-images) · [Roadmap](roadmap.md#phase-8--optional-reference-images)

## Try with a disposable library

1. Open a Codex and select a saved Character with no image. Check that the detail opens in its passive reference state and gives the description its usual space. Use **⋯ → Add image** with a still portrait, select the image to preview it, and dismiss the preview with Escape.
2. Add a landscape to a Location and a transparent image to an Object. Check their proportions in detail and preview. Replace then remove each image through its entity menu. Continue editing the description and switch views.
3. On the bookshelf, add a bright cover and a dark cover to two separate Codices. Toggle **Show Codex name** and **Show book icon** through all four states. Hover over the tile to see the name. Check the book count, then remove a cover to restore the generated card.
4. Switch between Paper, Night and Light, and between English and Swedish. Restart the app and reopen the same records.
5. In a disposable copy, temporarily move an image out of `images/` while Codex is closed. Reopen the entity and edit its text. Put the file back and use **Retry**. Review the [storage and recovery instructions](architecture.md#managed-images) for Git conflicts or leftover files.

## Verification

macOS arm64, Node 24.14.0 and Electron 45.7.0. The suite uses disposable profiles and Git-friendly schema 2 libraries with synthetic story data and synthetic artwork.

| Check | Result |
| --- | --- |
| `npm test` | 76 passed |
| `npm run test:desktop` | 28 scenarios passed, including all 26 baseline scenarios |
| `npm audit` | 11 moderate development-only packaging findings |
| `npm audit --omit=dev` | 0 vulnerabilities |

The final full run passed after the existing overview restart test was updated to wait for its empty-state panel to mount. Its assertion is unchanged.

The new desktop scenarios exercised JPEG, PNG and WebP, a JPEG with EXIF rotation and a PNG extension, decoded corruption, portrait and landscape aspect ratios, alpha preservation, add/replace/remove for each supported entity type, upper-right header placement with full-width description, wrapping long names and narrow-window stacking, keyboard preview and dismissal, fallbacks and retry, adaptive cover title/icon contrast without opaque label backgrounds across light and dark artwork, cover visibility and book counts, restart persistence and orderly close during an image operation. Synthetic NEO fixture bytes and the original source images matched their snapshots. The unit tests exercised input limits, unsupported and animated signatures, absent image metadata, ownership, path traversal and links, publication and metadata failures, revision conflicts, cleanup errors, unresolved candidate preservation, permanent entity deletion and recoverable Codex deletion.

### Optimization measurements

| Synthetic input | Source bytes | Stored WebP bytes | Stored dimensions |
| --- | ---: | ---: | --- |
| JPEG portrait | 27,460 | 8,948 | 620 × 800 |
| PNG landscape | 58,578 | 10,106 | 1,600 × 800 |
| Transparent WebP lantern | 11,552 | 7,928 | 650 × 540 |
| High-entropy PNG | 4,754,926 | 487,762 | 1,360 × 1,020 |

The high-entropy image encoded to 870,262 bytes on the first attempt at 1,600 × 1,200 and quality 0.85. It reached the preferred target after smaller-dimension and quality attempts. The orientation fixture produced an 800 × 620 WebP of 8,890 bytes. Its EXIF data was absent from the stored result. [Processing policy and limits](architecture.md#managed-images)

### Electron screenshots

- Character [without an image](phase-8-screenshots/phase8-character-plain.png), [with a portrait](phase-8-screenshots/phase8-character.png), and [with its preview open](phase-8-screenshots/phase8-preview.png).
- Location [with a landscape](phase-8-screenshots/phase8-location.png) and Object [with a transparent image](phase-8-screenshots/phase8-object.png).
- Bookshelf in [Light](phase-8-screenshots/phase8-bookshelf-light.png), [Night](phase-8-screenshots/phase8-bookshelf-night.png), [Paper](phase-8-screenshots/phase8-bookshelf-paper.png) and [Paper with Swedish counts](phase-8-screenshots/phase8-bookshelf-paper-sv.png). [Name and icon enabled on dark artwork](phase-8-screenshots/phase8-bookshelf-both-overlays.png).
- Swedish character detail in [Light](phase-8-screenshots/phase8-character-light-sv.png), [Night](phase-8-screenshots/phase8-character-night-sv.png) and [Paper](phase-8-screenshots/phase8-character-paper-sv.png).

## Accepted limitations and open checks

- **JPEG files containing MPF multi-picture markers.** Preflight validation rejects any JPEG containing an APP2 `MPF\0` marker (`imageAnimated`), including still JPEGs that carry secondary multi-picture metadata (such as some smartphone or camera exports).
- **Strict JPEG and PNG framing validation.** Preflight checks require strict container framing (`IHDR` first, `IDAT` present, and `IEND` at the exact end of the file for PNG; `SOI`, `SOF0`–`SOF2`, `SOS`, and `FFD9` at the exact end of the file for JPEG). Files with trailing bytes after the end marker or other SOF variants are rejected as invalid.
- **Write queue during image selection and processing.** `changeImage` runs on the serialized main-process write queue, so the queue is held while the OS file-picker dialog is open and while the hidden Chromium decoder optimizes the image. Orderly close waits for queued operations to finish.
- **Full catalog loading during managed image authorization.** Authorizing entity image reads (`managedImage`) and writes (`changeImage`) loads the library catalog via `loadRecords()` to verify Codex ownership and current `imageId` references.
- **Cover image reloading during bookshelf rendering.** Bookshelf rendering requests each custom cover via `managedImage` IPC rather than caching decoded cover data URLs across bookshelf re-renders.
- **Interrupted operations and manual recovery of orphaned image files.** A killed process, crash, or failed unlink after a metadata commit can leave an unreferenced file in `images/` or a referenced file missing. There is no automatic orphan sweep; follow the [manual recovery steps](architecture.md#managed-images) after synchronization or interruption.
- **Existing library Git ignore requirements.** Existing Codex libraries and libraries with custom `.gitignore` files are not modified automatically. Add `/images/.codex-publish-*.tmp` and the other [temporary publication ignore rules](../README.md#ignore-temporary-publication-files) manually to `.gitignore` in existing libraries.
- **Open platform and lifecycle checks.** Native CachyOS, Windows, manual screen-reader acceptance and system-initiated shutdown remain open. The development-only packaging dependency advisories remain open.
