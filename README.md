<p align="center"><img src="docs/assets/banner.png" alt="nix-dashboard: A desktop app to search and manage Nix packages and the Nix store" width="880"></p>
<p align="center"><strong>A desktop app to search and manage Nix packages and the Nix store</strong></p>
<p align="center"><a href="LICENSE"><img src="https://img.shields.io/github/license/conao3/rust-nix-dashboard" alt="License"></a> <a href="https://github.com/conao3/rust-nix-dashboard/stargazers"><img src="https://img.shields.io/github/stars/conao3/rust-nix-dashboard?style=flat" alt="GitHub stars"></a></p>
<p align="center"><a href="#quick-start">Quick start</a> | <a href="#screens">Screens</a> | <a href="#documentation">Documentation</a> | <a href="#license">License</a></p>
<h1>nix-dashboard</h1>

Searching nixpkgs, inspecting derivations, managing installed profiles, and tracing `/nix/store` garbage-collection roots normally require running separate Nix CLI commands and reading dense output. `nix-dashboard` unifies those workflows in a Tauri 2, React 19, and TypeScript desktop application powered by a local Tonic gRPC API.

## Quick start

`nix-dashboard` is distributed as a Nix flake (source-only). Run the desktop application directly with Nix:

```bash
nix run github:conao3/rust-nix-dashboard
```

To preview the UI in a browser with bundled sample data:

```bash
git clone https://github.com/conao3/rust-nix-dashboard.git
cd rust-nix-dashboard
nix develop -c make dev-web
```

## Screens

The application organizes everyday Nix operations across four screens:

| Route      | Screen   | Capabilities                                                                                                             |
| ---------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `/`        | Packages | Search packages (`nix search`), evaluate attributes (`nix eval`), and inspect derivations (`nix derivation show`)        |
| `/profile` | Profile  | List, add, upgrade, and remove installed `nix profile` entries                                                           |
| `/store`   | Store    | Browse categorized GC roots (`nix-store --gc --print-roots`), preview dry-run garbage collection, and optimize the store |
| Settings   | Settings | Configure local Tonic gRPC connection and application preferences                                                        |

## Documentation

See [docs/architecture.md](docs/architecture.md) for the Tauri 2 frontend structure, local Tonic gRPC service definitions, and Nix CLI command bridge.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
Copyright (c) conao3.
