{
  description = "Desktop dashboard for Nix packages, profiles and the Nix store";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    flake-parts.url = "github:hercules-ci/flake-parts";
    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    inputs@{ flake-parts, ... }:
    flake-parts.lib.mkFlake { inherit inputs; } {
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];

      imports = [ inputs.treefmt-nix.flakeModule ];

      perSystem =
        {
          lib,
          system,
          ...
        }:
        let
          pkgs = inputs.nixpkgs.legacyPackages.${system};

          linuxBuildInputs = with pkgs; [
            webkitgtk_4_1
            gtk3
            libsoup_3
            glib-networking
            openssl
            librsvg
          ];

          nodejs = pkgs.nodejs_26;
          pnpm = pkgs.pnpm.override { nodejs-slim = pkgs.nodejs-slim_26; };

          manifest = lib.importTOML ./src-tauri/Cargo.toml;
          pname = manifest.package.name;
          inherit (manifest.package) version;

          sources =
            paths:
            lib.fileset.toSource {
              root = ./.;
              fileset = lib.fileset.unions paths;
            };

          frontend = pkgs.stdenvNoCC.mkDerivation (finalAttrs: {
            pname = "${pname}-frontend";
            inherit version;
            src = sources [
              ./index.html
              ./package.json
              ./pnpm-lock.yaml
              ./pnpm-workspace.yaml
              ./src
              ./src-tauri/tauri.conf.json
              ./tests
              ./tsconfig.json
              ./vite.config.js
            ];
            pnpmDeps = pkgs.fetchPnpmDeps {
              inherit (finalAttrs) pname version src;
              inherit pnpm;
              fetcherVersion = 5;
              hash = "sha256-KN1hi+0bn0Klj9INwfGSve3IN4AhvNG3rMo8KdJd8uo=";
            };
            nativeBuildInputs = [
              nodejs
              pnpm
              pkgs.pnpmConfigHook
            ];
            buildPhase = ''
              runHook preBuild
              pnpm build
              runHook postBuild
            '';
            doCheck = true;
            checkPhase = ''
              runHook preCheck
              pnpm tsc --noEmit
              pnpm test
              runHook postCheck
            '';
            installPhase = ''
              runHook preInstall
              cp -r dist "$out"
              runHook postInstall
            '';
          });

          nix-dashboard = pkgs.rustPlatform.buildRustPackage {
            inherit pname version;
            src = sources [ ./src-tauri ];
            cargoRoot = "src-tauri";
            buildAndTestSubdir = "src-tauri";
            cargoLock.lockFile = ./src-tauri/Cargo.lock;
            # Serve the embedded frontend instead of the development server.
            buildFeatures = [ "tauri/custom-protocol" ];
            preBuild = ''
              cp -r ${frontend} dist
            '';
            nativeBuildInputs = [
              pkgs.protobuf
            ]
            ++ lib.optionals pkgs.stdenv.hostPlatform.isLinux [
              pkgs.pkg-config
              pkgs.wrapGAppsHook3
            ];
            buildInputs = lib.optionals pkgs.stdenv.hostPlatform.isLinux linuxBuildInputs;
            passthru = { inherit frontend; };
            meta = {
              inherit (manifest.package) description;
              homepage = manifest.package.repository;
              license = lib.licenses.asl20;
              mainProgram = pname;
              platforms = lib.platforms.linux ++ lib.platforms.darwin;
            };
          };

          # rustup users and CI read rust-toolchain.toml, and Nix uses nixpkgs.
          toolchain =
            let
              pinned = (lib.importTOML ./rust-toolchain.toml).toolchain.channel;
            in
            lib.throwIfNot (pinned == pkgs.rustc.version)
              "rust-toolchain.toml pins Rust ${pinned}, but nixpkgs provides ${pkgs.rustc.version}. Set the channel to the nixpkgs version."
              (pkgs.runCommand "rust-toolchain-matches-nixpkgs" { } "touch $out");

          proofs = pkgs.runCommand "${pname}-proofs" { nativeBuildInputs = [ pkgs.lean4 ]; } ''
            cd ${
              sources [
                ./Makefile
                ./proofs
              ]
            }
            make proofs
            touch "$out"
          '';
        in
        {
          packages.default = nix-dashboard;

          apps.default = {
            type = "app";
            program = lib.getExe nix-dashboard;
            meta.description = manifest.package.description;
          };

          checks = {
            inherit nix-dashboard toolchain proofs;
          };

          # Separate from the default shell, because Lean is a large download.
          devShells.proofs = pkgs.mkShell { packages = [ pkgs.lean4 ]; };

          devShells.default = pkgs.mkShell {
            packages =
              with pkgs;
              [
                rustc
                cargo
                rust-analyzer
                rustfmt
                clippy
                nodejs
                pnpm
                protobuf
              ]
              ++ lib.optionals stdenv.hostPlatform.isLinux [ pkg-config ];

            buildInputs = lib.optionals pkgs.stdenv.hostPlatform.isLinux linuxBuildInputs;

            shellHook = lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''
              export GIO_EXTRA_MODULES="${pkgs.glib-networking}/lib/gio/modules''${GIO_EXTRA_MODULES:+:$GIO_EXTRA_MODULES}"
            '';
          };

          treefmt = {
            projectRootFile = "flake.nix";
            programs = {
              nixfmt.enable = true;
              rustfmt = {
                enable = true;
                edition = "2021";
              };
              prettier.enable = true;
            };
            settings.global.excludes = [
              "pnpm-lock.yaml"
              "src-tauri/gen/*"
              "src/routeTree.gen.ts"
            ];
          };
        };
    };
}
