# Phase 9.1 Part 5 independent technical review

The latest focused re-review of `141a67c` returned **APPROVED** and was documented in `985120a`. R1 and R2 are resolved. The owner subsequently completed evaluation and formally accepted Part 5. [Focused re-review](#focused-independent-re-review-of-141a67c) · [Owner acceptance and closure](#owner-acceptance-and-closure)

Reviewed commit `95b1daf` against `48d7e45`. **Verdict: CHANGES REQUIRED.**

One defect (F1) freezes the Relationships view after an ordinary card drag, and the freeze returns on every reopen. The rest of the feature held up: storage, scope and revision handling are sound, and the added crossings are an acceptable trade-off. The visual and interaction review is deferred by the owner and was not part of this review. No application code or tests were changed. [Implementation verification](phase-9.1-verification.md#part-5-relationship-overview) · [Requirements](roadmap.md#part-5--relationship-overview-refinements) · [Architecture](architecture.md#portable-relationship-layout)

The first review findings describe `95b1daf`. The [targeted independent re-review](#targeted-independent-re-review-of-b96624e) records the disposition after corrections. [Corrections](phase-9.1-verification.md#corrections-after-the-independent-review)

## Verification run

Native CachyOS x86-64 (kernel 7.3.9) under Wayland, Node 26.15.0, Electron 45.7.0, synthetic data only.

| Check | Result |
| --- | --- |
| `npm test` | 98 passed, 1 macOS-specific test skipped |
| `npm run test:desktop` | Exit 0. The overview and relaunch scenarios passed with the rest of the suite |
| Overview and entity-centered benchmarks (part of the desktop run) | Counts match the reported table, including 1,370 crossings and zero edge–card intersections. Dense open median 98 ms (reported 102), high-degree preview 14.9 ms (reported 14.8) |
| `npm audit` / `npm audit --omit=dev` | 12 moderate development-only findings / zero |
| `git diff --check 48d7e45..95b1daf` | Passed |

Additional probes ran from a scratch directory against the committed modules with temporary libraries. They are not committed.

## Findings

### F1. A saved card position can hang the renderer (High, confirmed, required)

[`relationship-overview-layout.js:146-153`](../src/ui/relationship-overview-layout.js#L146-L153)

The loop that moves an automatic card below a manually placed one sets `card.y = bottom + card.h / 2` and then retests `y - h / 2` against `bottom`. With fractional values, `(bottom + h / 2) - h / 2` can round to slightly less than `bottom`. The overlap area stays positive, `y` is assigned the same value again, and the loop never ends. The store rounds coordinates to one decimal place, so fractional values are normal.

**Reproduction.** Two unlinked 160 × 56 cards get automatic centers (110, 58) and (110, 228). Save the first card at (110, 209.4) through `changeRelationshipLayout`, read it back, and pass it to `layoutRelationshipOverview`. The call did not return within 10 s.

**Frequency.** In 20,000 simulated single-card drops that overlapped one automatic slot, 1.2–1.5% did not terminate, for each of four card heights.

**Effect**, from the code path (reproduced through the store and layout modules, not by dragging in the running app):

- The position is written before the relayout ([`workspace-relationship-overview.js:63-65`](../src/ui/workspace-relationship-overview.js#L63-L65)), so the bad value is already saved when the window freezes.
- Each later visit to Relationships runs the same layout. **Reset layout** cannot be reached. Recovery means editing or deleting `relationship-layout.json` by hand.
- The file is portable, so Git carries the freeze to other machines. Positions saved without a freeze can also trigger it elsewhere, because card sizes, and therefore automatic slots, depend on fonts, language and content.
- Orderly close asks the renderer about drafts, so a hung renderer can leave the close pending ([Phase 7 limits](phase-7-verification.md#limits-and-open-checks)).

**Correction.** Make each iteration strictly clear the boxes it collided with. `card.y = Math.ceil(bottom) + card.h / 2` had no rounding failures in a sweep of fractional bottoms with integer card heights. Add a unit test with the reproduction above and a sweep of fractional pinned positions.

### F2. Unrelated connectors can share one line (Medium, confirmed, recommended)

[`relationship-overview-routing.js:147-148`](../src/ui/relationship-overview-routing.js#L147-L148), [`:164-184`](../src/ui/relationship-overview-routing.js#L164-L184)

The outside-lane search gives every route on the same side of a column the same coordinate, and `intersects` counts only proper crossings, so collinear runs cost nothing.

**Reproduction.** Four 160 × 52 cards in one column at y = 0, 120, 240 and 360, with links A–C and B–D. Both routes run along x = 89 and coincide from y = 120 to 240. It reads as one connector from A to D. Hover still highlights each relationship separately.

**Correction.** Offset lanes that are already occupied, or add a cost for collinear overlap with unrelated routes. If the owner accepts this instead, record it with the other limitations.

The old layout did this far more often in the dense case (see below), so this is not a regression in overall clarity.

### F3. A cancelled drag turns off fit-to-window (Low, confirmed by code reading)

[`workspace-relationship-overview.js:502`](../src/ui/workspace-relationship-overview.js#L502)

`cancelCardDrag` calls `restoreView`, which sets `fitted = false`. After Escape or `pointercancel` from a fitted view, resizing the window no longer refits until **Reset view**. Remember `fitted` when the drag starts and call `fit()` on cancel if it was set.

### F4. Documented limitations are narrower than observed (Low, confirmed)

[`architecture.md:231`](architecture.md#portable-relationship-layout), [`phase-9.1-verification.md:195`](phase-9.1-verification.md#limits-and-open-checks)

- The text ties routes through cards to overlapping or surrounded manual cards. With jittered grid positions and **no** overlaps, random links crossed unrelated cards in 0 of 45 routes (30 cards), 6 of 160 (100) and 83 of 450 (300). Random long links are harsher than typical authored graphs, but overlap is not required.
- One line per entity does not guarantee a clean merge. In a disposable repository, moves of two adjacent entries conflicted, as did two branches that each created the file. Non-adjacent moves merged. Conflict markers leave the file intact, show "Saved layout is unavailable" and disable reset.

State both in the limitations.

### F5. Test gaps (Low)

- No unit test uses fractional manual positions that collide with automatic slots, which is why F1 passed.
- No test cancels a card drag with Escape or `pointercancel`. The desktop Escape check covers the filter menu.
- The storage test covers malformed and linked layout files, but not a newer file version.

## Crossings: 900 to 1,370

**Acceptable trade-off, not a defect.** A script reimplemented the dense fixture with approximate card sizes, so its figures are comparable with each other but not with the benchmark table.

| Variant (300 entities, 699 links) | Proper crossings | Unrelated pairs sharing a line | Links through cards |
| --- | ---: | ---: | ---: |
| Previous layout and curves | 882 | 1,109 | not comparable |
| New placement, straight lines | 1,069 | 124 | 142 |
| New placement, routed | 1,300 | 414 | 0 |
| Routed, no crossing cost | 1,499 | 419 | 0 |
| Routed, crossing cost 1,000 | 1,217 | 581 | 0 |

- About 190 of the added crossings come from the new ordering and placement, which also sharply reduces stacked lines. Stacked lines are invisible to the crossing count, so the old figure understated the old clutter.
- About 230 come from going around cards.
- The crossing cost works (1,499 to 1,300). Raising it trades crossings for more shared lines and longer routes, so the current value is reasonable.
- The 100-entity fixtures show no meaningful change in crossings.

A better ordering pass could lower the count. It is not needed for this phase.

## Checked without findings

- **Determinism.** Same input gives the same layout. A drag preview reroutes incrementally, so the full layout on release can differ from the preview. That follows from the design.
- **Label semantics.** Each description sits at the endpoint it describes, on that endpoint's half of the route, in both directions.
- **Storage.** Main-process scope checks, entity ownership, revision conflicts, failed writes, symlink refusal and atomic publication behave as documented. Reset writes an empty map and leaves authored records unchanged.
- **Deleted and stale references.** Stale positions stay inert until reset, and a deleted entity cannot be moved.
- **Filtering and new entities.** Manual positions are preserved. Automatic cards may repack around them.
- **Backward compatibility.** The `48d7e45` store read and wrote a library containing the layout file, reported no problems and left the positions intact.

## Theoretical risks and optional improvements

- **Very high-degree hubs.** A synthetic hub preview took about 29, 102 and 400 ms per frame at 99, 199 and 399 links (approximate card sizes, routing and labels only). The reported limit of 300 entities is honest. Skipping label placement during preview for large hubs would be a small improvement if real use needs it.
- **Drop cost.** Each drop reads every record in the Codex to validate one ID. Not measured on large libraries.
- **Unavailable layout.** The message names no file. Naming `relationship-layout.json` would help recovery from a merge conflict.

## Before approval

Fix F1 with its test, then run a targeted re-review. F2 to F5 can be fixed alongside or accepted by the owner.

## Targeted independent re-review of b96624e

**CHANGES REQUIRED**

The original saved-position freeze is fixed. Connector separation and drag cancellation work as intended in the reviewed cases. The remaining blocker is an avoidable route through a card in a sparse, non-overlapping manual layout. Both revisions reproduce it. The approved scope includes automatic routing around cards while authors position them freely. [Approved scope](roadmap.md#part-5--relationship-overview-refinements)

| Finding | Independent result |
| --- | --- |
| F1 | Fixed. The displaced-card pass visits each occupied box once after sorting, so floating-point equality cannot cause a retry loop. The original `(110, 209.4)` position was saved and reloaded through a disposable store. The old layout timed out in a worker and the corrected layout placed the unpinned card at `(110, 280)` with the pin preserved. A further 3,000 synthetic layouts with mixed card sizes, multiple fractional pins and boundary coordinates terminated without automatic-card overlaps. |
| F2 | The original four-card reproduction separates the two outside lanes and preserves card clearance. The dense benchmark reproduced 157 shared connector pairs, down from 516, with a modest increase in opening time and zero unrelated card intersections across all four automatic fixtures. The routing change adds a bounded number of lane candidates and applies the same card-clearance checks to each. |
| F3 | Fixed. An active drag captures the fit flag before the preview changes it. Escape and `pointercancel` restore fitted resize behavior and make zero portable position writes in the desktop scenario. Cancellation from a custom view still follows the existing center and zoom restoration path. |
| F4 | The documentation now describes Git conflicts and routes through cards in manual layouts without overlaps. The five-card reproduction below establishes that the obstacle-routing limitation reaches a sparse layout with a clear detour. |
| F5 | The 5,604-case fractional sweep timed out against `95b1daf` and the four-card lane test failed on the shared-line assertion. Both pass against `b96624e`. The desktop test starts an actual drag, verifies preview geometry, cancels and checks automatic refitting before pressing Reset view. The version-2 file check verifies read, move and reset refusal and preserves its bytes. The exact persisted F1 position and the manual obstacle case were checked in scratch probes. |

### Confirmed blocker in manual obstacle routing

Use five 160 × 52 cards with these graph-space centers and one unlabeled relationship from A to B.

| Card | x | y |
| --- | ---: | ---: |
| A | 210 | 175 |
| B | 957 | 184 |
| C | 212 | 255 |
| D | 198 | 107 |
| E | 382 | 191 |

Both `95b1daf` and `b96624e` return a two-point connector from about `(290, 176)` to `(877, 183)` through E. The cards are disjoint. A detour through `(130, 175)`, `(100, 175)`, `(100, 70)`, `(957, 70)` and `(957, 158)` was checked against the router's 9-unit padding on every unrelated card. It clears them all. The bounded corner search can miss this corridor and the final straight fallback crosses E.

Handle this sparse case and verify clearance on a fixed manual-layout reproduction. Dense or severely obstructed layouts can still warrant a bounded routing limit. Global crossing minimization and exhaustive path search are outside this review.

### Accepted trade-off and optional follow-up

- The owner accepts the increase from 1,370 to 1,548 proper crossings in the dense automatic fixture in exchange for fewer ambiguous shared connector segments. Some shared segments and label collisions remain. Those counts do not drive the verdict.
- Adjacent Git edits and concurrent file creation can conflict. The documented recovery behavior preserves the layout file and flags it as unavailable.
- Additional manual-layout performance fixtures would help track search cost if dense, freely positioned graphs become common in practical use.

### Independent verification

Native CachyOS x86-64 under Hyprland/Wayland, Node 26.15.0 and Electron 45.7.0. The complete unit and desktop suites used disposable fixtures.

| Check | Result |
| --- | --- |
| `npm test` | 100 passed, one macOS-specific skip |
| `npm run test:desktop` | All 34 scenarios passed |
| `npm audit` and `npm audit --omit=dev` | 12 moderate development-only packaging findings and zero production findings |
| `git diff --check 95b1daf..b96624e` | Passed |

| Automatic fixture, entities / edges | Open median (ms) | Preview median (ms) | Proper crossings | Shared pairs | Unrelated edge–card pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| 30 / 27 | 5.0 | 0.3 | 0 | 0 | 0 |
| 100 / 143 | 14.5 | 0.3 | 10 | 2 | 0 |
| 300 / 699 | 106.4 | 1.6 | 1,548 | 157 | 0 |
| 100 / 103, high-degree | 25.7 | 15.4 | 0 | 0 | 0 |

The dense opening median was 98.4 ms for `95b1daf` in the same harness. The entity-centered map benchmark reached 160 neighbors and 190 links, with opening medians of 17.2 ms wide and 19.6 ms narrow. Both benchmarks exclude paint. [Earlier comparison and measurement method](phase-9.1-verification.md#comparison-with-95b1daf)

A separate routing-only stress probe used jittered manual grids with random long links and no labels. The same routes crossed unrelated cards on both revisions in each sample. These fixtures differ from the original review's jittered grids. Timings are medians of nine calls per revision after four warm-ups, with revisions alternating order.

| Manual fixture, entities / edges | Routing median before / after (ms) | Routes through unrelated cards, both revisions |
| --- | ---: | ---: |
| 30 / 45 | 2.5 / 2.9 | 0 |
| 100 / 160 | 113.9 / 116.2 | 20 |
| 300 / 450 | 1,001.3 / 1,017.6 | 173 |

At this review stage, owner evaluation and native macOS regression verification were still open.

The findings and verdict above apply to `b96624e`. The subsequent corridor-routing correction is reviewed [below](#focused-independent-re-review-of-f36cc5a). [Correction and comparison](phase-9.1-verification.md#manual-obstacle-routing-correction)

## Focused independent re-review of f36cc5a

**CHANGES REQUIRED**

The passage graph is sound: it finds a route wherever one exists. The code that turns the graph search into points is wrong, so many detoured connectors do not end on their destination card. One line causes it.

### R1. Detoured connectors stop short of the destination card (High, confirmed, required)

[`relationship-overview-corridors.js:92`](../src/ui/relationship-overview-corridors.js#L92)

`connect` builds the path backwards, from the destination border to the start border, and reverses it at the end. It seeds the list with `target.points.toReversed()`, which puts the destination's outer point ahead of its border point. The finished path therefore runs from the corridor to the border and then steps back out. `shorten` often drops the border point altogether.

**Effect.** The connector ends up to a card clearance or more away from the card, or doubles back onto it. The endpoint description is placed from that wrong end. In some layouts the misordered segment also cuts through an unrelated card although a clear route exists. The same code serves drag preview and reconstruction. `b96624e` has no such fault.

**Reproduction.** In the five-card layout above, the A to B connector ends at `(868, 219)`. Card B spans x 877 to 1037 and y 158 to 210. With the endpoints swapped, the connector ends at `(123, 210)`, outside card A (x 130 to 290, y 149 to 201).

| Fixture | Routes not ending on both cards, `b96624e` / `f36cc5a` / one-line change |
| --- | ---: |
| 8,000 random non-overlapping layouts, 9,623 routes | not run / 809 / 0 |
| Jittered manual grid, 30 cards, 45 links | 0 / 12 / 0 |
| Jittered manual grid, 100 cards, 160 links | 0 / 87 / 0 |
| Jittered manual grid, 300 cards, 450 links | 0 / 339 / 0 |
| Four automatic fixtures | not run / 0 / 0 |

**Correction.** Seed the list with `[...target.points]`. A scratch copy with only that change passed the unit suite (104 passed, one skip). The desktop suite was not run on it.

### R2. The new tests do not check where a route ends (Medium, confirmed, required)

`assertRouteClear` checks clearance only. The five-card test compares each description with the route's own ends, so a detached end satisfies it. The blocked-port test asserts that the start is on card A and never checks the end. All three pass on routes affected by R1.

**Correction.** In `assertRouteClear`, assert that `route.start` and `route.end` lie on the borders of their cards. Include a reversed five-card edge and a parallel pair.

### Obstacle avoidance, determinism and termination

The router was compared with an independent reachability search over all obstacle coordinates, with 9 px of clearance around unrelated cards.

| 8,000 random layouts | `f36cc5a` | One-line change |
| --- | ---: | ---: |
| Non-overlapping: viable route missed, of 9,623 routes | 26 | 0 |
| Overlapping allowed: viable route missed, of 9,586 routes | 22 | 0 |

With the change, no route crossed an unrelated card where a viable path existed. Non-overlapping routes never crossed their own endpoint cards. The alternative ports and passage joins therefore need no further change.

- **Determinism.** Repeated calls gave identical routes in every non-overlapping trial and in the unit tests. Preview may still differ from the full rebuild, as before.
- **Termination.** The graph search visits each span once, the backward walk follows parents to a start port, and the span pointers stop at an unbounded span. No run hung.
- **Drag preview.** Blocked routes are retried each frame, and a passage opened by the moved card is picked up.

### F1 to F5

- F1, F3, F4 and F5: placement, cancellation and layout-file behavior are unchanged and their unit and desktop checks pass.
- F2 (Medium, optional): the original four-card case still passes. Detoured routes ignore lane occupancy and run along the same padded card edges. In the manual grids, unrelated pairs sharing a line rose from 15 / 105 / 221 on `b96624e` to 46 / 1,559 / 24,927 at 30 / 100 / 300 cards, measured with the one-line change. The old routes crossed cards instead, and the documentation mentions shared passages. The owner can accept this. The dense-graph acceptance recorded earlier covered crossings and automatic layout, not this.

### Performance

The reported automatic results reproduce: 1,555 crossings, 158 shared pairs, no unrelated edge and card intersections, and opening medians of 4.9, 13.9, 107 and 24 ms. Preview medians were 0.2, 0.3, 1.6 and 15.1 ms. The entity-centered map opened in 16.7 ms wide and 19.4 ms narrow at 160 neighbors.

The manual speed-up also reproduces on non-overlapping grids built independently of the reported ones.

| Manual grid, cards / links | Rebuild `b96624e` / `f36cc5a` (ms) | Preview `b96624e` / `f36cc5a` (ms) |
| --- | ---: | ---: |
| 30 / 45 | 4.6 / 2.5 | 1.5 / 1.0 |
| 100 / 160 | 69.9 / 16.1 | 9.5 / 1.5 |
| 300 / 450 | 839 / 96 | 41.7 / 17.6 |

Heavily overlapping piles are slower (Low, optional). At 300 cards and 450 links with 79 blocked routes, rebuild went from 104 to 301 ms and preview from 8 to 104 ms, since each blocked route builds its own graph on every frame. This is an extreme layout and does not affect the verdict.

### Verification

Native CachyOS x86-64 under Wayland, Node 26.15.0, Electron 45.7.0, synthetic data only. Probes ran from a scratch directory and are not committed. No application code or tests were changed.

| Check | Result |
| --- | --- |
| `npm test` | 104 passed, one macOS-specific skip |
| `npm run test:desktop` | All 34 scenarios passed, including both graph benchmarks |
| `npm audit` / `npm audit --omit=dev` | 12 moderate development-only findings / zero |
| `git diff --check b96624e..f36cc5a` | Passed |

### Before approval

Apply the R1 change and the R2 assertions, then run a short re-check. Native macOS regression verification, owner evaluation and the deferred visual review remain open.

## Focused independent re-review of 141a67c

**APPROVED.** R1 and R2 are resolved. No further changes are required for this correction.

- **R1 — Endpoints and clearance.** Each destination port supplies points in border-to-passage order. Seeding the backward walk in that order and reversing the completed path puts the destination border last. Route simplification preserves both ends and checks each shortcut against the endpoint interiors and the 9 px padding around unrelated cards. The alternate-perimeter search supplies single-point ports and retains the same behavior. An independent segment and border check confirmed that a forward edge, its reverse and a parallel edge land on both borders with full clearance in the five-card drag preview and rebuild. With the old line restored, the reverse and one parallel edge detached, and the reverse edge entered an unrelated card's padding. Across 1,920 routes in 80 seeded manual grids, the correction reduced detached routes from 684 to zero. The corrected routes had zero endpoint-interior or unrelated-padding intersections.
- **Directional descriptions.** The stored description voiced by one card is displayed beside the other. The graph projection and SVG renderer preserve label order, and routing places each label from its own end of the polyline. The five-card probe verified placement for both directions and a one-sided parallel description. Desktop checks also passed for displayed text, endpoint IDs and accessible descriptions.
- **R2 — Regression coverage.** The common helper now checks each route end against the corresponding card border and every segment against the relevant card bounds. The five-card test compares distinct label sizes and distances to the cards, independently of the connector ends. It covers preview, reconstruction, reverse direction and parallel links. All 12 overview tests passed on `141a67c`. With only the old line restored in a scratch copy, the five-card and jittered-grid tests failed at destination-border assertions. The automatic-layout, alternate-port and blocked-route retry cases passed in both versions and guard existing behavior.

### Independent verification

Native CachyOS x86-64 under Hyprland/Wayland, Node 26.15.0 and Electron 45.7.0. The suites and scratch probes used synthetic data.

| Check | Result |
| --- | --- |
| `npm test` | 105 passed, one macOS-specific skip |
| `npm run test:desktop` | 34 of 34 scenarios passed, including both graph benchmarks |
| `git diff --check e2f11d7..141a67c` | Passed |

| Relationship Overview fixture, cards / links | Open median (ms) | Preview median (ms) | Proper crossings | Shared connector pairs | Unrelated edge–card pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| 30 / 27 | 4.75 | 0.3 | 0 | 0 | 0 |
| 100 / 143 | 15.75 | 0.4 | 10 | 2 | 0 |
| 300 / 699 | 105.90 | 1.7 | 1,556 | 158 | 0 |
| 100 / 103, high-degree | 24.10 | 15.2 | 0 | 0 | 0 |

The entity-centered map benchmark completed all 12 cases. At 160 neighbors and 190 links, opening medians were 17.15 ms wide and 19.90 ms narrow. Both benchmarks exclude paint. The dense overview fixture gained one proper crossing, one edge–label intersection and one label–card overlap compared with the recorded `f36cc5a` run, while label–label overlaps fell from 50 to 48. These counts fall within the accepted dense-graph trade-offs. Every overview fixture had zero card–card overlaps.

### Owner acceptance and closure

After the independent technical approval of `141a67c` in `985120a` and successful native CachyOS verification, the owner confirmed successful evaluation and formally closed Phase 9.1, including Part 5. The owner accepted the documented routing and performance limitations. The separate visual and interaction review is deferred and has been removed from the closure requirements. Native macOS regression verification for Part 5 and Windows verification are outstanding and non-blocking. [Formal closure and accepted limitations](phase-9.1-verification.md#formal-closure)
