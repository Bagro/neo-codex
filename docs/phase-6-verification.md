# Phase 6 · Codex-wide relationship overview

**Complete.** The independent technical review of `1388db8` returned **APPROVED WITH MINOR CHANGES**, with no verified defects in code or behavior. The owner approved Phase 6 and accepted the limitations below. The required documentation correction refreshes the benchmark after the endpoint-label adjustment. [Architecture](architecture.md#codex-wide-relationship-overview) · [Roadmap](roadmap.md#phase-7--custom-and-parallel-timelines)

Phase 9.1 Part 5 refines the Codex-wide overview. The measurements below record the Phase 6 baseline. [Part 5 results](phase-9.1-verification.md#part-5-relationship-overview)

## Verification

The independent reviewer reproduced the test and audit baseline on `1388db8`. The closure reran the unit and desktop suites on macOS arm64 with Node 24.14.0 and Electron 45.7.0. The Electron suite used disposable libraries, NEO fixtures and profiles.

| Check | Result |
| --- | --- |
| `npm test` | 62 passing unit tests |
| `npm run test:desktop` | 19 passing scenarios |
| `npm audit` | Exit 1 with 11 moderate findings in the existing development packaging dependency chain. The forced remediation proposed Electron Builder 25.1.0. |
| `npm audit --omit=dev` | Exit 0 with zero findings |

The desktop tests cover relationships spanning two different books in one Codex, standalone Codices, isolation, cycles, parallel edges, unresolved endpoints, both directions, filters, search by alias, keyboard focus, pointer and keyboard panning, zoom and reset, passive details and workspace restoration. They inspect Chromium's accessible descriptions in English and Swedish and verify byte-for-byte preservation of the disposable authored libraries and source fixtures. The existing scenarios cover autosave, conflict recovery and navigation safeguards. The new overview scenario also exercises canceling and confirming the discard of an invalid draft before entering the tab.

## Measurements

The renderer benchmark used a 1028 × 667 CSS-pixel viewport, descriptions and true isolates enabled, and 13 draws for each graph. The table uses the last 10 draws after three warm-ups. Durations include graph projection, DOM creation, measurement, layout, fitting and synchronous box reads. They exclude paint and input handling. The samples mix all four entity types, shorter and very long names and labels, asymmetric and parallel links, branching networks, cycles, disconnected groups and isolated records. The larger cases add more links per component.

The original timings are from `ab17164`, before the endpoint-label adjustment. The independent reproduction and closure rerun both used `1388db8`. Fitted zoom and collision counts describe the closure rerun.

| Entities | Edges | Labels | Fitted zoom | Original median (ms) | Independent median (ms) | Closure median / max (ms) | Card–card | Label–label | Label–card |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 | 27 | 42 | 36% | 4.45 | 4.5 | 4.15 / 4.60 | 0 | 1 | 0 |
| 100 | 143 | 221 | 17% | 15.30 | 16.9 | 14.85 / 21.20 | 0 | 1 | 0 |
| 300 | 699 | 1,078 | 8% | 73.30 | 88.9 | 88.45 / 101.60 | 0 | 54 | 1 |

Collisions count unordered box pairs intersecting by more than 0.1 CSS pixels in both axes at 100% zoom. The metric covers card and label rectangles in these samples. Connector crossings and readability are outside its scope.

The endpoint-label adjustment reduced label–label overlaps from 17 to 1 at 100 entities and from 136 to 54 at 300 entities. Label–card overlaps fell from 2 to 0 and from 44 to 1, respectively. All three samples had zero overlapping card pairs. Dense components can still have overlapping edge labels and connectors that cross or run behind cards. Text can become too small to read at fitted zoom. Search by name or alias to center on a record, use zoom and panning to explore its surroundings, and hover a label to highlight its edge and reveal the full text.

The radial benchmark used 160 neighbors and 190 links. In both viewports the closure rerun recorded zero card–card overlaps. The table shows the closure collision counts.

| Viewport (CSS px) | Original median (ms) | Independent median (ms) | Closure median / max (ms) | Label–label | Label–card |
| --- | ---: | ---: | ---: | ---: | ---: |
| 990 × 576 | 25.80 | 28.7 | 28.70 / 40.90 | 1 | 0 |
| 330 × 321 | 29.05 | 32.2 | 32.25 / 40.00 | 6 | 2 |

## Endpoint-label follow-up

The owner accepted the overall Phase 6 visual design and requested that both maps bring descriptions closer to their corresponding cards. The shared layout targets 10 CSS pixels at 100% zoom, measured between card and label rectangles. Collision avoidance considers nearby positions within the same endpoint’s half of the connector.

The new checks cover edge length and direction, parallel curves, long descriptions and crowded endpoints, and measure the rendered gap in both views.

## Accepted limitations and open checks

- **Unusually wide layers.** The overview stacks each breadth-first layer vertically and folds deep components into bands. A central entity with hundreds of direct relationships can leave its neighbors in one very tall column. In the independent review's synthetic probe with 150 × 48 CSS-pixel cards and a 1028 × 667 viewport, a 300-leaf star needed about 1.9% zoom to fit and a 1,000-node tree needed about 0.6%. The overview clamps fit zoom to a minimum of 3.5%, so both views are clipped and require panning. Search by name or alias to center on a record, zoom in for readable text, and pan by dragging or using the arrow keys with the viewport focused. For direct relationships, open the entity's detail and choose **Relationships → View map** to use the entity-centered radial map.
- **Dense labels.** Some edge labels still overlap in dense networks, including in the entity-centered map. See the [collision measurements](#measurements).
- **Very large graphs.** Beyond the measured 300-entity overview samples, synchronous layout can take substantially longer. The independent review measured about 390 ms for the pure layout of a 1,500-node graph with 5,600 edges and about 490 ms for a 1,000-node tree. These probes exclude rendering.
- **Manual acceptance.** Manual screen-reader testing and native CachyOS and Windows acceptance remain open. Local packaging workflows retain their Phase 4 verification status. The development packaging advisories remain open.

## Screenshots

Set `NEO_CODEX_TEST_SCREENSHOTS` to an output directory when running `npm run test:desktop` to regenerate the captures. The Phase 6 captures were regenerated from the disposable Copper Inlet fixture. It shows relationships across two member books, a separate network, and missing and unavailable endpoints.

- [Overview in Paper](phase-6-screenshots/overview-paper.png)
- [Search result and selection in Paper](phase-6-screenshots/overview-paper-selection.png)
- [Overview in Night](phase-6-screenshots/overview-night.png)
- [Overview in Light, Swedish](phase-6-screenshots/overview-light-sv.png)
- [Entity-centered map in Light](phase-6-screenshots/entity-map-light.png)
