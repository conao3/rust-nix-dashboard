import assert from "node:assert/strict";
import test from "node:test";
import {
  externalWebUrl,
  filterGcRoots,
  filterSearchResults,
  packageAttribute,
  shellArgument,
} from "../src/lib/inspection.ts";

test("package filter searches names, attributes, versions and descriptions", () => {
  const results = {
    "legacyPackages.aarch64-darwin.haskellPackages.mello": {
      pname: "mello",
      version: "2.1",
      description: "Greeting tool",
    },
    "packages.aarch64-darwin.hello": { pname: "hello", version: "1.0" },
  };
  assert.deepEqual(
    filterSearchResults(results, "   ").map((item) => item.pname),
    ["hello", "mello"],
  );
  for (const search of [" GREETING ", "2.1", "haskellPackages", "mello"]) {
    assert.equal(filterSearchResults(results, search)[0].pname, "mello");
  }
  assert.deepEqual(filterSearchResults(results, "." + "*"), []);
});

test("GC root filter matches the full row and counts visible matches", () => {
  const summary = {
    total: 3,
    categories: {
      Home: {
        count: 2,
        items: [
          "/home/example/Project -> /nix/store/example-one",
          "/home/example/link -> /nix/store/example-two",
        ],
      },
      Temporary: {
        count: 1,
        items: ["{temp:24} -> /nix/store/example-three"],
      },
    },
  };
  assert.deepEqual(
    filterGcRoots(summary, "").map(({ count }) => count),
    [2, 1],
  );
  assert.deepEqual(
    filterGcRoots(summary, " PROJECT ").map(({ name }) => name),
    ["Home"],
  );
  assert.equal(filterGcRoots(summary, "example-three")[0].count, 1);
  assert.deepEqual(filterGcRoots(summary, "missing"), []);
  assert.equal(summary.total, 3);
});

test("copied commands and external links accept expected input only", () => {
  assert.equal(packageAttribute("packages.aarch64-darwin.hello"), "hello");
  assert.equal(
    packageAttribute("haskellPackages.mello"),
    "haskellPackages.mello",
  );
  assert.equal(packageAttribute("hello..world"), undefined);
  assert.equal(shellArgument("foo'"), "'foo'\\'''");
  assert.equal(externalWebUrl("https://example.org"), "https://example.org/");
  assert.equal(externalWebUrl("http://example.org"), "http://example.org/");
  assert.equal(externalWebUrl("/relative"), undefined);
  assert.equal(externalWebUrl(42), undefined);
});
