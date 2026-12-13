# Phase 5 technical review and closure

## Targeted re-review and owner acceptance

The owner reported that the independent targeted re-review of commit `6545792` returned **APPROVED** with no remaining defects or blockers. The owner formally approved Phase 5. **Phase 5 is complete.** The verification and measurements below are from the finalization of the reviewed commit.

## Independent review of `8a5acb6`

The owner reported **APPROVED WITH MINOR CHANGES** with no blocking defects and approved the visual direction. The finalization brief identified screen-reader exposure, layout maintainability and potentially position-dependent label measurement. The owner will continue evaluating dense relationship networks during practical use. The full review attachment was unavailable during finalization, so this record relies on the verdict and findings in the owner's brief.

## Corrections

- Neighbor buttons and named groups for unresolved endpoints expose the relationship perspective and all directional descriptions through `aria-describedby`. Each parallel relationship contributes its own text. Unlabeled links have localized text and the selected entity is announced as such. Visual labels are excluded from the accessibility tree to avoid duplicate reading. Existing tab stops and focus indicators remain.
- The pure radial layout function takes unscaled card and label measurements and viewport dimensions. It returns card rectangles, connector geometry, label positions and fitted zoom. It keeps the approved pair orientation, staggered rings and curved parallel edges. Card relaxation reuses fixed label dimensions and stops within a hundredth of a CSS pixel of the separation target. Label placement evaluates a bounded set of candidates and gives card overlap greater weight than label overlap.
- On the reviewed commit, moving a long label near the right edge of its scene changed its measured box from **164 × 51 to 24 × 51 CSS pixels**. Absolute positioning caused the automatic width to shrink to the available space. Desktop checks also reproduced a small geometry difference after returning to the same hub while measurements could depend on the current zoom. The renderer now uses intrinsic widths under the existing CSS caps and measures the graph at zoom 1 before positioning. Viewport-only relayout reuses those measurements. The regression checks compare card and label boxes, connector paths and scene bounds after wide and narrow resize round trips, across all themes and after revisiting the hub. [Architecture](architecture.md#relationship-map)

## Layout and collisions

A synthetic renderer benchmark in the desktop suite opened each graph 13 times per viewport on macOS arm64 with Electron 45.7.0. The table uses the last 10 opens after three warm-ups. Time includes catalog projection, DOM creation and measurement, layout, initial fitting and synchronous bounding-box reads. It excludes painting and input dispatch. The wide viewport measured 990 × 576 CSS pixels and the narrow viewport 330 × 321. Empty maps had 26 more pixels of height with the zoom controls hidden.

The synthetic graphs mixed all four entity types, used names up to 360 characters and descriptions up to 399 characters, and included parallel and unlabeled links. Intersections count unordered rectangle pairs with more than 0.1 CSS pixels of overlap on each axis at the rendered zoom.

| Neighbors | Edges / visible labels | Wide median / max (ms) | Narrow median / max (ms) | Label–label pairs wide / narrow | Label–card pairs wide / narrow |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0 / 0 | 0.50 / 0.60 | 0.50 / 0.80 | 0 / 0 | 0 / 0 |
| 1 | 1 / 1 | 0.60 / 1.10 | 0.70 / 0.90 | 0 / 0 | 0 / 0 |
| 4 | 6 / 5 | 1.00 / 1.40 | 1.10 / 1.30 | 0 / 0 | 0 / 0 |
| 30 | 36 / 29 | 4.75 / 7.10 | 4.35 / 8.90 | 1 / 3 | 0 / 1 |
| 100 | 120 / 97 | 14.65 / 21.10 | 14.85 / 19.80 | 1 / 3 | 0 / 0 |
| 160 | 190 / 154 | 27.35 / 34.30 | 31.55 / 42.60 | 1 / 3 | 0 / 0 |

No card–card overlaps occurred in these cases. The same 160-neighbor benchmark on the reviewed commit took 124.80 ms wide and 123.95 ms narrow at the median. It had 25 and 21 card–card pairs, 42 and 36 label–label pairs, and 12 and 9 label–card pairs, respectively. These samples cover one graph per size. The counts measure rectangle intersections and omit connector crossings and manual readability judgments. Dense graphs can still need panning at the minimum fitted zoom. No further performance tuning was made after these measurements.

## Finalization verification

| Check | Result on macOS arm64 |
| --- | --- |
| `npm test` | 56 passed on Node 24.14.0 |
| `npm run test:desktop` | 17 scenarios passed on Electron 45.7.0 |
| `npm audit` | Exit 1 with 11 moderate findings in the development packaging dependency chain. The forced fix proposed Electron Builder 25.1.0. |
| `npm audit --omit=dev` | Exit 0 with zero findings |

The desktop tests inspect Chromium's accessibility tree in English and Swedish, including the selected hub, reverse perspectives, parallel and unlabeled links, unresolved endpoints and complete long descriptions. They also verify visible keyboard focus, zoom, panning, history, draft preservation, passive opening of existing entities and immediate name focus for new ones. The full suite used disposable profiles and libraries and confirmed that the NEO and map fixture trees matched their snapshots.

## Non-blocking observations and open checks

- Dense neighborhoods can still show occasional edge-label overlaps and require panning. The owner will continue evaluating dense graphs during practical use. [Benchmark measurements](#layout-and-collisions)
- Chromium accessibility tree checks verified the semantics exposed by the renderer. Manual screen-reader testing remains open.
- Native CachyOS and Windows acceptance remain outstanding and proceed independently of feature development. The 11 moderate development packaging findings remain open. The production dependency audit reported zero findings. [Local installation and practical use](roadmap.md#phase-4--local-installation-and-practical-use)

The next planned phase is the Codex-wide relationship overview with entity-type filtering. Phase 6 awaits discussion and explicit owner approval of its product requirements. [Roadmap](roadmap.md#phase-6--codex-wide-relationship-overview)
