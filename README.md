<p align="center"><img src="docs/assets/banner.png" alt="nix-dashboard: A desktop app to search and manage Nix packages and the Nix store" width="880"></p>

<p align="center"><strong>A desktop app to search and manage Nix packages and the Nix store</strong></p>

<p align="center"><a href="https://github.com/conao3/rust-nix-dashboard/stargazers"><img src="https://img.shields.io/github/stars/conao3/rust-nix-dashboard?style=flat" alt="GitHub stars"></a></p>

<p align="center"><a href="#quick-start">Quick Start</a> | <a href="#screens">Screens</a> | <a href="#development">Development</a> | <a href="#grpc-api">gRPC API</a></p>

# nix-dashboard

`nix-dashboard` is a desktop frontend for the Nix package manager built with Rust, Tauri, Tonic, React, TypeScript, and React Spectrum S2.

## Why nix-dashboard

Inspecting packages, user profiles, and garbage-collector roots from the terminal requires juggling separate commands (`nix search`, `nix eval`, `nix derivation show`, `nix profile`, and `nix-store --gc --print-roots`) and filtering thousands of raw JSON or symlink lines by hand. `nix-dashboard` puts those workflows into one desktop window and exposes the same operations over a local gRPC API.

## Quick Start

Launch the desktop app from the Nix flake development shell in one command:

```bash
nix develop -c bash -c "make install && make dev"
```

Preview the UI in a browser with built-in sample data (without invoking `nix` or touching `/nix/store`):

```bash
nix develop -c bash -c "make install && make dev-web"
```

### Before and After

**Before (manual CLI inspection):**

```text
$ nix search --json --system x86_64-linux -- nixpkgs hello | jq 'keys'
$ nix eval --json -- nixpkgs#legacyPackages.x86_64-linux.hello.meta
$ nix derivation show -- nixpkgs#legacyPackages.x86_64-linux.hello
$ nix-store --gc --print-roots | wc -l
19666
```

**After (`nix-dashboard`):**

- Search `nixpkgs` once for `x86_64-linux`, `aarch64-linux`, `x86_64-darwin`, or `aarch64-darwin`, then filter results instantly by name, attribute, version, or description without re-running `nix search`.
- Inspect normalized licenses, homepages, platforms, derivation dependency trees, and ready-to-copy install snippets side by side.
- Group tens of thousands of GC roots into clear categories (`Development directories`, `Home Manager`, `System profiles`, `Runtime state`, and more) and filter every root path in place.

![Package search with the details of the selected package](images/search.png)

The screenshots in this README show the desktop app with sample data.

## Screens

### Profile

![Installed packages in the user profile with upgrade and remove buttons](images/profile.png)

Lists packages installed in the user profile, with upgrade, remove, generation history, and rollback actions.

### Store

![Nix store usage, GC roots by category, garbage collection and optimisation](images/store.png)

Shows usage of the filesystem containing `/nix/store` (not the size of the store alone), the number of store entries, and the GC roots. Use **Show Roots** to load the list; the filter covers all returned rows before the per-category display cap is applied. The store screen also provides dry-run preview, garbage collection, and store optimisation actions.

### Settings

![Form for the NixOS rebuild configuration](images/settings.png)

Edits the NixOS rebuild configuration saved in `$XDG_CONFIG_HOME/nix-dashboard/config.toml` (or `~/.config/nix-dashboard/config.toml` when `XDG_CONFIG_HOME` is unset) with atomic `0600` file writes.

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

Starts the Vite server at `http://localhost:1420`. When opened in a regular browser outside Tauri, `src/lib/tauri.ts` serves sample responses and does not execute `nix`.

### Build and Verify

```bash
make fmt-check
make typecheck
make lint
pnpm build
CARGO_BUILD_JOBS=2 RUST_TEST_THREADS=2 make test
```

The automated test suite uses synthetic Nix process outputs, temporary directories, and property-based generators (`proptest` and `fast-check`). It does not invoke `nix`, launch a GUI window, or modify `/nix/store`.

## gRPC API

The desktop app also serves its operations over gRPC for local CLI tools and scripts. Both Tauri IPC commands and gRPC handlers call the same Rust modules under `src-tauri/src/nix/`.

- Address: `[::1]:50051` (IPv6 loopback), started when the desktop app launches
- Schema: `src-tauri/proto/nix_dashboard.proto` (service `nix_dashboard.NixDashboard`)
- Server reflection is not enabled, so pass the proto file to your client

If port `50051` is already in use, the desktop app continues running without the gRPC listener and logs the bind error to stderr. Package detail and dependency RPCs accept either a dotted `nixpkgs` attribute (such as `haskellPackages.mello`) or a full search key (such as `legacyPackages.aarch64-darwin.hello`), preserving the key's target system. Invalid arguments return gRPC `INVALID_ARGUMENT`; valid searches with zero matches return `{}`.

Example with [grpcurl](https://github.com/fullstorydev/grpcurl):

```bash
cd src-tauri
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto '[::1]:50051' nix_dashboard.NixDashboard/LoadConfig
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto '[::1]:50051' nix_dashboard.NixDashboard/ProfileList
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto -d '{"package_key":"hello"}' '[::1]:50051' nix_dashboard.NixDashboard/GetPackageDetail
```

## Project Structure

```text
.
├── src/                        # React frontend source
│   ├── components/             # Shared UI components (route error boundary)
│   ├── lib/                    # Tauri IPC wrapper, validation, and pure helpers
│   ├── routes/                 # TanStack Router file-based routes
│   │   ├── __root.tsx          # Root navigation layout and Spectrum Provider
│   │   ├── index.tsx           # Package search and metadata/dependency inspector
│   │   ├── profile.tsx         # Nix profile packages, history, and rollback
│   │   ├── store.tsx           # Store stats, GC roots, GC, and optimisation
│   │   ├── settings.tsx        # NixOS rebuild configuration editor
│   │   └── about.tsx           # Application overview
│   ├── types/                  # Zod schemas and TypeScript types (nix, config)
│   ├── main.tsx                # Frontend entry point
│   └── index.css               # Tailwind CSS entry
├── src-tauri/                  # Rust backend source
│   ├── proto/                  # Protobuf schema (nix_dashboard.proto)
│   ├── src/
│   │   ├── grpc/               # Tonic gRPC server implementation
│   │   ├── nix/                # Nix subprocess runners, parsers, and config I/O
│   │   └── main.rs             # Tauri application entry point
│   ├── Cargo.toml              # Rust crate manifest
│   └── tauri.conf.json         # Tauri window and build configuration
├── tests/                      # Frontend unit and property-based tests (node --test)
├── flake.nix                   # Nix development shell and treefmt configuration
├── Makefile                    # Common build, check, and test targets
├── package.json                # Frontend dependencies and scripts
├── tsconfig.json               # TypeScript compiler configuration
└── vite.config.js              # Vite and TanStack Router plugin configuration
```

## Available Commands

- `make install`: Install frontend dependencies with `pnpm install --frozen-lockfile`
- `make dev`: Run the Tauri desktop app in development mode
- `make dev-web`: Run the Vite web server with browser sample data
- `make build`: Create a production Tauri build
- `make typecheck`: Generate TanStack route types and run `tsc --noEmit`
- `make lint`: Run `cargo clippy --locked --all-targets -- -D warnings`
- `make fmt-check`: Check Rust formatting with `cargo fmt --all --check`
- `make test`: Run frontend (`pnpm test`) and Rust (`cargo test --locked`) test suites
- `make clean`: Remove build artifacts and generated route tree
