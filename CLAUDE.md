# Claude Instructions for nix-dashboard

Read `AGENTS.md` and `README.md` first. `AGENTS.md` is the canonical guide for architecture boundaries, security invariants, UI conventions, and verification gates.

## Project Overview

`nix-dashboard` is a desktop frontend for the Nix package manager built with Rust, Tauri 2, Tonic (local gRPC API), React 19, TypeScript 7, TanStack Router/Query/Form, React Spectrum S2, and Tailwind CSS 4.

## Development Workflow

1. Enter the Nix development shell: `nix develop`
2. Install frontend dependencies: `make install` (`pnpm install --frozen-lockfile`)
3. Start development mode:
   - Desktop (Tauri + real Nix commands): `make dev`
   - Browser preview (Vite + built-in sample data from `src/lib/tauri.mock.ts`, no Nix execution): `make dev-web`
4. Run verification before finishing any change:
   - `make fmt-check`
   - `make typecheck`
   - `make lint`
   - `pnpm build`
   - `make test`

## Security and Backend Rules

- Detect the Tauri runtime via `"__TAURI_INTERNALS__" in window` in `src/lib/tauri.ts`; never enable `withGlobalTauri`.
- Route all Rust subprocess invocations through `src-tauri/src/nix/process.rs` (`NO_COLOR=1`, time and output limits) and return `NixError` so gRPC handlers in `src-tauri/src/grpc/server.rs` preserve `INVALID_ARGUMENT` status codes.
- Validate all JSON strings returned across Tauri IPC using the Zod schemas in `src/types/nix.ts` and `src/types/config.ts`, and format errors with `formatInvokeError`.
- Keep the gRPC server opt-in (`--grpc`) and on loopback addresses.
- Keep `script-src` in the Tauri CSP at `'self'`, and grant only needed permissions in `src-tauri/capabilities/default.json`.
- Ask for confirmation through `ConfirmDialog` before destructive operations.
- Never use `dangerouslySetInnerHTML` for command or profile history output.

## UI Component Strategy

1. **React Spectrum S2** (primary): Use components as-is without custom class overrides (including `UNSAFE_className`); place Tailwind layout classes on surrounding `<div>` containers.
2. **React Aria Components**: Use when custom interactive item styling is required.
3. **Custom HTML + Tailwind CSS**: Use only for layout containers and elements neither library provides.

Reference docs:

- React Spectrum S2: https://react-spectrum.adobe.com/llms.txt
- React Aria: https://react-aria.adobe.com/llms.txt
