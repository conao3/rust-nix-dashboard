import { formatLineList } from "./inspection.ts";
import { DEFAULT_SYSTEM } from "./systems.ts";
import type { NixDashboardConfig } from "../types/config.ts";

export interface SettingsFormValues {
  systemArchitecture: string;
  flakePath: string;
  hostname: string;
  preCommands: string;
  rebuildOptions: string;
  useSudo: boolean;
  useNom: boolean;
}

export const defaultFormValues: SettingsFormValues = {
  systemArchitecture: DEFAULT_SYSTEM,
  flakePath: "",
  hostname: "",
  preCommands: "",
  rebuildOptions: "",
  useSudo: true,
  useNom: true,
};

export function formValuesFromConfig(
  config: NixDashboardConfig,
): SettingsFormValues {
  const rebuild = config.nixosRebuild;
  return {
    systemArchitecture: config.systemArchitecture ?? DEFAULT_SYSTEM,
    flakePath: rebuild?.flakePath ?? "",
    hostname: rebuild?.hostname ?? "",
    preCommands: formatLineList(rebuild?.preCommands),
    rebuildOptions: formatLineList(rebuild?.rebuildOptions),
    useSudo: rebuild?.useSudo ?? true,
    useNom: rebuild?.useNom ?? true,
  };
}

/**
 * Decide which form values to render after a config query update. Unsaved
 * user edits always win over fetched (or refetched) configuration data, so a
 * background refetch, whether it fails or succeeds, never wipes them.
 */
export function nextFormValues(
  config: NixDashboardConfig | undefined,
  isDirty: boolean,
  current: SettingsFormValues,
): SettingsFormValues {
  if (!config || isDirty) {
    return current;
  }
  return formValuesFromConfig(config);
}

export interface SettingsEditorState {
  form: SettingsFormValues;
  isDirty: boolean;
}

/**
 * Clear the unsaved state after a save, unless the form was edited while the
 * save was running. Every edit creates a new form object, so identity tells
 * whether the submitted values are still the current ones.
 */
export function editorAfterSave(
  current: SettingsEditorState,
  submitted: SettingsFormValues,
): SettingsEditorState {
  return current.form === submitted ? { ...current, isDirty: false } : current;
}

export interface SettingsViewInputs {
  hasConfigData: boolean;
  isDirty: boolean;
  isPending: boolean;
  hasLoadError: boolean;
}

export interface SettingsViewFlags {
  showInitialLoading: boolean;
  showErrorCard: boolean;
  showForm: boolean;
}

/**
 * The settings form stays mounted once configuration data has loaded (or the
 * user has unsaved edits). A background refetch failure therefore only adds
 * the error card with the Retry button instead of unmounting the form and
 * losing the editing context. Before any data exists, a load failure still
 * replaces the form with the error card.
 */
export function settingsViewFlags(
  inputs: SettingsViewInputs,
): SettingsViewFlags {
  const hasConfigState = inputs.hasConfigData || inputs.isDirty;
  const showInitialLoading = inputs.isPending && !inputs.hasLoadError;
  return {
    showInitialLoading,
    showErrorCard: inputs.hasLoadError,
    showForm: !showInitialLoading && hasConfigState,
  };
}
