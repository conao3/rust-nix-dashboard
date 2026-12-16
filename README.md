<p align="center"><img src="docs/assets/banner.png" alt="Rust Nix Dashboard: A desktop app to search and manage Nix packages and the Nix store" width="880"></p>

<p align="center"><strong>A desktop app to search and manage Nix packages and the Nix store</strong></p>

<p align="center"><a href="https://github.com/conao3/rust-nix-dashboard/stargazers"><img src="https://img.shields.io/github/stars/conao3/rust-nix-dashboard?style=flat" alt="GitHub stars"></a></p>

<p align="center"><a href="#screens">Screens</a> | <a href="#setup">Setup</a> | <a href="#development">Development</a> | <a href="#grpc-api">gRPC API</a></p>

<h1>Rust Nix Dashboard</h1>

A GUI frontend for Nix package manager, built with Rust + Tauri + React + TypeScript + TanStack Router + Tailwind CSS + Nix.

## Features

- **Package Search**: Search nixpkgs for a selected system with `nix search`. Filter the returned packages by name, attribute, version or description without running another Nix command.
- **Store Inspection**: Show filesystem usage and store entry counts, then filter GC roots by their source or target path. Filtering the list does not modify the store.

![Package search with the details of the selected package](images/search.png)

The screenshots in this README show the desktop app with made-up sample data.

## Screens

### Profile

![Installed packages in the user profile with upgrade and remove buttons](images/profile.png)

Lists the packages of the user profile, with upgrade, remove, history and rollback actions.

### Store

![Nix store usage, GC roots by category, garbage collection and optimisation](images/store.png)

Shows usage of the filesystem containing `/nix/store` (not the size of the store alone), the number of store entries, and the GC roots. Use **Show Roots** to load the list; the filter covers all returned rows before the display limit is applied. The store also has separate garbage collection and optimisation actions.

### Settings

![Form for the NixOS rebuild configuration](images/settings.png)

Edits the NixOS rebuild configuration saved in `~/.config/nix-dashboard/config.toml`.

## Tech Stack

### Frontend

- React 19
- TypeScript 5.7
- TanStack Router 1.91
- TanStack Query 5.62
- Tailwind CSS 4.0
- Vite 6.0

### UI Libraries

- **React Spectrum S2** - Adobe's design system with 100+ accessible components
  - Primary component library for standard UI elements
  - Built-in accessibility, internationalization, and Spectrum design tokens
  - Learn more: https://react-spectrum.adobe.com/llms.txt

- **React Aria Components** - Low-level component primitives
  - Used when React Spectrum doesn't provide the needed component
  - Highly customizable, accessible components with hooks API
  - Works with React Stately for state management
  - Learn more: https://react-aria.adobe.com/llms.txt

- **React Stately** - State management hooks for complex components
  - Complements React Aria Components
  - Provides collection state, selection state, and other UI state logic
  - Learn more: https://react-aria.adobe.com/useListState.html

### Backend

- Rust
- Tauri 2.1

### Development Environment

- Nix Flakes
- pnpm 10

## Setup

### Prerequisites

Nix with Flakes support must be installed.

### Enter Development Environment

```bash
nix develop
```

### Install Dependencies

```bash
make install
```

## Development

### Start Development Server

**Desktop (Tauri):**

```bash
make dev
```

This will start the Vite development server and the Tauri desktop application.

**Browser:**

```bash
make dev-web
```

This will start only the Vite development server at http://localhost:1420. You can open it in your browser. The browser uses sample data for Tauri commands and does not run Nix.

### Build

```bash
make build
```

### Tests

```bash
pnpm build
make typecheck
CARGO_BUILD_JOBS=2 RUST_TEST_THREADS=2 make test
```

The tests use synthetic Nix process output and sample list data. They do not invoke Nix commands, start the desktop app, or mutate the Nix store.

### Clean

```bash
make clean
```

## gRPC API

The desktop app also serves the Nix operations over gRPC for external clients (CLIs and other tools). The webview frontend calls the same Rust implementation (`src-tauri/src/nix/`) through Tauri commands.

- Address: `[::1]:50051` (local only), started when the app launches
- Schema: `src-tauri/proto/nix_dashboard.proto` (service `nix_dashboard.NixDashboard`)
- Server reflection is not enabled, so pass the proto file to the client

If the port is already in use, the app keeps running without the gRPC API and logs the error to stderr. Package details and dependencies accept a plain dotted nixpkgs attribute (such as `haskellPackages.mello`) or a full search key (such as `legacyPackages.aarch64-darwin.hello`). A full key keeps its original system. Invalid arguments are returned as gRPC `INVALID_ARGUMENT`; valid searches with no matches return an empty JSON object.

Example with [grpcurl](https://github.com/fullstorydev/grpcurl):

```bash
cd src-tauri
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto '[::1]:50051' nix_dashboard.NixDashboard/LoadConfig
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto '[::1]:50051' nix_dashboard.NixDashboard/ProfileList
grpcurl -plaintext -import-path proto -proto nix_dashboard.proto -d '{"package_key":"hello"}' '[::1]:50051' nix_dashboard.NixDashboard/GetPackageDetail
```

## Project Structure

```
.
├── src/                    # React frontend source
│   ├── routes/            # TanStack Router route definitions
│   │   ├── __root.tsx    # Root layout
│   │   ├── index.tsx     # Home page
│   │   └── about.tsx     # About page
│   ├── main.tsx          # Entry point
│   └── index.css         # Tailwind styles
├── src-tauri/             # Rust backend source
│   ├── src/              # Rust source code
│   ├── Cargo.toml        # Rust dependencies
│   └── tauri.conf.json   # Tauri configuration
├── flake.nix             # Nix development environment config
├── package.json          # Node.js dependencies
├── vite.config.js        # Vite configuration
└── tsconfig.json         # TypeScript configuration
```

## Available Commands

- `make install` - Install dependencies
- `make dev` - Start development server
- `make build` - Create production build
- `make clean` - Remove build artifacts

## Features

- Type-safe routing (TanStack Router)
- Communication with Rust backend (Tauri)
- Hot module reload support
- Styling with Tailwind CSS
