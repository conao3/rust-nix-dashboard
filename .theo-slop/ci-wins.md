# CI execution time

Verified wins 0. Credited savings 0 seconds per run. Queue time excluded.
WORKFLOW_ACTIONS_LOCK_NEEDED: no

The only workflow, `.github/workflows/ci.yml`, cancels superseded runs per ref and limits verify and nix to 20 and 30 minutes. All five distinct actions use release tags. The verify job caches pnpm and Rust for src-tauri. It installs binaries through apt and rustup. There is no serial Nix job flag or cargo install step.

The nix job has no explicit persistent store cache. Measure restore and save overhead against repeat flake builds before adding one. The VM lacks Nix and hosted step timings are unavailable here.

Both jobs build and test the frontend. One direct Node suite invocation costs 0.4888095 seconds at the VM median (range 0.393749 to 0.720336). This measures only the overlapping test payload. The jobs run in parallel, and the flake also verifies packaging with the custom protocol and checks proofs and toolchain parity. Removing a test invocation has no demonstrated critical path saving. Keep both jobs.
