# Phase 2 independent review and finalization

The initial independent technical review returned **APPROVED WITH MINOR CHANGES**. The reviewer found no blocking defects and identified conflict, publication, matching and accessibility issues. The owner separately approved the Antigravity workspace design after hands-on evaluation. The finalization keeps the approved workspace hierarchy and interaction patterns.

## Targeted re-review and owner acceptance

The independent targeted re-review of commit `8c179e5` returned **APPROVED** with no remaining blocking issues. The owner formally accepted Phase 2 on December 12, 2026. Phase 2 is complete. Deferred findings and outstanding platform and release checks remain open. The owner subsequently authorized the Phase 3 requirements. [Phase 3 roadmap](roadmap.md#phase-3--events-and-timeline)

## Corrections

| Finding | Resolution |
| --- | --- |
| D1 | A draft keeps its original revision across catalog refreshes. The conflict dialog shows the latest readable record and offers **Keep local changes**, **Accept external changes** or **Continue editing**. Keeping the draft applies local field edits to the reviewed revision, including individual alias and book association changes. A further external change requires another review. |
| D2 | An existing record ID stays attached to an unavailable draft. The replacement action is explicit and available only for a missing original. It assigns a new ID and leaves existing relationships pointing to the original. A malformed or otherwise unreadable record can be reviewed again after it becomes available. |
| D3 | New libraries include Git ignore rules for the reserved publication filenames in the root and portable collection folders. Existing Git configuration is preserved. Existing libraries can add the documented rules. The verified hard-link recovery is unchanged and unlinked temporary files remain in place. |
| R1 | Automatically derived character first names require an initial uppercase Unicode letter in the manuscript. Full names and explicit aliases remain case-insensitive. Normalization, original offsets, possessives, longest-match precedence and shared first names remain supported. |
| R2 | Enter reuses an exact normalized category or creates the typed name, including a prefix of an existing name. Arrow keys and pointer selection still choose an explicit suggestion. |
| R4 | The main process returns the revision it actually persisted. A failed reload has its own recovery message and pauses saves. The draft keeps subsequent edits and retries the catalog read before using any revision again. |
| R5, R6 | The topmost dialog receives focus and contains Tab navigation. Focus returns to the initiating control when possible. Workspace tabs use linked tabpanels and roving keyboard focus. Focus indicators work across all three themes, and CSS transitions respect reduced motion. |
| N1, N2, N3, N5 | Contextual menus, modals and comboboxes live in focused renderer modules. Draft field merging and queue sequencing are independently testable. Regression coverage includes persistence, deletion and unresolved references. Six obsolete locale keys were removed. |

## Deferred or retained

- **R3.** Mention scans still restart when matching inputs change. Profile editing with representative large books before optimizing.
- **R7.** Preserve unresolved references after record or category deletion so the author retains the original IDs and context.
- **R8.** Independent Git edits can introduce duplicate category names or duplicate relationships. The app preserves these records for author review.
- **R9.** Linux and Windows native acceptance, packaged offline verification and release hardening, including Electron fuses, remain open. Local hard-link support is still required.

## Verification

- The independent review ran 30 Node tests and all six pinned Electron scenarios on macOS arm64. It reported locale parity and no production dependency findings.
- Finalization passed all 34 Node tests on macOS arm64 with Node 24.14.0 and all seven desktop scenarios with pinned Electron 45.7.0. The added coverage exercises conflicts before and during resolution, interrupted reloads after acknowledged writes, queued edits, deleted and unreadable records, Git ignore behavior, character first-name casing, category keyboard selection, unresolved references, modal focus, tab navigation, focus styles in all three themes and reduced motion.
- Finalization used synthetic source libraries and disposable Codex libraries and profiles. The desktop harness verified that the renderer made no remote requests and that source contents remained unchanged.
- The finalization dependency audit reported 11 moderate findings and zero high or critical findings in the `electron-builder` development dependency chain. The production-only audit reported zero findings. Dependency versions were kept pinned.
