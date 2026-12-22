# AGENTS.md

Guidance for coding agents and contributors working on `nix-dashboard` (`conao3/rust-nix-dashboard`).

## Architecture Boundaries

- **Shared Rust Domain Layer (`src-tauri/src/nix/`)**:
  - `process.rs`: Single subprocess execution wrapper (`NO_COLOR=1`, exit status diagnostics, UTF-8 / JSON object checks) and common `NixError` (`InvalidArgument`, `Command`). Route all `nix` and `nix-store` subprocess calls through `process.rs` rather than calling `Command::output()` directly.
  - `search.rs`, `profile.rs`, `store.rs`: Synchronous Nix operations and pure output parsers/validators. Keep command construction and output parsing separated into testable helpers so unit tests run without invoking `nix`.
  - `config.rs`: XDG-aware configuration persistence (`$XDG_CONFIG_HOME/nix-dashboard/config.toml`, fallback `~/.config/nix-dashboard/config.toml`). `load_config_sync` must stay free of filesystem write side effects; `save_config_sync` validates input (strict schema, 64 KiB cap, no control characters) and writes atomically via a same-directory `0600` temporary file and `rename`.
  - `commands.rs`: Thin async `#[tauri::command]` wrappers using `tokio::task::spawn_blocking`.
- **gRPC Surface (`src-tauri/proto/nix_dashboard.proto`, `src-tauri/src/grpc/server.rs`)**:
  - Exposes the same `src-tauri/src/nix/` functions on `[::1]:50051`. Map `NixError::InvalidArgument` to `tonic::Code::InvalidArgument` across every RPC handler.
- **Frontend Layer (`src/`)**:
  - `src/lib/tauri.ts`: Detects Tauri via `"__TAURI_INTERNALS__" in window` (never enable `withGlobalTauri`). Outside Tauri (`make dev-web`), `invoke` returns deterministic sample data without running Nix commands.
  - `src/types/nix.ts`, `src/types/config.ts`: Zod schemas and inferred TypeScript types for all IPC JSON payloads. Always validate JSON strings returned by `invoke` with Zod schemas instead of casting `JSON.parse(...) as T`.
  - `src/lib/inspection.ts`, `src/lib/errors.ts`: Pure functions for search/GC root filtering, `nixpkgs` `meta` normalization, derivation root selection, Nix attribute quoting, shell single-quoting, ANSI plain-text stripping, and error formatting (`formatInvokeError`). Keep pure logic in `src/lib/` with explicit `.ts` import specifiers so `node --test` executes it directly.
  - Never render command or history output with `dangerouslySetInnerHTML`; strip ANSI codes to plain text with `ansiToPlainText` and render through React text nodes.

## UI Component Conventions

Follow this component priority order:

1. **React Spectrum S2 (`@react-spectrum/s2`)**: Primary choice for standard controls (`Button`, `TextField`, `TextArea`, `Picker`, `Checkbox`, `Tabs`, `Accordion`, `TreeView`, `ProgressCircle`, `Badge`). Do not pass custom CSS classes to Spectrum components; use layout `<div>` wrappers with Tailwind utilities around them.
2. **React Aria Components (`react-aria-components`)**: Use when custom selection or list item styling is required (for example `ListBox` / `ListBoxItem`).
3. **Plain HTML + Tailwind CSS**: Use for page/card layout containers, code blocks, and external links validated through `externalWebUrl`.

## Verification Commands

Run all checks inside `nix develop`. On shared hosts, bound build and test parallelism:

```bash
nix develop --max-jobs 1 --cores 2 -c make fmt-check
nix develop --max-jobs 1 --cores 2 -c make typecheck
CARGO_BUILD_JOBS=2 nix develop --max-jobs 1 --cores 2 -c make lint
nix develop --max-jobs 1 --cores 2 -c pnpm build
CARGO_BUILD_JOBS=2 RUST_TEST_THREADS=2 nix develop --max-jobs 1 --cores 2 -c bash -c 'pnpm test && cargo test --locked --manifest-path src-tauri/Cargo.toml -- --test-threads=2'
nix fmt --max-jobs 1 --cores 2 -- --ci
```

## Writing and Hygiene Rules

- Write code, comments, commit messages, and documentation in natural English.
- Do not use middle dots (`U+30FB`, `U+00B7`) or em dashes (`U+2014`) anywhere in tracked files.
- Keep sample paths and hostnames generic (such as `/home/example/...` and `nixos-host`).
