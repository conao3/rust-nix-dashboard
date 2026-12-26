# Stage 2 independent disproof

Auditor commit `4538ab18f2c9e512afa02fcfd4bb8a4e5c18c5a9`

7 survived, 7 disproved, 1 vetoed. No workflow actions lock needed.

Reviewed all six Stage 1 files. Counts cover audit.json only. Disproved includes true observations that fail the action threshold. Preserve all baseline exports, IPC, gRPC and URL contracts. Veto any shortening of the timeout and cancellation child sleeps. Neither sleep is a numbered proposal. CI has parallel jobs with distinct packaging and proof coverage. No cache or critical path gain is established. Nix, Rust and Cargo were unavailable. Rust conclusions follow source and test traces. Node probes ran in memory outside Nix. No full suites were run.

## 1. Settings save race (survived)

`src/routes/settings.tsx:45,76`

With A cached, save B and edit to C while pending. Only the save button is pending. Success clears dirty unconditionally and invalidates without updating the cache. The effect now passes A and false to nextFormValues, replacing C. A failed refetch leaves A visible even without the extra edit. tests/settings.test.mjs:86-104 checks dirty and clean separately, missing this transition. Test delayed success and a failed read, preserving edits after submission.

## 2. Complete log line lost (survived)

`src-tauri/src/nix/process.rs:94`

For a\nb\n at limit 2 the final drain retains b\n. The unconditional newline drain removes that entire line, leaving only the notice. The same alignment can occur at the in-loop drain. Both log stdout and all stderr use this path. Tests at process.rs:375-382 cover exact fit and partial lines. Track whether the last discarded byte was a newline at either drain.

## 3. Unbounded PID readiness (survived)

`src-tauri/src/nix/process.rs:340`

If sh fails to spawn or cannot create PID_FILE, the task can end while the parent still retries empty reads forever. The run timeout covers only the spawned task. The 500 checks start after abort. Bound readiness and detect task completion, keeping both sleep 60 victims and the polling interval intact.

## 4. Inconsistent preview counts (survived)

`src/lib/tauri.mock.ts:571`

Executed mockInvoke and filterGcRoots. The store route sums 19666 with empty input and 16 with /nix/store/ despite all 16 rows matching. The schema checks numeric ranges only. store.rs:192-194 increments counts with each push and its partition test enforces equality. Derive preview counts from items. Keep the production schema and filter unchanged.

## 5. Vacuous array lower bound (survived)

`tests/inspection.test.mjs:387`

filterSearchResults maps to an array, so length >= 0 cannot fail. Even returning every row for every query passes the current deterministic and size checks. Keep those checks and compare key inclusion for a normalized prefix and extension. The literal search examples at inspection.test.mjs:64-70 remain useful.

## 6. Fixture-only split (survived)

`src-tauri/src/nix/store.rs:356`

The test joins the original root and an arrow-free store target. Splitting expected_line from lines at the rightmost arrow necessarily recovers both inputs regardless of parse_gc_roots. Only the split and two comparisons are redundant. Keep category membership, totals and ignored-line checks.

## 7. Unreachable length violation (survived)

`src-tauri/src/nix/search.rs:200`

The generator permits at most 120 scalars or 480 UTF-8 bytes. package_ref returns the input after a fixed prefix and accepts only ASCII segments. Deleting its length guard would still pass this property. Retain the explicit 1025-byte rejection and other properties. Exercise valid ASCII keys at 1024 and 1025 bytes.

## 8. Store mutation style (disproved)

`src/routes/store.tsx:77,89,105`

invoke returns a promise, but each mutation has a distinct command or dryRun flag, reset and success behavior. Removing the local result bindings changes style only. No measured benefit or faulty output.

## 9. Profile parser adapter (disproved)

`src-tauri/src/nix/profile.rs:68`

The crate-visible adapter connects nix_profile_list to stdout_object and converts its error. profile.rs:153-167 checks manifest fields, the actual operation label and stderr. The generic test uses test read and cannot catch a wrong profile label.

## 10. Derivation basename (disproved)

`src/lib/inspection.ts:304,310`

The two-line split is identical, but graph identity needs the raw basename while exported extractPackageName strips hash and suffix for display and preferred-name matching. tests/inspection.test.mjs:267 covers these semantics. Helper reuse alone is minor churn.

## 11. Profile invalidations (disproved)

`src/routes/profile.tsx:48,62,89`

The same list and history keys are refreshed after three distinct mutations with different sibling resets. Extracting a callback would still perform both invalidations per success. No incorrect key or redundant call within a success was found.

## 12. Detail markup (disproved)

`src/routes/index.tsx:387,407,541-572`

Both URL lists use the same safe link attributes and empty state. Each tab displays and copies its own command under a matching ID from the URL tab set. No mismatch was found. Component extraction alone is speculative.

## 13. Package metadata (disproved)

`src/lib/tauri.mock.ts:146`

Compared both mock tables in memory. All ten pairs agree on description, longDescription, homepage and platforms. Search returns package records while detail returns separate metadata with structured licenses. No drift exists and coupling the payloads is optional refactoring.

## 14. Exported maintainer type (vetoed)

`src/types/nix.ts:44`

Only the declaration appears in tracked application code, but api-surface.before.txt explicitly records this exported interface. Local search cannot exclude downstream type imports. Preserve the symbol and its shape.

## 15. Symlink comment (disproved)

`src-tauri/src/nix/config.rs:392`

The comment identifies the sentinel phase after the mode checks. The test observes final link replacement and sentinel integrity, while save_config_to uses rename at config.rs:216. The assertions alone do not prove atomicity. Rewording this single comment has low value.

## Additional performance lead

Separate from the 15 audit IDs, the repeated-filter lead survived. SearchResults recomputes on each immediate useUrlText edit. On Node 24.22.3 I loaded the actual filter functions with node:module stripTypeScriptTypes and ran the 10wh.md fixture and equality check, alternating AB and BA starting with AB. All eight outputs matched. Median paired speedup was 3.37x, minimum 2.83x. This covers 30000 rows with an initial full sort and seven prefixes only. It excludes rendering, memory and isolated selective searches. Limit reuse to a stable results object in the route, preserve trim, lowercase, field matching and tie order, and retain the exported helper contract.

The JSON report lists milliseconds per pair in current and reuse order.
