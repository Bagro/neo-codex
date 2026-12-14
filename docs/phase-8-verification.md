# Phase 8 verification and owner evaluation

The owner approved the Phase 8 requirements and explicitly authorized implementation on December 14, 2026. Phase 7 was closed in `55e4abf`. Following the initial Phase 8 implementation in `e13b0af`, the Phase 8 UI/UX refinements (compact upper-right header placement for entity reference images and natural adaptive cover title/icon styling without opaque labels) were implemented and verified. Phase 8 awaits hands-on owner evaluation.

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

## Open checks

Native CachyOS, Windows, manual screen-reader acceptance and system-initiated shutdown remain open. Cross-device synchronization uses Git to resolve concurrent JSON edits. An interrupted operation or failed unlink may require manual recovery after synchronization.
