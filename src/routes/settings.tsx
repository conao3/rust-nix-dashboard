import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "../lib/tauri";
import { formatInvokeError, parseLineList } from "../lib/inspection";
import {
  defaultFormValues,
  nextFormValues,
  settingsViewFlags,
  type SettingsFormValues,
} from "../lib/settings";
import {
  Button,
  Heading,
  Text,
  TextArea,
  TextField,
  Checkbox,
  Picker,
  PickerItem,
  ProgressCircle,
} from "@react-spectrum/s2";
import { configQueryOptions } from "../lib/config-query";
import { systemOptions } from "../lib/systems";
import type { NixDashboardConfig } from "../types/config";

export const Route = createFileRoute("/settings")({
  component: Settings,
});

function Settings() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<SettingsFormValues>(defaultFormValues);
  const [isDirty, setIsDirty] = useState(false);

  const {
    data: configData,
    error: loadError,
    isPending: isLoadingConfig,
    isFetching,
    refetch,
  } = useQuery(configQueryOptions);

  useEffect(() => {
    setForm((current) => nextFormValues(configData, isDirty, current));
  }, [configData, isDirty]);

  function markEdited<K extends keyof SettingsFormValues>(field: K) {
    return (value: SettingsFormValues[K]) => {
      setForm((current) => ({ ...current, [field]: value }));
      setIsDirty(true);
      if (saveMutation.isSuccess || saveMutation.isError) {
        saveMutation.reset();
      }
    };
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const config: NixDashboardConfig = {
        systemArchitecture: form.systemArchitecture,
        nixosRebuild: {
          flakePath: form.flakePath,
          hostname: form.hostname,
          preCommands: parseLineList(form.preCommands),
          rebuildOptions: parseLineList(form.rebuildOptions),
          useSudo: form.useSudo,
          useNom: form.useNom,
        },
      };
      await invoke<string>("save_config", {
        configJson: JSON.stringify(config, null, 2),
      });
    },
    onSuccess: () => {
      setIsDirty(false);
      void queryClient.invalidateQueries({
        queryKey: configQueryOptions.queryKey,
      });
    },
  });

  const view = settingsViewFlags({
    hasConfigData: configData !== undefined,
    isDirty,
    isPending: isLoadingConfig,
    hasLoadError: loadError !== null,
  });

  return (
    <div className="flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-6">
      <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <Heading level={1}>Settings</Heading>
      </div>

      {view.showInitialLoading && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex items-center gap-3">
            <ProgressCircle
              aria-label="Loading settings"
              isIndeterminate
              size="S"
            />
            <Text>Loading settings...</Text>
          </div>
        </div>
      )}

      {view.showErrorCard && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex flex-col items-start gap-3">
            <div
              role="alert"
              className="w-full rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20"
            >
              <Text>
                Could not load configuration: {formatInvokeError(loadError)}
              </Text>
            </div>
            <Button
              variant="secondary"
              onPress={() => void refetch()}
              isDisabled={isFetching}
            >
              Retry
            </Button>
          </div>
        </div>
      )}

      {view.showForm && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="mb-4">
            <Heading level={2}>Package Search</Heading>
          </div>

          <Picker
            label="Default system"
            description="The system that new searches use."
            value={form.systemArchitecture}
            onChange={(key) => {
              if (key !== null) markEdited("systemArchitecture")(String(key));
            }}
          >
            {systemOptions(form.systemArchitecture).map((system) => (
              <PickerItem key={system} id={system}>
                {system}
              </PickerItem>
            ))}
          </Picker>

          <div className="mt-6 mb-4 flex flex-col gap-1">
            <Heading level={2}>NixOS Rebuild Configuration</Heading>
            <Text>
              nix-dashboard stores these values for your own scripts and does
              not run a rebuild.
            </Text>
          </div>

          <div className="flex flex-col gap-4">
            <TextField
              label="Flake Path"
              value={form.flakePath}
              onChange={markEdited("flakePath")}
              placeholder="/home/example/nixos-config"
            />

            <TextField
              label="Hostname"
              value={form.hostname}
              onChange={markEdited("hostname")}
              placeholder="nixos-host"
            />

            <TextArea
              label="Pre-build Commands (one per line)"
              value={form.preCommands}
              onChange={markEdited("preCommands")}
              placeholder={"nix flake update\ngit add ."}
            />

            <TextArea
              label="Rebuild Options (one argument per line)"
              value={form.rebuildOptions}
              onChange={markEdited("rebuildOptions")}
              placeholder={"--log-format\ninternal-json\n-v\n--show-trace"}
            />

            <div className="flex flex-col gap-2">
              <Checkbox
                isSelected={form.useSudo}
                onChange={markEdited("useSudo")}
              >
                Use sudo
              </Checkbox>
              <Checkbox
                isSelected={form.useNom}
                onChange={markEdited("useNom")}
              >
                Use nom for output formatting
              </Checkbox>
            </div>

            <div className="flex justify-end">
              <Button
                variant="accent"
                onPress={() => saveMutation.mutate()}
                isPending={saveMutation.isPending}
              >
                Save Configuration
              </Button>
            </div>

            {saveMutation.isSuccess && (
              <div className="rounded border border-green-200 bg-green-50 p-3 dark:border-green-800 dark:bg-green-900/20">
                <Text>Configuration saved successfully!</Text>
              </div>
            )}

            {saveMutation.isError && (
              <div
                role="alert"
                className="rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20"
              >
                <Text>
                  Failed to save configuration:{" "}
                  {formatInvokeError(saveMutation.error)}
                </Text>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
