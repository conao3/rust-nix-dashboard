.PHONY: install
install:
	pnpm install --frozen-lockfile

.PHONY: dev
dev:
	pnpm tauri dev

.PHONY: dev-web
dev-web:
	pnpm dev

.PHONY: build
build:
	pnpm tauri build

.PHONY: typecheck
typecheck:
	pnpm tsr generate
	pnpm tsc --noEmit

.PHONY: lint
lint:
	cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

.PHONY: fmt-check
fmt-check:
	cargo fmt --manifest-path src-tauri/Cargo.toml --all --check

.PHONY: test
test:
	pnpm test
	cargo test --locked --manifest-path src-tauri/Cargo.toml

.PHONY: proofs
proofs:
	set -e; for file in proofs/*.lean; do lean -DwarningAsError=true "$$file"; done

.PHONY: clean
clean:
	rm -rf node_modules dist target src-tauri/target src/routeTree.gen.ts
