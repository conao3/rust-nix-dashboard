import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  profileConfirmation,
  storeConfirmation,
} from "../src/lib/confirmations.ts";
import {
  packageSearchParams,
  profileSearchParams,
  storeSearchParams,
} from "../src/lib/search-params.ts";
import { defaultSearchSystem, systemOptions } from "../src/lib/systems.ts";

function defined(value) {
  return JSON.parse(JSON.stringify(value));
}

test("search params keep valid view state", () => {
  const view = {
    search: "hello",
    system: "aarch64-darwin",
    filter: "greet",
    selected: "legacyPackages.aarch64-darwin.hello",
    tab: "nixos",
  };
  assert.deepEqual(defined(packageSearchParams.parse(view)), view);
  assert.deepEqual(defined(profileSearchParams.parse({ showHistory: true })), {
    showHistory: true,
  });
  assert.deepEqual(
    defined(storeSearchParams.parse({ showRoots: true, filter: "/home" })),
    { showRoots: true, filter: "/home" },
  );
});

test("search params drop defaults and malformed values instead of failing", () => {
  for (const params of [
    {},
    { search: "", filter: "", tab: "profile" },
    { search: ["a"], system: "not a system", selected: {}, tab: "other" },
    { search: "x".repeat(1025) },
  ]) {
    assert.deepEqual(defined(packageSearchParams.parse(params)), {});
  }
  assert.deepEqual(
    defined(storeSearchParams.parse({ showRoots: "yes", filter: null })),
    {},
  );
  assert.deepEqual(
    defined(profileSearchParams.parse({ showHistory: false })),
    {},
  );
});

test("search params read number-like URL values as text", () => {
  assert.equal(packageSearchParams.parse({ search: 7 }).search, "7");
  assert.equal(storeSearchParams.parse({ filter: 42 }).filter, "42");
});

test("the configured system is the search default when it is valid", () => {
  assert.equal(defaultSearchSystem("aarch64-darwin"), "aarch64-darwin");
  assert.equal(defaultSearchSystem("riscv64-linux"), "riscv64-linux");
  for (const configured of [undefined, "", "linux", "bad system"]) {
    assert.equal(defaultSearchSystem(configured), "x86_64-linux");
  }
});

test("system options add other valid systems once", () => {
  const common = systemOptions();
  assert.equal(common.length, 4);
  assert.deepEqual(systemOptions("x86_64-linux", "bad system"), common);
  assert.deepEqual(systemOptions("riscv64-linux", "riscv64-linux"), [
    ...common,
    "riscv64-linux",
  ]);
});

test("confirmations name what the operation affects", () => {
  const remove = profileConfirmation({ kind: "remove", element: "hello" });
  assert.equal(remove.title, "Remove hello?");
  assert.equal(remove.variant, "destructive");

  const gc = storeConfirmation({
    kind: "gc",
    preview:
      "determining live/dead paths...\n2 store paths would be deleted\n\n",
  });
  assert.ok(gc.message.startsWith("Dry run: 2 store paths would be deleted. "));
  assert.equal(gc.variant, "destructive");
  const silent = storeConfirmation({ kind: "gc", preview: "" });
  assert.ok(silent.message.startsWith("Unreferenced store paths"));
});

test("sample data is only reachable through the development import", () => {
  const source = fs.readFileSync(
    new URL("../src/lib/tauri.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /if \(import\.meta\.env\.DEV\) \{\s*const \{ mockInvoke \} = await import\("\.\/tauri\.mock"\);/,
  );
});

test("the content security policy allows no remote or inline scripts", () => {
  const config = JSON.parse(
    fs.readFileSync(
      new URL("../src-tauri/tauri.conf.json", import.meta.url),
      "utf8",
    ),
  );
  const { csp } = config.app.security;
  assert.equal(csp["default-src"], "'none'");
  assert.equal(csp["script-src"], "'self'");
});
