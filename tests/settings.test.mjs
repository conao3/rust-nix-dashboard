import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  defaultFormValues,
  editorAfterSave,
  formValuesFromConfig,
  nextFormValues,
  settingsViewFlags,
} from "../src/lib/settings.ts";
import { dashboardConfigSchema } from "../src/types/config.ts";

function parsedConfig(overrides) {
  return dashboardConfigSchema.parse({
    systemArchitecture: "x86_64-linux",
    nixosRebuild: {
      flakePath: "/home/example/nixos-config",
      hostname: "nixos-host",
      preCommands: ["git pull", "nix flake update"],
      rebuildOptions: ["--show-trace"],
      useSudo: false,
      useNom: true,
      ...overrides,
    },
  });
}

test("settings view flags: initial load failure hides the form and shows the error card", () => {
  const flags = settingsViewFlags({
    hasConfigData: false,
    isDirty: false,
    isPending: false,
    hasLoadError: true,
  });
  assert.equal(flags.showInitialLoading, false);
  assert.equal(flags.showErrorCard, true);
  assert.equal(flags.showForm, false);
});

test("settings view flags: initial pending state shows only the loading indicator", () => {
  const flags = settingsViewFlags({
    hasConfigData: false,
    isDirty: false,
    isPending: true,
    hasLoadError: false,
  });
  assert.equal(flags.showInitialLoading, true);
  assert.equal(flags.showErrorCard, false);
  assert.equal(flags.showForm, false);
});

test("settings view flags: refetch failure after load keeps the form mounted with the error card", () => {
  // User is editing unsaved changes when the background refetch fails.
  const editing = settingsViewFlags({
    hasConfigData: true,
    isDirty: true,
    isPending: false,
    hasLoadError: true,
  });
  assert.equal(editing.showInitialLoading, false);
  assert.equal(editing.showErrorCard, true);
  assert.equal(editing.showForm, true);

  // Same guarantee without unsaved edits, and right after a successful save
  // (isDirty reset, invalidated refetch failing in the background).
  const loaded = settingsViewFlags({
    hasConfigData: true,
    isDirty: false,
    isPending: false,
    hasLoadError: true,
  });
  assert.equal(loaded.showErrorCard, true);
  assert.equal(loaded.showForm, true);
});

test("settings form values: unsaved edits survive failed and successful refetches while dirty", () => {
  const loaded = formValuesFromConfig(parsedConfig({}));
  const edited = {
    ...loaded,
    flakePath: "/home/example/wip-config",
    rebuildOptions: "--show-trace\n--print-build-logs",
    useSudo: true,
  };

  // A failed refetch delivers no new data: the previous config stays and the
  // edits must be preserved.
  assert.deepEqual(nextFormValues(parsedConfig({}), true, edited), edited);

  // A successful refetch with new server values must not overwrite edits.
  const refreshed = parsedConfig({
    flakePath: "/home/example/other-config",
    hostname: "nixos-other",
    rebuildOptions: [],
  });
  assert.deepEqual(nextFormValues(refreshed, true, edited), edited);

  // Without unsaved edits the form follows the refetched configuration.
  const synced = nextFormValues(refreshed, false, edited);
  assert.deepEqual(synced, formValuesFromConfig(refreshed));
  assert.equal(synced.flakePath, "/home/example/other-config");
  assert.equal(synced.hostname, "nixos-other");
  assert.equal(synced.rebuildOptions, "");

  // No config data at all (initial load never succeeded) keeps current values.
  assert.deepEqual(nextFormValues(undefined, false, edited), edited);
});

test("settings save: only edits made after the submission stay unsaved", () => {
  const loaded = parsedConfig({});
  const saved = parsedConfig({ hostname: "nixos-saved" });
  const submitted = formValuesFromConfig(saved);

  const unchanged = editorAfterSave(
    { form: submitted, isDirty: true },
    submitted,
  );
  assert.deepEqual(unchanged, { form: submitted, isDirty: false });
  assert.deepEqual(nextFormValues(saved, false, unchanged.form), submitted);

  // An edit during the save stays, whatever the cache then contains.
  const edited = { ...submitted, hostname: "nixos-edited" };
  const pending = editorAfterSave({ form: edited, isDirty: true }, submitted);
  assert.deepEqual(pending, { form: edited, isDirty: true });
  for (const config of [loaded, saved]) {
    assert.equal(nextFormValues(config, pending.isDirty, pending.form), edited);
  }
});

test("settings form values: mapping and defaults match the loaded config", () => {
  assert.deepEqual(formValuesFromConfig(parsedConfig({})), {
    systemArchitecture: "x86_64-linux",
    flakePath: "/home/example/nixos-config",
    hostname: "nixos-host",
    preCommands: "git pull\nnix flake update",
    rebuildOptions: "--show-trace",
    useSudo: false,
    useNom: true,
  });

  assert.deepEqual(
    formValuesFromConfig(dashboardConfigSchema.parse({})),
    defaultFormValues,
  );
});

test("settings route keeps the form mounted on refetch failures", () => {
  const settingsRouteSource = fs.readFileSync(
    new URL("../src/routes/settings.tsx", import.meta.url),
    "utf8",
  );

  // The route must derive its gating from the tested flags helper instead of
  // unmounting the form whenever the config query reports an error.
  assert.ok(settingsRouteSource.includes("settingsViewFlags("));
  assert.ok(
    !settingsRouteSource.includes("!showInitialLoading && !loadError"),
    "form must not be gated on the absence of loadError",
  );

  // Form synchronization must go through the dirty-aware helper so refetches
  // cannot wipe unsaved edits.
  assert.ok(settingsRouteSource.includes("nextFormValues("));
});
