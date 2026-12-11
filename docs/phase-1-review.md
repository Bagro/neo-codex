# Phase 1 independent review

The independent technical review returned **APPROVED WITH MINOR CHANGES**. The reviewer ran the 12 then-current Node tests and a fresh audit and reproduced the binding failures with disposable data. Their review relied on the previously recorded macOS desktop smoke result.

| Verified finding | Resolution |
| --- | --- |
| Independent discovery created competing IDs for the same book | Generate a deterministic UUIDv5 for new bindings. Preserve existing UUIDv4 and UUIDv5 IDs, including on relink. A regression test creates independent Git commits from two machines and verifies the merged library has one binding per book. |
| A bad binding file blocked the library | Report problems by filename. Exclude all members of a duplicate binding group and keep other valid bindings and readable source books visible. Pause binding writes and source registration while unresolved files can hide an existing association. Preserve all original bytes. |
| The audit record was stale | Apply the targeted tar override and rerun development and production audits. See the audit results below. |
| Unsupported books showed a generic file error | Map screenplay and standalone bound-page failures to a dedicated message in both languages. |

The main process owns folder selections during setup. Malformed machine-local settings show their location and recovery steps. Confirming a reset preserves the original bytes in a local backup. New libraries get the recommended Git attributes when the filename is free. The Swedish add-book action reads “Lägg till i Codex.” macOS path checks exercise composed and decomposed Swedish names. Electron fuses are deferred to release packaging.

## Dependency audit

The full audit reported 11 moderate and 1 high finding before remediation. The non-forced lockfile-only audit fix produced no changes. Electron Builder 26.18.0 and its node-gyp chain constrained tar to 7.x, and the newest 7.x release was still affected. The npm override pins tar to 8.0.2 for both consumers. The Node 22 minimum for tar remains within Codex's existing toolchain requirement. The lockfile changes replace tar and remove five dependencies that tar 8 no longer uses. Electron and Electron Builder retain their pins.

The full audit now reports **11 moderate, 0 high**. The remaining reports trace to glob and minimatch in the Electron Builder development chain. npm proposes downgrading Electron Builder to 25.1.0. Keep the existing builder pin and revisit the moderate findings before release packaging. The production-only audit reports **0** and the unpacked application excludes npm build tools. [Glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) · [Minimatch amplification advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [Minimatch escaping advisory](https://github.com/advisories/GHSA-c859-jr93-m5j4)

The patched tar created a disposable archive that the pinned node-gyp extracted through its local-header install path. The unsigned macOS arm64 development package assembled using the pinned Electron 45.7.0 distribution. Linux and Windows packaging and offline launch of the unpacked builds remain open.

## Targeted re-review

The owner reported that the independent targeted re-review found no blocking issues and authorized Phase 2. Two follow-up items were resolved before Phase 2 implementation.

- Publication now stages files under a reserved name tied to the destination filename. After interruption, Codex verifies the sibling name, directory and file identities, ownership on POSIX, and a link count of exactly two before removing the temporary name. It verifies the destination again before reading. Unrecognized or ambiguous links, including legacy temporary names without a destination identifier, are preserved.
- Explicit hard-link capability failures show localized instructions to select a suitable local disk. Permission failures retain their own handling. Failed setup removes its temporary file and, when safely empty, the directory it created.
- All 20 Node tests passed on macOS arm64 with Node 24.14.0, including interrupted publication, failed unlink, an extra link, and unsupported filesystem errors.
