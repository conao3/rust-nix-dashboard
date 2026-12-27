# nix-dashboard Architecture and API

Tech stack, development, security, gRPC API, and project structure. See [README.md](../README.md) for quick start.

## Tech Stack

### Frontend

- React 19 and TypeScript 7
- TanStack Router, TanStack Query, and TanStack Form
- Zod 4 for IPC payload and form validation
- Tailwind CSS 4 and Vite 8

### UI Libraries

- **React Spectrum S2**: Primary accessible component library for standard controls, dialogs, trees, tabs, and forms (`https://react-spectrum.adobe.com/llms.txt`)
- **React Aria Components**: Low-level accessible primitives used when custom layout or selection styling is needed (`https://react-aria.adobe.com/llms.txt`)

### Backend

- Rust (2021 edition) and Tauri 2
- Tonic and Prost 0.14 for the local gRPC service

### Development Environment

- Nix Flakes (`x86_64-linux`, `aarch64-linux`, `x86_64-darwin`, `aarch64-darwin`)
- pnpm 12

## Development

### Prerequisites

Install Nix with Flakes enabled.

### Enter the Development Shell and Install Dependencies

```bash
nix develop
make install
```

### Start the Development Server

**Desktop (Tauri):**

```bash
make dev
```

Starts the Vite server and launches the Tauri desktop window backed by local `nix` commands.

**Browser (sample data mode):**

```bash
make dev-web
```

Starts the Vite server at `http://localhost:1420`. When opened in a regular browser outside Tauri, `src/lib/tauri.ts` serves the sample responses of `src/lib/tauri.mock.ts` and does not execute `nix`. Production bundles contain no sample data, so take screenshots with sample data from this server.

### Build and Verify

```bash
make fmt-check
make typecheck
make lint
pnpm build
CARGO_BUILD_JOBS=2 RUST_TEST_THREADS=2 make test
```

The automated test suite uses synthetic Nix process outputs, temporary directories, and property-based generators (`proptest` and `fast-check`). It does not invoke `nix`, launch a GUI window, or modify `/nix/store`.

Build the package and run every flake check, which includes the test suites, formatting, and the Lean proofs:

```bash
nix build --no-link
nix flake check
```

After a change to `pnpm-lock.yaml`, set the `pnpmDeps` hash in `flake.nix` to the value that `nix build` reports.

### Rust Toolchain

`rust-toolchain.toml` pins the Rust version that nixpkgs provides, so that `rustup`, CI, and the development shell use the same compiler, formatter, and lints. The `toolchain` flake check fails when the two differ. After `nix flake update`, set the channel to the version in the error message.

### Formal Proofs

`proofs/` contains Lean 4 models of the functions where a mistake would be hard to notice, with proofs of their main properties:

| File                       | Function                             | Proved                                                                               |
| -------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------ |
| `FilesystemUsedBytes.lean` | `filesystem_used_bytes`              | A result is exact and never wraps around, and every representable result is reported |
| `PackageKey.lean`          | `package_ref` and `packageAttribute` | Both accept the same keys, and accepted keys contain no flake reference syntax       |
| `ShellArgument.lean`       | `shellArgument`                      | A POSIX shell reads back every value unchanged                                       |
| `ParseGcRoots.lean`        | `parse_gc_roots`                     | Every line is counted once, and a root name may contain the delimiter                |

The proofs cover the models, not the compiled code, so change a model together with its function. Check them with:

```bash
nix develop .#proofs -c make proofs
```

## Security

- The main window runs under a content security policy that allows only bundled scripts. Fonts may load from `use.typekit.net`, which serves the React Spectrum fonts.
- `src-tauri/capabilities/default.json` grants the window a single plugin permission: opening `http` and `https` links in the default browser.
- Every subprocess runs without standard input and with a time limit and an output limit.

| Operation                                       | Time limit | Standard output limit |
| ----------------------------------------------- | ---------- | --------------------- |
| `nix profile list`, `nix profile history`       | 1 minute   | 64 MiB                |
| `nix search`, `nix eval`, `nix derivation show` | 5 minutes  | 64 MiB                |
| `nix-store --gc --print-roots`, `du`            | 10 minutes | 64 MiB                |
| `nix profile remove`, `nix profile rollback`    | 10 minutes | Last 1 MiB is kept    |
| `nix store gc --dry-run`                        | 30 minutes | Last 1 MiB is kept    |
| `nix profile upgrade`                           | 2 hours    | Last 1 MiB is kept    |
| `nix store gc`, `nix store optimise`            | 12 hours   | Last 1 MiB is kept    |

A command that exceeds its time limit or a 64 MiB output limit is stopped and reported as an error. Standard error always keeps its last 1 MiB.

## gRPC API

The desktop app can serve its operations over gRPC for local CLI tools and scripts. The server is off by default. Start the app with `--grpc` to enable it:

```bash
nix run github:conao3/rust-nix-dashboard -- --grpc
pnpm tauri dev -- -- --grpc
```

The server has no authentication: while it runs, every local user and process can call it, including the operations that change your profile and the store.

Both Tauri IPC commands and gRPC handlers call the same Rust modules under `src-tauri/src/nix/`.

- Address: `[::1]:50051` (IPv6 loopback), or `127.0.0.1:50051` on hosts without IPv6. The app logs the address to stderr
- Concurrency: at most 4 operations at a time. Further calls return `RESOURCE_EXHAUSTED`
- Cancellation: an operation stops when its client cancels the call or disconnects
- Shutdown: closing the app stops new calls and waits up to 5 seconds for running ones
- Schema: `src-tauri/proto/nix_dashboard.proto` (service `nix_dashboard.NixDashboard`)
- Server reflection is not enabled, so pass the proto file to your client

If port `50051` is already in use, the desktop app continues running without the gRPC listener and logs the bind error to stderr. Package detail and dependency RPCs accept either a dotted `nixpkgs` attribute (such as `haskellPackages.mello`) or a full search key (such as `legacyPackages.aarch64-darwin.hello`), preserving the key's target system. `ProfileRemove` and `ProfileUpgrade` take the `element` name that `ProfileList` reports, and `ProfileUpgrade` takes `all` instead to upgrade every element. Invalid arguments return gRPC `INVALID_ARGUMENT`, commands that exceed their time limit return `DEADLINE_EXCEEDED`, and commands that exceed their output limit return `RESOURCE_EXHAUSTED`. Valid searches with zero matches return `{}`. `StoreInfo` measures the size of `/nix/store` with `du`, which reads the whole store. The desktop screens use the faster `StoreStats`.

Example with [grpcurl](https://github.com/fullstorydev/grpcurl):

```bash
cd src-tauri
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto '[::1]:50051' nix_dashboard.NixDashboard/LoadConfig
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto '[::1]:50051' nix_dashboard.NixDashboard/ProfileList
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto -d '{"package_key":"hello"}' '[::1]:50051' nix_dashboard.NixDashboard/GetPackageDetail
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto -d '{"element":"hello"}' '[::1]:50051' nix_dashboard.NixDashboard/ProfileUpgrade
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto -d '{"all":true}' '[::1]:50051' nix_dashboard.NixDashboard/ProfileUpgrade
```

## Project Structure

```text
.
├── src/                        # React frontend source
│   ├── components/             # Shared UI components (route error boundary, confirmation dialog)
│   ├── lib/                    # Tauri IPC wrapper, sample data, view state, and pure helpers
│   ├── routes/                 # TanStack Router file-based routes
│   │   ├── __root.tsx          # Root navigation layout and Spectrum Provider
│   │   ├── index.tsx           # Package search and metadata/dependency inspector
│   │   ├── profile.tsx         # Nix profile packages, history, and rollback
│   │   ├── store.tsx           # Store stats, GC roots, GC, and optimisation
│   │   ├── settings.tsx        # Default system and NixOS rebuild configuration editor
│   │   └── about.tsx           # Application overview
│   ├── types/                  # Zod schemas and TypeScript types (nix, config)
│   ├── main.tsx                # Frontend entry point
│   └── index.css               # Tailwind CSS entry
├── src-tauri/                  # Rust backend source
│   ├── capabilities/           # Permissions of the main window
│   ├── proto/                  # Protobuf schema (nix_dashboard.proto)
│   ├── src/
│   │   ├── grpc/               # Tonic gRPC server implementation
│   │   ├── nix/                # Nix subprocess runners, parsers, and config I/O
│   │   └── main.rs             # Tauri application entry point
│   ├── Cargo.toml              # Rust crate manifest
│   └── tauri.conf.json         # Tauri window, security, and build configuration
├── proofs/                     # Lean 4 models and proofs
├── tests/                      # Frontend unit and property-based tests (node --test)
├── flake.nix                   # Nix package, app, checks, development shells, and treefmt
├── Makefile                    # Common build, check, and test targets
├── package.json                # Frontend dependencies and scripts
├── tsconfig.json               # TypeScript compiler configuration
└── vite.config.js              # Vite and TanStack Router plugin configuration
```
