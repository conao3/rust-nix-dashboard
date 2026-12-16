.PHONY: install
install:
	pnpm install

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
	pnpm tsc --noEmit

.PHONY: test
test:
	pnpm test
	cargo test --locked --manifest-path src-tauri/Cargo.toml

.PHONY: clean
clean:
	rm -rf node_modules dist target src-tauri/target
