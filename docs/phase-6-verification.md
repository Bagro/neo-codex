# Phase 6 · Codex-wide relationship overview

The owner authorized Phase 6 after Phase 5 closed in `e112eb4`. Implementation and tests are in `ab17164` and are ready for hands-on owner evaluation. [Architecture](architecture.md#codex-wide-relationship-overview) · [Evaluation steps](../README.md#phase-6-owner-evaluation)

## Verification

Checks ran on macOS arm64 with Node 24.14.0 and Electron 45.7.0. The Electron suite used disposable libraries, NEO fixtures and profiles.

| Check | Result |
| --- | --- |
| `npm test` | 59 passing unit tests |
| `npm run test:desktop` | 19 passing scenarios |
| `npm audit` | Exit 1 with 11 moderate findings in the existing development packaging dependency chain. The forced remediation proposed Electron Builder 25.1.0. |
| `npm audit --omit=dev` | Exit 0 with zero findings |

The desktop tests cover relationships spanning two different books in one Codex, standalone Codices, isolation, cycles, parallel edges, unresolved endpoints, both directions, filters, search by alias, keyboard focus, pointer and keyboard panning, zoom and reset, passive details and workspace restoration. They inspect Chromium's accessible descriptions in English and Swedish and verify byte-for-byte preservation of the disposable authored libraries and source fixtures. The existing scenarios cover autosave, conflict recovery and navigation safeguards. The new overview scenario also exercises canceling and confirming the discard of an invalid draft before entering the tab.

## Measurements

The renderer benchmark used a 1028 × 667 CSS-pixel viewport, descriptions and true isolates enabled, and 13 draws for each graph. The table uses the last 10 draws after three warm-ups. Durations include graph projection, DOM creation, measurement, layout, fitting and synchronous box reads. They exclude paint and input handling. The samples mix all four entity types, shorter and very long names and labels, asymmetric and parallel links, branching networks, cycles, disconnected groups and isolated records. The larger cases add more links per component.

| Entities | Edges | Labels | Fitted zoom | Median / max (ms) | Card–card | Label–label | Label–card |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 | 27 | 42 | 39% | 4.45 / 4.60 | 0 | 1 | 0 |
| 100 | 143 | 221 | 17% | 15.30 / 23.20 | 0 | 17 | 2 |
| 300 | 699 | 1,078 | 8% | 73.30 / 98.90 | 0 | 136 | 44 |

Collisions count unordered box pairs intersecting by more than 0.1 CSS pixels in both axes at 100% zoom. This checks card and label rectangles in the measured inputs. Connector crossings and readability are outside that metric. The radial map also measured 160 neighbors and 190 links. The opening medians were 25.80 ms at 990 × 576 pixels and 29.05 ms at 330 × 321 pixels. Both samples had zero card pairs and one label–card pair. The narrow sample had two label–label pairs.

Dense components can overlap labels or route connectors behind other cards. The fitted view prioritizes component placement, and text can become too small to read at that scale. Search, zoom and panning make individual areas accessible. Hover a label to emphasize its edge and related description and expose the full text.

## Endpoint-label follow-up

The owner accepted the overall Phase 6 visual design and requested that both maps bring descriptions closer to their corresponding cards. The shared layout targets 10 CSS pixels at 100% zoom, measured between card and label rectangles. Collision avoidance considers nearby positions within the same endpoint’s half of the connector.

The follow-up passed 62 unit tests and 19 Electron scenarios on macOS arm64. The new checks cover edge length and direction, parallel curves, long descriptions and crowded endpoints, and measure the rendered gap in both views. The 300-entity overview sample recorded no card–card overlaps, 54 label–label pairs and one label–card pair. The narrow radial sample at 160 neighbors recorded no card–card overlaps, six label–label pairs and two label–card pairs.

## Screenshots

Set `NEO_CODEX_TEST_SCREENSHOTS` to an output directory when running `npm run test:desktop` to regenerate the captures. The original Phase 6 captures use the disposable East Sound fixture, which shows relationships across two member books, a separate network, and missing and unavailable endpoints.

- [Overview in Paper](phase-6-screenshots/overview-paper.png)
- [Search result and selection in Paper](phase-6-screenshots/overview-paper-selection.png)
- [Overview in Night](phase-6-screenshots/overview-night.png)
- [Overview in Light, Swedish](phase-6-screenshots/overview-light-sv.png)
- [Entity-centered map in Light](phase-6-screenshots/entity-map-light.png)

## Open acceptance

Hands-on owner evaluation, manual screen-reader testing and native CachyOS and Windows acceptance remain open. Local packaging workflows retain their Phase 4 verification status. The development packaging advisories remain open.
