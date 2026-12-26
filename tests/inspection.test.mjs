import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as fc from "fast-check";
import {
  ansiToPlainText,
  buildDependencyTreeModel,
  externalWebUrl,
  extractPackageName,
  filterGcRoots,
  filterSearchResults,
  filterSearchRows,
  formatInvokeError,
  formatLineList,
  nixAttributePath,
  normalizeExternalUrls,
  normalizeLicenses,
  normalizePlatforms,
  packageAttribute,
  parseLineList,
  parsePackageDetail,
  shellArgument,
} from "../src/lib/inspection.ts";
import { mockInvoke } from "../src/lib/tauri.mock.ts";
import { dashboardConfigSchema } from "../src/types/config.ts";
import {
  gcRootsSummarySchema,
  profileListSchema,
  storeStatsSchema,
} from "../src/types/nix.ts";

function decodePosixSingleQuoted(token) {
  let index = 0;
  let output = "";
  while (index < token.length) {
    if (token[index] === "'") {
      index += 1;
      const close = token.indexOf("'", index);
      if (close === -1) {
        throw new Error("Unterminated single quote");
      }
      output += token.slice(index, close);
      index = close + 1;
    } else if (token.startsWith("\\'", index)) {
      output += "'";
      index += 2;
    } else {
      throw new Error(
        `Unexpected unquoted character at ${index}: ${token[index]}`,
      );
    }
  }
  return output;
}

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

test("sample GC roots count exactly the listed rows", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const reply = mockInvoke("nix_store_gc_roots");
  t.mock.timers.runAll();
  const summary = gcRootsSummarySchema.parse(JSON.parse(await reply));
  const categories = Object.values(summary.categories);
  assert.ok(summary.total > 0);
  for (const { count, items } of categories) {
    assert.equal(count, items.length);
  }
  assert.equal(summary.total, categories.flatMap(({ items }) => items).length);
});

test("externalWebUrl permits http/https only and rejects dangerous schemes", () => {
  assert.equal(externalWebUrl("https://example.org"), "https://example.org/");
  assert.equal(externalWebUrl("http://example.org"), "http://example.org/");

  for (const dangerous of [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(document.domain)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "vbscript:msgbox(1)",
    "ftp://example.org/resource",
    "blob:https://example.org/uuid",
    "about:blank",
    "/relative/path",
    "",
    42,
    null,
    undefined,
    { href: "https://example.org" },
  ]) {
    assert.equal(
      externalWebUrl(dangerous),
      undefined,
      `expected undefined for ${String(dangerous)}`,
    );
  }
});

test("packageAttribute matches Rust package_ref acceptance and rejection rules", () => {
  const accepted = [
    ["hello", "hello"],
    ["haskellPackages.mello", "haskellPackages.mello"],
    ["legacyPackages.x86_64-linux.hello", "hello"],
    [
      "legacyPackages.aarch64-darwin.haskellPackages.mello",
      "haskellPackages.mello",
    ],
    ["packages.aarch64-linux.hello", "hello"],
    ["legacyPackages.x86_64-linux.test_1-old'", "test_1-old'"],
    ["0ad", "0ad"],
    ["python3Packages.2to3", "python3Packages.2to3"],
  ];
  for (const [input, expected] of accepted) {
    assert.equal(packageAttribute(input), expected, input);
  }

  for (const rejected of [
    "",
    ".hello",
    "hello..git",
    "hello^bin",
    "hello/meta",
    "legacyPackages.x86_64-linux",
    "packages.x86_64-linux",
    "packages.unknown.hello",
    "legacyPackages.-linux.hello",
    "packages.x86_64 linux.hello",
    "x".repeat(1025),
  ]) {
    assert.equal(packageAttribute(rejected), undefined, rejected);
  }
});

test("nixAttributePath quotes leading digits, special segments, and Nix keywords", () => {
  assert.equal(nixAttributePath("hello"), "hello");
  assert.equal(
    nixAttributePath("haskellPackages.mello"),
    "haskellPackages.mello",
  );
  assert.equal(nixAttributePath("0ad"), '"0ad"');
  assert.equal(
    nixAttributePath("python3Packages.2to3"),
    'python3Packages."2to3"',
  );
  assert.equal(nixAttributePath("foo.or.bar"), 'foo."or".bar');
  assert.equal(nixAttributePath("'quoted"), '"\'quoted"');
  assert.equal(nixAttributePath("-leading"), '"-leading"');
  assert.equal(
    nixAttributePath("if.then.else.let.in.rec.with.inherit.assert"),
    '"if"."then"."else"."let"."in"."rec"."with"."inherit"."assert"',
  );
});

test("formatInvokeError preserves raw Tauri string errors and Error messages", () => {
  assert.equal(formatInvokeError(new Error("boom")), "boom");
  assert.equal(
    formatInvokeError("nix profile upgrade failed (exit status: 1)"),
    "nix profile upgrade failed (exit status: 1)",
  );
  assert.equal(formatInvokeError({ message: "rpc error" }), "rpc error");
  assert.equal(formatInvokeError(500), "500");
});

test("parseLineList and formatLineList preserve spaces and quotes within arguments", () => {
  const args = [
    "--log-format",
    "internal-json",
    '--option extra-substituters "https://cache.example.org"',
  ];
  const formatted = formatLineList(args);
  assert.deepEqual(parseLineList(formatted), args);
  assert.deepEqual(parseLineList("  first \r\n\r\n  second arg  \n"), [
    "first",
    "second arg",
  ]);
});

test("parsePackageDetail normalizes license arrays, homepage arrays, and platform structs", () => {
  const detail = parsePackageDetail({
    name: "sample-1.0",
    description: null,
    homepage: [
      "https://example.org/one",
      "javascript:alert(1)",
      "https://example.org/two",
      "https://example.org/one",
    ],
    changelog: ["https://example.org/releases"],
    license: [
      {
        spdxId: "MIT",
        fullName: "MIT License",
        free: true,
        url: "https://opensource.org/licenses/MIT",
      },
      ["Apache-2.0", { spdxId: "BSD-3-Clause", free: true }],
      {},
    ],
    platforms: [
      "x86_64-linux",
      ["aarch64-linux", "x86_64-linux"],
      { kernel: { _type: "kernel", name: "linux" } },
      { system: "aarch64-darwin" },
    ],
    broken: false,
    unfree: null,
  });

  assert.equal(detail.description, undefined);
  assert.deepEqual(detail.homepages, [
    "https://example.org/one",
    "https://example.org/two",
  ]);
  assert.deepEqual(detail.changelogs, ["https://example.org/releases"]);
  assert.equal(detail.licenses.length, 3);
  assert.equal(detail.licenses[0].label, "MIT License");
  assert.equal(detail.licenses[1].label, "Apache-2.0");
  assert.equal(detail.licenses[2].label, "BSD-3-Clause");
  assert.deepEqual(detail.platforms, [
    "x86_64-linux",
    "aarch64-linux",
    "kernel:linux",
    "aarch64-darwin",
  ]);

  assert.deepEqual(normalizeLicenses("GPL-3.0-only"), [
    { label: "GPL-3.0-only", fullName: "GPL-3.0-only" },
  ]);
  assert.deepEqual(normalizeExternalUrls("https://nixos.org"), [
    "https://nixos.org/",
  ]);
  assert.deepEqual(normalizePlatforms(null), []);
});

test("buildDependencyTreeModel selects in-degree 0 root and extractPackageName checks 32-char Nix hash", () => {
  assert.equal(extractPackageName("python3-3.12.drv"), "python3-3.12");
  assert.equal(
    extractPackageName(
      "/nix/store/03r3ipfa69l8nla101khyw3g67j24357-bash-5.3p9.drv",
    ),
    "bash-5.3p9",
  );

  // Dependency appears lexicographically before the root derivation.
  const multiDrv = {
    derivations: {
      "/nix/store/03r3ipfa69l8nla101khyw3g67j24357-bash-5.3p9.drv": {
        name: "bash-5.3p9",
        system: "x86_64-linux",
        inputs: { drvs: {} },
      },
      "/nix/store/c7xq1hry7mx5rxr1vqwf7dhphpd7hl29-hello-2.12.2.drv": {
        name: "hello-2.12.2",
        system: "x86_64-linux",
        inputs: {
          drvs: {
            "/nix/store/03r3ipfa69l8nla101khyw3g67j24357-bash-5.3p9.drv": {
              outputs: ["out"],
            },
          },
        },
      },
    },
  };

  const tree = buildDependencyTreeModel(multiDrv, "hello");
  assert.ok(tree);
  assert.equal(tree.name, "hello-2.12.2");
  assert.deepEqual(
    tree.inputs.map((item) => item.name),
    ["bash-5.3p9"],
  );

  // Tie-break multiple unreferenced roots using preferred pname.
  const twoRoots = {
    derivations: {
      "/nix/store/0123456789abcdfghijklmnpqrsvwxyz-alpha-1.0.drv": {
        name: "alpha-1.0",
        system: "x86_64-linux",
        inputs: { drvs: {} },
      },
      "/nix/store/1123456789abcdfghijklmnpqrsvwxyz-git-2.43.0.drv": {
        name: "git-2.43.0",
        system: "x86_64-linux",
        inputs: { drvs: {} },
      },
    },
  };
  assert.equal(buildDependencyTreeModel(twoRoots, "git")?.name, "git-2.43.0");
});

test("ansiToPlainText strips ANSI codes while keeping HTML payloads inert text", () => {
  const payload =
    '\u001b[1;31mVersion 2:\u001b[0m <img src=x onerror="alert(1)"><script>evil()</script>';
  const text = ansiToPlainText(payload);
  assert.equal(
    text,
    'Version 2: <img src=x onerror="alert(1)"><script>evil()</script>',
  );
  assert.ok(!text.includes("\u001b"));

  const profileRouteSource = fs.readFileSync(
    new URL("../src/routes/profile.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(!profileRouteSource.includes("dangerouslySetInnerHTML"));
});

test("IPC schemas reject malformed payloads", () => {
  assert.throws(() =>
    storeStatsSchema.parse({ usedBytes: -1, storePathCount: 1 }),
  );
  assert.throws(() =>
    gcRootsSummarySchema.parse({ total: "bad", categories: {} }),
  );
  assert.throws(() =>
    profileListSchema.parse({ elements: { hello: { active: "yes" } } }),
  );
  assert.throws(() => dashboardConfigSchema.parse({ systemArchitecture: 123 }));
});

test("property: shellArgument round-trips arbitrary strings under POSIX single-quote decoding", () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 200 }), (input) => {
      const quoted = shellArgument(input);
      assert.equal(decodePosixSingleQuoted(quoted), input);
    }),
    { numRuns: 250 },
  );
});

test("property: filterSearchResults and filterGcRoots are monotonic and deterministic", async () => {
  const searchResultsArb = fc.dictionary(
    fc.stringMatching(/^[a-zA-Z0-9._'-]{1,30}$/),
    fc.record({
      pname: fc.string({ minLength: 1, maxLength: 20 }),
      version: fc.string({ minLength: 1, maxLength: 12 }),
      description: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
    }),
    { maxKeys: 15 },
  );

  // fast-check 5 reports failures through the returned promise.
  await fc.assert(
    fc.property(
      searchResultsArb,
      fc.oneof(
        fc.string({ maxLength: 15 }),
        fc.string({ minLength: 1, maxLength: 2 }),
      ),
      (results, filter) => {
        const total = Object.keys(results).length;
        const allItems = filterSearchResults(results, "   ");
        assert.equal(allItems.length, total);

        const filteredOnce = filterSearchResults(results, filter);
        const filteredTwice = filterSearchResults(results, filter);
        assert.deepEqual(filteredOnce, filteredTwice);

        // Filtering the sorted rows gives the same rows in the same order.
        assert.deepEqual(filterSearchRows(allItems, filter), filteredOnce);

        const needle = filter.trim().toLowerCase();
        const matches = allItems.filter((item) =>
          [item.key, item.pname, item.version, item.description]
            .join("\n")
            .toLowerCase()
            .includes(needle),
        );
        assert.deepEqual(filteredOnce, matches);

        // A longer filter only narrows the rows of its prefix.
        const prefixKeys = new Set(
          filterSearchResults(results, needle.slice(0, -1)).map(
            ({ key }) => key,
          ),
        );
        assert.ok(filteredOnce.every(({ key }) => prefixKeys.has(key)));
      },
    ),
    { numRuns: 200 },
  );

  const gcSummaryArb = fc
    .dictionary(
      fc.string({ minLength: 1, maxLength: 16 }),
      fc.array(fc.string({ minLength: 1, maxLength: 50 }), { maxLength: 10 }),
      { maxKeys: 8 },
    )
    .map((dict) => {
      // Object.fromEntries keeps a generated "__proto__" key as a category.
      const categories = Object.fromEntries(
        Object.entries(dict).map(([name, items]) => [
          name,
          { count: items.length, items },
        ]),
      );
      const total = Object.values(dict).flat().length;
      return { total, categories };
    });

  await fc.assert(
    fc.property(
      gcSummaryArb,
      fc.string({ maxLength: 15 }),
      (summary, filter) => {
        const unfiltered = filterGcRoots(summary, "  ");
        const unfilteredSum = unfiltered.reduce((acc, c) => acc + c.count, 0);
        assert.equal(unfilteredSum, summary.total);

        const filteredOnce = filterGcRoots(summary, filter);
        const filteredTwice = filterGcRoots(summary, filter);
        assert.deepEqual(filteredOnce, filteredTwice);

        const filteredSum = filteredOnce.reduce((acc, c) => acc + c.count, 0);
        assert.ok(filteredSum >= 0 && filteredSum <= summary.total);
        for (const cat of filteredOnce) {
          assert.ok(cat.count > 0);
          assert.equal(cat.count, cat.items.length);
        }
      },
    ),
    { numRuns: 200 },
  );
});
