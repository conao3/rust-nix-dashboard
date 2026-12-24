# AGENTS.md

Guidance for coding agents and contributors working on `nix-dashboard` (`conao3/rust-nix-dashboard`).

## Architecture Boundaries

- **Shared Rust Domain Layer (`src-tauri/src/nix/`)**:
  - `process.rs`: Single async subprocess execution wrapper (`NO_COLOR=1`, no standard input, time and output limits, kill on drop, exit status diagnostics, UTF-8 / JSON object checks) and common `NixError` (`InvalidArgument`, `Command`, `Timeout`, `OutputLimit`). Route all `nix` and `nix-store` subprocess calls through `process::run` rather than calling `Command::output()` directly. Pass `Limits::data` when the complete output is needed and `Limits::log` for state-changing commands, whose long logs are shortened instead of stopping the command. Keep the limits table in `README.md` current.
  - `search.rs`, `profile.rs`, `store.rs`: Async Nix operations and pure output parsers/validators. Keep command construction and output parsing separated into testable helpers so unit tests run without invoking `nix`. Address profile elements by name after `--`, never by index.
  - `config.rs`: XDG-aware configuration persistence (`$XDG_CONFIG_HOME/nix-dashboard/config.toml`, fallback `~/.config/nix-dashboard/config.toml`). `load_config` must stay free of filesystem write side effects; `save_config` validates input (strict schema, 64 KiB cap, no control characters) and writes atomically via a same-directory `0600` temporary file and `rename`.
  - `commands.rs`: Thin async `#[tauri::command]` wrappers. Filesystem work runs through `process::run_blocking`.
- **gRPC Surface (`src-tauri/proto/nix_dashboard.proto`, `src-tauri/src/grpc/server.rs`)**:
  - Exposes the same `src-tauri/src/nix/` functions on the loopback port `50051`, only when the app starts with `--grpc`. The server has no authentication, so keep it off by default and never bind a non-loopback address.
  - Run every operation through `NixDashboardService::limited`, which applies the concurrency limit and maps `NixError` to a status (`InvalidArgument` to `INVALID_ARGUMENT`).
  - Reserve the number and the name of every removed field.
- **Window Security (`src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`)**:
  - Keep `script-src` at `'self'`. `style-src` needs `'unsafe-inline'` because React Spectrum sets inline styles, and Tauri must not add nonces to it (`dangerousDisableAssetCspModification`), because a nonce turns `'unsafe-inline'` off.
  - Keep the Spectrum `Provider` locale at `en-US`. Some other locales load a remote font script.
  - The opener plugin handles clicks on `target="_blank"` links. Grant new permissions only for features that need them.
- **Frontend Layer (`src/`)**:
  - `src/lib/tauri.ts`: Detects Tauri via `"__TAURI_INTERNALS__" in window` (never enable `withGlobalTauri`). On the development server outside Tauri (`make dev-web`), `invoke` returns deterministic sample data from `src/lib/tauri.mock.ts` without running Nix commands. Import that module only behind `import.meta.env.DEV`, so that production bundles exclude it.
  - `src/types/nix.ts`, `src/types/config.ts`: Zod schemas and inferred TypeScript types for all IPC JSON payloads. Always validate JSON strings returned by `invoke` with Zod schemas instead of casting `JSON.parse(...) as T`.
  - `src/lib/inspection.ts`, `src/lib/errors.ts`: Pure functions for search/GC root filtering, `nixpkgs` `meta` normalization, derivation root selection, Nix attribute quoting, shell single-quoting, ANSI plain-text stripping, and error formatting (`formatInvokeError`). Keep pure logic in `src/lib/` with explicit `.ts` import specifiers so `node --test` executes it directly.
  - `src/lib/search-params.ts`: Zod schemas of the URL query parameters. Keep view state (submitted search, filters, selection, open panels) in the URL, omit default values, and drop malformed values instead of failing. Use `useUrlText` for text inputs.
  - `src/lib/confirmations.ts`: Texts of the confirmation dialogs. Ask through `ConfirmDialog` before every operation that deletes data or changes more than one package. Name what is affected in the title or message, and label the button with the action.
  - Never render command or history output with `dangerouslySetInnerHTML`; strip ANSI codes to plain text with `ansiToPlainText` and render through React text nodes.

## UI Component Conventions

Follow this component priority order:

1. **React Spectrum S2 (`@react-spectrum/s2`)**: Primary choice for standard controls (`Button`, `TextField`, `TextArea`, `Picker`, `Checkbox`, `Tabs`, `Accordion`, `TreeView`, `ProgressCircle`, `Badge`, `AlertDialog`). Do not pass custom CSS classes to Spectrum components, including `UNSAFE_className`; use layout `<div>` wrappers with Tailwind utilities around them.
2. **React Aria Components (`react-aria-components`)**: Use when custom selection or list item styling is required (for example `ListBox` / `ListBoxItem`).
3. **Plain HTML + Tailwind CSS**: Use for page/card layout containers, code blocks, and external links validated through `externalWebUrl`.

## Formal Proofs

`proofs/*.lean` models `filesystem_used_bytes`, `package_ref`, `packageAttribute`, `shellArgument`, and `parse_gc_roots`. When you change one of these functions, change its model and proof too. Do not use `sorry`.

## Verification Commands

Run all checks inside `nix develop`. On shared hosts, bound build and test parallelism:

```bash
nix develop --max-jobs 1 --cores 2 -c make fmt-check
nix develop --max-jobs 1 --cores 2 -c make typecheck
CARGO_BUILD_JOBS=2 nix develop --max-jobs 1 --cores 2 -c make lint
nix develop --max-jobs 1 --cores 2 -c pnpm build
CARGO_BUILD_JOBS=2 RUST_TEST_THREADS=2 nix develop --max-jobs 1 --cores 2 -c bash -c 'pnpm test && cargo test --locked --manifest-path src-tauri/Cargo.toml -- --test-threads=2'
nix fmt --max-jobs 1 --cores 2 -- --ci
nix develop --max-jobs 1 --cores 2 .#proofs -c make proofs
nix flake check --max-jobs 1 --cores 2
```

## Writing and Hygiene Rules

- Write code, comments, commit messages, and documentation in natural English.
- Do not use middle dots (`U+30FB`, `U+00B7`) or em dashes (`U+2014`) anywhere in tracked files.
- Keep sample paths and hostnames generic (such as `/home/example/...` and `nixos-host`).
