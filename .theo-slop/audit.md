# Stage 1 audit

Base `b115b0725b295c9b3b20f5e2482d0556f2026e9a`. All 15 findings require independent review. Scope includes all application sources under src and src-tauri/src, inline Rust tests, tests/\*.test.mjs, build scripts, protobuf, frontend entry points, configuration and the four Lean models. Generated Tauri schemas and dependency locks are data.

No entire test is demonstrably incapable of failing. No removable legacy execution path or slow fixed test wait was identified. Both 60-second child sleeps exercise termination. The 10 ms waits poll conditions. Preview delays and UI timers are outside the test suite. Tauri and gRPC adapters expose distinct interfaces.

## 1. bug at `src/routes/settings.tsx:45,76`

Save success clears dirty state before the refetch completes. The effect then copies stale cached values into the form. A failed refetch leaves the old values visible. An edit made during the save can also be overwritten. Test with a delayed save and a failed read.

## 2. bug at `src-tauri/src/nix/process.rs:94`

read_tail discards through the first newline after truncation even when the retained slice starts at a line boundary. For a\nb\n with limit 2 it returns only the notice, losing the complete b line. Check the last discarded byte.

## 3. test reliability at `src-tauri/src/nix/process.rs:340`

The PID readiness loop has no deadline. If the shell exits before writing its PID, the loop keeps polling even after the task ends. Bound readiness and report early task failure.

## 4. fixture at `src/lib/tauri.mock.ts:571`

The browser preview reports 19666 roots across categories but supplies 16 items. Filtering by /nix/store/ matches every supplied row and drops the displayed count to 16. Use consistent counts for the preview.

## 5. weak assertion at `tests/inspection.test.mjs:387`

An array length is always nonnegative. The upper bound and determinism checks can fail. Neither establishes subset inclusion for an extended filter.

## 6. weak assertion at `src-tauri/src/nix/store.rs:356`

The final split and assertions reparse expected_line built by the generator. The target cannot contain the separator. These checks exercise the fixture alone. Keep the separate category membership and total checks.

## 7. weak assertion at `src-tauri/src/nix/search.rs:200`

The generator supplies at most 120 characters, at most 480 UTF-8 bytes. The unchanged key cannot exercise the 1024-byte limit. The explicit 1025-byte negative case remains useful.

## 8. wrapper at `src/routes/store.tsx:77,89,105`

Three mutation functions await invoke and immediately return its value. Each can return the promise directly while retaining the distinct mutation callbacks.

## 9. wrapper at `src-tauri/src/nix/profile.rs:68`

parse_profile_list_output only binds PROFILE_LIST and converts the shared stdout_object error. Its tests overlap the shared parser tests. Preserve the operation label and error conversion in any consolidation.

## 10. duplicate at `src/lib/inspection.ts:304,310`

extractPackageName duplicates drvBasename before removing the hash and suffix. Both split on slash and select the final part.

## 11. duplicate at `src/routes/profile.tsx:48,62,89`

Remove, upgrade and rollback repeat the same pair of query invalidations. One success callback can cover all three.

## 12. duplicate at `src/routes/index.tsx:387,407,541-572`

Homepage and changelog repeat the same link rendering. Four install panels repeat the same code and copy button layout. Preserve link attributes and tab IDs.

## 13. duplicate at `src/lib/tauri.mock.ts:146`

The detail table repeats descriptions, homepages and platforms from the search fixtures for ten packages. Derive common fields and retain distinct license data.

## 14. unused type at `src/types/nix.ts:44`

NixPackageMaintainer has no tracked references outside its declaration. Check external consumers before changing the export.

## 15. repeated comment at `src-tauri/src/nix/config.rs:392`

The symlink comment restates the test name and sentinel setup. The assertions verify the replacement and sentinel contents. They do not observe intermediate filesystem states.
